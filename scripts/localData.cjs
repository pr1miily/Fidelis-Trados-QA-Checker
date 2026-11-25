// Read-only access to the local test data folders: "Reference Files" (projects,
// workbooks and bilingual files to QA) and "Settings & Templates" (Trados
// project templates and file type settings).
//
// Used by the Vite dev server (HTTP middleware for the browser preview, see
// vite.config.ts).
//
// READ-ONLY GUARANTEE: this module only lists, stats, reads and hashes files.
// Files are opened with the read-only flag "r". Nothing is ever written,
// renamed, moved, created or deleted, and only paths inside the configured
// folders (or a folder the user picked in the file dialog) can be read.

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DEFINITIONS = [
  { id: 'reference', label: 'Reference Files', env: 'MARTELL_REFERENCE_DIR', names: ['Reference Files', 'Reference files', 'reference files'] },
  { id: 'settings', label: 'Settings & Templates', env: 'MARTELL_SETTINGS_DIR', names: ['Settings & Templates', 'Settings and Templates'] },
];

const MAX_READ_BYTES = 64 * 1024 * 1024;
const SKIP_DIRECTORIES = new Set(['node_modules', '.git', '.vs', '.svn']);

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** Finds a folder by name in `baseDir`, ignoring case (the repository uses "reference files"). */
function findFolder(baseDir, names) {
  let entries;
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const name of names) {
    const match = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === name.toLowerCase());
    if (match) return path.join(baseDir, match.name);
  }
  return null;
}

/**
 * @param {string[]} baseDirs Folders that may contain the data folders, in order of preference.
 */
function createLocalDataAccess(baseDirs) {
  /** Folders the user explicitly picked in a file dialog (read-only, this session only). */
  const pickedFolders = new Set();

  function resolveRoots() {
    return ROOT_DEFINITIONS.map((def) => {
      const fromEnv = process.env[def.env];
      let folder = fromEnv && fs.existsSync(fromEnv) ? path.resolve(fromEnv) : null;
      for (const base of baseDirs) {
        if (folder) break;
        folder = findFolder(base, def.names);
      }
      const fallback = path.join(baseDirs[0] ?? process.cwd(), def.label);
      return { id: def.id, label: def.label, path: folder ?? fallback, exists: Boolean(folder) };
    });
  }

  async function allowedFolders() {
    const folders = resolveRoots().filter((r) => r.exists).map((r) => r.path);
    folders.push(...pickedFolders);
    // Compare real paths so a symbolic link cannot point outside the folders.
    return Promise.all(folders.map((f) => fsp.realpath(f).catch(() => path.resolve(f))));
  }

  async function assertReadable(filePath) {
    if (typeof filePath !== 'string' || filePath.length === 0) throw new Error('No file path given');
    const resolved = await fsp.realpath(path.resolve(filePath)).catch(() => {
      throw new Error(`File not found: ${filePath}`);
    });
    const folders = await allowedFolders();
    if (!folders.some((folder) => isInside(resolved, folder))) {
      throw new Error('Access denied: only files inside "Reference Files" and "Settings & Templates" can be read.');
    }
    return resolved;
  }

  async function walk(folder, rootPath, out) {
    let entries;
    try {
      entries = await fsp.readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.has(entry.name)) await walk(full, rootPath, out);
      } else if (entry.isFile()) {
        try {
          const stat = await fsp.stat(full);
          out.push({
            path: full,
            relativePath: path.relative(rootPath, full),
            name: entry.name,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            createdAt: stat.birthtime.toISOString(),
          });
        } catch {
          // File vanished or is locked: skip it.
        }
      }
    }
  }

  return {
    roots: async () => resolveRoots(),

    /** Recursive file listing of a data folder ("reference" or "settings"). */
    async list(rootId) {
      const root = resolveRoots().find((r) => r.id === rootId);
      if (!root) throw new Error(`Unknown data folder: ${rootId}`);
      if (!root.exists) return [];
      const out = [];
      await walk(root.path, root.path, out);
      return out.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    },

    /** Reads a whole file (read-only). */
    async read(filePath) {
      const resolved = await assertReadable(filePath);
      const stat = await fsp.stat(resolved);
      if (!stat.isFile()) throw new Error(`Not a file: ${filePath}`);
      if (stat.size > MAX_READ_BYTES) throw new Error(`File too large to read (${stat.size} bytes): ${filePath}`);
      return fsp.readFile(resolved, { flag: 'r' });
    },

    /** Size, modification time and SHA-256 of files, to prove they were not changed. */
    async fingerprint(filePaths) {
      const list = Array.isArray(filePaths) ? filePaths.slice(0, 5000) : [];
      return Promise.all(
        list.map(async (filePath) => {
          try {
            const resolved = await assertReadable(filePath);
            const stat = await fsp.stat(resolved);
            const hash = crypto.createHash('sha256');
            await new Promise((resolve, reject) => {
              fs.createReadStream(resolved, { flags: 'r' }).on('data', (chunk) => hash.update(chunk)).on('end', resolve).on('error', reject);
            });
            return { path: filePath, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString(), sha256: hash.digest('hex') };
          } catch (error) {
            return { path: filePath, error: error instanceof Error ? error.message : String(error) };
          }
        }),
      );
    },

    /** Lets the session read a folder the user picked in the file dialog (still read-only). */
    allowFolder(folder) {
      if (typeof folder === 'string' && folder.length > 0) pickedFolders.add(path.resolve(folder));
    },
  };
}

// ---- HTTP middleware for the Vite dev / preview server (browser preview) ----

const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) reject(new Error('Request too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Connect-style middleware mounted at /__martell/local. Only answers local, same-origin requests. */
function createLocalDataMiddleware(access) {
  return async function localDataMiddleware(req, res, next) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/__martell/local/')) return next();
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (!LOCAL_HOSTS.test(host) || (origin && new URL(origin).host !== host)) return sendJson(res, 403, { error: 'Forbidden' });
    const route = url.pathname.slice('/__martell/local/'.length);
    try {
      if (req.method === 'GET' && route === 'roots') return sendJson(res, 200, await access.roots());
      if (req.method === 'GET' && route === 'list') return sendJson(res, 200, await access.list(url.searchParams.get('root') ?? ''));
      if (req.method === 'GET' && route === 'file') {
        const data = await access.read(url.searchParams.get('path') ?? '');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(data);
      }
      // POST only carries the list of paths to hash; nothing is written.
      if (req.method === 'POST' && route === 'fingerprint') {
        const body = JSON.parse((await readBody(req)) || '{}');
        return sendJson(res, 200, await access.fingerprint(body.paths));
      }
      return sendJson(res, 405, { error: 'Not supported' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return sendJson(res, /denied/i.test(message) ? 403 : /not found/i.test(message) ? 404 : 500, { error: message });
    }
  };
}

module.exports = { createLocalDataAccess, createLocalDataMiddleware };
