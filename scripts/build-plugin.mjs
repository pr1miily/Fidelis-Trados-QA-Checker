// Builds the Trados Studio 2024 plugin: release/Fidelis.sdlplugin
//
//   npm run plugin:build     build only
//   npm run plugin:install   build and install into Trados Studio 2024 (restart Trados afterwards)
//
// Requires Trados Studio 2024 and Visual Studio 2022 or later (MSBuild) on this PC.

import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const install = process.argv.includes('--install');
const projectDir = path.join(root, 'plugin', 'Studio2024', 'Martell.TradosPlugin');
const project = path.join(projectDir, 'Martell.TradosPlugin.csproj');
const builtPackage = path.join(projectDir, 'bin', 'Release', 'Fidelis.sdlplugin');
const releasePackage = path.join(root, 'release', 'Fidelis.sdlplugin');

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/**
 * release\ is the one place for packages: MSBuild's output in bin\Release is removed once it is copied (the next
 * build makes it again). Only the named build outputs go; anything else there (a file saved into the folder by
 * hand) is left with its folder, and reported.
 */
function removeBuildOutput(bin, names) {
  const out = path.join(bin, 'Release');
  for (const name of names) rmSync(path.join(out, name), { recursive: true, force: true });
  for (const dir of [out, bin]) {
    if (!existsSync(dir)) continue;
    const left = readdirSync(dir);
    if (left.length === 0) rmdirSync(dir);
    else if (dir === out) console.log(`\n${path.relative(root, out)} is kept: it holds files the build did not make (${left.join(', ')}).`);
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: false, ...options });
  if (result.status !== 0) fail(`Command failed: ${path.basename(command)} ${args.join(' ')}`);
}

function findMsBuild() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (existsSync(vswhere)) {
    const output = execFileSync(vswhere, ['-latest', '-prerelease', '-products', '*', '-requires', 'Microsoft.Component.MSBuild', '-find', 'MSBuild\\**\\Bin\\MSBuild.exe'], { encoding: 'utf8' });
    const found = output.split(/\r?\n/).map((line) => line.trim()).find((line) => line && existsSync(line));
    if (found) return found;
  }
  fail('MSBuild was not found. Install Visual Studio 2022 or later (or the Visual Studio Build Tools) and try again.');
}

/** Visual Studio installs without the .NET SDK workload need to be pointed at the .NET SDK. */
function msbuildEnvironment(msbuild) {
  const env = { ...process.env };
  const resolver = path.join(path.dirname(msbuild), 'SdkResolvers', 'Microsoft.DotNet.MSBuildSdkResolver');
  if (existsSync(resolver)) return env;
  const sdkRoot = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'dotnet', 'sdk');
  const versions = existsSync(sdkRoot) ? readdirSync(sdkRoot).filter((name) => /^\d+\.\d+\.\d+/.test(name)) : [];
  if (versions.length === 0) fail('The .NET SDK was not found. Install the .NET SDK (8 or later) or the ".NET desktop development" workload in Visual Studio.');
  versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  env.MSBuildSDKsPath = path.join(sdkRoot, versions[versions.length - 1], 'Sdks');
  env.MSBuildEnableWorkloadResolver = 'false';
  return env;
}

const tradosDir = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Trados', 'Trados Studio', 'Studio18');
if (!existsSync(path.join(tradosDir, 'Sdl.Desktop.IntegrationApi.dll'))) fail(`Trados Studio 2024 was not found in ${tradosDir}.`);
const msbuild = findMsBuild();

// npm run plugin:test: segment editing tests against Trados' bilingual object model (32-bit, like Trados).
if (process.argv.includes('--test')) {
  const testDir = path.join(root, 'plugin', 'Studio2024', 'Martell.TradosPlugin.Tests');
  run(msbuild, [path.join(testDir, 'Martell.TradosPlugin.Tests.csproj'), '-restore', '-p:Configuration=Release', '-nologo', '-v:minimal'], { env: msbuildEnvironment(msbuild) });
  const powershell = path.join(process.env.WINDIR ?? 'C:\\Windows', 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  run(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(testDir, 'Run-Tests.ps1')]);
  removeBuildOutput(path.join(testDir, 'bin'), ['Martell.TradosPlugin.Tests.dll', 'Martell.TradosPlugin.Tests.pdb']);
  process.exit(0);
}

// 1. UI, built into the plugin project with stable file names.
console.log('\n> Building the Fidelis UI for the plugin…');
run(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'plugin', '--logLevel', 'warn']);

// 2. Plugin assembly and package.
console.log(`\n> Building the plugin with ${msbuild}`);
rmSync(builtPackage, { force: true });
run(msbuild, [project, '-restore', '-p:Configuration=Release', '-nologo', '-v:minimal'], { env: msbuildEnvironment(msbuild) });
if (!existsSync(builtPackage)) fail('The build finished but Fidelis.sdlplugin was not created.');

mkdirSync(path.dirname(releasePackage), { recursive: true });
copyFileSync(builtPackage, releasePackage);
removeBuildOutput(path.join(projectDir, 'bin'), ['Fidelis.TradosPlugin.dll', 'Fidelis.TradosPlugin.pdb', 'Fidelis.TradosPlugin.plugin.resources', 'Fidelis.sdlplugin', 'Plugins', 'ui']);
console.log(`\nPlugin package: ${path.relative(root, releasePackage)}`);

// 3. Optional install into the current user's Trados Studio 2024 profile.
if (install) {
  // Trados locks the unpacked plug-in while it runs: installing then would leave a half-replaced copy.
  const tasks = spawnSync('tasklist', ['/FI', 'IMAGENAME eq SDLTradosStudio.exe', '/NH'], { encoding: 'utf8' }).stdout ?? '';
  if (tasks.includes('SDLTradosStudio.exe')) fail('Trados Studio is running. Close it, then run "npm run plugin:install" again. Nothing was installed.');
  const pluginsDir = path.join(process.env.APPDATA ?? '', 'Trados', 'Trados Studio', '18', 'Plugins');
  const packages = path.join(pluginsDir, 'Packages');
  const installed = path.join(packages, 'Fidelis.sdlplugin');
  // Before the rename the package was Martell.sdlplugin: left there, Trados would load the plug-in twice.
  const legacy = path.join(packages, 'Martell.sdlplugin');
  mkdirSync(packages, { recursive: true });
  // The package being replaced is kept, so a working version can be put back (copy it over Packages\Fidelis.sdlplugin).
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const previousDir = path.join(root, 'release', 'previous');
  for (const [file, name] of [[installed, 'Fidelis'], [legacy, 'Martell']]) {
    if (!existsSync(file)) continue;
    mkdirSync(previousDir, { recursive: true });
    const kept = path.join(previousDir, `${name}-before-${stamp}.sdlplugin`);
    copyFileSync(file, kept);
    console.log(`Previous package kept: ${path.relative(root, kept)}`);
  }
  copyFileSync(releasePackage, installed);
  rmSync(legacy, { force: true });
  // Remove the previously unpacked copies so Trados extracts the new version on its next start (Trados names the
  // folder after the package file: Fidelis now, Martell or "Martell QA" before).
  for (const name of ['Fidelis', 'Martell', 'Martell QA']) rmSync(path.join(pluginsDir, 'Unpacked', name), { recursive: true, force: true });
  console.log(`Installed to ${path.join(pluginsDir, 'Packages')}`);
  console.log('Start Trados Studio 2024 to load Fidelis.');
}
