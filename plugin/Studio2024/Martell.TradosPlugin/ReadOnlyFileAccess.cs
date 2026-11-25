using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Read-only access to the files the QA needs: everything inside the active project's
    /// folder, plus the Trados project template files. Same contract as the desktop app's
    /// electron/localData.cjs: list, read and hash. Files are opened with FileAccess.Read and
    /// shared with Trados (which may have them open); nothing is ever written, moved or deleted.
    /// </summary>
    internal sealed class ReadOnlyFileAccess
    {
        private const long MaxReadBytes = 64L * 1024 * 1024;

        private readonly string _projectFolder;
        private readonly HashSet<string> _extraFiles;
        private readonly string[] _otherFolders;

        /// <param name="otherFolders">Folders of the other projects in the Trados list: reads still in flight after the user switched projects stay allowed.</param>
        public ReadOnlyFileAccess(string projectFolder, IEnumerable<string> extraFiles, IEnumerable<string> otherFolders = null)
        {
            _otherFolders = (otherFolders ?? new string[0]).Where(f => !string.IsNullOrEmpty(f)).Select(Normalize).ToArray();
            _projectFolder = string.IsNullOrEmpty(projectFolder) ? null : Normalize(projectFolder);
            _extraFiles = new HashSet<string>((extraFiles ?? new string[0]).Where(f => !string.IsNullOrEmpty(f)).Select(Normalize), StringComparer.OrdinalIgnoreCase);
        }

        public string ProjectFolder => _projectFolder;

        private static string Normalize(string path) => Path.GetFullPath(path).TrimEnd('\\', '/');

        public bool IsAllowed(string path)
        {
            if (string.IsNullOrWhiteSpace(path))
            {
                return false;
            }
            string full;
            try
            {
                full = Normalize(path);
            }
            catch (Exception)
            {
                return false;
            }
            if (_extraFiles.Contains(full))
            {
                return true;
            }
            return new[] { _projectFolder }.Concat(_otherFolders).Any(folder => folder != null && full.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase));
        }

        private string Check(string path)
        {
            if (!IsAllowed(path))
            {
                throw new UnauthorizedAccessException("Access denied: Fidelis only reads files of Trados projects and their project templates.");
            }
            return Normalize(path);
        }

        /// <summary>Recursive listing of the project folder (symbolic links and junctions are skipped).</summary>
        public List<Dictionary<string, object>> ListProjectFolder()
        {
            var entries = new List<Dictionary<string, object>>();
            if (_projectFolder == null || !Directory.Exists(_projectFolder))
            {
                return entries;
            }
            var pending = new Stack<DirectoryInfo>();
            pending.Push(new DirectoryInfo(_projectFolder));
            while (pending.Count > 0)
            {
                DirectoryInfo folder = pending.Pop();
                FileSystemInfo[] items;
                try
                {
                    items = folder.GetFileSystemInfos();
                }
                catch (Exception)
                {
                    continue;
                }
                foreach (FileSystemInfo item in items)
                {
                    if ((item.Attributes & FileAttributes.ReparsePoint) != 0)
                    {
                        continue;
                    }
                    if (item is DirectoryInfo directory)
                    {
                        pending.Push(directory);
                    }
                    else if (item is FileInfo file)
                    {
                        entries.Add(Describe(file, file.FullName.Substring(_projectFolder.Length + 1)));
                    }
                }
            }
            return entries.OrderBy(e => (string)e["relativePath"], StringComparer.OrdinalIgnoreCase).ToList();
        }

        /// <summary>Entries for the extra files (project templates), relative to their own folder.</summary>
        public List<Dictionary<string, object>> ListExtraFiles()
        {
            return _extraFiles.Where(File.Exists).Select(path => Describe(new FileInfo(path), Path.GetFileName(path))).ToList();
        }

        private static Dictionary<string, object> Describe(FileInfo file, string relativePath)
        {
            return new Dictionary<string, object>
            {
                ["path"] = file.FullName,
                ["relativePath"] = relativePath,
                ["name"] = file.Name,
                ["sizeBytes"] = file.Length,
                ["modifiedAt"] = TradosProjectReader.Iso8601(file.LastWriteTimeUtc),
                ["createdAt"] = TradosProjectReader.Iso8601(file.CreationTimeUtc),
            };
        }

        /// <summary>
        /// Opens a file read-only. A file another program holds exclusively for a moment (Trados preparing or saving
        /// it, Google Drive syncing it) is tried again a few times before the error is reported.
        /// </summary>
        private static FileStream OpenShared(string full)
        {
            for (int attempt = 1; ; attempt++)
            {
                try
                {
                    return new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                }
                catch (IOException ex) when (attempt < 4 && IsLocked(ex))
                {
                    Thread.Sleep(250 * attempt);
                }
            }
        }

        /// <summary>ERROR_SHARING_VIOLATION (32) or ERROR_LOCK_VIOLATION (33).</summary>
        internal static bool IsLocked(IOException ex)
        {
            int code = ex.HResult & 0xFFFF;
            return code == 32 || code == 33;
        }

        /// <summary>Reads a whole file (read-only, shared with Trados).</summary>
        public byte[] Read(string path)
        {
            string full = Check(path);
            using (FileStream stream = OpenShared(full))
            {
                if (stream.Length > MaxReadBytes)
                {
                    throw new IOException("File too large to read (" + stream.Length + " bytes): " + full);
                }
                var buffer = new byte[stream.Length];
                int offset = 0;
                while (offset < buffer.Length)
                {
                    int read = stream.Read(buffer, offset, buffer.Length - offset);
                    if (read == 0)
                    {
                        break;
                    }
                    offset += read;
                }
                return offset == buffer.Length ? buffer : buffer.Take(offset).ToArray();
            }
        }

        /// <summary>Size, modification time and SHA-256, to prove a file was not changed during QA.</summary>
        public Dictionary<string, object> Fingerprint(string path)
        {
            try
            {
                string full = Check(path);
                var info = new FileInfo(full);
                using (FileStream stream = OpenShared(full))
                using (SHA256 sha = SHA256.Create())
                {
                    string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", string.Empty).ToLowerInvariant();
                    return new Dictionary<string, object>
                    {
                        ["path"] = path,
                        ["sizeBytes"] = info.Length,
                        ["modifiedAt"] = TradosProjectReader.Iso8601(info.LastWriteTimeUtc),
                        ["sha256"] = hash,
                    };
                }
            }
            catch (Exception ex)
            {
                return new Dictionary<string, object> { ["path"] = path, ["error"] = ex.Message };
            }
        }
    }
}
