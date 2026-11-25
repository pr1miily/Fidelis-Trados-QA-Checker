using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Martell.TradosPlugin
{
    internal enum LogLevel
    {
        Debug,
        Info,
        Warning,
        Error,
        Fatal,
    }

    /// <summary>Retention and size limits of the diagnostic log (logs\logging.json).</summary>
    internal sealed class LogSettings
    {
        public int RetentionDays { get; set; } = 30;
        public int MaxFileMegabytes { get; set; } = 5;
        /// <summary>Debug, Info or Warning: entries below it are not written.</summary>
        public string MinimumLevel { get; set; } = "Info";
    }

    /// <summary>
    /// Diagnostic log of the plug-in and of the Fidelis page (entries sent through the bridge), in
    /// %LOCALAPPDATA%\Martell.TradosPlugin\logs: one JSON object per line (fidelis-yyyyMMdd.jsonl; martell-… of earlier versions are read too), a new file
    /// each day and when a file reaches the size limit, files older than the retention period deleted.
    ///
    /// Writes are queued and written by one background thread, so logging never blocks Trados or the QA work.
    /// Everything is redacted before it is queued (API keys, tokens, passwords, the user profile path); messages
    /// never carry translation text. If the log folder cannot be written, entries go to %TEMP%\Martell.TradosPlugin\logs;
    /// if that fails too, the last entries stay in memory and the diagnostics screen says why. Failures before the
    /// logger can write anything (e.g. the folder cannot be created at all) are therefore never lost silently:
    /// they are in memory and reported by Status().
    /// </summary>
    internal static class MartellLog
    {
        public static string AppDataFolder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Martell.TradosPlugin");

        private static string _primaryFolder = Path.Combine(AppDataFolder, "logs");
        private static string FallbackFolder = Path.Combine(Path.GetTempPath(), "Martell.TradosPlugin", "logs");
        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
        private static readonly ConcurrentQueue<string> Pending = new ConcurrentQueue<string>();
        private static readonly AutoResetEvent Signal = new AutoResetEvent(false);
        private static readonly object WriteGate = new object();
        private static readonly object StateGate = new object();
        // Lines no folder could take (see DrainToFile).
        private static readonly LinkedList<string> Unwritten = new LinkedList<string>();
        private const int MaxUnwritten = 2000;

        private static Thread _writer;
        private static string _activeFolder;
        private static string _currentFile;
        private static string _currentDay;
        private static string _cleanedDay;
        private static LogSettings _settings;
        private static string _lastError;
        private static Dictionary<string, object> _latest;
        private static int _crashHandlers;

        /// <summary>Folder the log is written to (the fallback when the normal one cannot be written).</summary>
        public static string Folder => _activeFolder ?? _primaryFolder;

        public static LogSettings Settings
        {
            get
            {
                lock (StateGate)
                {
                    return _settings ?? (_settings = LoadSettings());
                }
            }
        }

        /// <summary>Tests: log into other folders.</summary>
        internal static void UseFolder(string folder, string fallback)
        {
            Flush();
            lock (WriteGate)
            {
                _primaryFolder = folder;
                FallbackFolder = fallback;
                _activeFolder = null;
                _currentFile = null;
                _currentDay = null;
                _cleanedDay = null;
                _lastError = null;
                lock (StateGate)
                {
                    _settings = null;
                    _latest = null;
                    Unwritten.Clear();
                }
            }
        }

        // ------------------------------------------------------------------ writing

        public static string Debug(string component, string message, object context = null, string correlationId = null) =>
            Write(LogLevel.Debug, component, message, null, context, correlationId);

        public static string Info(string component, string message, object context = null, string correlationId = null) =>
            Write(LogLevel.Info, component, message, null, context, correlationId);

        public static string Warning(string component, string message, Exception ex = null, object context = null, string correlationId = null) =>
            Write(LogLevel.Warning, component, message, ex, context, correlationId);

        public static string Error(string component, string message, Exception ex = null, object context = null, string correlationId = null) =>
            Write(LogLevel.Error, component, message, ex, context, correlationId);

        public static string Fatal(string component, string message, Exception ex = null, object context = null, string correlationId = null) =>
            Write(LogLevel.Fatal, component, message, ex, context, correlationId);

        /// <summary>Queues one entry; returns its correlation id (the given one, or a new 8-character reference).</summary>
        public static string Write(LogLevel level, string component, string message, Exception ex = null, object context = null, string correlationId = null, string source = "plugin", string exceptionType = null, string stack = null, string exceptionMessage = null, string time = null)
        {
            string id = string.IsNullOrWhiteSpace(correlationId) ? NewId() : Clip(correlationId.Trim(), 40);
            try
            {
                if (level < MinimumLevel())
                {
                    return id;
                }
                var entry = new Dictionary<string, object>
                {
                    ["time"] = PageTime(time) ?? DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz", CultureInfo.InvariantCulture),
                    ["level"] = LevelName(level),
                    ["component"] = Clip(Regex.Replace(component ?? "plugin", @"[^\w.\-]", "-"), 40),
                    ["source"] = source == "ui" ? "ui" : "plugin",
                    ["message"] = Clip(Redact(message ?? string.Empty), 2000),
                    ["correlationId"] = id,
                };
                if (ex != null || exceptionType != null)
                {
                    entry["exception"] = new Dictionary<string, object>
                    {
                        ["type"] = Clip(ex?.GetType().FullName ?? exceptionType, 200),
                        ["message"] = Clip(Redact(ex?.Message ?? exceptionMessage ?? string.Empty), 2000),
                        ["stack"] = Clip(Redact(ex != null ? FullStack(ex) : stack ?? string.Empty), 8000),
                    };
                }
                Dictionary<string, object> values = ContextValues(context);
                if (values.Count > 0)
                {
                    entry["context"] = values;
                }
                lock (StateGate)
                {
                    _latest = entry;
                }
                Pending.Enqueue(new JavaScriptSerializer().Serialize(entry));
                EnsureWriter();
                Signal.Set();
            }
            catch (Exception)
            {
                // Logging must never break the plug-in.
            }
            return id;
        }

        /// <summary>Writes everything queued.</summary>
        public static void Flush()
        {
            try
            {
                // On the calling thread: DrainToFile waits for a write of the writer thread that is under way.
                DrainToFile();
            }
            catch (Exception)
            {
                // Logging must never break the plug-in.
            }
        }

        private static void EnsureWriter()
        {
            if (_writer != null)
            {
                return;
            }
            lock (WriteGate)
            {
                if (_writer != null)
                {
                    return;
                }
                _writer = new Thread(() =>
                {
                    while (true)
                    {
                        Signal.WaitOne(1000);
                        DrainToFile();
                    }
                })
                {
                    IsBackground = true,
                    Name = "Fidelis log writer",
                };
                _writer.Start();
                AppDomain.CurrentDomain.ProcessExit += (s, e) => Flush();
            }
        }

        private static void DrainToFile()
        {
            lock (WriteGate)
            {
                if (Pending.IsEmpty)
                {
                    return;
                }
                // Entries kept in memory while no folder could be written go first, so nothing logged before is lost.
                var lines = new List<string>();
                lock (StateGate)
                {
                    lines.AddRange(Unwritten);
                    Unwritten.Clear();
                }
                while (Pending.TryDequeue(out string line))
                {
                    lines.Add(line);
                }
                // Written in chunks of at most 256 KB, so no file grows past the size limit.
                int next = 0;
                while (next < lines.Count)
                {
                    var chunk = new StringBuilder();
                    int end = next;
                    while (end < lines.Count && (chunk.Length == 0 || chunk.Length + lines[end].Length < 256 * 1024))
                    {
                        chunk.Append(lines[end]).Append('\n');
                        end++;
                    }
                    if (!WriteChunk(chunk.ToString()))
                    {
                        // No folder can be written: keep the latest entries in memory, readable from the diagnostics screen.
                        lock (StateGate)
                        {
                            foreach (string line in lines.Skip(next).Skip(Math.Max(0, lines.Count - next - MaxUnwritten)))
                            {
                                Unwritten.AddLast(line);
                            }
                        }
                        return;
                    }
                    next = end;
                }
            }
        }

        /// <summary>Appends to the normal folder, else to the fallback; false when neither can be written.</summary>
        private static bool WriteChunk(string text)
        {
            string failure = null;
            // The normal folder is tried every time, so the log goes back there as soon as it can be written.
            foreach (string folder in new[] { _primaryFolder, FallbackFolder }.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                try
                {
                    Directory.CreateDirectory(folder);
                    CleanUp(folder);
                    File.AppendAllText(CurrentFile(folder, Utf8.GetByteCount(text)), text, Utf8);
                    _activeFolder = folder;
                    _lastError = failure == null ? null : failure + " The log is written to " + Redact(folder) + " instead.";
                    return true;
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException || ex is System.Security.SecurityException || ex is NotSupportedException || ex is ArgumentException)
                {
                    failure = failure ?? "The log folder " + Redact(folder) + " cannot be written (" + Redact(ex.Message) + ").";
                }
            }
            _activeFolder = null;
            _lastError = failure + " No log folder can be written: the latest " + MaxUnwritten + " entries are kept in memory until Trados closes.";
            return false;
        }

        private static string CurrentFile(string folder, int nextBytes)
        {
            string day = DateTime.Now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
            long max = Math.Max(1, Settings.MaxFileMegabytes) * 1024L * 1024L;
            if (_currentFile != null && _currentDay == day && string.Equals(Path.GetDirectoryName(_currentFile), folder.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase)
                && File.Exists(_currentFile) && new FileInfo(_currentFile).Length + nextBytes <= max)
            {
                return _currentFile;
            }
            for (int part = 1; ; part++)
            {
                string file = Path.Combine(folder, "fidelis-" + day + (part == 1 ? string.Empty : "-" + part) + ".jsonl");
                if (!File.Exists(file) || new FileInfo(file).Length + nextBytes <= max || new FileInfo(file).Length == 0)
                {
                    _currentFile = file;
                    _currentDay = day;
                    return file;
                }
            }
        }

        private static readonly Regex DatedName = new Regex(@"^(?:fidelis|martell)-(\d{8})(?:-(\d+))?\.(jsonl|log)$", RegexOptions.IgnoreCase);

        /// <summary>Deletes log files older than the retention period (once a day).</summary>
        private static void CleanUp(string folder)
        {
            string today = DateTime.Now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
            if (_cleanedDay == today)
            {
                return;
            }
            _cleanedDay = today;
            DateTime oldest = DateTime.Today.AddDays(-Math.Max(1, Settings.RetentionDays));
            foreach (string file in LogFiles(folder))
            {
                if (FileDay(file) is DateTime day && day < oldest)
                {
                    try
                    {
                        File.Delete(file);
                    }
                    catch (Exception)
                    {
                        // A file that cannot be deleted now is deleted on a later day.
                    }
                }
            }
        }

        // ------------------------------------------------------------------ reading

        private static IEnumerable<string> LogFiles(string folder) =>
            Directory.Exists(folder) ? Directory.GetFiles(folder, "*-*").Where(f => DatedName.IsMatch(Path.GetFileName(f))) : Enumerable.Empty<string>();

        private static DateTime? FileDay(string file)
        {
            Match match = DatedName.Match(Path.GetFileName(file));
            return match.Success && DateTime.TryParseExact(match.Groups[1].Value, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateTime day) ? day : (DateTime?)null;
        }

        /// <summary>Order of a file within its day: the .log of earlier versions first, then the parts 1, 2, 3…</summary>
        private static int FilePart(string file)
        {
            Match match = DatedName.Match(Path.GetFileName(file));
            if (!match.Success || string.Equals(match.Groups[3].Value, "log", StringComparison.OrdinalIgnoreCase))
            {
                return 0;
            }
            return match.Groups[2].Success && int.TryParse(match.Groups[2].Value, NumberStyles.None, CultureInfo.InvariantCulture, out int part) ? part : 1;
        }

        private static readonly Regex LegacyLine = new Regex(@"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) (INFO|ERROR|WARNING|DEBUG|FATAL) (.*)$");

        /// <summary>
        /// Entries from the given days (inclusive; null = no limit), newest last, at most max (the newest ones).
        /// Reads the .jsonl files and the plain-text .log files of earlier versions.
        /// </summary>
        public static List<Dictionary<string, object>> Read(DateTime? fromDay, DateTime? toDay, int max, out bool truncated)
        {
            Flush();
            var entries = new List<Dictionary<string, object>>();
            var serializer = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
            var folders = new[] { _primaryFolder, FallbackFolder, _activeFolder }.Where(f => f != null).Distinct(StringComparer.OrdinalIgnoreCase);
            // Newest file first: by day, then by part, so a limited read keeps the newest entries.
            List<string> files = folders.SelectMany(LogFiles)
                .Where(f => FileDay(f) is DateTime day && (!fromDay.HasValue || day >= fromDay.Value.Date) && (!toDay.HasValue || day <= toDay.Value.Date))
                .OrderByDescending(f => FileDay(f))
                .ThenByDescending(FilePart)
                .ToList();
            truncated = false;
            for (int i = 0; i < files.Count; i++)
            {
                entries.AddRange(ReadFile(files[i], serializer));
                if (entries.Count >= max)
                {
                    // Older files are left unread.
                    truncated = i < files.Count - 1;
                    break;
                }
            }
            lock (StateGate)
            {
                entries.AddRange(Unwritten.Select(l => serializer.Deserialize<Dictionary<string, object>>(l)));
            }
            List<Dictionary<string, object>> sorted = entries.OrderBy(e => e.TryGetValue("time", out object t) ? t as string : string.Empty, StringComparer.Ordinal).ToList();
            if (sorted.Count > max)
            {
                truncated = true;
                sorted = sorted.Skip(sorted.Count - max).ToList();
            }
            return sorted;
        }

        private static List<Dictionary<string, object>> ReadFile(string file, JavaScriptSerializer serializer)
        {
            var entries = new List<Dictionary<string, object>>();
            string[] lines;
            try
            {
                using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var reader = new StreamReader(stream, Encoding.UTF8))
                {
                    lines = reader.ReadToEnd().Split('\n');
                }
            }
            catch (Exception)
            {
                return entries;
            }
            bool json = file.EndsWith(".jsonl", StringComparison.OrdinalIgnoreCase);
            foreach (string raw in lines)
            {
                string line = raw.TrimEnd('\r');
                if (line.Length == 0)
                {
                    continue;
                }
                if (json)
                {
                    try
                    {
                        entries.Add(serializer.Deserialize<Dictionary<string, object>>(line));
                    }
                    catch (Exception)
                    {
                        // A line cut off by a crash is skipped.
                    }
                    continue;
                }
                Match match = LegacyLine.Match(line);
                if (match.Success)
                {
                    DateTime local = DateTime.ParseExact(match.Groups[1].Value, "yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture);
                    entries.Add(new Dictionary<string, object>
                    {
                        ["time"] = new DateTimeOffset(local, TimeZoneInfo.Local.GetUtcOffset(local)).ToString("yyyy-MM-ddTHH:mm:ss.fffzzz", CultureInfo.InvariantCulture),
                        ["level"] = match.Groups[2].Value,
                        ["component"] = "plugin",
                        ["source"] = "plugin",
                        ["message"] = Redact(match.Groups[3].Value),
                        ["correlationId"] = string.Empty,
                    });
                }
                else if (entries.Count > 0)
                {
                    // Continuation of the previous entry (stack trace lines of the older format).
                    Dictionary<string, object> last = entries[entries.Count - 1];
                    last["message"] = last["message"] + "\n" + Redact(line);
                }
            }
            return entries;
        }

        // ------------------------------------------------------------------ status and settings

        public static Dictionary<string, object> Status()
        {
            Flush();
            string folder = _activeFolder ?? _primaryFolder;
            List<string> files = new[] { _primaryFolder, FallbackFolder }.Distinct(StringComparer.OrdinalIgnoreCase).SelectMany(LogFiles).ToList();
            long bytes = files.Sum(f =>
            {
                try
                {
                    return new FileInfo(f).Length;
                }
                catch (Exception)
                {
                    return 0L;
                }
            });
            Dictionary<string, object> latest;
            int unwritten;
            lock (StateGate)
            {
                latest = _latest;
                unwritten = Unwritten.Count;
            }
            LogSettings settings = Settings;
            return new Dictionary<string, object>
            {
                ["folder"] = Redact(folder),
                ["usingFallback"] = _activeFolder != null && !string.Equals(_activeFolder, _primaryFolder, StringComparison.OrdinalIgnoreCase),
                // False only while no folder can be written (entries are then kept in memory).
                ["writable"] = unwritten == 0,
                ["lastError"] = _lastError,
                ["files"] = files.Count,
                ["totalBytes"] = bytes,
                ["oldestDay"] = files.Select(FileDay).Where(d => d.HasValue).Select(d => d.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).OrderBy(d => d, StringComparer.Ordinal).FirstOrDefault(),
                ["latest"] = latest,
                ["unwritten"] = unwritten,
                ["retentionDays"] = settings.RetentionDays,
                ["maxFileMegabytes"] = settings.MaxFileMegabytes,
                ["minimumLevel"] = settings.MinimumLevel,
            };
        }

        /// <summary>Deletes all log files (the user asked for it); returns how many were deleted.</summary>
        public static int Clear()
        {
            Flush();
            int deleted = 0;
            lock (WriteGate)
            {
                foreach (string file in new[] { _primaryFolder, FallbackFolder }.Distinct(StringComparer.OrdinalIgnoreCase).SelectMany(LogFiles).ToList())
                {
                    try
                    {
                        File.Delete(file);
                        deleted++;
                    }
                    catch (Exception)
                    {
                        // Reported by the count.
                    }
                }
                _currentFile = null;
                lock (StateGate)
                {
                    Unwritten.Clear();
                }
            }
            return deleted;
        }

        public static LogSettings SaveSettings(int? retentionDays, int? maxFileMegabytes, string minimumLevel)
        {
            LogSettings settings = Settings;
            var next = new LogSettings
            {
                RetentionDays = Math.Max(1, Math.Min(365, retentionDays ?? settings.RetentionDays)),
                MaxFileMegabytes = Math.Max(1, Math.Min(100, maxFileMegabytes ?? settings.MaxFileMegabytes)),
                MinimumLevel = new[] { "Debug", "Info", "Warning" }.FirstOrDefault(l => string.Equals(l, minimumLevel, StringComparison.OrdinalIgnoreCase)) ?? settings.MinimumLevel,
            };
            Directory.CreateDirectory(_primaryFolder);
            File.WriteAllText(Path.Combine(_primaryFolder, "logging.json"), new JavaScriptSerializer().Serialize(next), Utf8);
            lock (StateGate)
            {
                _settings = next;
            }
            _cleanedDay = null;
            return next;
        }

        private static LogSettings LoadSettings()
        {
            try
            {
                string file = Path.Combine(_primaryFolder, "logging.json");
                return File.Exists(file) ? new JavaScriptSerializer().Deserialize<LogSettings>(File.ReadAllText(file)) ?? new LogSettings() : new LogSettings();
            }
            catch (Exception)
            {
                return new LogSettings();
            }
        }

        private static LogLevel MinimumLevel() =>
            Enum.TryParse(Settings.MinimumLevel, true, out LogLevel level) ? level : LogLevel.Info;

        // ------------------------------------------------------------------ unexpected failures

        /// <summary>Records unhandled exceptions that come from Fidelis code (observes only; Trados' own handling is unchanged).</summary>
        public static void InstallCrashHandlers()
        {
            if (Interlocked.Exchange(ref _crashHandlers, 1) == 1)
            {
                return;
            }
            AppDomain.CurrentDomain.UnhandledException += (s, e) =>
            {
                if (e.ExceptionObject is Exception ex && FullStack(ex).Contains("Martell."))
                {
                    Fatal("unhandled", "Unhandled exception" + (e.IsTerminating ? " (Trados is closing)" : string.Empty), ex);
                    Flush();
                }
            };
            TaskScheduler.UnobservedTaskException += (s, e) =>
            {
                if (e.Exception != null && FullStack(e.Exception).Contains("Martell."))
                {
                    Error("unhandled", "Unobserved task exception", e.Exception);
                }
            };
        }

        // ------------------------------------------------------------------ helpers

        internal static string LevelName(LogLevel level) => level == LogLevel.Warning ? "WARNING" : level.ToString().ToUpperInvariant();

        internal static LogLevel ParseLevel(string name) =>
            Enum.TryParse(name == "WARN" ? "Warning" : name, true, out LogLevel level) ? level : LogLevel.Info;

        /// <summary>The time a page entry was logged (sent in batches), if it is a valid time of the last day.</summary>
        private static string PageTime(string time) =>
            time != null && DateTimeOffset.TryParseExact(time, "yyyy-MM-ddTHH:mm:ss.fffzzz", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateTimeOffset parsed)
                && Math.Abs((DateTimeOffset.Now - parsed).TotalHours) < 24
                ? parsed.ToLocalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffzzz", CultureInfo.InvariantCulture)
                : null;

        private static string NewId() => Guid.NewGuid().ToString("N").Substring(0, 8).ToUpperInvariant();

        private static string Clip(string text, int max) => text == null ? null : text.Length <= max ? text : text.Substring(0, max) + "…";

        private static string FullStack(Exception ex)
        {
            var builder = new StringBuilder();
            for (Exception current = ex; current != null; current = current.InnerException)
            {
                if (current != ex)
                {
                    builder.Append("\n--- inner ").Append(current.GetType().FullName).Append(": ").Append(current.Message).Append('\n');
                }
                builder.Append(current.StackTrace);
            }
            return builder.ToString();
        }

        private static Dictionary<string, object> ContextValues(object context)
        {
            var values = new Dictionary<string, object>();
            if (context == null)
            {
                return values;
            }
            IEnumerable<KeyValuePair<string, object>> pairs = context is IDictionary<string, object> map
                ? map
                : context.GetType().GetProperties().Select(p => new KeyValuePair<string, object>(p.Name, p.GetValue(context)));
            foreach (KeyValuePair<string, object> pair in pairs.Take(20))
            {
                if (pair.Value == null)
                {
                    continue;
                }
                values[Clip(pair.Key, 40)] = Clip(Redact(Convert.ToString(pair.Value, CultureInfo.InvariantCulture)), 300);
            }
            return values;
        }

        private static readonly string UserProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);

        private static readonly Regex[] Secrets =
        {
            new Regex(@"\bsk-(?:proj-|ant-)?[A-Za-z0-9_\-]{12,}", RegexOptions.Compiled),
            new Regex(@"\bAIza[0-9A-Za-z_\-]{20,}", RegexOptions.Compiled),
            // xAI keys.
            new Regex(@"\bxai-[A-Za-z0-9_\-]{20,}", RegexOptions.Compiled),
            new Regex(@"(?i)\bbearer\s+[A-Za-z0-9._\-~+/=]{10,}", RegexOptions.Compiled),
            // JSON Web Tokens (ChatGPT sign-in ID and access tokens).
            new Regex(@"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]*", RegexOptions.Compiled),
        };

        private static readonly Regex Assignments = new Regex(@"(?i)\b(authorization|x-api-key|api-key|x-goog-api-key|apikey|api_key|password|passwd|pwd|secret|token|access_token|refresh_token|id_token|id_token_hint|code_verifier|client_secret)(\s*[:=]\s*)(""[^""]*""|'[^']*'|[^\s;,&""']+)", RegexOptions.Compiled);

        /// <summary>Removes secrets (API keys, tokens, passwords, Authorization headers) and the user profile path.</summary>
        internal static string Redact(string text)
        {
            if (string.IsNullOrEmpty(text))
            {
                return text;
            }
            // Tokens first: "Authorization: Bearer <token>" would otherwise lose only the word Bearer.
            string result = text;
            foreach (Regex secret in Secrets)
            {
                result = secret.Replace(result, "[redacted]");
            }
            result = Assignments.Replace(result, m => m.Groups[1].Value + m.Groups[2].Value + "[redacted]");
            if (!string.IsNullOrEmpty(UserProfile))
            {
                result = Regex.Replace(result, Regex.Escape(UserProfile), "%USERPROFILE%", RegexOptions.IgnoreCase);
            }
            return Regex.Replace(result, @"(?i)\b([A-Z]:[\\/]+Users[\\/]+)[^\\/""'<>|\r\n]+", "$1…");
        }
    }
}
