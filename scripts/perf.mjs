// npm run perf -- [--src <folder>] [--out <file>] [--golden <file>] [--repeat <n>] [--checks] [--heavy] [--profile] <project.sdlproj>...
// Bundles scripts/perf/bench.ts against a source tree (default src; another tree compares before and after) and runs it.
// Read-only: no project file is written. --golden writes every finding: it holds project text, keep it out of the repository.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 1)[0];
};
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at < 0 ? fallback : args.splice(at, 2)[1];
};
const root = process.cwd();
const src = path.resolve(value('--src', 'src'));
const out = path.resolve(value('--out', path.join('node_modules', '.cache', 'fidelis-perf', 'report.json')));
const golden = value('--golden');
const repeat = Number(value('--repeat', 1));
const list = value('--list');
const checks = Boolean(flag('--checks'));
const heavy = Boolean(flag('--heavy'));
const profile = Boolean(flag('--profile'));
const quiet = Boolean(flag('--quiet'));
const projects = list ? readFileSync(list, 'utf8').split(/\r?\n/).filter(Boolean) : args;
if (projects.length === 0) {
  console.error('Give at least one .sdlproj file.');
  process.exit(1);
}
mkdirSync(path.dirname(out), { recursive: true });
const bundlePath = path.join(root, 'node_modules', '.cache', 'fidelis-perf', `bench-${path.basename(src)}.mjs`);
const bundle = await rolldown({
  input: path.join(root, 'scripts', 'perf', 'bench.ts'),
  platform: 'node',
  logLevel: 'silent',
  resolve: { alias: { '@src': src } },
  transform: { define: { 'import.meta.env.DEV': 'false', 'import.meta.env.BASE_URL': '"/"' } },
});
await bundle.write({ file: bundlePath, format: 'esm' });
const node = ['--expose-gc', ...(profile ? ['--cpu-prof', `--cpu-prof-dir=${path.dirname(out)}`, '--cpu-prof-interval=500'] : []), bundlePath];
const result = spawnSync(process.execPath, node, {
  stdio: 'inherit',
  env: { ...process.env, PERF_OPTIONS: JSON.stringify({ projects, out, golden: golden && path.resolve(golden), repeat, checks, heavy, quiet }) },
});
process.exit(result.status ?? 1);
