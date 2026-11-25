using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Sdl.Core.Globalization;
using Sdl.Desktop.IntegrationApi;
using Sdl.FileTypeSupport.Framework.BilingualApi;
using Sdl.FileTypeSupport.Framework.NativeApi;
using Sdl.ProjectAutomation.Core;
using Sdl.ProjectAutomation.FileBased;
using Sdl.TranslationStudioAutomation.IntegrationApi;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Request/response channel between the Fidelis UI and Trados Studio
    /// (client side: src/services/platform.ts and src/services/trados/).
    /// Requests are { id, method, params }; replies are { id, result, error };
    /// notifications from Trados are { event, ... }.
    ///
    /// Projects: every project Trados knows (ProjectsController.GetAllProjects), described
    /// through the Project Automation API. Files of a project are read read-only
    /// (ReadOnlyFileAccess).
    ///
    /// Documents: segments of documents open in the Trados Editor are read through
    /// IStudioDocument. QA runs only read. The write operations are the ones the user starts in
    /// Fidelis: replacing the text or status of target segments (open documents:
    /// IStudioDocument.ProcessSegmentPair / UpdateSegmentPairProperties, undoable in Trados;
    /// closed files: BilingualFiles, verified and backed up before the file is replaced), saving a
    /// document (EditorController.Save), running Update Main Translation Memories / Generate Target
    /// Translations (RunAutomaticTasks) and saving reports to the folder the user chose. Project
    /// settings and resources are never changed.
    /// </summary>
    internal sealed class HostBridge : IDisposable
    {
        private const string NotOpen = "The file is not open in the Trados Editor. Open it in the Editor, then try again.";

        private readonly CoreWebView2 _core;
        private readonly Control _owner;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private readonly ProjectsController _projects;
        private readonly EditorController _editor;
        private readonly DocumentWatcher _watcher;
        // Content changes arrive per keystroke; they are sent to the UI at most every 300 ms.
        private readonly Timer _changeTimer = new Timer { Interval = 300 };
        private readonly HashSet<IStudioDocument> _changedDocuments = new HashSet<IStudioDocument>();
        private readonly Dictionary<string, FileBasedProject> _projectsById = new Dictionary<string, FileBasedProject>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, ReadOnlyFileAccess> _access = new Dictionary<string, ReadOnlyFileAccess>(StringComparer.OrdinalIgnoreCase);
        private string _saveError;
        private readonly TradosTerminology _terminology = new TradosTerminology();
        private readonly TermbaseManagement _termbases;
        private readonly TradosTranslationMemory _translationMemory = new TradosTranslationMemory();
        private readonly TranslationMemoryManagement _tmManagement;
        private volatile bool _batchRunning;
        private volatile bool _disposed;
        private const long SlowListMs = 200;

        // Folders of all listed projects (see ReadOnlyFileAccess), refreshed with the project list.
        private string[] _projectFolders = new string[0];

        public HostBridge(CoreWebView2 core, Control owner)
        {
            _core = core;
            _owner = owner;
            _termbases = new TermbaseManagement(_terminology);
            _tmManagement = new TranslationMemoryManagement(_translationMemory);
            _core.WebMessageReceived += OnWebMessageReceived;
            _changeTimer.Tick += OnChangeTimer;
            try
            {
                _projects = SdlTradosStudio.Application.GetController<ProjectsController>();
                _projects.CurrentProjectChanged += OnCurrentProjectChanged;
                _projects.ProjectsChanged += OnProjectsChanged;
                _editor = SdlTradosStudio.Application.GetController<EditorController>();
                _editor.Opened += OnDocumentsChanged;
                _editor.Closed += OnDocumentsChanged;
                _editor.ActiveDocumentChanged += OnDocumentsChanged;
                _editor.Saved += OnSaved;
                _editor.SaveFailed += OnSaveFailed;
                _watcher = new DocumentWatcher(_editor, OnDocumentContentChanged);
            }
            catch (Exception ex)
            {
                MartellLog.Error("sdk", "Trados controllers are not available", ex);
            }
            MartellLog.Info("startup", "Bridge started · plugin " + typeof(HostBridge).Assembly.GetName().Version + " · Trados " + StudioVersion() + " · watching " + (_watcher?.Count ?? 0) + " open documents");
        }

        public void Dispose()
        {
            MartellLog.Info("shutdown", "Bridge closed");
            _disposed = true;
            // A deletion stops between batches, an export before its file is written; their temporary files are removed.
            _tmManagement.CancelAll();
            _core.WebMessageReceived -= OnWebMessageReceived;
            _changeTimer.Stop();
            _changeTimer.Dispose();
            _watcher?.Dispose();
            if (_projects != null)
            {
                _projects.CurrentProjectChanged -= OnCurrentProjectChanged;
                _projects.ProjectsChanged -= OnProjectsChanged;
            }
            if (_editor != null)
            {
                _editor.Opened -= OnDocumentsChanged;
                _editor.Closed -= OnDocumentsChanged;
                _editor.ActiveDocumentChanged -= OnDocumentsChanged;
                _editor.Saved -= OnSaved;
                _editor.SaveFailed -= OnSaveFailed;
            }
        }

        // ------------------------------------------------------------- events

        private void OnCurrentProjectChanged(object sender, EventArgs e)
        {
            FileBasedProject current = _projects?.CurrentProject;
            MartellLog.Info("projects", "Trados: active project changed to " + (current?.GetProjectInfo()?.Name ?? "(none)"));
            Post(new Dictionary<string, object> { ["event"] = "activeProjectChanged", ["projectId"] = ProjectId(current) });
        }

        private void OnProjectsChanged(object sender, EventArgs e)
        {
            Post(new Dictionary<string, object> { ["event"] = "projectsChanged" });
        }

        private void OnDocumentsChanged(object sender, DocumentEventArgs e)
        {
            Post(new Dictionary<string, object> { ["event"] = "documentsChanged" });
        }

        private void OnSaved(object sender, DocumentEventArgs e)
        {
            Post(DocumentEvent("documentSaved", e.Document));
        }

        private void OnSaveFailed(object sender, DocumentErrorEventArgs e)
        {
            _saveError = e.Exception?.Message ?? "Trados could not save the document.";
            MartellLog.Error("editor", "Trados could not save a document", e.Exception);
            Dictionary<string, object> message = DocumentEvent("saveFailed", e.Document);
            message["message"] = _saveError;
            Post(message);
        }

        private void OnDocumentContentChanged(IStudioDocument document)
        {
            if (document == null)
            {
                return;
            }
            if (_owner.InvokeRequired)
            {
                _owner.BeginInvoke((Action)(() => OnDocumentContentChanged(document)));
                return;
            }
            _changedDocuments.Add(document);
            if (!_changeTimer.Enabled)
            {
                _changeTimer.Start();
            }
        }

        private void OnChangeTimer(object sender, EventArgs e)
        {
            _changeTimer.Stop();
            foreach (IStudioDocument document in _changedDocuments.ToList())
            {
                Post(DocumentEvent("documentChanged", document));
            }
            _changedDocuments.Clear();
        }

        private Dictionary<string, object> DocumentEvent(string name, IStudioDocument document)
        {
            var message = new Dictionary<string, object> { ["event"] = name };
            try
            {
                message["projectId"] = ProjectId(document?.Project);
                message["fileIds"] = (document?.Files ?? Enumerable.Empty<ProjectFile>()).Select(f => f.Id.ToString()).ToArray();
                message["isDirty"] = document?.IsDirty ?? false;
            }
            catch (Exception ex)
            {
                MartellLog.Error("editor", "Could not describe the document for " + name, ex);
            }
            return message;
        }

        private void Post(Dictionary<string, object> message)
        {
            try
            {
                if (!_disposed && _owner.IsHandleCreated && !_owner.IsDisposed)
                {
                    _owner.BeginInvoke((Action)(() => Send(message)));
                }
            }
            catch (Exception ex)
            {
                MartellLog.Error("bridge", "Could not notify the UI", ex);
            }
        }

        // ----------------------------------------------------------- requests

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!(e.Source ?? string.Empty).StartsWith(MartellHostControl.AppOrigin + "/", StringComparison.OrdinalIgnoreCase))
            {
                MartellLog.Warning("bridge", "Bridge request refused from " + e.Source);
                return;
            }
            Dictionary<string, object> message;
            try
            {
                message = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
            }
            catch (Exception)
            {
                return; // Not a bridge request.
            }
            if (message == null || !message.TryGetValue("id", out object rawId) || !(rawId is string id))
            {
                return;
            }
            message.TryGetValue("method", out object rawMethod);
            message.TryGetValue("params", out object rawParameters);
            message.TryGetValue("correlationId", out object rawCorrelation);
            string method = rawMethod as string;
            var parameters = rawParameters as Dictionary<string, object> ?? new Dictionary<string, object>();
            _correlationId = rawCorrelation as string;

            try
            {
                switch (method)
                {
                    // File work runs on a worker thread; the reply is posted on the UI thread.
                    case "logRead":
                        DateTime? from = ParseDay(GetString(parameters, "from")), to = ParseDay(GetString(parameters, "to"));
                        int max = parameters.TryGetValue("max", out object rawMax) && rawMax is int requested ? Math.Max(1, Math.Min(50000, requested)) : 5000;
                        RunInBackground(id, method, null, _ =>
                        {
                            List<Dictionary<string, object>> entries = MartellLog.Read(from, to, max, out bool truncated);
                            return new Dictionary<string, object> { ["entries"] = entries, ["truncated"] = truncated };
                        });
                        return;
                    case "readFile":
                        RunInBackground(id, method, AccessFor(GetString(parameters, "projectId")), access => Convert.ToBase64String(access.Read(GetString(parameters, "path"))));
                        return;
                    case "fingerprint":
                        RunInBackground(id, method, AccessFor(GetString(parameters, "projectId")), access => GetStrings(parameters, "paths").Select(access.Fingerprint).ToList());
                        return;
                    case "listFolder":
                        string root = GetString(parameters, "root");
                        RunInBackground(id, method, AccessFor(GetString(parameters, "projectId")), access => root == "settings" ? access.ListExtraFiles() : access.ListProjectFolder());
                        return;
                    case "getFileSegments":
                        string readPath = BilingualFilePath(GetString(parameters, "projectId"), GetString(parameters, "fileId"));
                        RunInBackground(id, method, null, _ => new Dictionary<string, object> { ["segments"] = BilingualFiles.ReadSegments(readPath) });
                        return;
                    case "editFile":
                        EditFile(id, parameters);
                        return;
                    case "checkTargets":
                        // Paths from the project on this thread; the files are read in the background (a slow drive).
                        List<TargetCheck> checks = TargetChecks(GetString(parameters, "projectId"), parameters);
                        RunInBackground(id, method, null, _ => CheckTargetFiles(checks, null, TimeSpan.Zero));
                        return;
                    case "searchTerms":
                        SearchTerms(id, parameters);
                        return;
                    case "indexTermbase":
                    case "getTermbaseEntries":
                    case "getTermbaseEntry":
                    case "editTermbaseEntry":
                    case "deleteTermbaseEntry":
                    case "dumpTermbase":
                    case "copyTermbaseFile":
                    case "applyTermbaseSync":
                        TermbaseCommand(id, method, parameters);
                        return;
                    case "searchTm":
                        SearchTm(id, parameters);
                        return;
                    case "listTms":
                        // TMs are opened here, on the UI thread: Trados may ask for a server login.
                        Reply(id, _tmManagement.List(FindProject(GetString(parameters, "projectId"))), null);
                        return;
                    case "searchTmEntries":
                    case "getTmEntry":
                    case "saveTmEntry":
                    case "exportTm":
                    case "browseTm":
                    case "deleteTmEntries":
                    case "findTmDuplicates":
                    case "backupTmEntries":
                        TmCommand(id, method, parameters);
                        return;
                    case "checkTmExport":
                        Reply(id, TranslationMemoryManagement.ExportTarget(ExpandFolder(GetString(parameters, "folder")), GetString(parameters, "fileName")), null);
                        return;
                    case "cancelTmExport":
                        // Any running TM operation: an export, a deletion, a duplicate search.
                        Reply(id, new Dictionary<string, object> { ["cancelled"] = _tmManagement.Cancel(GetString(parameters, "exportId")) }, null);
                        return;
                    case "printToPdf":
                        PrintToPdf(id);
                        return;
                    case "saveReport":
                        // Off the UI thread: the report folder may be on a slow or synced drive.
                        string reportFolder = GetString(parameters, "folder"), reportName = GetString(parameters, "fileName"), reportData = GetString(parameters, "base64");
                        RunInBackground(id, method, null, _ => SaveReport(reportFolder, reportName, reportData));
                        return;
                    case "aiRequest":
                        // Provider calls take seconds to minutes: off the UI thread.
                        string aiProvider = GetString(parameters, "provider"), aiUrl = GetString(parameters, "url"), aiMethod = GetString(parameters, "method"), aiBody = GetString(parameters, "body"), aiAuth = GetString(parameters, "auth"), aiRequestId = GetString(parameters, "requestId");
                        int aiTimeoutMs = parameters.TryGetValue("timeoutMs", out object aiTimeout) && aiTimeout != null ? Convert.ToInt32(aiTimeout, System.Globalization.CultureInfo.InvariantCulture) : 0;
                        Dictionary<string, object> aiHeaders = parameters.TryGetValue("headers", out object h) ? h as Dictionary<string, object> : null;
                        RunInBackground(id, method, null, _ => AiGateway.Send(aiProvider, aiUrl, aiMethod, aiBody, aiHeaders, aiAuth, aiTimeoutMs, aiRequestId));
                        return;
                    case "aiConnectAccount":
                        // Waits for the sign-in in the browser (up to 5 minutes): off the UI thread.
                        CheckAccountProvider(parameters);
                        RunInBackground(id, method, null, _ => ChatGptAccount.Connect());
                        return;
                    case "aiDisconnectAccount":
                        CheckAccountProvider(parameters);
                        RunInBackground(id, method, null, _ => ChatGptAccount.Disconnect());
                        return;
                    case "pickFolder":
                        // A modal dialog must not run inside a WebView2 event handler.
                        string initialFolder = GetString(parameters, "initialFolder");
                        _owner.BeginInvoke((Action)(() => Reply(id, PickFolder(initialFolder), null)));
                        return;
                    case "readTermbaseFile":
                        // An uploaded .sdltb: exported through Trados' provider from a temporary copy.
                        string termbaseData = GetString(parameters, "base64");
                        RunInBackground(id, method, null, _ => new Dictionary<string, object> { ["mtf"] = TermbaseManagement.DumpFile(Convert.FromBase64String(termbaseData ?? string.Empty)) });
                        return;
                    case "convertWorkbook":
                        // An uploaded .xls: converted to .xlsx by Excel, out of the UI thread.
                        string workbookData = GetString(parameters, "base64");
                        RunInBackground(id, method, null, _ => new Dictionary<string, object> { ["base64"] = Convert.ToBase64String(TermbaseManagement.ConvertWorkbook(Convert.FromBase64String(workbookData ?? string.Empty))) });
                        return;
                    case "convertExternalWorkbook":
                        // An external Bilingual Excel workbook: converted by Trados with the project's file type settings, off the UI thread.
                        FileBasedProject profileProject = FindProject(GetString(parameters, "projectId"));
                        Sdl.Core.Settings.ISettingsBundle profileSettings = profileProject.GetSettings();
                        ProjectInfo profileInfo = profileProject.GetProjectInfo();
                        string externalTarget = GetString(parameters, "targetLanguage"), externalData = GetString(parameters, "base64");
                        if (!profileInfo.TargetLanguages.Any(l => string.Equals(l.CultureInfo.Name, externalTarget, StringComparison.OrdinalIgnoreCase)))
                        {
                            throw new InvalidOperationException("The workbook's target language " + externalTarget + " is not a target language of project " + profileInfo.Name + ".");
                        }
                        string externalSource = profileInfo.SourceLanguage.CultureInfo.Name;
                        RunInBackground(id, method, null, _ => ExternalFiles.ConvertWorkbook(Convert.FromBase64String(externalData ?? string.Empty), profileSettings, externalSource, externalTarget));
                        return;
                    case "addInTrados":
                    case "editInTrados":
                        // Trados' termbase editor is a modal window too.
                        _owner.BeginInvoke((Action)(() => TermbaseInTrados(id, method, parameters)));
                        return;
                    default:
                        Reply(id, Handle(method, parameters), null);
                        return;
                }
            }
            catch (Exception ex)
            {
                Reply(id, null, ex.Message, MartellLog.Error(ComponentOf(method), method + " failed", ex, new { method }, _correlationId));
            }
        }

        /// <summary>Account sign-in exists for OpenAI only (Sign in with ChatGPT); the page offers it for no other provider.</summary>
        private static void CheckAccountProvider(Dictionary<string, object> parameters)
        {
            if (GetString(parameters, "provider") != "openai")
            {
                throw new ArgumentException("Account sign-in is only available for OpenAI (Sign in with ChatGPT).");
            }
        }

        // Correlation id of the request being handled on the UI thread (set by the page for one user action).
        private string _correlationId;

        /// <summary>Log component of a bridge request.</summary>
        private static string ComponentOf(string method)
        {
            switch (method)
            {
                case "listProjects":
                case "getProject":
                case "getRoots":
                    return "projects";
                case "readFile":
                case "fingerprint":
                case "listFolder":
                case "revealInFolder":
                    return "files";
                case "getFileSegments":
                case "editFile":
                    return "bilingual";
                case "getDocumentSegments":
                case "updateSegment":
                case "reviewChanges":
                case "saveDocument":
                case "openInEditor":
                    return "editor";
                case "searchTerms":
                case "listTermbases":
                case "indexTermbase":
                case "getTermbaseEntries":
                case "getTermbaseEntry":
                case "editTermbaseEntry":
                case "deleteTermbaseEntry":
                case "dumpTermbase":
                case "copyTermbaseFile":
                case "applyTermbaseSync":
                case "readTermbaseFile":
                case "convertWorkbook":
                case "addInTrados":
                case "editInTrados":
                case "openInMultiTerm":
                    return "termbase";
                case "searchTm":
                case "listTms":
                case "searchTmEntries":
                case "getTmEntry":
                case "saveTmEntry":
                case "exportTm":
                case "checkTmExport":
                case "cancelTmExport":
                case "browseTm":
                case "deleteTmEntries":
                case "findTmDuplicates":
                case "backupTmEntries":
                    return "tm";
                case "runBatchTasks":
                case "checkTargets":
                    return "batch";
                case "aiRequest":
                case "aiKeyStatus":
                case "aiCancel":
                case "aiCancelConnect":
                case "aiAccountStatus":
                case "aiConnectAccount":
                case "aiDisconnectAccount":
                case "aiStoreKey":
                    return "ai";
                case "saveReport":
                case "printToPdf":
                case "pickFolder":
                    return "reports";
                default:
                    return method != null && method.StartsWith("log", StringComparison.Ordinal) ? "diagnostics" : "bridge";
            }
        }

        private static DateTime? ParseDay(string day) =>
            DateTime.TryParseExact(day ?? string.Empty, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out DateTime parsed) ? parsed : (DateTime?)null;

        private object Handle(string method, Dictionary<string, object> parameters)
        {
            switch (method)
            {
                case "getHostInfo":
                    return GetHostInfo();
                case "listProjects":
                    return ListProjects();
                case "getProject":
                    return GetProject(GetString(parameters, "projectId"));
                case "getRoots":
                    return GetRoots(GetString(parameters, "projectId"));
                case "listTermbases":
                    return new Dictionary<string, object> { ["termbases"] = _termbases.List(FindProject(GetString(parameters, "projectId"))) };
                case "openInMultiTerm":
                    TermbaseManagement.OpenInMultiTerm(TermbaseManagement.Find(FindProject(GetString(parameters, "projectId")), GetString(parameters, "termbase")));
                    return null;
                case "revealInFolder":
                    RevealInFolder(GetString(parameters, "path"));
                    return null;
                case "getDocumentSegments":
                    return GetDocumentSegments(GetString(parameters, "projectId"), GetString(parameters, "fileId"));
                case "updateSegment":
                    return UpdateSegment(parameters);
                case "reviewChanges":
                    return ReviewChanges(parameters);
                case "saveDocument":
                    return SaveDocument(GetString(parameters, "projectId"), GetString(parameters, "fileId"));
                case "runBatchTasks":
                    return RunBatchTasks(GetString(parameters, "projectId"), GetStrings(parameters, "tasks"), GetStrings(parameters, "fileIds"));
                case "aiKeyStatus":
                    return AiGateway.Status(GetString(parameters, "provider"));
                case "aiCancel":
                    AiGateway.Cancel(GetString(parameters, "requestId"));
                    return null;
                case "aiCancelConnect":
                    ChatGptAccount.CancelSignIn();
                    return null;
                case "aiAccountStatus":
                    CheckAccountProvider(parameters);
                    return ChatGptAccount.Status();
                case "aiStoreKey":
                    return AiGateway.Store(GetString(parameters, "provider"), GetString(parameters, "key"), GetString(parameters, "endpoint"));
                case "openInEditor":
                    return OpenInEditor(GetString(parameters, "projectId"), GetString(parameters, "fileId"), GetString(parameters, "paragraphUnitId"), GetString(parameters, "segmentId"));
                case "logWrite":
                    return LogWrite(parameters);
                case "logStatus":
                    return MartellLog.Status();
                case "logClear":
                    int deleted = MartellLog.Clear();
                    MartellLog.Info("diagnostics", "Logs cleared by the user (" + deleted + " files deleted)");
                    return new Dictionary<string, object> { ["deleted"] = deleted };
                case "logSettings":
                    LogSettings settings = MartellLog.SaveSettings(
                        parameters.TryGetValue("retentionDays", out object days) && days is int d ? d : (int?)null,
                        parameters.TryGetValue("maxFileMegabytes", out object size) && size is int s ? s : (int?)null,
                        GetString(parameters, "minimumLevel"));
                    MartellLog.Info("settings", "Log settings changed", new { settings.RetentionDays, settings.MaxFileMegabytes, settings.MinimumLevel });
                    return MartellLog.Status();
                case "logOpenFolder":
                    MartellLog.Flush();
                    Directory.CreateDirectory(MartellLog.Folder);
                    Process.Start("explorer.exe", "\"" + MartellLog.Folder + "\"");
                    return null;
                case "diagnosticInfo":
                    return DiagnosticInfo();
                case "logTestError":
                    // Settings > Diagnostics & Logs: proves that a plug-in failure reaches the log with its stack and reference.
                    throw new InvalidOperationException("Controlled test error from Settings > Diagnostics & Logs. Nothing was changed.");
                default:
                    throw new NotSupportedException("Unknown request: " + method);
            }
        }

        private void RunInBackground(string id, string method, ReadOnlyFileAccess access, Func<ReadOnlyFileAccess, object> work)
        {
            string correlationId = _correlationId;
            System.Threading.Tasks.Task.Run(() =>
            {
                object result = null;
                string error = null, reference = null;
                try
                {
                    result = work(access);
                }
                catch (Exception ex)
                {
                    // A cancellation the user asked for (sign-in, QA run) is not an error.
                    reference = ex is OperationCanceledException
                        ? MartellLog.Info(ComponentOf(method), method + " cancelled by the user", new { method }, correlationId)
                        : MartellLog.Error(ComponentOf(method), method + " failed", ex, new { method }, correlationId);
                    error = ex.Message;
                }
                // Serialized here, not on the UI thread: large replies (whole files, the log) would stall Trados.
                string json;
                try
                {
                    json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(ReplyPayload(id, result, error, reference));
                }
                catch (Exception ex)
                {
                    reference = MartellLog.Error(ComponentOf(method), method + ": the reply could not be serialized", ex, new { method }, correlationId);
                    json = new JavaScriptSerializer().Serialize(ReplyPayload(id, null, "The reply was too large or not valid: " + ex.Message, reference));
                }
                try
                {
                    if (!_disposed && _owner.IsHandleCreated && !_owner.IsDisposed)
                    {
                        _owner.BeginInvoke((Action)(() => SendJson(json)));
                    }
                }
                catch (InvalidOperationException)
                {
                    // The view was closed while the request ran: nobody waits for the reply.
                }
            });
        }

        private static string StudioVersion()
        {
            try
            {
                return FileVersionInfo.GetVersionInfo(typeof(AbstractViewController).Assembly.Location).FileVersion;
            }
            catch (Exception)
            {
                return "unknown";
            }
        }

        private Dictionary<string, object> GetHostInfo()
        {
            return new Dictionary<string, object>
            {
                ["host"] = "trados",
                ["hostVersion"] = StudioVersion(),
                ["pluginVersion"] = typeof(HostBridge).Assembly.GetName().Version.ToString(),
                ["apiAvailable"] = _projects != null && _editor != null,
                ["logFolder"] = MartellLog.Folder,
            };
        }

        /// <summary>Entries from the Fidelis page (src/services/diagnostics/logger.ts); redacted and clipped again here.</summary>
        private static Dictionary<string, object> LogWrite(Dictionary<string, object> parameters)
        {
            IEnumerable<Dictionary<string, object>> entries = parameters.TryGetValue("entries", out object raw) && raw is IEnumerable list && !(raw is string)
                ? list.Cast<object>().OfType<Dictionary<string, object>>().Take(500)
                : Enumerable.Empty<Dictionary<string, object>>();
            var references = new List<string>();
            foreach (Dictionary<string, object> entry in entries)
            {
                references.Add(MartellLog.Write(
                    MartellLog.ParseLevel(GetString(entry, "level") ?? "INFO"),
                    GetString(entry, "component") ?? "ui",
                    GetString(entry, "message"),
                    null,
                    entry.TryGetValue("context", out object context) ? context as Dictionary<string, object> : null,
                    GetString(entry, "correlationId"),
                    "ui",
                    GetString(entry, "exceptionType"),
                    GetString(entry, "stack"),
                    GetString(entry, "exceptionMessage"),
                    GetString(entry, "time")));
            }
            return new Dictionary<string, object> { ["references"] = references };
        }

        /// <summary>Versions and the state of each component, for the diagnostic report (no paths, keys or project content).</summary>
        private Dictionary<string, object> DiagnosticInfo()
        {
            string webView2;
            try
            {
                webView2 = CoreWebView2Environment.GetAvailableBrowserVersionString();
            }
            catch (Exception)
            {
                webView2 = "not found";
            }
            int openDocuments = 0;
            try
            {
                openDocuments = _editor?.GetDocuments()?.Count() ?? 0;
            }
            catch (Exception ex)
            {
                MartellLog.Warning("diagnostics", "Could not count the open documents", ex);
            }
            return new Dictionary<string, object>
            {
                ["host"] = "trados",
                ["pluginVersion"] = typeof(HostBridge).Assembly.GetName().Version.ToString(),
                ["pluginBuild"] = FileVersionInfo.GetVersionInfo(typeof(HostBridge).Assembly.Location).FileVersion + " · " + File.GetLastWriteTimeUtc(typeof(HostBridge).Assembly.Location).ToString("yyyy-MM-ddTHH:mm:ssZ", System.Globalization.CultureInfo.InvariantCulture),
                ["hostVersion"] = StudioVersion(),
                ["os"] = Environment.OSVersion.VersionString + (Environment.Is64BitOperatingSystem ? " (64-bit)" : " (32-bit)"),
                ["runtime"] = ".NET Framework " + Environment.Version + (Environment.Is64BitProcess ? " (64-bit process)" : " (32-bit process)"),
                ["webView2"] = webView2,
                ["culture"] = System.Globalization.CultureInfo.CurrentUICulture.Name,
                ["timeZone"] = TimeZoneInfo.Local.Id,
                ["components"] = new Dictionary<string, object>
                {
                    ["projectsApi"] = _projects != null ? "available" : "not available",
                    ["editorApi"] = _editor != null ? "available" : "not available",
                    ["openDocuments"] = openDocuments,
                    ["listedProjects"] = _projectsById.Count,
                    ["batchTasks"] = _batchRunning ? "running" : "idle",
                    // Which providers have a key file; the keys are not decrypted for this.
                    ["aiKeys"] = string.Join(", ", AiGateway.Providers.Where(AiGateway.HasKey)),
                },
                ["log"] = MartellLog.Status(),
            };
        }

        // ----------------------------------------------------------- projects

        private static string ProjectId(FileBasedProject project) => project?.GetProjectInfo()?.Id.ToString();

        /// <summary>
        /// Every project Trados knows. GetAllProjects is used rather than GetProjects, which
        /// returns only the projects that pass the Projects view's current filter.
        /// </summary>
        private Dictionary<string, object> ListProjects()
        {
            if (_projects == null)
            {
                return new Dictionary<string, object> { ["status"] = "unavailable", ["message"] = "The Trados Studio project API is not available to the plugin." };
            }
            var watch = Stopwatch.StartNew();
            FileBasedProject current = _projects.CurrentProject;
            var list = new List<object>();
            var folders = new List<string>();
            _projectsById.Clear();
            foreach (FileBasedProject project in _projects.GetAllProjects() ?? Enumerable.Empty<FileBasedProject>())
            {
                Dictionary<string, object> summary = TradosProjectReader.Summarize(project, current);
                if (summary.TryGetValue("id", out object key) && key is string projectId)
                {
                    _projectsById[projectId] = project;
                }
                if (summary.TryGetValue("folder", out object folder) && folder is string path && path.Length > 0)
                {
                    folders.Add(path);
                }
                list.Add(summary);
            }
            if (!folders.SequenceEqual(_projectFolders, StringComparer.OrdinalIgnoreCase))
            {
                _projectFolders = folders.ToArray();
                _access.Clear();
            }
            // Asked after every change in Trados and usually takes milliseconds: noted when it does not.
            if (watch.ElapsedMilliseconds >= SlowListMs)
            {
                MartellLog.Info("projects", "listProjects: " + list.Count + " projects (" + watch.ElapsedMilliseconds + " ms)");
            }
            return new Dictionary<string, object> { ["status"] = "ok", ["projects"] = list, ["currentProjectId"] = ProjectId(current) };
        }

        private FileBasedProject FindProject(string projectId)
        {
            if (_projects == null)
            {
                throw new InvalidOperationException("The Trados Studio project API is not available to the plugin.");
            }
            if (string.IsNullOrEmpty(projectId))
            {
                throw new ArgumentException("No project was given.");
            }
            if (!_projectsById.TryGetValue(projectId, out FileBasedProject project))
            {
                ListProjects();
                _projectsById.TryGetValue(projectId, out project);
            }
            return project ?? throw new InvalidOperationException("The project is no longer in the Trados Studio project list.");
        }

        private Dictionary<string, object> GetProject(string projectId)
        {
            FileBasedProject project = FindProject(projectId);
            var watch = Stopwatch.StartNew();
            Dictionary<string, object> description = TradosProjectReader.Describe(project, OpenDocuments(project));
            MartellLog.Info("projects", "getProject: “" + description["name"] + "” · " + ((ICollection)description["files"]).Count + " target files · "
                + description["unsavedFiles"] + " with unsaved changes (" + watch.ElapsedMilliseconds + " ms)", new { project = Path.GetFileName(project.FilePath) });
            return description;
        }

        private List<OpenDocumentState> OpenDocuments(FileBasedProject project)
        {
            var states = new List<OpenDocumentState>();
            foreach (IStudioDocument document in _editor?.GetDocuments() ?? Enumerable.Empty<IStudioDocument>())
            {
                if (document?.Project == null || !string.Equals(document.Project.FilePath, project.FilePath, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                states.Add(new OpenDocumentState
                {
                    FileIds = (document.Files ?? Enumerable.Empty<ProjectFile>()).Select(f => f.Id).ToArray(),
                    IsDirty = document.IsDirty,
                });
            }
            return states;
        }

        private List<string> TemplateFiles()
        {
            var files = new List<string>();
            try
            {
                foreach (ProjectTemplateInfo template in _projects?.GetProjectTemplates() ?? Enumerable.Empty<ProjectTemplateInfo>())
                {
                    if (template?.Uri != null && template.Uri.IsFile && File.Exists(template.Uri.LocalPath))
                    {
                        files.Add(template.Uri.LocalPath);
                    }
                }
            }
            catch (Exception ex)
            {
                MartellLog.Error("sdk", "Could not list the Trados project templates", ex);
            }
            return files;
        }

        /// <summary>Read access to one project's folder (and the project templates); rebuilt when the folder changes.</summary>
        private ReadOnlyFileAccess AccessFor(string projectId)
        {
            if (string.IsNullOrEmpty(projectId))
            {
                return new ReadOnlyFileAccess(null, TemplateFiles());
            }
            string folder = FindProject(projectId).GetProjectInfo()?.LocalProjectFolder;
            string key = projectId + "|" + folder;
            if (!_access.TryGetValue(key, out ReadOnlyFileAccess access))
            {
                access = new ReadOnlyFileAccess(folder, TemplateFiles(), _projectFolders);
                _access[key] = access;
            }
            return access;
        }

        private List<Dictionary<string, object>> GetRoots(string projectId)
        {
            ReadOnlyFileAccess access = AccessFor(projectId);
            string projectFolder = access.ProjectFolder;
            List<Dictionary<string, object>> templates = access.ListExtraFiles();
            return new List<Dictionary<string, object>>
            {
                new Dictionary<string, object>
                {
                    ["id"] = "reference",
                    ["label"] = "Trados project",
                    ["path"] = projectFolder ?? string.Empty,
                    ["exists"] = projectFolder != null && Directory.Exists(projectFolder),
                },
                new Dictionary<string, object>
                {
                    ["id"] = "settings",
                    ["label"] = "Trados project templates",
                    ["path"] = templates.Count > 0 ? Path.GetDirectoryName((string)templates[0]["path"]) : string.Empty,
                    ["exists"] = templates.Count > 0,
                },
            };
        }

        private static void RevealInFolder(string path)
        {
            if (string.IsNullOrWhiteSpace(path) || path.IndexOf('"') >= 0)
            {
                return;
            }
            if (File.Exists(path))
            {
                Process.Start("explorer.exe", "/select,\"" + path + "\"");
            }
            else if (Directory.Exists(path))
            {
                Process.Start("explorer.exe", "\"" + path + "\"");
            }
        }

        // ------------------------------------------------- files (no Editor)

        /// <summary>The .sdlxliff of a target file of the project; it must lie inside the project folder.</summary>
        private string BilingualFilePath(string projectId, string fileId)
        {
            Guid id = ParseFileId(fileId);
            ProjectFile file = (FindProject(projectId).GetTargetLanguageFiles() ?? new ProjectFile[0]).FirstOrDefault(f => f.Id == id)
                ?? throw new InvalidOperationException("The file is not a target file of this project.");
            string path = TradosProjectReader.BilingualPath(file);
            if (path == null || !path.EndsWith(".sdlxliff", StringComparison.OrdinalIgnoreCase) || !File.Exists(path) || !AccessFor(projectId).IsAllowed(path))
            {
                throw new InvalidOperationException("The bilingual file of " + file.Name + " was not found in the project folder.");
            }
            return path;
        }

        /// <summary>
        /// Writes target edits straight into a bilingual file that is not open in the Trados Editor
        /// (BilingualFiles: verified before the original is replaced, original backed up first).
        /// </summary>
        private void EditFile(string id, Dictionary<string, object> parameters)
        {
            string projectId = GetString(parameters, "projectId");
            string fileId = GetString(parameters, "fileId");
            if (FindDocument(projectId, fileId) != null)
            {
                throw new InvalidOperationException("The file is open in the Trados Editor. Edit it there (or through Fidelis while it is open), or close it first.");
            }
            string path = BilingualFilePath(projectId, fileId);
            var edits = (parameters.TryGetValue("edits", out object raw) && raw is IEnumerable list ? list.Cast<object>() : Enumerable.Empty<object>())
                .OfType<Dictionary<string, object>>()
                .Select(e => new SegmentEdit
                {
                    ParagraphUnitId = GetString(e, "paragraphUnitId"),
                    SegmentId = GetString(e, "segmentId"),
                    Expected = GetString(e, "expected"),
                    Texts = e.ContainsKey("texts") ? GetStrings(e, "texts") : null,
                    Inserts = GetInserts(e),
                    Removes = GetRemoves(e),
                    Confirmation = GetString(e, "confirmation"),
                    Decisions = e.ContainsKey("decisions") ? GetDecisions(e, "decisions") : null,
                })
                .ToList();
            if (edits.Any(e => e.Decisions != null && (e.Texts != null || e.Decisions.Count == 0)))
            {
                throw new InvalidOperationException("A tracked-change review takes decisions only, at least one.");
            }
            edits.ForEach(e => BilingualFiles.ParseConfirmation(e.Confirmation)); // unknown status: refused before anything is read
            if (edits.Count == 0 || edits.Any(e => e.Texts == null && e.Decisions == null && string.IsNullOrEmpty(e.Confirmation)))
            {
                throw new InvalidOperationException("No edits were given.");
            }
            if (edits.Any(e => e.Texts != null && e.Texts.Any(SegmentContent.HasInvalidCharacters)))
            {
                throw new InvalidOperationException("The translation contains control characters that Trados cannot store.");
            }
            string backupFolder = Path.Combine(MartellLog.AppDataFolder, "backups", Path.GetFileNameWithoutExtension(FindProject(projectId).FilePath));
            string correlation = _correlationId;
            RunInBackground(id, "editFile", null, _ =>
            {
                List<Dictionary<string, object>> segments = BilingualFiles.ApplyEdits(path, edits, Path.GetFullPath(backupFolder), out string backup);
                MartellLog.Info("bilingual", "editFile: " + edits.Count + " segment(s) written · previous version kept in the backups folder", new { file = Path.GetFileName(path), backup = Path.GetFileName(backup) }, correlation);
                _owner.BeginInvoke((Action)(() => Post(new Dictionary<string, object> { ["event"] = "documentSaved", ["projectId"] = projectId, ["fileIds"] = new[] { fileId }, ["isDirty"] = false })));
                return new Dictionary<string, object> { ["segments"] = segments, ["backup"] = backup };
            });
        }

        // ------------------------------------------------------------ reports

        /// <summary>Prints the Fidelis page to PDF; its print styles show only the report being exported.</summary>
        private async void PrintToPdf(string id)
        {
            try
            {
                CoreWebView2PrintSettings settings = _core.Environment.CreatePrintSettings();
                settings.ShouldPrintBackgrounds = true;
                settings.ShouldPrintHeaderAndFooter = false;
                // A4 landscape: the issue table has many columns.
                settings.Orientation = CoreWebView2PrintOrientation.Landscape;
                settings.PageWidth = 8.27;
                settings.PageHeight = 11.69;
                using (Stream pdf = await _core.PrintToPdfStreamAsync(settings))
                using (var memory = new MemoryStream())
                {
                    pdf.CopyTo(memory);
                    Reply(id, Convert.ToBase64String(memory.ToArray()), null);
                }
            }
            catch (Exception ex)
            {
                Reply(id, null, ex.Message, MartellLog.Error("reports", "printToPdf failed", ex));
            }
        }

        // .log, .json and .zip: exports of the diagnostic log (Settings > Diagnostics & Logs).
        // Reports, logs, and terminology exports (.tbx, MultiTerm .xml).
        private static readonly string[] ReportExtensions = { ".csv", ".html", ".xlsx", ".pdf", ".log", ".json", ".zip", ".tbx", ".xml" };

        /// <summary>Writes a generated report into the report folder chosen in Fidelis (never over an existing file).</summary>
        [System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int SHGetKnownFolderPath([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPStruct)] Guid folderId, uint flags, IntPtr token, out string path);

        /// <summary>The Downloads known folder, also when it was moved (e.g. to OneDrive); %USERPROFILE%\Downloads otherwise.</summary>
        private static string DownloadsFolder() =>
            SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out string path) == 0 && !string.IsNullOrEmpty(path)
                ? path
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");

        private static Dictionary<string, object> SaveReport(string folder, string fileName, string base64)
        {
            string name = Path.GetFileName(fileName ?? string.Empty);
            string extension = Path.GetExtension(name).ToLowerInvariant();
            if (name.Length == 0 || name != fileName || !ReportExtensions.Contains(extension))
            {
                throw new ArgumentException("Not a report file name: " + fileName);
            }
            // %DOWNLOADS%: the user's Downloads folder (used by the legal documentation download).
            string target = Environment.ExpandEnvironmentVariables((folder ?? string.Empty).Replace("%DOWNLOADS%", DownloadsFolder())).Trim();
            if (target.Length == 0 || !Path.IsPathRooted(target))
            {
                throw new ArgumentException("Choose a full folder path for the reports, for example C:\\QA Reports.");
            }
            string root = Path.GetPathRoot(target);
            if (!Directory.Exists(root))
            {
                throw new DirectoryNotFoundException("Drive " + root + " does not exist on this computer. Choose another report folder.");
            }
            Directory.CreateDirectory(target);
            byte[] data = Convert.FromBase64String(base64 ?? string.Empty);
            string path = Path.Combine(target, name);
            // CreateNew: a file created by someone else between the check and the write is never overwritten.
            for (int n = 2; ; n++)
            {
                try
                {
                    using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
                    {
                        stream.Write(data, 0, data.Length);
                    }
                    break;
                }
                catch (IOException) when (File.Exists(path) && n < 1000)
                {
                    path = Path.Combine(target, Path.GetFileNameWithoutExtension(name) + " (" + n + ")" + extension);
                }
            }
            MartellLog.Info("reports", "saveReport: " + Path.GetFileName(path) + " saved");
            return new Dictionary<string, object> { ["path"] = path };
        }

        private string PickFolder(string initialFolder)
        {
            using (var dialog = new FolderBrowserDialog { Description = "Folder for Fidelis reports", ShowNewFolderButton = true })
            {
                string initial = Environment.ExpandEnvironmentVariables(initialFolder ?? string.Empty);
                if (Directory.Exists(initial))
                {
                    dialog.SelectedPath = initial;
                }
                return dialog.ShowDialog(_owner.FindForm()) == DialogResult.OK ? dialog.SelectedPath : null;
            }
        }

        // ------------------------------------------------ termbase and tasks

        /// <summary>Termbase search for the QA termbase check (TradosTerminology); termbases are opened on the UI thread, searched on a worker thread.</summary>
        private void SearchTerms(string id, Dictionary<string, object> parameters)
        {
            FileBasedProject project = FindProject(GetString(parameters, "projectId"));
            List<TermbaseContext> contexts = _terminology.Prepare(project, GetString(parameters, "sourceLanguage"), GetString(parameters, "targetLanguage"), out int minimumMatch, out int searchDepth);
            List<string> texts = GetStrings(parameters, "texts");
            RunInBackground(id, "searchTerms", null, _ => new Dictionary<string, object>
            {
                ["termbases"] = contexts.Select(c => c.Name).ToArray(),
                ["hits"] = _terminology.Search(contexts, texts, minimumMatch, searchDepth),
            });
        }

        /// <summary>
        /// Termbase Management (TermbaseManagement): the termbase is opened on the UI thread (Trados may ask for the
        /// GroupShare login), searched, read or changed on a worker thread. Changes are made to local termbases only,
        /// with MultiTerm's object model, and only to an entry still as the user opened it (expected: its revision).
        /// </summary>
        private void TermbaseCommand(string id, string method, Dictionary<string, object> parameters)
        {
            Termbase termbase = TermbaseManagement.Find(FindProject(GetString(parameters, "projectId")), GetString(parameters, "termbase"));
            Sdl.Terminology.TerminologyProvider.Core.ITerminologyProvider provider = _terminology.Open(termbase);
            int entryId = parameters.TryGetValue("entryId", out object entry) && entry != null ? Convert.ToInt32(entry, System.Globalization.CultureInfo.InvariantCulture) : 0;
            string expected = GetString(parameters, "expected");
            switch (method)
            {
                case "indexTermbase":
                    string text = GetString(parameters, "text"), language = GetString(parameters, "language");
                    RunInBackground(id, method, null, _ => TermbaseManagement.Index(provider, text, language));
                    return;
                case "getTermbaseEntries":
                    // Up to 200 entries a request: one reply stays small, and the page reads in batches.
                    List<int> entryIds = (parameters.TryGetValue("ids", out object rawIds) && rawIds is IEnumerable idList && !(rawIds is string) ? idList.Cast<object>() : Enumerable.Empty<object>())
                        .Select(v => Convert.ToInt32(v, System.Globalization.CultureInfo.InvariantCulture)).Distinct().Take(200).ToList();
                    RunInBackground(id, method, null, _ => TermbaseManagement.Entries(provider, entryIds));
                    return;
                case "getTermbaseEntry":
                    RunInBackground(id, method, null, _ => _termbases.Entry(termbase, provider, entryId));
                    return;
                case "editTermbaseEntry":
                    List<TermbaseEntryXml.Change> changes = Changes(parameters.TryGetValue("changes", out object raw) ? raw : null);
                    RunInBackground(id, method, null, _ => _termbases.Edit(termbase, provider, entryId, expected, changes));
                    return;
                case "dumpTermbase":
                    RunInBackground(id, method, null, _ => TermbaseManagement.Dump(termbase, provider));
                    return;
                case "copyTermbaseFile":
                    string copyFolder = Environment.ExpandEnvironmentVariables((GetString(parameters, "folder") ?? string.Empty).Replace("%DOWNLOADS%", DownloadsFolder())).Trim();
                    RunInBackground(id, method, null, _ => TermbaseManagement.CopyFile(termbase, copyFolder));
                    return;
                case "applyTermbaseSync":
                    List<TermbaseManagement.SyncEdit> edits = Items(parameters.TryGetValue("edits", out object rawEdits) ? rawEdits : null)
                        .Select(e => new TermbaseManagement.SyncEdit
                        {
                            EntryId = e.TryGetValue("entryId", out object eid) && eid != null ? Convert.ToInt32(eid, System.Globalization.CultureInfo.InvariantCulture) : 0,
                            Delete = e.TryGetValue("delete", out object del) && del is bool yes && yes,
                            Terms = e.TryGetValue("terms", out object terms) && terms is Dictionary<string, object> byLanguage
                                ? byLanguage.ToDictionary(p => p.Key, p => (p.Value is IEnumerable values && !(p.Value is string) ? values.Cast<object>() : Enumerable.Empty<object>()).Select(v => Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture)).ToList(), StringComparer.OrdinalIgnoreCase)
                                : new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase),
                            Changes = Changes(e.TryGetValue("changes", out object entryChanges) ? entryChanges : null),
                        })
                        .ToList();
                    List<string> firstTerms = (parameters.TryGetValue("additionTerms", out object rawTerms) && rawTerms is IEnumerable termList && !(rawTerms is string) ? termList.Cast<object>() : Enumerable.Empty<object>()).Select(t => Convert.ToString(t, System.Globalization.CultureInfo.InvariantCulture)).ToList();
                    string additions = GetString(parameters, "additions"), additionLanguage = GetString(parameters, "additionLanguage");
                    RunInBackground(id, method, null, _ => _termbases.ApplySync(termbase, provider, edits, additions, firstTerms, additionLanguage));
                    return;
                default:
                    // GroupShare: Trados' own provider (expected: the entry's signature); local: MultiTerm's object model (its revision).
                    bool groupShare = TradosTerminology.LocalPath(termbase) == null;
                    RunInBackground(id, method, null, _ =>
                    {
                        if (groupShare)
                        {
                            return _termbases.DeleteInTrados(termbase, provider, entryId, expected);
                        }
                        _termbases.Delete(termbase, provider, entryId, expected);
                        return new Dictionary<string, object> { ["deleted"] = true };
                    });
                    return;
            }
        }

        private static IEnumerable<Dictionary<string, object>> Items(object raw) =>
            (raw is IEnumerable list && !(raw is string) ? list.Cast<object>() : Enumerable.Empty<object>()).OfType<Dictionary<string, object>>();

        /// <summary>Entry changes as the page sends them (TermbaseEntryChange).</summary>
        private static List<TermbaseEntryXml.Change> Changes(object raw) =>
            Items(raw)
                .Select(c => new TermbaseEntryXml.Change
                {
                    Op = GetString(c, "op"),
                    Language = GetString(c, "language"),
                    Index = c.TryGetValue("index", out object index) && index != null ? Convert.ToInt32(index, System.Globalization.CultureInfo.InvariantCulture) : -1,
                    Term = GetString(c, "term"),
                    Level = GetString(c, "level"),
                    Name = GetString(c, "name"),
                    Value = GetString(c, "value"),
                })
                .ToList();

        /// <summary>
        /// Adding or editing an entry in Trados' own termbase editor (TradosTermbaseEditor): local and GroupShare
        /// termbases, with Trados' login and the user's rights. UI thread; the reply comes once the user closed the
        /// editor and the termbase was read again.
        /// </summary>
        private void TermbaseInTrados(string id, string method, Dictionary<string, object> parameters)
        {
            try
            {
                Termbase termbase = TermbaseManagement.Find(FindProject(GetString(parameters, "projectId")), GetString(parameters, "termbase"));
                Sdl.Terminology.TerminologyProvider.Core.ITerminologyProvider provider = _terminology.Open(termbase);
                int entryId = parameters.TryGetValue("entryId", out object entry) && entry != null ? Convert.ToInt32(entry, System.Globalization.CultureInfo.InvariantCulture) : 0;
                string source = GetString(parameters, "sourceLanguage"), target = GetString(parameters, "targetLanguage");
                object result = method == "addInTrados"
                    ? _termbases.AddInTrados(_owner.FindForm(), termbase, provider, source, target, GetString(parameters, "sourceTerm"), GetString(parameters, "targetTerm"), entryId)
                    : _termbases.EditInTrados(_owner.FindForm(), termbase, provider, entryId, source, target);
                Reply(id, result, null);
            }
            catch (Exception ex)
            {
                Reply(id, null, TradosTermbaseEditor.Message(ex), MartellLog.Error("termbase", method + " failed", ex));
            }
        }

        /// <summary>
        /// TM lookup (TradosTranslationMemory) for the Translation panel and the QA TM check; TMs are opened on the UI
        /// thread, searched on a worker thread. Read-only. TMs that cannot be opened or searched are reported, not thrown.
        /// </summary>
        private void SearchTm(string id, Dictionary<string, object> parameters)
        {
            FileBasedProject project = FindProject(GetString(parameters, "projectId"));
            string source = GetString(parameters, "sourceLanguage"), target = GetString(parameters, "targetLanguage");
            var skipped = new List<Dictionary<string, object>>();
            List<TradosTranslationMemory.TmContext> tms = _translationMemory.Prepare(project, source, target, skipped);
            List<string> texts = GetStrings(parameters, "texts");
            int minScore = parameters.TryGetValue("minScore", out object min) && min is int m ? m : 70;
            int maxResults = parameters.TryGetValue("maxResults", out object max) && max is int x ? x : 5;
            RunInBackground(id, "searchTm", null, _ =>
            {
                var failed = new List<Dictionary<string, object>>();
                List<List<Dictionary<string, object>>> matches = _translationMemory.Search(tms, texts, source, minScore, maxResults, failed);
                return new Dictionary<string, object>
                {
                    ["tms"] = tms.Select(t => t.Name).ToArray(),
                    ["skipped"] = skipped,
                    ["failed"] = failed,
                    ["matches"] = matches,
                };
            });
        }

        private static string ExpandFolder(string folder) => Environment.ExpandEnvironmentVariables((folder ?? string.Empty).Replace("%DOWNLOADS%", DownloadsFolder())).Trim();

        /// <summary>
        /// Translation Memories screen (TranslationMemoryManagement): the project's TMs are opened on the UI thread (a
        /// server may ask for a login), searched, read, changed and exported on a worker thread. Export progress comes
        /// as tmExportProgress events, at most four a second.
        /// </summary>
        private void TmCommand(string id, string method, Dictionary<string, object> parameters)
        {
            FileBasedProject project = FindProject(GetString(parameters, "projectId"));
            string source = GetString(parameters, "sourceLanguage"), target = GetString(parameters, "targetLanguage");
            var culture = System.Globalization.CultureInfo.InvariantCulture;
            int Int(string key, int fallback) => parameters.TryGetValue(key, out object value) && value != null ? Convert.ToInt32(value, culture) : fallback;
            if (method == "searchTmEntries")
            {
                var failed = new List<Dictionary<string, object>>();
                var tms = new List<TranslationMemoryManagement.TmRef>();
                foreach (string tmId in GetStrings(parameters, "tms"))
                {
                    try
                    {
                        tms.Add(_tmManagement.Resolve(project, tmId, source, target));
                    }
                    catch (Exception ex) when (!(ex is OutOfMemoryException))
                    {
                        failed.Add(new Dictionary<string, object> { ["tm"] = tmId, ["reason"] = ex.Message });
                    }
                }
                string text = GetString(parameters, "text") ?? string.Empty;
                bool inTarget = GetString(parameters, "scope") == "target";
                int minScore = Int("minScore", 50), maxResults = Int("maxResults", 200);
                RunInBackground(id, method, null, _ => TranslationMemoryManagement.Search(tms, text, source, inTarget, minScore, maxResults, failed));
                return;
            }
            TranslationMemoryManagement.TmRef tm = _tmManagement.Resolve(project, GetString(parameters, "tm"), source, target);
            int entryId = Int("id", 0);
            string guid = GetString(parameters, "guid");
            switch (method)
            {
                case "getTmEntry":
                    RunInBackground(id, method, null, _ => TranslationMemoryManagement.Get(tm, entryId, guid));
                    return;
                case "saveTmEntry":
                    List<string> Texts(string key) => parameters.TryGetValue(key, out object value) && value != null ? GetStrings(parameters, key) : null;
                    List<string> sourceTexts = Texts("sourceTexts"), targetTexts = Texts("targetTexts");
                    List<TranslationMemoryManagement.FieldChange> fields = Items(parameters.TryGetValue("fields", out object rawFields) ? rawFields : null)
                        .Select(f => new TranslationMemoryManagement.FieldChange
                        {
                            Name = f.TryGetValue("name", out object name) ? name as string : null,
                            Values = (f.TryGetValue("values", out object values) && values is IEnumerable list && !(values is string) ? list.Cast<object>() : Enumerable.Empty<object>())
                                .Select(v => Convert.ToString(v, culture)).ToList(),
                        })
                        .ToList();
                    bool alternative = parameters.TryGetValue("alternative", out object alt) && alt is bool yes && yes;
                    string expected = GetString(parameters, "expected");
                    RunInBackground(id, method, null, _ => TranslationMemoryManagement.Save(tm, entryId, guid, expected, sourceTexts, targetTexts, fields, alternative));
                    return;
                case "browseTm":
                    Sdl.LanguagePlatform.TranslationMemory.FilterExpression browseFilter = TranslationMemoryManagement.Filter(FilterSpecOf(parameters), tm.Memory);
                    int pageSize = Int("pageSize", 100), from = Int("from", 0), to = Int("to", 0);
                    RunInBackground(id, method, null, _ => TranslationMemoryManagement.Browse(tm, pageSize, from, to, browseFilter));
                    return;
                case "backupTmEntries":
                    var backupTarget = TranslationMemoryManagement.ExportTarget(ExpandFolder(GetString(parameters, "folder")), GetString(parameters, "fileName"));
                    List<TranslationMemoryManagement.EntryRef> backupEntries = EntryRefs(parameters);
                    RunInBackground(id, method, null, _ => TranslationMemoryManagement.Backup(tm, backupEntries, (string)backupTarget["path"]));
                    return;
            }
            // Long operations: progress as tmExportProgress events (exportId: the operation), at most four a second.
            string operationId = GetString(parameters, "exportId");
            var watch = Stopwatch.StartNew();
            void Progress(int processed, int done, int total)
            {
                if (watch.ElapsedMilliseconds < 250)
                {
                    return;
                }
                watch.Restart();
                Post(new Dictionary<string, object> { ["event"] = "tmExportProgress", ["exportId"] = operationId, ["processed"] = processed, ["exported"] = done, ["total"] = total });
            }
            switch (method)
            {
                case "deleteTmEntries":
                    List<TranslationMemoryManagement.EntryRef> doomed = EntryRefs(parameters);
                    RunInBackground(id, method, null, _ => _tmManagement.Delete(operationId, tm, doomed, Progress));
                    return;
                case "findTmDuplicates":
                    bool nearIdentical = parameters.TryGetValue("nearIdentical", out object near) && near is bool both && both;
                    int max = Math.Max(2, Math.Min(20000, Int("max", 5000)));
                    RunInBackground(id, method, null, _ => _tmManagement.Duplicates(operationId, tm, nearIdentical, max, (read, found) => Progress(read, found, 0)));
                    return;
                default:
                    var where = TranslationMemoryManagement.ExportTarget(ExpandFolder(GetString(parameters, "folder")), GetString(parameters, "fileName"));
                    bool overwrite = parameters.TryGetValue("overwrite", out object over) && over is bool replace && replace;
                    Sdl.LanguagePlatform.TranslationMemory.FilterExpression filter = TranslationMemoryManagement.Filter(FilterSpecOf(parameters), tm.Memory);
                    RunInBackground(id, method, null, _ => _tmManagement.Export(operationId, tm, (string)where["path"], overwrite, filter, Progress));
                    return;
            }
        }

        /// <summary>Entries of a TM as the page lists them, [{ id, guid, signature }], at most 100,000.</summary>
        private static List<TranslationMemoryManagement.EntryRef> EntryRefs(Dictionary<string, object> parameters) =>
            Items(parameters.TryGetValue("entries", out object raw) ? raw : null)
                .Take(100000)
                .Select(e => new TranslationMemoryManagement.EntryRef
                {
                    Id = e.TryGetValue("id", out object entryId) && entryId != null ? Convert.ToInt32(entryId, System.Globalization.CultureInfo.InvariantCulture) : 0,
                    Guid = e.TryGetValue("guid", out object guid) ? guid as string : null,
                    Signature = e.TryGetValue("signature", out object signature) ? signature as string : null,
                })
                .ToList();

        /// <summary>The conditions of a browse, a cleanup or an export (TmFilter on the page).</summary>
        private static TranslationMemoryManagement.FilterSpec FilterSpecOf(Dictionary<string, object> parameters) =>
            new TranslationMemoryManagement.FilterSpec
            {
                SourceContains = GetString(parameters, "sourceContains"),
                TargetContains = GetString(parameters, "targetContains"),
                CreatedFrom = GetString(parameters, "createdFrom"),
                CreatedBefore = GetString(parameters, "createdBefore"),
                ChangedFrom = GetString(parameters, "changedFrom"),
                ChangedBefore = GetString(parameters, "changedBefore"),
                UsedBefore = GetString(parameters, "usedBefore"),
                MaxUses = parameters.TryGetValue("maxUses", out object uses) && uses != null ? Convert.ToInt32(uses, System.Globalization.CultureInfo.InvariantCulture) : (int?)null,
                Fields = Items(parameters.TryGetValue("fields", out object fields) ? fields : null)
                    .Select(f => new TranslationMemoryManagement.FieldChange
                    {
                        Name = f.TryGetValue("name", out object name) ? name as string : null,
                        Values = (f.TryGetValue("values", out object values) && values is IEnumerable list && !(values is string) ? list.Cast<object>() : Enumerable.Empty<object>()).Select(v => Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture)).ToList(),
                    })
                    .ToList(),
            };

        private static string TaskTemplateId(string task)
        {
            switch (task)
            {
                case "updateMainTranslationMemories":
                    return AutomaticTaskTemplateIds.UpdateMainTranslationMemories;
                case "generateTargetTranslations":
                    return AutomaticTaskTemplateIds.GenerateTargetTranslations;
                default:
                    throw new ArgumentException("Unknown batch task: " + task);
            }
        }

        /// <summary>
        /// Runs Trados batch tasks on the translatable target files (all, or the ones given) with the
        /// project's own task settings (FileBasedProject.RunAutomaticTasks), on a worker thread. Replies
        /// at once; progress and the result are sent as batchProgress / batchFinished events.
        /// </summary>
        private Dictionary<string, object> RunBatchTasks(string projectId, List<string> tasks, List<string> onlyFiles)
        {
            if (_batchRunning)
            {
                throw new InvalidOperationException("Batch tasks are already running.");
            }
            FileBasedProject project = FindProject(projectId);
            string[] templateIds = tasks.Select(TaskTemplateId).ToArray();
            if (templateIds.Length == 0)
            {
                throw new ArgumentException("No batch task was given.");
            }
            var selected = new HashSet<Guid>(onlyFiles.Select(ParseFileId));
            ProjectFile[] targetFiles = (project.GetTargetLanguageFiles() ?? new ProjectFile[0])
                .Where(f => f.Role == FileRole.Translatable && (selected.Count == 0 || selected.Contains(f.Id)))
                .ToArray();
            if (OpenDocuments(project).Any(d => d.IsDirty && d.FileIds.Any(id => targetFiles.Any(f => f.Id == id))))
            {
                throw new InvalidOperationException("A file of this project has unsaved changes in the Trados Editor. Save it first: the tasks use the saved files.");
            }
            Guid[] fileIds = targetFiles.Select(f => f.Id).ToArray();
            if (fileIds.Length == 0)
            {
                throw new InvalidOperationException(selected.Count == 0 ? "The project has no translatable target files." : "None of the selected files is a translatable target file of the project.");
            }
            _batchRunning = true;
            MartellLog.Info("batch", "runBatchTasks: " + string.Join(", ", templateIds) + " · " + fileIds.Length + " files", new { project = Path.GetFileName(project.FilePath) }, _correlationId);
            string correlationId = _correlationId;
            DateTime startedUtc = DateTime.UtcNow;
            // Each target's date and size before the run: a target this run wrote is told from one it left as it was.
            List<TargetCheck> targetChecks = templateIds.Contains(AutomaticTaskTemplateIds.GenerateTargetTranslations)
                ? targetFiles.Select(f => new TargetCheck(f.LocalFilePath, startedUtc)).ToList()
                : null;
            Dictionary<string, TargetStamp> before = targetChecks?.Where(c => c.Target != null).GroupBy(c => c.Target, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => TargetStamp.Of(g.Key), StringComparer.OrdinalIgnoreCase);
            System.Threading.Tasks.Task.Run(() =>
            {
                Dictionary<string, object> result;
                try
                {
                    TaskSequence sequence = project.RunAutomaticTasks(
                        fileIds,
                        templateIds,
                        (sender, e) => Post(new Dictionary<string, object> { ["event"] = "batchProgress", ["projectId"] = projectId, ["percent"] = e.PercentComplete, ["message"] = e.StatusMessage }),
                        (sender, e) => { });
                    result = DescribeSequence(sequence);
                    // Keep the task results in the project, as Trados' batch processing does.
                    _owner.Invoke((Action)(() => project.Save()));
                    // "Completed" alone does not say anything was written: check what the tasks produced.
                    result["reports"] = SaveReports(project, sequence);
                    if (templateIds.Contains(AutomaticTaskTemplateIds.GenerateTargetTranslations))
                    {
                        result["targets"] = CheckTargetFiles(targetChecks, before, TimeSpan.FromSeconds(30));
                        result["startedAt"] = startedUtc.ToString("o", System.Globalization.CultureInfo.InvariantCulture);
                    }
                }
                catch (Exception ex)
                {
                    MartellLog.Error("batch", "runBatchTasks failed", ex, null, correlationId);
                    result = new Dictionary<string, object> { ["status"] = "Failed", ["error"] = ex.Message, ["tasks"] = new object[0] };
                }
                finally
                {
                    _batchRunning = false;
                }
                MartellLog.Write(result["status"] as string == "Completed" ? LogLevel.Info : LogLevel.Warning, "batch", "runBatchTasks finished: " + result["status"], null, null, correlationId);
                Post(new Dictionary<string, object> { ["event"] = "batchFinished", ["projectId"] = projectId, ["result"] = result });
                Post(new Dictionary<string, object> { ["event"] = "documentsChanged" });
            });
            return new Dictionary<string, object> { ["started"] = true };
        }

        private static Dictionary<string, object> DescribeSequence(TaskSequence sequence)
        {
            var tasks = (sequence?.SubTasks ?? new AutomaticTask[0]).Select(task =>
            {
                ExecutionMessage[] messages = task.Messages ?? new ExecutionMessage[0];
                return new Dictionary<string, object>
                {
                    ["name"] = task.Name,
                    ["status"] = task.Status.ToString(),
                    ["errors"] = messages.Count(m => m.Level == MessageLevel.Error),
                    ["warnings"] = messages.Count(m => m.Level == MessageLevel.Warning),
                    ["messages"] = messages.OrderBy(m => m.Level == MessageLevel.Information ? 1 : 0).Take(50).Select(m => new Dictionary<string, object>
                    {
                        ["level"] = m.Level.ToString(),
                        ["file"] = m.ProjectFileName,
                        ["message"] = m.Message ?? m.Exception?.Message,
                    }).ToList(),
                };
            }).ToList();
            return new Dictionary<string, object> { ["status"] = sequence?.Status.ToString() ?? "Failed", ["tasks"] = tasks };
        }

        /// <summary>
        /// Saves the reports of the tasks (Trados' own statistics, e.g. translation units added to the
        /// main TMs) as HTML in Fidelis's folder, so they can be opened from Fidelis.
        /// </summary>
        private static List<Dictionary<string, object>> SaveReports(FileBasedProject project, TaskSequence sequence)
        {
            var saved = new List<Dictionary<string, object>>();
            string folder = Path.Combine(MartellLog.AppDataFolder, "task-reports", SafeName(Path.GetFileNameWithoutExtension(project.FilePath)));
            Directory.CreateDirectory(folder);
            string stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss", System.Globalization.CultureInfo.InvariantCulture);
            foreach (AutomaticTask task in sequence?.SubTasks ?? new AutomaticTask[0])
            {
                foreach (TaskReport report in task.Reports ?? new TaskReport[0])
                {
                    string path = Path.GetFullPath(Path.Combine(folder, stamp + " " + SafeName(report.Name) + ".html"));
                    try
                    {
                        project.SaveTaskReportAs(report.Id, path, ReportFormat.Html);
                        saved.Add(new Dictionary<string, object> { ["task"] = task.Name, ["name"] = report.Name, ["path"] = path });
                    }
                    catch (Exception ex)
                    {
                        MartellLog.Error("batch", "Task report not saved: " + report.Name, ex);
                        saved.Add(new Dictionary<string, object> { ["task"] = task.Name, ["name"] = report.Name, ["error"] = ex.Message });
                    }
                }
            }
            return saved;
        }

        /// <summary>
        /// A target file to check: Generate Target Translations writes it next to its bilingual file, with the
        /// bilingual extension removed (pt-PT\file.xlsx for pt-PT\file.xlsx.sdlxliff); it must be newer than SinceUtc.
        /// </summary>
        internal sealed class TargetCheck
        {
            public TargetCheck(string bilingual, DateTime sinceUtc)
            {
                Bilingual = bilingual ?? string.Empty;
                Target = Bilingual.EndsWith(".sdlxliff", StringComparison.OrdinalIgnoreCase) ? Bilingual.Substring(0, Bilingual.Length - ".sdlxliff".Length) : null;
                SinceUtc = sinceUtc;
            }

            public string Bilingual { get; }
            public string Target { get; }
            public DateTime SinceUtc { get; }
        }

        /// <summary>A target's date and size at one moment (null: not there).</summary>
        internal sealed class TargetStamp
        {
            public DateTime TimeUtc;
            public long Length;

            public static TargetStamp Of(string path)
            {
                try
                {
                    var info = new FileInfo(path ?? string.Empty);
                    return info.Exists ? new TargetStamp { TimeUtc = info.LastWriteTimeUtc, Length = info.Length } : null;
                }
                catch (Exception)
                {
                    return null;
                }
            }
        }

        /// <summary>The project's target files of a re-check ({ files: [{ fileId, since }] }), with their bilingual paths.</summary>
        private List<TargetCheck> TargetChecks(string projectId, Dictionary<string, object> parameters)
        {
            FileBasedProject project = FindProject(projectId);
            var byId = (project.GetTargetLanguageFiles() ?? new ProjectFile[0]).ToDictionary(f => f.Id);
            var checks = new List<TargetCheck>();
            IEnumerable<Dictionary<string, object>> files = parameters.TryGetValue("files", out object raw) && raw is IEnumerable list && !(raw is string) ? list.Cast<object>().OfType<Dictionary<string, object>>() : Enumerable.Empty<Dictionary<string, object>>();
            foreach (Dictionary<string, object> entry in files.Take(5000))
            {
                if (!byId.TryGetValue(ParseFileId(GetString(entry, "fileId")), out ProjectFile file))
                {
                    continue;
                }
                if (!DateTime.TryParse(GetString(entry, "since"), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.RoundtripKind, out DateTime since))
                {
                    throw new ArgumentException("A target check needs the time the targets must be newer than.");
                }
                checks.Add(new TargetCheck(file.LocalFilePath, since.ToUniversalTime()));
            }
            return checks;
        }

        /// <summary>
        /// Which targets were written: a target is written when it is newer than its check's time or, with a stamp taken
        /// before the run, when its date or size changed. On a synced or network drive (Google Drive, OneDrive, a share)
        /// the new date can show a few seconds after Trados wrote the file: up to <paramref name="wait"/>, the targets not
        /// seen as written yet are looked at again every second.
        /// </summary>
        private static Dictionary<string, object> CheckTargetFiles(List<TargetCheck> checks, IReadOnlyDictionary<string, TargetStamp> before, TimeSpan wait)
        {
            bool Written(TargetCheck check)
            {
                TargetStamp now = TargetStamp.Of(check.Target);
                if (check.Target == null || now == null)
                {
                    return false;
                }
                if (now.TimeUtc >= check.SinceUtc.AddSeconds(-5))
                {
                    return true;
                }
                TargetStamp was = null;
                bool stamped = before != null && before.TryGetValue(check.Target, out was);
                return stamped && (was == null || was.TimeUtc != now.TimeUtc || was.Length != now.Length);
            }
            var created = new HashSet<TargetCheck>();
            DateTime deadline = DateTime.UtcNow + wait;
            while (true)
            {
                foreach (TargetCheck check in checks.Where(c => !created.Contains(c) && Written(c)).ToList())
                {
                    created.Add(check);
                }
                if (created.Count == checks.Count || DateTime.UtcNow >= deadline)
                {
                    break;
                }
                System.Threading.Thread.Sleep(1000);
            }
            return new Dictionary<string, object>
            {
                ["folder"] = checks.Select(c => Path.GetDirectoryName(c.Bilingual)).FirstOrDefault(),
                ["created"] = checks.Where(created.Contains).Select(c => c.Target).ToList(),
                ["missing"] = checks.Where(c => !created.Contains(c)).Select(c => c.Target ?? c.Bilingual).ToList(),
            };
        }

        private static string SafeName(string name) =>
            string.Concat((name ?? "report").Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '_' : c));

        // ---------------------------------------------------------- documents

        private static Guid ParseFileId(string fileId) =>
            Guid.TryParse(fileId, out Guid id) ? id : throw new ArgumentException("Not a Trados file id: " + fileId);

        /// <summary>Re-resolved for every request, so an edit never reaches a closed or replaced document.</summary>
        private IStudioDocument FindDocument(string projectId, string fileId)
        {
            if (_editor == null)
            {
                throw new InvalidOperationException("The Trados Editor API is not available to the plugin.");
            }
            Guid file = ParseFileId(fileId);
            return (_editor.GetDocuments() ?? Enumerable.Empty<IStudioDocument>()).FirstOrDefault(d =>
                d != null
                && string.Equals(ProjectId(d.Project), projectId, StringComparison.OrdinalIgnoreCase)
                && (d.Files ?? Enumerable.Empty<ProjectFile>()).Any(f => f.Id == file));
        }

        private static string ParagraphUnitId(IStudioDocument document, ISegmentPair pair)
        {
            // The paragraph's properties only: GetParentParagraphUnit clones the whole paragraph unit.
            string id = pair.GetParagraphUnitProperties()?.ParagraphUnitId.Id;
            if (id != null)
            {
                return id;
            }
            IParagraphUnit unit = document.GetParentParagraphUnit(pair) ?? pair.Source?.ParentParagraphUnit;
            return unit?.Properties?.ParagraphUnitId.Id;
        }

        /// <summary>
        /// The segment pair from the document's segments. Not IStudioDocument.GetSegmentPair(paragraph, segment):
        /// it walks the Editor's rows and throws a NullReferenceException on rows without a segment (structure
        /// rows, e.g. of Bilingual Excel files).
        /// </summary>
        private static ISegmentPair FindSegment(IStudioDocument document, string paragraphUnitId, string segmentId)
        {
            ISegmentPair pair = null;
            try
            {
                // The segments of one paragraph: no walk over the whole document (bulk status changes call this per segment).
                pair = document.GetSegmentPairsFromParagraph(new ParagraphUnitId(paragraphUnitId))?.FirstOrDefault(p => p?.Properties != null && p.Properties.Id.Id == segmentId);
            }
            catch (Exception)
            {
                // The paragraph is not in this document's source: search all segments below.
            }
            pair = pair ?? (document.SegmentPairs ?? Enumerable.Empty<ISegmentPair>())
                .FirstOrDefault(p => p?.Properties != null && p.Properties.Id.Id == segmentId && ParagraphUnitId(document, p) == paragraphUnitId);
            return pair ?? throw new InvalidOperationException("Segment " + segmentId + " was not found in the open document. Reload the segment and try again.");
        }

        /// <summary>All segments of an open document, as Trados has them now (including unsaved edits).</summary>
        private Dictionary<string, object> GetDocumentSegments(string projectId, string fileId)
        {
            IStudioDocument document = FindDocument(projectId, fileId);
            if (document == null)
            {
                return new Dictionary<string, object> { ["open"] = false };
            }
            var segments = new List<object>();
            foreach (ISegmentPair pair in document.SegmentPairs)
            {
                Dictionary<string, object> segment = SegmentContent.Describe(pair, ParagraphUnitId(document, pair));
                segment["modified"] = _watcher != null && _watcher.IsModified(document, pair.Properties?.Id.Id);
                segments.Add(segment);
            }
            return new Dictionary<string, object> { ["open"] = true, ["isDirty"] = document.IsDirty, ["mode"] = document.Mode.ToString(), ["segments"] = segments };
        }

        private Dictionary<string, object> UpdateSegment(Dictionary<string, object> parameters)
        {
            string projectId = GetString(parameters, "projectId");
            string fileId = GetString(parameters, "fileId");
            string paragraphUnitId = GetString(parameters, "paragraphUnitId");
            string segmentId = GetString(parameters, "segmentId");
            string expected = GetString(parameters, "expected");
            // Without texts only the status changes (bulk Set status).
            List<string> texts = parameters.ContainsKey("texts") ? GetStrings(parameters, "texts") : null;
            List<SegmentContent.TagInsert> inserts = GetInserts(parameters);
            List<int> removes = GetRemoves(parameters);
            ConfirmationLevel? level = BilingualFiles.ParseConfirmation(GetString(parameters, "confirmation"));
            if (texts == null && !level.HasValue)
            {
                throw new InvalidOperationException("No edit was given.");
            }

            IStudioDocument document = FindDocument(projectId, fileId) ?? throw new InvalidOperationException(NotOpen);
            ISegmentPair pair = FindSegment(document, paragraphUnitId, segmentId);
            Dictionary<string, object> current = SegmentContent.Describe(pair, paragraphUnitId);
            if (!(bool)current["editable"])
            {
                throw new InvalidOperationException("Fidelis cannot edit this segment because " + current["notEditable"] + ". " + SegmentContent.EditHint((string)current["notEditable"]));
            }
            if (!string.Equals((string)current["signature"], expected, StringComparison.Ordinal))
            {
                throw new InvalidOperationException("The segment changed in Trados after you started editing. Reload it and edit it again.");
            }
            if (texts != null)
            {
                if (texts.Count != SegmentContent.SlotCount(pair.Target))
                {
                    throw new InvalidOperationException("The tags of the segment changed. Reload the segment and edit it again.");
                }
                if (texts.Any(SegmentContent.HasInvalidCharacters))
                {
                    throw new InvalidOperationException("The translation contains control characters that Trados cannot store.");
                }

                string sourceBefore = SegmentContent.Signature(pair.Source);
                document.ProcessSegmentPair(pair, "Fidelis: edit translation", (clone, cancel) =>
                {
                    SegmentContent.ApplyTexts(clone.Target, texts, document.ItemFactory, document.PropertiesFactory, clone.Source, inserts, removes);
                    if (level.HasValue)
                    {
                        clone.Properties.ConfirmationLevel = level.Value;
                    }
                    // Thrown before Trados applies anything.
                    if (SegmentContent.Signature(clone.Source) != sourceBefore)
                    {
                        throw new InvalidOperationException("Edit refused: it would change the source segment.");
                    }
                });
            }
            ISegmentPair updated = FindSegment(document, paragraphUnitId, segmentId);
            if (level.HasValue && updated.Properties.ConfirmationLevel != level.Value)
            {
                updated.Properties.ConfirmationLevel = level.Value;
                document.UpdateSegmentPairProperties(updated, updated.Properties);
                updated = FindSegment(document, paragraphUnitId, segmentId);
            }
            MartellLog.Info("editor", "updateSegment: segment " + segmentId + " (" + updated.Properties.ConfirmationLevel + ") · document unsaved: " + document.IsDirty, new { project = Path.GetFileName(document.Project?.FilePath ?? string.Empty) }, _correlationId);
            Dictionary<string, object> result = SegmentContent.Describe(updated, paragraphUnitId);
            result["modified"] = _watcher != null && _watcher.IsModified(document, segmentId);
            return new Dictionary<string, object> { ["segment"] = result, ["isDirty"] = document.IsDirty };
        }

        /// <summary>
        /// Accepts or rejects tracked changes of a segment in an open Editor document, as one undoable step
        /// (IStudioDocument.ProcessSegmentPair, through Trados' bilingual object model). Only the changes the user chose
        /// are decided; the others keep their author and date. The document stays unsaved until Trados saves it.
        /// </summary>
        private Dictionary<string, object> ReviewChanges(Dictionary<string, object> parameters)
        {
            string paragraphUnitId = GetString(parameters, "paragraphUnitId");
            string segmentId = GetString(parameters, "segmentId");
            Dictionary<int, bool> decisions = GetDecisions(parameters, "decisions");
            IStudioDocument document = FindDocument(GetString(parameters, "projectId"), GetString(parameters, "fileId")) ?? throw new InvalidOperationException(NotOpen);
            ISegmentPair pair = FindSegment(document, paragraphUnitId, segmentId);
            Dictionary<string, object> current = SegmentContent.Describe(pair, paragraphUnitId);
            if (!current.ContainsKey("changes"))
            {
                throw new InvalidOperationException("This segment has no tracked changes any more. Reload it.");
            }
            if (!string.Equals((string)current["signature"], GetString(parameters, "expected"), StringComparison.Ordinal))
            {
                throw new InvalidOperationException("The segment changed in Trados after you started reviewing it. Reload it and review it again.");
            }
            string sourceBefore = SegmentContent.Signature(pair.Source);
            document.ProcessSegmentPair(pair, "Fidelis: review tracked changes", (clone, cancel) =>
            {
                SegmentContent.ReviewChanges(clone.Target, decisions);
                // Thrown before Trados applies anything.
                if (SegmentContent.Signature(clone.Source) != sourceBefore)
                {
                    throw new InvalidOperationException("Review refused: it would change the source segment.");
                }
            });
            ISegmentPair updated = FindSegment(document, paragraphUnitId, segmentId);
            MartellLog.Info("editor", "reviewChanges: segment " + segmentId + ": " + decisions.Count(d => d.Value) + " accepted, " + decisions.Count(d => !d.Value) + " rejected · document unsaved: " + document.IsDirty, new { project = Path.GetFileName(document.Project?.FilePath ?? string.Empty) }, _correlationId);
            Dictionary<string, object> result = SegmentContent.Describe(updated, paragraphUnitId);
            result["modified"] = _watcher != null && _watcher.IsModified(document, segmentId);
            return new Dictionary<string, object> { ["segment"] = result, ["isDirty"] = document.IsDirty };
        }

        private Dictionary<string, object> SaveDocument(string projectId, string fileId)
        {
            IStudioDocument document = FindDocument(projectId, fileId) ?? throw new InvalidOperationException(NotOpen);
            _saveError = null;
            _editor.Save(document);
            if (_saveError != null)
            {
                throw new InvalidOperationException("Trados could not save the document: " + _saveError);
            }
            MartellLog.Info("editor", "saveDocument: unsaved after save: " + document.IsDirty, new { project = Path.GetFileName(document.Project?.FilePath ?? string.Empty) }, _correlationId);
            return new Dictionary<string, object> { ["isDirty"] = document.IsDirty };
        }

        /// <summary>Opens (or activates) the file in the Trados Editor and selects the segment.</summary>
        private Dictionary<string, object> OpenInEditor(string projectId, string fileId, string paragraphUnitId, string segmentId)
        {
            IStudioDocument document = FindDocument(projectId, fileId);
            if (document == null)
            {
                Guid id = ParseFileId(fileId);
                ProjectFile file = (FindProject(projectId).GetTargetLanguageFiles() ?? new ProjectFile[0]).FirstOrDefault(f => f.Id == id)
                    ?? throw new InvalidOperationException("The file is not a target file of this project.");
                document = _editor.Open(file, EditingMode.Translation);
            }
            else
            {
                _editor.Activate(document);
            }
            bool positioned = false;
            if (document != null && !string.IsNullOrEmpty(paragraphUnitId) && !string.IsNullOrEmpty(segmentId))
            {
                positioned = document.SetActiveSegmentPair(paragraphUnitId, segmentId, true);
                if (!positioned)
                {
                    // A document that has just opened may not have its view ready yet.
                    IStudioDocument opened = document;
                    _owner.BeginInvoke((Action)(() => opened.SetActiveSegmentPair(paragraphUnitId, segmentId, true)));
                }
            }
            return new Dictionary<string, object> { ["opened"] = document != null, ["positioned"] = positioned };
        }

        // ------------------------------------------------------------ helpers

        private static string GetString(Dictionary<string, object> parameters, string key) =>
            parameters.TryGetValue(key, out object value) ? value as string : null;

        private static List<string> GetStrings(Dictionary<string, object> parameters, string key) =>
            parameters.TryGetValue(key, out object value) && value is IEnumerable list && !(value is string)
                ? list.Cast<object>().Select(item => item as string).Where(item => item != null).Take(5000).ToList()
                : new List<string>();

        /// <summary>Placeholders of the source to put back, [{ slot, at, tag }] (tag: the source tag's id); none: empty.</summary>
        private static List<SegmentContent.TagInsert> GetInserts(Dictionary<string, object> parameters)
        {
            var inserts = new List<SegmentContent.TagInsert>();
            if (!parameters.TryGetValue("inserts", out object value) || !(value is IEnumerable list) || value is string)
            {
                return inserts;
            }
            foreach (Dictionary<string, object> item in list.Cast<object>().OfType<Dictionary<string, object>>().Take(200))
            {
                if (!item.TryGetValue("slot", out object slot) || slot == null || !item.TryGetValue("at", out object at) || at == null || !(item.TryGetValue("tag", out object tag) && tag is string id))
                {
                    throw new InvalidOperationException("A tag to put back is incomplete.");
                }
                var culture = System.Globalization.CultureInfo.InvariantCulture;
                inserts.Add(new SegmentContent.TagInsert { Slot = Convert.ToInt32(slot, culture), At = Convert.ToInt32(at, culture), TagId = id });
            }
            return inserts;
        }

        /// <summary>Copies of source placeholders to delete, by index among the target's tags; none: empty.</summary>
        private static List<int> GetRemoves(Dictionary<string, object> parameters)
        {
            if (!parameters.TryGetValue("removes", out object value) || !(value is IEnumerable list) || value is string)
            {
                return new List<int>();
            }
            return list.Cast<object>().Take(200).Select(item => Convert.ToInt32(item, System.Globalization.CultureInfo.InvariantCulture)).ToList();
        }

        /// <summary>Tracked-change decisions, [{ index, accept }]: each change at most once.</summary>
        private static Dictionary<int, bool> GetDecisions(Dictionary<string, object> parameters, string key)
        {
            var decisions = new Dictionary<int, bool>();
            if (!parameters.TryGetValue(key, out object value) || !(value is IEnumerable list) || value is string)
            {
                return decisions;
            }
            foreach (Dictionary<string, object> item in list.Cast<object>().OfType<Dictionary<string, object>>())
            {
                if (!item.TryGetValue("index", out object index) || index == null || !item.TryGetValue("accept", out object accept) || !(accept is bool yes))
                {
                    throw new InvalidOperationException("A tracked-change decision is incomplete.");
                }
                int i = Convert.ToInt32(index, System.Globalization.CultureInfo.InvariantCulture);
                if (decisions.ContainsKey(i))
                {
                    throw new InvalidOperationException("Tracked change " + (i + 1) + " was given twice.");
                }
                decisions[i] = yes;
            }
            return decisions;
        }

        /// <summary>reference: the log entry of the error, shown to the user as the error reference.</summary>
        private void Reply(string id, object result, string error, string reference = null)
        {
            Send(ReplyPayload(id, result, error, reference));
        }

        private static Dictionary<string, object> ReplyPayload(string id, object result, string error, string reference) =>
            new Dictionary<string, object> { ["id"] = id, ["result"] = result, ["error"] = error, ["ref"] = error == null ? null : reference };

        /// <summary>Posts to the page on the UI thread; a closed view is not an error worth a crash dialog in Trados.</summary>
        private void Send(Dictionary<string, object> payload) => SendJson(_json.Serialize(payload));

        private void SendJson(string json)
        {
            if (_disposed)
            {
                return;
            }
            try
            {
                _core.PostWebMessageAsJson(json);
            }
            catch (Exception ex) when (ex is InvalidOperationException || ex is ObjectDisposedException || ex is System.Runtime.InteropServices.COMException)
            {
                MartellLog.Warning("bridge", "Could not reply to the UI (view closed?)", ex);
            }
        }
    }
}
