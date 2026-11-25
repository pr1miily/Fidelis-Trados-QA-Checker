// npm run trados:debug [-- <port>]: starts Trados Studio 2024 with MARTELL_DEVTOOLS_PORT set, so the installed Fidelis
// plug-in (0.19.7 or later) opens the DevTools protocol on 127.0.0.1:<port> (default 9333) for tools/martell-mcp.
// Only this Trados session is affected; closing Trados ends it. Nothing is installed or changed.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const port = Number(process.argv[2] ?? process.env.MARTELL_DEVTOOLS_PORT ?? 9333);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error(`Port must be a number from 1024 to 65535 (got ${process.argv[2]}).`);
  process.exit(1);
}
const exe = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Trados', 'Trados Studio', 'Studio18', 'SDLTradosStudio.exe');
if (!existsSync(exe)) {
  console.error(`Trados Studio 2024 was not found: ${exe}`);
  process.exit(1);
}
// A running Trados would keep its own environment: the variable only reaches a new process.
const tasks = spawnSync('tasklist', ['/FI', 'IMAGENAME eq SDLTradosStudio.exe', '/NH'], { encoding: 'utf8' }).stdout ?? '';
if (tasks.includes('SDLTradosStudio.exe')) {
  console.error('Trados Studio is already running. Close it, then run "npm run trados:debug" again.');
  process.exit(1);
}
const child = spawn(exe, [], { detached: true, stdio: 'ignore', env: { ...process.env, MARTELL_DEVTOOLS_PORT: String(port) } });
child.unref();
console.log(`Trados Studio started (process ${child.pid}). Open the Fidelis view; the DevTools protocol is then on 127.0.0.1:${port}.`);
