// npm run languages:matrix: bundles scripts/language-matrix.ts (the QA code itself) with rolldown, as the tests are,
// and runs it to write docs/testing/language-compatibility.md.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { rolldown } from 'rolldown';

const root = process.cwd();
const output = path.join(root, 'node_modules', '.cache', 'martell-language-matrix.mjs');
const bundle = await rolldown({ input: path.join(root, 'scripts', 'language-matrix.ts'), platform: 'node', logLevel: 'warn' });
await bundle.write({ file: output, format: 'esm' });
const result = spawnSync(process.execPath, [output, root], { stdio: 'inherit' });
process.exit(result.status ?? 1);
