// Vercel build step: apply migrations, and on a brand-new demo database load the sample company.
// Encryption keys may be any 32+ character secret (see src/server/crypto.ts).
// Uses the direct (unpooled) connection for migrations when the Neon integration provides one.
import { execSync } from 'node:child_process';
import pg from 'pg';

const direct = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!direct) {
  console.error('DATABASE_URL is not set. Connect a Postgres database to this Vercel project first.');
  process.exit(1);
}
const env = { ...process.env, DATABASE_URL: direct };
execSync('npx prisma migrate deploy', { stdio: 'inherit', env });

if (process.env.SEED_DEMO === 'true') {
  const url = new URL(direct);
  url.searchParams.delete('schema');
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const { rows } = await client.query('SELECT count(*)::int AS n FROM "Employee"');
  const { rows: mig } = await client.query(`SELECT value FROM "Setting" WHERE key = 'dataMigrations'`);
  await client.end();
  const applied = Array.isArray(mig[0]?.value) ? mig[0].value : [];
  if (rows[0].n === 0) {
    console.log('Empty database and SEED_DEMO=true: loading the sample company.');
    execSync('npx prisma db seed', { stdio: 'inherit', env });
  } else if (!applied.includes('v3-demo-reseed')) {
    // Demo databases only: v3 adds plants, policies, a field route and penalties, so reload the sample company once.
    console.log('SEED_DEMO=true and the v3 demo data is missing: reloading the sample company once.');
    execSync('npx prisma db seed', { stdio: 'inherit', env });
  } else {
    console.log(`Database already has ${rows[0].n} employees; not seeding.`);
  }
}

// Idempotent data migrations (each runs once; see scripts/data-migrations.ts).
execSync('npx tsx --conditions=react-server scripts/data-migrations.ts', { stdio: 'inherit', env });
