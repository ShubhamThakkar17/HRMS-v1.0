// Copies the Human face models used by Smart Punch into public/models/human.
// blazeface = detector, facemesh = 468-point mesh (liveness challenges), faceres = 1024-number embedding,
// antispoof + liveness = extra signals logged with each punch.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const src = join(process.cwd(), 'node_modules', '@vladmandic', 'human', 'models');
const dest = join(process.cwd(), 'public', 'models', 'human');
const wanted = ['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness'];

if (!existsSync(src)) {
  console.log('[face-models] @vladmandic/human not installed yet, skipping');
  process.exit(0);
}
// Old face-api files from v2 are no longer used.
for (const f of existsSync(join(process.cwd(), 'public', 'models'))
  ? readdirSync(join(process.cwd(), 'public', 'models'))
  : []) {
  if (f !== 'human') rmSync(join(process.cwd(), 'public', 'models', f), { recursive: true, force: true });
}
mkdirSync(dest, { recursive: true });
for (const f of readdirSync(src)) {
  if (wanted.some((w) => f === `${w}.json` || f === `${w}.bin`)) cpSync(join(src, f), join(dest, f));
}
console.log('[face-models] copied Human models to public/models/human');
