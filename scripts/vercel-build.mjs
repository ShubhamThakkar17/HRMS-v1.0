// Vercel build step: apply migrations, load or refresh demo data, and run one-off data migrations.
// Encryption keys may be any 32+ character secret (see src/server/crypto.ts).
// Uses the direct (unpooled) connection for migrations when the Neon integration provides one.
//
// Safety: a preview build must never change the production database. Every production build records its
// database host in the Setting table ("productionDbHost"). A preview build that finds itself pointed at that
// same host skips migrations, seeding and data migrations. With Neon's "database branch per preview" turned on,
// previews get their own branch (a different host) and are migrated as normal.
import { execSync } from 'node:child_process';
import pg from 'pg';

const direct = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!direct) {
  console.error('DATABASE_URL is not set. Connect a Postgres database to this Vercel project first.');
  process.exit(1);
}
const env = { ...process.env, DATABASE_URL: direct };
const vercelEnv = process.env.VERCEL_ENV ?? 'development';
const host = new URL(direct).hostname.replace('-pooler', '');

async function query(sql, params = []) {
  const url = new URL(direct);
  url.searchParams.delete('schema');
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.end();
  }
}

async function productionHost() {
  try {
    const rows = await query(`SELECT value FROM "Setting" WHERE key = 'productionDbHost'`);
    return typeof rows[0]?.value === 'string' ? rows[0].value : null;
  } catch {
    return null; // a brand-new database has no Setting table yet
  }
}

if (vercelEnv === 'preview' && (await productionHost()) === host) {
  console.warn(
    '[vercel-build] This preview is connected to the PRODUCTION database. Skipping migrations, demo data and data ' +
      'migrations so production is not changed. Turn on "Create a database branch for each preview deployment" in ' +
      'the Neon integration settings to give previews their own database. The preview may show errors until then.',
  );
  process.exit(0);
}

execSync('npx prisma migrate deploy', { stdio: 'inherit', env });

if (process.env.SEED_DEMO === 'true') {
  const [{ n }] = await query('SELECT count(*)::int AS n FROM "Employee"');
  const mig = await query(`SELECT value FROM "Setting" WHERE key = 'dataMigrations'`);
  const applied = Array.isArray(mig[0]?.value) ? mig[0].value : [];
  if (n === 0) {
    console.log('Empty database and SEED_DEMO=true: loading the sample company.');
    execSync('npx prisma db seed', { stdio: 'inherit', env });
  } else if (!applied.includes('v3-demo-reseed')) {
    // Demo databases only: v3 adds plants, policies, a field route and penalties, so reload the sample company once.
    console.log('SEED_DEMO=true and the v3 demo data is missing: reloading the sample company once.');
    execSync('npx prisma db seed', { stdio: 'inherit', env });
  } else {
    console.log(`Database already has ${n} employees; not seeding.`);
  }
}

// Idempotent data migrations (each runs once; see scripts/data-migrations.ts).
execSync('npx tsx --conditions=react-server scripts/data-migrations.ts', { stdio: 'inherit', env });

// Remember which database production uses (after any reseed, which clears settings).
if (vercelEnv === 'production') {
  await query(
    `INSERT INTO "Setting" (key, value) VALUES ('productionDbHost', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify(host)],
  );
  console.log(`[vercel-build] Recorded the production database host (${host}).`);
}
