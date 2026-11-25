using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Xml.Linq;
using Sdl.ProjectAutomation.Core;
using Sdl.ProjectAutomation.FileBased;
using Sdl.Terminology.TerminologyProvider.Core;
using Tmo = Sdl.MultiTerm.TMO.Interop;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Termbase Management: the project's termbases, their entries in full, and changes to local termbases.
    ///
    /// Reading goes through Trados' terminology providers, local and GroupShare termbases as the Trados Editor opens
    /// them. The Trados Studio 2024 SDK cannot change a termbase (ITerminologyProvider is read-only). A local
    /// termbase's existing entries are edited and deleted with MultiTerm's object model (MultiTermEntries). Adding
    /// entries (the object model fails saving a new one), and any change to a GroupShare termbase (it needs its own
    /// login), is done in MultiTerm: Fidelis opens it there.
    /// </summary>
    internal sealed class TermbaseManagement
    {
        private readonly TradosTerminology _terminology;
        private readonly HashSet<string> _backedUp = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        public TermbaseManagement(TradosTerminology terminology)
        {
            _terminology = terminology;
        }

        internal static Termbase Find(FileBasedProject project, string name) =>
            project.GetTermbaseConfiguration(true)?.Termbases?.FirstOrDefault(t => t != null && string.Equals(t.Name, name, StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidOperationException("Termbase " + name + " is not in the project.");

        /// <summary>The project's termbases with their languages, fields and rights. UI thread (providers are opened).</summary>
        public List<Dictionary<string, object>> List(FileBasedProject project)
        {
            var rows = new List<Dictionary<string, object>>();
            foreach (Termbase termbase in project.GetTermbaseConfiguration(true)?.Termbases ?? new List<Termbase>())
            {
                if (termbase == null)
                {
                    continue;
                }
                string path = TradosTerminology.LocalPath(termbase);
                var row = new Dictionary<string, object> { ["name"] = termbase.Name, ["enabled"] = termbase.Enabled, ["local"] = path != null, ["path"] = path };
                try
                {
                    ITerminologyProvider provider = _terminology.Open(termbase);
                    row["readOnly"] = provider.IsReadOnly;
                    row["languages"] = (provider.GetLanguages() ?? new List<ILanguage>()).Select(l => new Dictionary<string, object> { ["name"] = l.Name, ["locale"] = l.Locale?.Name }).ToList();
                    row["fields"] = (provider.Definition?.Fields ?? Enumerable.Empty<DescriptiveField>()).Select(f => new Dictionary<string, object>
                    {
                        ["name"] = f.Label,
                        ["level"] = f.Level.ToString(),
                        ["type"] = f.Type.ToString(),
                        ["picklist"] = f.PickListValues?.ToList() ?? new List<string>(),
                        ["mandatory"] = f.Mandatory,
                        ["multiple"] = f.Multiple,
                    }).ToList();
                    row["notEditable"] = WhyNotEditable(path, provider);
                    // Trados' own termbase editor: local and GroupShare termbases, with the user's rights as Trados has them.
                    row["notEditableInTrados"] = TradosTermbaseEditor.WhyNotEditable(provider, path == null);
                    // GroupShare entries are deleted through Trados' own provider (local ones with MultiTerm's object model).
                    row["notDeletableInTrados"] = path == null ? WhyNotDeletableInTrados(provider) : "local termbases are changed with MultiTerm's object model";
                }
                catch (Exception ex)
                {
                    row["error"] = ex.Message;
                    row["notEditable"] = "it could not be opened";
                }
                rows.Add(row);
            }
            return rows;
        }

        /// <summary>Why Fidelis cannot change this termbase (null: it can, edits and deletions).</summary>
        internal static string WhyNotEditable(string path, ITerminologyProvider provider)
        {
            if (path == null)
            {
                return "it is a GroupShare termbase: MultiTerm's object model, which Fidelis's own editor and Delete use, reaches GroupShare only with your GroupShare password";
            }
            if (provider.IsReadOnly)
            {
                return "Trados opens it read-only";
            }
            if (!File.Exists(path))
            {
                return "its file is not reachable (" + path + ")";
            }
            if ((File.GetAttributes(path) & FileAttributes.ReadOnly) != 0)
            {
                return "its file is read-only";
            }
            return MultiTermEntries.Unavailable();
        }

        /// <summary>
        /// The termbase's entries in the order of a language index, as numbers with the term the index lists; no entry
        /// is read (Entries reads them): what the page pages through and caches. Trados' SDK has no paging or cursor,
        /// only the index search (a prefix, "*" for every term) with a number of hits, so every hit is asked for. An
        /// empty text lists every entry: those without a term in the language follow, from the termbase's numbers
        /// (local) or the other indexes (GroupShare). expected: the entries Trados counts (a search: null); complete:
        /// every counted entry is listed (a search: no hit was cut off). Worker thread.
        /// </summary>
        public static Dictionary<string, object> Index(ITerminologyProvider provider, string text, string languageName)
        {
            IList<ILanguage> languages = provider.GetLanguages() ?? new List<ILanguage>();
            ILanguage source = languages.FirstOrDefault(l => string.Equals(l.Name, languageName, StringComparison.OrdinalIgnoreCase)) ?? languages.FirstOrDefault()
                ?? throw new InvalidOperationException("The termbase has no language index.");
            var ids = new List<int>();
            var terms = new List<string>();
            var seen = new HashSet<int>();
            bool limited = false;
            void Add(ILanguage language, string query)
            {
                ILanguage other = languages.FirstOrDefault(l => !ReferenceEquals(l, language)) ?? language;
                IList<SearchResult> hits = TradosTerminology.SearchText(t => provider.Search(t, language, other, AllEntries, SearchMode.Normal, false), query) ?? new List<SearchResult>();
                limited |= hits.Count >= AllEntries;
                foreach (SearchResult hit in hits)
                {
                    if (hit != null && seen.Add(hit.Id))
                    {
                        ids.Add(hit.Id);
                        terms.Add(ReferenceEquals(language, source) ? hit.Text : null);
                    }
                }
            }
            if (!string.IsNullOrWhiteSpace(text))
            {
                Add(source, text.Trim());
                return new Dictionary<string, object> { ["ids"] = ids, ["terms"] = terms, ["expected"] = null, ["complete"] = !limited };
            }
            Add(source, "*");
            List<int> local = TradosProviderInternals.EntryIds(provider);
            if (local != null)
            {
                foreach (int id in local.Where(seen.Add))
                {
                    ids.Add(id);
                    terms.Add(null);
                }
            }
            else
            {
                foreach (ILanguage language in languages.Where(l => !ReferenceEquals(l, source)))
                {
                    Add(language, "*");
                }
            }
            int? expected = local?.Count ?? TradosProviderInternals.EntryCount(provider);
            return new Dictionary<string, object> { ["ids"] = ids, ["terms"] = terms, ["expected"] = expected, ["complete"] = expected.HasValue && ids.Count >= expected.Value };
        }

        /// <summary>
        /// Entries read in full by number, for the page's cache. missing: numbers Trados has no entry for (deleted since
        /// they were listed); failed: entries that could not be read now (a server away), with the reason. Worker thread.
        /// </summary>
        public static Dictionary<string, object> Entries(ITerminologyProvider provider, IReadOnlyList<int> ids)
        {
            var entries = new List<Dictionary<string, object>>();
            var missing = new List<int>();
            var failed = new List<Dictionary<string, object>>();
            foreach (int id in ids)
            {
                try
                {
                    Entry entry = provider.GetEntry(id);
                    if (entry == null)
                    {
                        missing.Add(id);
                    }
                    else
                    {
                        entries.Add(Describe(entry));
                    }
                }
                catch (Exception ex) when (!(ex is OutOfMemoryException))
                {
                    failed.Add(new Dictionary<string, object> { ["id"] = id, ["message"] = ex.Message });
                }
            }
            if (failed.Count > 0)
            {
                MartellLog.Warning("termbase", "Termbase entries could not be read", null, new { requested = ids.Count, failed = failed.Count, first = failed[0]["message"] });
            }
            return new Dictionary<string, object> { ["entries"] = entries, ["missing"] = missing, ["failed"] = failed };
        }

        private static List<Dictionary<string, object>> Fields(IEnumerable<EntryField> fields) =>
            (fields ?? Enumerable.Empty<EntryField>()).Select(f => new Dictionary<string, object> { ["name"] = f.Name, ["value"] = f.Value, ["fields"] = Fields(f.Fields) }).ToList();

        private static List<Dictionary<string, object>> Transactions(IEnumerable<EntryTransaction> transactions) =>
            (transactions ?? Enumerable.Empty<EntryTransaction>()).Select(t => new Dictionary<string, object> { ["type"] = t.Type.ToString(), ["name"] = t.Name, ["date"] = t.Date.ToString("s") }).ToList();

        /// <summary>A whole entry: its fields, each language with its fields and terms, the history; with a signature of its content.</summary>
        internal static Dictionary<string, object> Describe(Entry entry)
        {
            if (entry == null)
            {
                throw new InvalidOperationException("The entry is not in the termbase any more.");
            }
            var described = new Dictionary<string, object>
            {
                ["id"] = entry.Id,
                ["fields"] = Fields(entry.Fields),
                ["languages"] = (entry.Languages ?? new List<EntryLanguage>()).Select(l => new Dictionary<string, object>
                {
                    ["name"] = l.Name,
                    ["locale"] = l.Locale?.Name,
                    ["fields"] = Fields(l.Fields),
                    ["terms"] = (l.Terms ?? new List<EntryTerm>()).Select(t => new Dictionary<string, object> { ["value"] = t.Value, ["fields"] = Fields(t.Fields), ["transactions"] = Transactions(t.Transactions) }).ToList(),
                }).ToList(),
                ["transactions"] = Transactions(entry.Transactions),
            };
            using (SHA256 sha = SHA256.Create())
            {
                described["signature"] = Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(Canonical(described))));
            }
            return described;
        }

        /// <summary>
        /// The entry as JSON with every list sorted: the provider does not always return fields and terms in the same
        /// order, and a signature of the order would refuse changes to an entry nobody changed.
        /// </summary>
        internal static string Canonical(object value)
        {
            var serializer = new JavaScriptSerializer();
            switch (value)
            {
                case Dictionary<string, object> map:
                    return "{" + string.Join(",", map.OrderBy(p => p.Key, StringComparer.Ordinal).Select(p => serializer.Serialize(p.Key) + ":" + Canonical(p.Value))) + "}";
                case System.Collections.IEnumerable list when !(value is string):
                    return "[" + string.Join(",", list.Cast<object>().Select(Canonical).OrderBy(s => s, StringComparer.Ordinal)) + "]";
                default:
                    return serializer.Serialize(value);
            }
        }

        private static Dictionary<string, object> Fresh(ITerminologyProvider provider, int entryId, bool read = true)
        {
            // The provider keeps entries it read: opened again, it reads the termbase.
            provider.Uninitialize();
            provider.Initialize();
            return read ? Describe(provider.GetEntry(entryId)) : null;
        }

        /// <summary>
        /// The entry as Trados reads it after a change. Trados reads the termbase through a connection of its own, which
        /// can see a saved entry a moment late (a copy between the old and the saved one was seen): read until two reads
        /// agree on a changed entry, for up to about 3 seconds.
        /// </summary>
        private static Dictionary<string, object> Reread(ITerminologyProvider provider, int entryId, string before)
        {
            Dictionary<string, object> last = null;
            for (int attempt = 0; attempt < 12; attempt++)
            {
                Dictionary<string, object> now = Fresh(provider, entryId);
                if ((string)now["signature"] != before && last != null && (string)last["signature"] == (string)now["signature"])
                {
                    return now;
                }
                last = now;
                System.Threading.Thread.Sleep(250);
            }
            return last;
        }

        private static string Revision(string xml)
        {
            using (SHA256 sha = SHA256.Create())
            {
                return Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(xml)));
            }
        }

        /// <summary>
        /// One entry as Trados reads it; for a termbase Fidelis can change, read afresh and with the revision of its
        /// content in MultiTerm, which a change must still match. Worker thread.
        /// </summary>
        public Dictionary<string, object> Entry(Termbase termbase, ITerminologyProvider provider, int entryId)
        {
            string path = TradosTerminology.LocalPath(termbase);
            if (WhyNotEditable(path, provider) != null)
            {
                return Fresh(provider, entryId);
            }
            Dictionary<string, object> entry = Fresh(provider, entryId);
            entry["revision"] = Revision(MultiTermEntries.Read(path, entryId));
            return entry;
        }

        /// <summary>The entry's content in MultiTerm, if it is still the revision the user opened (Trados' provider can be behind).</summary>
        private static string Current(string path, int entryId, string revision, string refusal)
        {
            string xml = MultiTermEntries.Read(path, entryId);
            if (Revision(xml) != revision)
            {
                throw new InvalidOperationException(refusal);
            }
            return xml;
        }

        /// <summary>
        /// Applies the user's changes to a local termbase entry, if it is still the revision the user opened. The
        /// termbase file is copied to the backups folder before the first change of the session. Returns the entry as
        /// saved, with its new revision. Worker thread.
        /// </summary>
        public Dictionary<string, object> Edit(Termbase termbase, ITerminologyProvider provider, int entryId, string revision, IReadOnlyList<TermbaseEntryXml.Change> changes)
        {
            string path = Writable(termbase, provider);
            if (changes == null || changes.Count == 0)
            {
                throw new InvalidOperationException("No change was given.");
            }
            string before = (string)Describe(provider.GetEntry(entryId))["signature"];
            string xml = Current(path, entryId, revision, "The entry changed in the termbase after you opened it. Reload it and edit it again.");
            string updated = TermbaseEntryXml.Apply(xml, changes);
            Backup(termbase.Name, path);
            string saved = MultiTermEntries.Save(path, entryId, xml, updated);
            _terminology.Forget(provider);
            MartellLog.Info("termbase", "Termbase entry edited", new { termbase = termbase.Name, entry = entryId, changes = changes.Count });
            Dictionary<string, object> entry = Reread(provider, entryId, before);
            entry["revision"] = Revision(saved);
            return entry;
        }

        private static IEnumerable<int> TermIds(ITerminologyProvider provider, string text, string languageName)
        {
            IList<ILanguage> languages = provider.GetLanguages() ?? new List<ILanguage>();
            ILanguage source = languages.FirstOrDefault(l => string.Equals(l.Name, languageName, StringComparison.OrdinalIgnoreCase)) ?? throw new InvalidOperationException("The termbase has no language " + languageName + ".");
            ILanguage destination = languages.FirstOrDefault(l => !ReferenceEquals(l, source)) ?? source;
            return (TradosTerminology.SearchText(t => provider.Search(t, source, destination, 100, SearchMode.Normal, false), text.Trim()) ?? new List<SearchResult>()).Where(r => r != null).Select(r => r.Id).Distinct().ToList();
        }

        private static Dictionary<string, object> Outcome(bool saved, Dictionary<string, object> entry, string message) =>
            new Dictionary<string, object> { ["saved"] = saved, ["entry"] = entry, ["message"] = message };

        private void Editable(Termbase termbase, ITerminologyProvider provider)
        {
            string path = TradosTerminology.LocalPath(termbase);
            string reason = TradosTermbaseEditor.WhyNotEditable(provider, path == null);
            if (reason != null)
            {
                throw new InvalidOperationException("Trados' termbase editor cannot change termbase " + termbase.Name + " because " + reason + ".");
            }
            if (path != null)
            {
                Backup(termbase.Name, path);
            }
        }

        /// <summary>
        /// A new entry in Trados' termbase editor, with the source (and target) term filled in; or the term added to an
        /// entry the duplicate check found (existingId). Once the user closed the editor the termbase is read again: the
        /// result is the entry as saved, or saved: false with the reason. UI thread (a modal window).
        /// </summary>
        public Dictionary<string, object> AddInTrados(System.Windows.Forms.IWin32Window owner, Termbase termbase, ITerminologyProvider provider, string sourceLanguage, string targetLanguage, string source, string target, int existingId)
        {
            if (string.IsNullOrWhiteSpace(source))
            {
                throw new InvalidOperationException("No term was given.");
            }
            Entry existing = existingId > 0 ? provider.GetEntry(existingId) ?? throw new InvalidOperationException("Entry " + existingId + " is not in the termbase any more.") : null;
            string before = existing != null ? (string)Describe(existing)["signature"] : null;
            var known = new HashSet<int>(TermIds(provider, source, sourceLanguage));
            Editable(termbase, provider);
            TradosTermbaseEditor editor = TradosTermbaseEditor.Run(owner, provider, TradosTermbaseEditor.Culture(provider, sourceLanguage), TradosTermbaseEditor.Culture(provider, targetLanguage), "Add entry: " + termbase.Name, viewer =>
            {
                if (existing != null)
                {
                    viewer.AddAndEditTerm(existing, source.Trim(), target?.Trim() ?? string.Empty);
                }
                else
                {
                    viewer.AddTerm(source.Trim(), target?.Trim() ?? string.Empty);
                }
            });
            _terminology.Forget(provider);
            Fresh(provider, 0, read: false);
            int id = existing?.Id ?? TermIds(provider, source, sourceLanguage).FirstOrDefault(i => !known.Contains(i));
            if (id == 0 && editor.Selected != null && editor.Selected.Id > 0 && !known.Contains(editor.Selected.Id))
            {
                id = editor.Selected.Id;
            }
            if (id == 0)
            {
                return Outcome(false, null, editor.Saved
                    ? "Trados reported a change, but the termbase has no new entry with \u201c" + source.Trim() + "\u201d. Check it in the Termbase Viewer or MultiTerm."
                    : "No entry was added: the editor was closed without saving.");
            }
            Dictionary<string, object> entry = Entry(termbase, provider, id);
            if (existing != null && (string)entry["signature"] == before)
            {
                return Outcome(false, entry, editor.Saved ? "Trados reported a save, but entry " + id + " reads as before." : "Entry " + id + " was not changed: the editor was closed without saving.");
            }
            MartellLog.Info("termbase", existing != null ? "Term added to a termbase entry in Trados' editor" : "Termbase entry added in Trados' editor", new { termbase = termbase.Name, entry = id });
            return Outcome(true, entry, null);
        }

        /// <summary>An entry opened in Trados' termbase editor; afterwards read again, as for AddInTrados. UI thread.</summary>
        public Dictionary<string, object> EditInTrados(System.Windows.Forms.IWin32Window owner, Termbase termbase, ITerminologyProvider provider, int entryId, string sourceLanguage, string targetLanguage)
        {
            Entry entry = provider.GetEntry(entryId) ?? throw new InvalidOperationException("Entry " + entryId + " is not in the termbase any more.");
            string before = (string)Describe(entry)["signature"];
            Editable(termbase, provider);
            TradosTermbaseEditor editor = TradosTermbaseEditor.Run(owner, provider, TradosTermbaseEditor.Culture(provider, sourceLanguage), TradosTermbaseEditor.Culture(provider, targetLanguage), "Edit entry " + entryId + ": " + termbase.Name, viewer => viewer.EditTerm(entry));
            _terminology.Forget(provider);
            Fresh(provider, 0, read: false);
            Dictionary<string, object> now = Entry(termbase, provider, entryId);
            if ((string)now["signature"] == before)
            {
                return Outcome(false, now, editor.Saved ? "Trados reported a save, but entry " + entryId + " reads as before." : "Entry " + entryId + " was not changed: the editor was closed without saving.");
            }
            MartellLog.Info("termbase", "Termbase entry edited in Trados' editor", new { termbase = termbase.Name, entry = entryId });
            return Outcome(true, now, null);
        }

        /// <summary>Deletes a local termbase entry if it is still the revision the user opened. Worker thread.</summary>
        public void Delete(Termbase termbase, ITerminologyProvider provider, int entryId, string revision)
        {
            string path = Writable(termbase, provider);
            string xml = Current(path, entryId, revision, "The entry changed in the termbase after you opened it. Reload it and try again.");
            Backup(termbase.Name, path);
            MultiTermEntries.Delete(path, entryId, xml);
            _terminology.Forget(provider);
            // Opened again: searches no longer find the deleted entry.
            provider.Uninitialize();
            provider.Initialize();
            MartellLog.Info("termbase", "Termbase entry deleted", new { termbase = termbase.Name, entry = entryId });
        }

        private static string Writable(Termbase termbase, ITerminologyProvider provider)
        {
            string path = TradosTerminology.LocalPath(termbase);
            string reason = WhyNotEditable(path, provider);
            if (reason != null)
            {
                throw new InvalidOperationException("Fidelis cannot change termbase " + termbase.Name + " because " + reason + ". Use Open in MultiTerm.");
            }
            return path;
        }

        internal const int BackupsPerTermbase = 5;

        /// <summary>Where termbase backups go, one folder per termbase (the tests use a folder of their own).</summary>
        internal static string BackupRoot { get; set; } = Path.Combine(MartellLog.AppDataFolder, "backups", "termbases");

        /// <summary>A copy of the termbase file before its first change in this Trados session; the newest five are kept.</summary>
        private void Backup(string name, string path)
        {
            lock (_backedUp)
            {
                if (!_backedUp.Add(path))
                {
                    return;
                }
            }
            BackupNow(name, path);
        }

        /// <summary>A copy of the termbase file now (before a synchronization); returns its path. The newest five are kept.</summary>
        private string BackupNow(string name, string path)
        {
            lock (_backedUp)
            {
                _backedUp.Add(path);
            }
            string folder = Path.Combine(BackupRoot, string.Concat((string.IsNullOrEmpty(name) ? Path.GetFileNameWithoutExtension(path) : name).Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '_' : c)));
            Directory.CreateDirectory(folder);
            string copy = Path.Combine(folder, DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + " " + Path.GetFileName(path));
            File.Copy(path, copy, false);
            foreach (string old in Directory.GetFiles(folder).OrderByDescending(Path.GetFileName, StringComparer.Ordinal).Skip(BackupsPerTermbase))
            {
                try
                {
                    File.Delete(old);
                }
                catch (IOException)
                {
                    // In use: deleted after a later change.
                }
            }
            return copy;
        }

        /// <summary>
        /// The whole termbase as MultiTerm XML (MTF). A local termbase: Trados' own export (ITerminologyExport). A
        /// GroupShare termbase: Trados' GroupShare provider has no export, so its entries are read through the provider
        /// (EntriesMtf), with Trados' GroupShare login and the user's rights. expected: the number of entries Trados
        /// counts in the termbase (null when it gives none); the page refuses a read with fewer. Read-only. Worker thread.
        /// </summary>
        public static Dictionary<string, object> Dump(Termbase termbase, ITerminologyProvider provider)
        {
            bool server = TradosTerminology.LocalPath(termbase) == null;
            if (server && TradosProviderInternals.Permission(provider, "CanExport") == false)
            {
                throw new InvalidOperationException("Your GroupShare rights on termbase " + termbase.Name + " do not include exporting it. Ask its GroupShare administrator for the export right.");
            }
            int? expected = TradosProviderInternals.EntryCount(provider);
            bool native = provider is ITerminologyExport;
            string mtf = native ? Exported(termbase, (ITerminologyExport)provider) : EntriesMtf(termbase.Name, provider, expected);
            return new Dictionary<string, object> { ["mtf"] = mtf, ["expected"] = expected, ["via"] = native ? "export" : "entries" };
        }

        /// <summary>Entries the search of each language index asks for: more than any termbase has, so it lists them all.</summary>
        internal const int AllEntries = 100000;

        private static Entry TryEntry(ITerminologyProvider provider, int id)
        {
            try
            {
                return provider.GetEntry(id);
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                // No entry with this number (or it could not be read): the count check below tells.
                return null;
            }
        }

        /// <summary>
        /// Every entry of a termbase read through Trados' provider, as MultiTerm XML: the entries the search of each
        /// language index lists, each read in full (fields, terms, history). When Trados counts more entries than the
        /// search listed (an entry without terms, a hitlist limit of the server), the missing ones are looked for by
        /// number; a read still short of the count is refused, never returned incomplete. Worker thread.
        /// </summary>
        internal static string EntriesMtf(string name, ITerminologyProvider provider, int? expected)
        {
            IList<ILanguage> languages = provider.GetLanguages() ?? new List<ILanguage>();
            var ids = new SortedSet<int>();
            foreach (ILanguage language in languages)
            {
                ILanguage other = languages.FirstOrDefault(l => !ReferenceEquals(l, language)) ?? language;
                foreach (SearchResult result in provider.Search("*", language, other, AllEntries, SearchMode.Normal, false) ?? new List<SearchResult>())
                {
                    if (result != null)
                    {
                        ids.Add(result.Id);
                    }
                }
            }
            var entries = new SortedDictionary<int, Entry>();
            foreach (int id in ids)
            {
                Entry entry = provider.GetEntry(id);
                if (entry != null)
                {
                    entries[id] = entry;
                }
            }
            if (expected.HasValue && entries.Count < expected.Value)
            {
                int last = Math.Max(ids.Count > 0 ? ids.Max : 0, expected.Value) * 2 + 1000;
                for (int id = 1; id <= last && entries.Count < expected.Value; id++)
                {
                    if (!entries.ContainsKey(id) && TryEntry(provider, id) is Entry entry)
                    {
                        entries[id] = entry;
                    }
                }
            }
            if (expected.HasValue && entries.Count < expected.Value)
            {
                throw new InvalidOperationException("Trados read " + entries.Count + " of the " + expected.Value + " entries of termbase " + name + ", so nothing was exported: the export would be incomplete.");
            }
            var root = new XElement("mtf", entries.Values.Select(Concept));
            return "<?xml version=\"1.0\" encoding=\"UTF-16\"?>" + Environment.NewLine + root;
        }

        private static string XmlText(string value) => new string((value ?? string.Empty).Where(c => System.Xml.XmlConvert.IsXmlChar(c) || char.IsSurrogate(c)).ToArray());

        /// <summary>
        /// A field value as MultiTerm XML has it: Trados' provider gives a field's content as XML, inline markup and
        /// all (a cross reference: &lt;xref Tlink="English:printer"&gt;printer&lt;/xref&gt;); a value that is not XML is text.
        /// </summary>
        private static object[] FieldContent(string value)
        {
            string text = XmlText(value);
            if (text.IndexOf('<') >= 0 || text.IndexOf('&') >= 0)
            {
                try
                {
                    return XElement.Parse("<v>" + text + "</v>").Nodes().ToArray<object>();
                }
                catch (System.Xml.XmlException)
                {
                    // "R&D", "a < b": text.
                }
            }
            return new object[] { text };
        }

        private static IEnumerable<XElement> Descrips(IEnumerable<EntryField> fields) =>
            (fields ?? Enumerable.Empty<EntryField>()).Select(f => new XElement("descripGrp", new XElement("descrip", new XAttribute("type", XmlText(f.Name)), FieldContent(f.Value)), Descrips(f.Fields)));

        private static IEnumerable<XElement> Transacs(IEnumerable<EntryTransaction> transactions) =>
            (transactions ?? Enumerable.Empty<EntryTransaction>()).Select(t => new XElement("transacGrp",
                new XElement("transac", new XAttribute("type", t.Type.ToString().ToLowerInvariant()), XmlText(t.Name)),
                new XElement("date", t.Date.ToString("s", CultureInfo.InvariantCulture))));

        /// <summary>An entry as MultiTerm XML writes it (conceptGrp), from the entry Trados' provider read.</summary>
        internal static XElement Concept(Entry entry) =>
            new XElement("conceptGrp",
                new XElement("concept", entry.Id),
                Transacs(entry.Transactions),
                Descrips(entry.Fields),
                (entry.Languages ?? new List<EntryLanguage>()).Select(l => new XElement("languageGrp",
                    new XElement("language", new XAttribute("type", XmlText(l.Name)), new XAttribute("lang", (l.Locale?.Name ?? string.Empty).ToUpperInvariant())),
                    Descrips(l.Fields),
                    (l.Terms ?? new List<EntryTerm>()).Select(t => new XElement("termGrp", new XElement("term", XmlText(t.Value)), Transacs(t.Transactions), Descrips(t.Fields))))));

        /// <summary>Why Trados' own provider cannot delete entries of this GroupShare termbase (null: it can, with the rights below).</summary>
        internal static string WhyNotDeletableInTrados(ITerminologyProvider provider)
        {
            if (provider.IsReadOnly)
            {
                return "Trados opens it read-only: your GroupShare rights on this termbase allow reading only";
            }
            if (!TradosProviderInternals.CanDelete(provider))
            {
                return "Trados' provider for it has no delete";
            }
            IReadOnlyList<(string label, bool remove)> rights = TradosProviderInternals.IndexRights(provider);
            return rights.Count > 0 && rights.All(r => !r.remove) ? "your GroupShare rights on this termbase do not allow removing terms" : null;
        }

        /// <summary>
        /// Deletes a GroupShare entry through Trados' own GroupShare provider, the delete of Trados' Termbase Viewer
        /// (with Trados' login; GroupShare checks the user's rights), if it is still the entry the user saw (expected: its
        /// signature) and the user may remove terms in each of its languages. Read back afterwards: an entry still there
        /// is reported, not taken as deleted. GroupShare termbases have no file Fidelis could back up. Worker thread.
        /// </summary>
        public Dictionary<string, object> DeleteInTrados(Termbase termbase, ITerminologyProvider provider, int entryId, string expected)
        {
            string reason = WhyNotDeletableInTrados(provider);
            if (reason != null)
            {
                throw new InvalidOperationException("Entry " + entryId + " was not deleted: " + reason + ".");
            }
            Dictionary<string, object> now = Fresh(provider, entryId);
            if ((string)now["signature"] != expected)
            {
                throw new InvalidOperationException("The entry changed in the termbase after you opened it. Reload it and try again.");
            }
            var languages = ((List<Dictionary<string, object>>)now["languages"]).Select(l => (string)l["name"]).ToList();
            List<string> refused = TradosProviderInternals.IndexRights(provider).Where(r => !r.remove && languages.Contains(r.label, StringComparer.OrdinalIgnoreCase)).Select(r => r.label).ToList();
            if (refused.Count > 0)
            {
                throw new InvalidOperationException("Entry " + entryId + " was not deleted: your GroupShare rights do not allow removing " + string.Join(", ", refused) + " terms.");
            }
            string term = languages.Count > 0 ? ((List<Dictionary<string, object>>)((List<Dictionary<string, object>>)now["languages"])[0]["terms"]).Select(t => (string)t["value"]).FirstOrDefault() : null;
            TradosProviderInternals.DeleteEntry(provider, entryId, TradosTermbaseEditor.Culture(provider, languages.FirstOrDefault()), TradosTermbaseEditor.Culture(provider, languages.Skip(1).FirstOrDefault() ?? languages.FirstOrDefault()));
            _terminology.Forget(provider);
            bool still;
            try
            {
                Fresh(provider, 0, read: false);
                still = TryEntry(provider, entryId) != null || (term != null && TermIds(provider, term, languages[0]).Contains(entryId));
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                throw new InvalidOperationException("Trados deleted entry " + entryId + ", but the termbase could not be read again to confirm it: " + ex.Message, ex);
            }
            if (still)
            {
                throw new InvalidOperationException("Trados reported entry " + entryId + " as deleted, but it is still in termbase " + termbase.Name + ". Check it in the Termbase Viewer or MultiTerm.");
            }
            MartellLog.Info("termbase", "GroupShare termbase entry deleted through Trados", new { termbase = termbase.Name, entry = entryId });
            return new Dictionary<string, object> { ["deleted"] = true };
        }

        private static string Exported(Termbase termbase, ITerminologyExport export)
        {
            string file = Path.Combine(Path.GetTempPath(), "fidelis-export-" + Guid.NewGuid().ToString("N") + ".xml");
            try
            {
                export.Export(TerminologyExportType.MTF, file);
                if (!File.Exists(file))
                {
                    throw new InvalidOperationException("Trados' export of termbase " + termbase.Name + " wrote no file.");
                }
                // The export is UTF-16 with a byte order mark; ReadAllText reads it by the mark.
                return File.ReadAllText(file);
            }
            finally
            {
                try
                {
                    File.Delete(file);
                }
                catch (IOException)
                {
                    // In %TEMP%: removed with the next clean-up.
                }
            }
        }

        /// <summary>
        /// The entries of an uploaded termbase file (.sdltb) as MultiTerm XML: written to a folder of its own in %TEMP%,
        /// read through Trados' provider as any local termbase, and deleted again. Worker thread.
        /// </summary>
        public static string DumpFile(byte[] data)
        {
            string folder = Path.Combine(Path.GetTempPath(), "fidelis-upload-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            string path = Path.Combine(folder, "Uploaded termbase.sdltb");
            ITerminologyProvider provider = null;
            try
            {
                File.WriteAllBytes(path, data);
                var termbase = new LocalTermbase(path);
                provider = new TradosTerminology().Open(termbase);
                return (string)Dump(termbase, provider)["mtf"];
            }
            finally
            {
                if (provider != null)
                {
                    provider.Uninitialize();
                    TerminologyProviderManager.Instance.RemoveTerminologyProvider(provider.Uri);
                }
                try
                {
                    Directory.Delete(folder, true);
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // Still open by MultiTerm's engine: removed with the next clean-up of %TEMP%.
                }
            }
        }

        private static object Com(object target, string name, BindingFlags kind, params object[] args) => target.GetType().InvokeMember(name, kind, null, target, args);

        /// <summary>
        /// An Excel 97–2003 workbook (.xls) converted to .xlsx by Microsoft Excel (opened read-only, hidden, in a folder
        /// of its own in %TEMP%), so it is read as any .xlsx. Without Excel, the reason. Worker thread.
        /// </summary>
        public static byte[] ConvertWorkbook(byte[] data)
        {
            Type type = Type.GetTypeFromProgID("Excel.Application") ?? throw new InvalidOperationException("Microsoft Excel is not installed on this computer, so Fidelis cannot read an .xls file: save it as .xlsx (or .csv) and upload that.");
            string folder = Path.Combine(Path.GetTempPath(), "fidelis-upload-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            string xls = Path.Combine(folder, "upload.xls"), xlsx = Path.Combine(folder, "upload.xlsx");
            object excel = null;
            try
            {
                File.WriteAllBytes(xls, data);
                excel = Activator.CreateInstance(type);
                // Excel opened through automation runs a workbook's macros unless told not to: 3 is
                // msoAutomationSecurityForceDisable (an uploaded file's macros never run), events off as well.
                Com(excel, "AutomationSecurity", BindingFlags.SetProperty, 3);
                Com(excel, "EnableEvents", BindingFlags.SetProperty, false);
                Com(excel, "DisplayAlerts", BindingFlags.SetProperty, false);
                object books = Com(excel, "Workbooks", BindingFlags.GetProperty);
                // UpdateLinks 0, ReadOnly true; saved as 51 (xlOpenXMLWorkbook).
                object book = Com(books, "Open", BindingFlags.InvokeMethod, xls, 0, true);
                Com(book, "SaveAs", BindingFlags.InvokeMethod, xlsx, 51);
                Com(book, "Close", BindingFlags.InvokeMethod, false);
                return File.ReadAllBytes(xlsx);
            }
            finally
            {
                if (excel != null)
                {
                    try
                    {
                        Com(excel, "Quit", BindingFlags.InvokeMethod);
                    }
                    catch (Exception ex) when (ex is TargetInvocationException || ex is COMException)
                    {
                        // Excel closes with its last reference.
                    }
                    Marshal.FinalReleaseComObject(excel);
                }
                try
                {
                    Directory.Delete(folder, true);
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // Removed with the next clean-up of %TEMP%.
                }
            }
        }

        /// <summary>
        /// A copy of a local termbase file (.sdltb), the native backup, into a folder; never over an existing file.
        /// A GroupShare termbase has no file Fidelis can reach. Worker thread.
        /// </summary>
        public static Dictionary<string, object> CopyFile(Termbase termbase, string folder)
        {
            string path = TradosTerminology.LocalPath(termbase) ?? throw new InvalidOperationException("Termbase " + termbase.Name + " is on a GroupShare server: there is no termbase file Fidelis can copy. Export its terminology (MultiTerm XML, TBX, Excel or CSV) instead.");
            if (!File.Exists(path))
            {
                throw new InvalidOperationException("The termbase file is not reachable: " + path);
            }
            string target = (folder ?? string.Empty).Trim();
            if (target.Length == 0 || !Path.IsPathRooted(target))
            {
                throw new ArgumentException("Choose a full folder path for the copy.");
            }
            Directory.CreateDirectory(target);
            string name = Path.GetFileNameWithoutExtension(path), extension = Path.GetExtension(path), copy = Path.Combine(target, name + extension);
            for (int n = 2; File.Exists(copy); n++)
            {
                copy = Path.Combine(target, name + " (" + n + ")" + extension);
            }
            File.Copy(path, copy, false);
            MartellLog.Info("termbase", "Termbase file copied", new { termbase = termbase.Name });
            return new Dictionary<string, object> { ["path"] = copy };
        }

        /// <summary>One entry of an approved synchronization: its changes, or its deletion.</summary>
        internal sealed class SyncEdit
        {
            public int EntryId { get; set; }
            /// <summary>The entry's terms per language at the comparison: changed only if it still has them.</summary>
            public Dictionary<string, List<string>> Terms { get; set; } = new Dictionary<string, List<string>>();
            public bool Delete { get; set; }
            public List<TermbaseEntryXml.Change> Changes { get; set; } = new List<TermbaseEntryXml.Change>();
        }

        internal static Dictionary<string, List<string>> TermsOf(string xml) =>
            XElement.Parse(xml).Elements("languageGrp").GroupBy(l => (string)l.Element("language")?.Attribute("type") ?? string.Empty, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.SelectMany(l => l.Elements("termGrp")).Select(t => (string)t.Element("term") ?? string.Empty).OrderBy(t => t, StringComparer.Ordinal).ToList(), StringComparer.OrdinalIgnoreCase);

        internal static bool SameTerms(Dictionary<string, List<string>> now, Dictionary<string, List<string>> expected) =>
            expected.Count == now.Count
            && expected.All(e => now.TryGetValue(e.Key, out List<string> terms) && terms.SequenceEqual(e.Value.OrderBy(t => t, StringComparer.Ordinal), StringComparer.Ordinal));

        /// <summary>
        /// Applies an approved synchronization to a local termbase: a fresh copy of the termbase file first; each entry
        /// changed or deleted only if it still has the terms it had at the comparison (a failure does not stop the
        /// others); new entries through Trados' import; each result read back. Worker thread.
        /// </summary>
        public Dictionary<string, object> ApplySync(Termbase termbase, ITerminologyProvider provider, IReadOnlyList<SyncEdit> edits, string additionsMtf, IReadOnlyList<string> additionTerms, string additionLanguage)
        {
            bool local = TradosTerminology.LocalPath(termbase) != null;
            if ((edits?.Count ?? 0) > 0 && !local)
            {
                throw new InvalidOperationException("Termbase " + termbase.Name + " is on GroupShare: the Trados SDK has no way to change or delete its entries in bulk, and MultiTerm's object model reaches GroupShare only with your GroupShare password. Apply only the new entries, or make the changes in MultiTerm.");
            }
            string backup = local ? BackupNow(termbase.Name, Writable(termbase, provider)) : null;
            var results = new List<Dictionary<string, object>>();
            Dictionary<string, object> Result(int id, string outcome, string message) => new Dictionary<string, object> { ["entryId"] = id, ["outcome"] = outcome, ["message"] = message };
            if ((edits?.Count ?? 0) > 0)
            {
                MultiTermEntries.Batch<object>(TradosTerminology.LocalPath(termbase), session =>
                {
                    foreach (SyncEdit edit in edits)
                    {
                        try
                        {
                            string xml = session.Read(edit.EntryId);
                            if (!SameTerms(TermsOf(xml), edit.Terms))
                            {
                                results.Add(Result(edit.EntryId, "skipped", "The entry changed in the termbase after the comparison: compare again."));
                                continue;
                            }
                            if (edit.Delete)
                            {
                                session.Delete(edit.EntryId, xml);
                                results.Add(Result(edit.EntryId, "deleted", null));
                                continue;
                            }
                            string saved = session.Save(edit.EntryId, xml, TermbaseEntryXml.Apply(xml, edit.Changes));
                            results.Add(saved == xml ? Result(edit.EntryId, "failed", "MultiTerm saved the entry unchanged.") : Result(edit.EntryId, "updated", null));
                        }
                        catch (Exception ex)
                        {
                            results.Add(Result(edit.EntryId, "failed", ex.InnerException?.Message ?? ex.Message));
                        }
                    }
                    return null;
                });
            }
            var added = new List<int>();
            string additionsMessage = null;
            if (additionTerms != null && additionTerms.Count > 0)
            {
                (added, additionsMessage) = ImportEntries(provider, additionsMtf, additionTerms, additionLanguage);
            }
            _terminology.Forget(provider);
            provider.Uninitialize();
            provider.Initialize();
            MartellLog.Info("termbase", "Termbase synchronized", new { termbase = termbase.Name, updated = results.Count(r => (string)r["outcome"] == "updated"), deleted = results.Count(r => (string)r["outcome"] == "deleted"), notDone = results.Count(r => (string)r["outcome"] != "updated" && (string)r["outcome"] != "deleted"), added = added.Count, requested = additionTerms?.Count ?? 0 });
            return new Dictionary<string, object> { ["results"] = results, ["added"] = added, ["additionsMessage"] = additionsMessage, ["backup"] = backup };
        }

        /// <summary>
        /// New entries through Trados' import (ITerminologyImport, MTF), counted by reading the termbase again: an entry
        /// counts as added only when its first term is found in an entry that was not there before. Local and GroupShare.
        /// </summary>
        internal static (List<int> added, string message) ImportEntries(ITerminologyProvider provider, string mtf, IReadOnlyList<string> firstTerms, string language)
        {
            if (!(provider is ITerminologyImport import))
            {
                return (new List<int>(), "Trados' terminology provider for this termbase has no import: add new entries in Trados' termbase editor or MultiTerm.");
            }
            var before = new HashSet<int>(firstTerms.SelectMany(t => TermIds(provider, t, language)));
            string file = Path.Combine(Path.GetTempPath(), "fidelis-import-" + Guid.NewGuid().ToString("N") + ".xml");
            try
            {
                File.WriteAllText(file, mtf, Encoding.Unicode);
                import.Import(TerminologyImportType.MTF, file, null);
            }
            finally
            {
                try
                {
                    File.Delete(file);
                }
                catch (IOException)
                {
                    // In %TEMP%: removed with the next clean-up.
                }
            }
            provider.Uninitialize();
            provider.Initialize();
            List<int> added = firstTerms.SelectMany(t => TermIds(provider, t, language)).Distinct().Where(id => !before.Contains(id)).ToList();
            string message = added.Count >= firstTerms.Count ? null
                : added.Count == 0 ? "Trados' import reported no error, but the termbase has none of the new entries: nothing was added. Add them in Trados' termbase editor or MultiTerm."
                : "Trados' import added " + added.Count + " of " + firstTerms.Count + " new entries (read back from the termbase).";
            return (added, message);
        }

        /// <summary>MultiTerm 2024, with a local termbase opened in it (MultiTerm.exe /tb, as its file type does).</summary>
        public static void OpenInMultiTerm(Termbase termbase)
        {
            string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Trados\MultiTerm\MultiTerm17\MultiTerm.exe");
            if (!File.Exists(exe))
            {
                throw new InvalidOperationException("MultiTerm 2024 is not installed on this computer.");
            }
            string path = TradosTerminology.LocalPath(termbase);
            // A quote in the path would end the argument early: such a path is refused, not passed on.
            if (path != null && path.IndexOf('"') >= 0)
            {
                throw new InvalidOperationException("The termbase path cannot be passed to MultiTerm: " + path);
            }
            Process.Start(new ProcessStartInfo(exe, path != null ? "/tb \"" + path + "\"" : string.Empty) { UseShellExecute = false });
        }
    }

    /// <summary>
    /// What Trados' own termbase providers do beyond the Trados SDK, which has no delete, no rights and no entry count:
    /// the interface behind Trados' Termbase Viewer (ITermbaseViewerTerminologyProvider in Sdl.TranslationStudio.Terminology:
    /// DeleteEntry, AccessPermissions) and the entry count of the local and GroupShare providers. Not part of the SDK,
    /// so reached by reflection: after a Trados update that changes them Fidelis reports it instead of failing to load.
    /// </summary>
    internal static class TradosProviderInternals
    {
        private const string ViewerInterface = "Sdl.TranslationStudio.Terminology.TermbaseViewer.ITermbaseViewerTerminologyProvider";

        /// <summary>
        /// Trados' own provider: TerminologyProviderManager hands out the SDK's adapter around it
        /// (Core.Adapters.InternalToPublic, which keeps it in a field).
        /// </summary>
        private static object Inner(ITerminologyProvider provider)
        {
            if (provider == null || provider.GetType().GetInterface(ViewerInterface) != null)
            {
                return provider;
            }
            for (Type type = provider.GetType(); type != null; type = type.BaseType)
            {
                foreach (FieldInfo field in type.GetFields(BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.DeclaredOnly))
                {
                    object value = field.GetValue(provider);
                    if (value != null && value.GetType().GetInterface(ViewerInterface) != null)
                    {
                        return value;
                    }
                }
            }
            return null;
        }

        private static Type Viewer(object inner) => inner?.GetType().GetInterface(ViewerInterface);

        private static object Call(object target, MethodInfo method, params object[] args)
        {
            try
            {
                return method.Invoke(target, args);
            }
            catch (TargetInvocationException ex) when (ex.InnerException != null)
            {
                System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(ex.InnerException).Throw();
                throw;
            }
        }

        private static object Property(object target, string name) => target?.GetType().GetProperty(name)?.GetValue(target);

        /// <summary>The number of entries Trados counts in the termbase; null when its provider gives none or it cannot be read.</summary>
        internal static int? EntryCount(ITerminologyProvider provider)
        {
            try
            {
                object inner = Inner(provider);
                Type type = inner?.GetType();
                // GroupShare: ServerBasedTerminologyProvider.TermbaseGetEntriesCount (internal); local: FileBasedTerminologyProvider.GetEntriesIDs.
                MethodInfo count = type?.GetMethod("TermbaseGetEntriesCount", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic, null, Type.EmptyTypes, null);
                if (count != null && count.ReturnType == typeof(int))
                {
                    return (int)Call(inner, count);
                }
                MethodInfo ids = type?.GetMethod("GetEntriesIDs", Type.EmptyTypes);
                return ids != null && Call(inner, ids) is System.Collections.ICollection list ? list.Count : (int?)null;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                MartellLog.Warning("termbase", "Trados' entry count of a termbase could not be read", ex);
                return null;
            }
        }

        /// <summary>A local termbase's entry numbers (FileBasedTerminologyProvider.GetEntriesIDs, internal); null for GroupShare or when not readable.</summary>
        internal static List<int> EntryIds(ITerminologyProvider provider)
        {
            try
            {
                object inner = Inner(provider);
                MethodInfo ids = inner?.GetType().GetMethod("GetEntriesIDs", Type.EmptyTypes);
                return ids != null && Call(inner, ids) is IEnumerable<int> list ? list.ToList() : null;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                MartellLog.Warning("termbase", "Trados' entry numbers of a local termbase could not be read", ex);
                return null;
            }
        }

        private static object Permissions(ITerminologyProvider provider)
        {
            object inner = Inner(provider);
            return Viewer(inner)?.GetProperty("AccessPermissions")?.GetValue(inner);
        }

        /// <summary>A right of the user on a GroupShare termbase as Trados has it (CanExport, EntryLevelWrite); null: not known.</summary>
        internal static bool? Permission(ITerminologyProvider provider, string name)
        {
            try
            {
                return Property(Permissions(provider), name) as bool?;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                MartellLog.Warning("termbase", "Trados' rights on a termbase could not be read", ex);
                return null;
            }
        }

        /// <summary>The user's right to remove terms, per language index (as Trados has it for a GroupShare termbase); empty: not known.</summary>
        internal static IReadOnlyList<(string label, bool remove)> IndexRights(ITerminologyProvider provider)
        {
            try
            {
                return (Property(Property(Permissions(provider), "IndexesPermissions"), "Permissions") as System.Collections.IEnumerable ?? new object[0]).Cast<object>()
                    .Select(p => (label: Property(p, "Label") as string ?? string.Empty, remove: Property(p, "Remove") as bool? ?? true)).ToList();
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                MartellLog.Warning("termbase", "Trados' rights on the languages of a termbase could not be read", ex);
                return new List<(string, bool)>();
            }
        }

        private static MethodInfo Delete(object inner) => Viewer(inner)?.GetMethod("DeleteEntry", new[] { typeof(int) });

        internal static bool CanDelete(ITerminologyProvider provider) => Delete(Inner(provider)) != null;

        /// <summary>Deletes the entry as Trados' Termbase Viewer does: the provider opened for a language pair first (InitTermbaseInfo), then DeleteEntry.</summary>
        internal static void DeleteEntry(ITerminologyProvider provider, int entryId, Sdl.Core.Globalization.CultureCode source, Sdl.Core.Globalization.CultureCode target)
        {
            object inner = Inner(provider);
            MethodInfo delete = Delete(inner) ?? throw new InvalidOperationException("Trados' provider for this termbase has no delete.");
            MethodInfo open = Viewer(inner).GetMethod("InitTermbaseInfo", new[] { typeof(Sdl.Core.Globalization.CultureCode), typeof(Sdl.Core.Globalization.CultureCode) });
            if (open != null)
            {
                Call(inner, open, source, target);
            }
            Call(inner, delete, entryId);
        }
    }

    /// <summary>
    /// Changes to a MultiTerm entry (MultiTerm XML: conceptGrp, languageGrp, termGrp, descripGrp), made by Fidelis from
    /// what the user changed. Only the parts named change; transactions, cross references and fields not named stay.
    /// </summary>
    internal static class TermbaseEntryXml
    {
        internal sealed class Change
        {
            /// <summary>setTerm, addTerm, removeTerm, setField.</summary>
            public string Op { get; set; }
            /// <summary>The language index name (as the termbase names it, e.g. "English").</summary>
            public string Language { get; set; }
            /// <summary>The term's place in its language (setTerm, removeTerm, a term field).</summary>
            public int Index { get; set; } = -1;
            /// <summary>The term as the user saw it: the change applies to it, wherever MultiTerm keeps it in the entry.</summary>
            public string Term { get; set; }
            /// <summary>setField: entry, language or term.</summary>
            public string Level { get; set; }
            public string Name { get; set; }
            public string Value { get; set; }
        }

        private static string Text(string value) => new string((value ?? string.Empty).Where(c => c >= 0x20 || c == '\t' || c == '\n' || c == '\r').ToArray()).Trim();

        private static XElement Language(XElement concept, string name) =>
            concept.Elements("languageGrp").FirstOrDefault(g => string.Equals((string)g.Element("language")?.Attribute("type"), name, StringComparison.OrdinalIgnoreCase));

        /// <summary>
        /// The term a change names: by its text (Trados' provider and MultiTerm's XML may list terms in another order),
        /// its place telling identical terms apart; by its place alone when no text is given.
        /// </summary>
        private static XElement Term(XElement concept, Change change)
        {
            List<XElement> terms = Language(concept, change.Language)?.Elements("termGrp").ToList() ?? new List<XElement>();
            if (change.Term == null)
            {
                return terms.ElementAtOrDefault(change.Index) ?? throw new InvalidOperationException("Term " + (change.Index + 1) + " of " + change.Language + " is not in the entry any more.");
            }
            List<XElement> named = terms.Where(t => (string)t.Element("term") == change.Term).ToList();
            if (named.Count == 0)
            {
                throw new InvalidOperationException("The " + change.Language + " term \u201c" + change.Term + "\u201d is not in the entry any more. Reload it and edit it again.");
            }
            XElement placed = terms.ElementAtOrDefault(change.Index);
            return placed != null && named.Contains(placed) ? placed : named[0];
        }

        /// <summary>Inserts a group after the last of the same kind, else after the anchor elements, else first.</summary>
        private static void InsertGroup(XElement parent, XElement group, params string[] after)
        {
            XElement last = parent.Elements(group.Name).LastOrDefault() ?? parent.Elements().LastOrDefault(e => after.Contains(e.Name.LocalName));
            if (last != null)
            {
                last.AddAfterSelf(group);
            }
            else
            {
                parent.AddFirst(group);
            }
        }

        public static string Apply(string xml, IEnumerable<Change> changes)
        {
            XElement concept = XElement.Parse(xml);
            if (concept.Name.LocalName != "conceptGrp")
            {
                throw new InvalidOperationException("The entry is not in MultiTerm's format.");
            }
            foreach (Change change in changes)
            {
                string value = Text(change.Value);
                switch (change.Op)
                {
                    case "setTerm":
                        if (value.Length == 0) throw new InvalidOperationException("A term cannot be empty: remove it instead.");
                        Term(concept, change).Element("term").Value = value;
                        break;
                    case "addTerm":
                        if (value.Length == 0) throw new InvalidOperationException("A term cannot be empty.");
                        // A language is added to an entry in MultiTerm: the index code it writes was not verified here.
                        XElement language = Language(concept, change.Language) ?? throw new InvalidOperationException(change.Language + " is not in the entry: add the language in MultiTerm.");
                        InsertGroup(language, new XElement("termGrp", new XElement("term", value)), "language", "descripGrp");
                        break;
                    case "removeTerm":
                        XElement term = Term(concept, change);
                        // MultiTerm keeps a language whose last term is left out of the saved entry: removed in MultiTerm.
                        if (term.Parent.Elements("termGrp").Count() == 1)
                        {
                            throw new InvalidOperationException("The last " + change.Language + " term is not removed by Fidelis: remove the language in MultiTerm, or delete the entry.");
                        }
                        term.Remove();
                        break;
                    case "setField":
                        XElement target = change.Level == "term" ? Term(concept, change)
                            : change.Level == "language" ? Language(concept, change.Language) ?? throw new InvalidOperationException(change.Language + " is not in the entry.")
                            : concept;
                        XElement field = target.Elements("descripGrp").FirstOrDefault(d => string.Equals((string)d.Element("descrip")?.Attribute("type"), change.Name, StringComparison.OrdinalIgnoreCase));
                        if (value.Length == 0)
                        {
                            field?.Remove();
                        }
                        else if (field != null)
                        {
                            field.Element("descrip").Value = value;
                        }
                        else
                        {
                            InsertGroup(target, new XElement("descripGrp", new XElement("descrip", new XAttribute("type", change.Name), value)), "concept", "system", "language", "term");
                        }
                        break;
                    default:
                        throw new InvalidOperationException("Unknown change: " + change.Op + ".");
                }
            }
            return concept.ToString(SaveOptions.DisableFormatting);
        }
    }

    /// <summary>
    /// Local termbase entries read, saved and deleted with MultiTerm's object model (TMO), which Trados installs with
    /// the termbase engine it uses itself (Common Files\Trados\MultiTerm17). In Trados' process, one operation at a
    /// time on a thread of its own (TMO is an apartment-threaded COM server). Only existing entries are changed: TMO
    /// fails in native code saving a new entry, so new entries are added in MultiTerm. An entry is saved or deleted only
    /// while it is locked and still the XML Fidelis read (expected), and it is unlocked again afterwards.
    /// </summary>
    internal static class MultiTermEntries
    {
        // Sdl.MultiTerm.TMO.Interop ApplicationClass.
        private static readonly Guid ApplicationClass = new Guid("88643852-a285-4061-b9bd-def3c569f42a");
        private static readonly object Gate = new object();

        /// <summary>Why entries cannot be changed on this computer (null: they can).</summary>
        public static string Unavailable()
        {
            using (Microsoft.Win32.RegistryKey key = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey(@"CLSID\{" + ApplicationClass + "}"))
            {
                return key == null ? "MultiTerm's termbase object model is not installed on this computer" : null;
            }
        }

        public static string Read(string path, int entryId) => Open(path, false, termbase => new Session(termbase).Read(entryId));

        /// <summary>Saves xml as the entry if it is still expectedXml; returns the entry as MultiTerm saved it.</summary>
        public static string Save(string path, int entryId, string expectedXml, string xml) => Open(path, true, termbase => new Session(termbase).Save(entryId, expectedXml, xml));

        public static void Delete(string path, int entryId, string expectedXml) => Open<object>(path, true, termbase =>
        {
            new Session(termbase).Delete(entryId, expectedXml);
            return null;
        });

        /// <summary>Many reads and changes on one connection to the termbase (a synchronization). work runs on MultiTerm's thread.</summary>
        public static T Batch<T>(string path, Func<Session, T> work) => Open(path, true, termbase => work(new Session(termbase)));

        /// <summary>The termbase as one operation sees it: entries read, saved and deleted as Read, Save and Delete do.</summary>
        internal sealed class Session
        {
            private readonly Tmo.Termbase _termbase;

            internal Session(Tmo.Termbase termbase)
            {
                _termbase = termbase;
            }

            public string Read(int entryId) => Item(_termbase, entryId).Content.Content;

            public string Save(int entryId, string expectedXml, string xml)
            {
                Tmo.Entry entry = Item(_termbase, entryId);
                Locked(entry, expectedXml, "The entry changed in the termbase while it was being saved. Reload it and edit it again.", () =>
                {
                    entry.Content.Content = xml;
                    entry.Save();
                });
                return Item(_termbase, entryId).Content.Content;
            }

            public void Delete(int entryId, string expectedXml)
            {
                Tmo.Entry entry = Item(_termbase, entryId);
                if (!entry.CanDelete())
                {
                    throw new InvalidOperationException("MultiTerm does not allow deleting this entry.");
                }
                // Delete() locks the entry itself (it refuses an entry Fidelis locked): checked unlocked and unchanged just before.
                NotLocked(entry);
                if (entry.Content.Content != expectedXml)
                {
                    throw new InvalidOperationException("The entry changed in the termbase. Reload it and try again.");
                }
                entry.Delete();
            }
        }

        private static void NotLocked(Tmo.Entry entry)
        {
            if (!string.IsNullOrEmpty(entry.LockedBy))
            {
                throw new InvalidOperationException("The entry is being edited by " + entry.LockedBy + " (since " + entry.LockedDate.ToString("g", CultureInfo.CurrentCulture) + "). Try again when it is saved.");
            }
        }

        private static Tmo.Entry Item(Tmo.Termbase termbase, int entryId) =>
            termbase.Entries.Item(entryId) ?? throw new InvalidOperationException("Entry " + entryId + " is not in the termbase any more.");

        private static void Locked(Tmo.Entry entry, string expectedXml, string changed, Action change)
        {
            NotLocked(entry);
            entry.LockEntry(Tmo.MtLockingState.mtLock);
            try
            {
                if (entry.Content.Content != expectedXml)
                {
                    throw new InvalidOperationException(changed);
                }
                change();
            }
            finally
            {
                try
                {
                    entry.LockEntry(Tmo.MtLockingState.mtUnlock);
                }
                catch (COMException)
                {
                    // Deleted, or already unlocked by the save.
                }
            }
        }

        private static T Open<T>(string path, bool write, Func<Tmo.Termbase, T> work)
        {
            lock (Gate)
            {
                T result = default(T);
                Exception error = null;
                var thread = new Thread(() =>
                {
                    try
                    {
                        result = Run(path, write, work);
                    }
                    catch (Exception ex)
                    {
                        error = ex;
                    }
                }) { IsBackground = true, Name = "Fidelis MultiTerm" };
                thread.SetApartmentState(ApartmentState.STA);
                thread.Start();
                thread.Join();
                if (error is InvalidOperationException)
                {
                    throw error;
                }
                if (error != null)
                {
                    throw new InvalidOperationException("MultiTerm: " + (error.InnerException?.Message ?? error.Message), error);
                }
                return result;
            }
        }

        private static T Run<T>(string path, bool write, Func<Tmo.Termbase, T> work)
        {
            path = Path.GetFullPath(path);
            if (!File.Exists(path))
            {
                throw new InvalidOperationException("The termbase file is not there: " + path);
            }
            var application = (Tmo.Application)Activator.CreateInstance(Type.GetTypeFromCLSID(ApplicationClass, true));
            Tmo.TermbaseRepository repository = application.LocalRepository;
            repository.Connect("", "");
            Tmo.Termbase termbase = null;
            bool added = false;
            try
            {
                termbase = Find(repository, path);
                if (termbase == null)
                {
                    // Opened for this operation only; taken off MultiTerm's list again afterwards (the file stays).
                    repository.Termbases.Add(path, "", "");
                    added = true;
                    termbase = Find(repository, path) ?? throw new InvalidOperationException("MultiTerm could not open the termbase.");
                }
                if (write && (termbase.IsReadOnly || !termbase.AccessPermissions.EntryLevelWrite))
                {
                    throw new InvalidOperationException("MultiTerm opens this termbase without write access to its entries.");
                }
                return work(termbase);
            }
            finally
            {
                termbase?.Close();
                if (added)
                {
                    Tmo.Termbase listed = Find(repository, path);
                    if (listed != null)
                    {
                        repository.Termbases.Remove(listed, "");
                    }
                }
                repository.Disconnect();
            }
        }

        private static Tmo.Termbase Find(Tmo.TermbaseRepository repository, string path)
        {
            foreach (Tmo.Termbase termbase in repository.Termbases)
            {
                if (string.Equals(Path.GetFullPath(termbase._Path ?? string.Empty), path, StringComparison.OrdinalIgnoreCase))
                {
                    return termbase;
                }
            }
            return null;
        }
    }
}
