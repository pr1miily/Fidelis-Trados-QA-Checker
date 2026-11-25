// npm test: bundles tests/*.test.ts with rolldown (shipped with Vite) and runs them with node --test.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';

const root = process.cwd();
const out = path.join(root, 'node_modules', '.cache', 'martell-tests');
rmSync(out, { recursive: true, force: true });
const tests = readdirSync(path.join(root, 'tests')).filter((file) => file.endsWith('.test.ts'));
const outputs = [];
for (const file of tests) {
  const bundle = await rolldown({ input: path.join(root, 'tests', file), platform: 'node', logLevel: 'warn' });
  const output = path.join(out, file.replace(/\.ts$/, '.mjs'));
  await bundle.write({ file: output, format: 'esm' });
  outputs.push(output);
}
const result = spawnSync(process.execPath, ['--test', ...outputs], { stdio: 'inherit' });
process.exit(result.status ?? 1);
