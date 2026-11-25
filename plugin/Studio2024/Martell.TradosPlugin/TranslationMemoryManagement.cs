using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Xml;
using Sdl.Core.Globalization;
using Sdl.LanguagePlatform.Core;
using Sdl.LanguagePlatform.TranslationMemory;
using Sdl.LanguagePlatform.TranslationMemoryApi;
using Sdl.ProjectAutomation.Core;
using Sdl.ProjectAutomation.FileBased;
using TuAction = Sdl.LanguagePlatform.TranslationMemory.Action;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Translation Memories screen: the project's TMs per language pair (its Trados resource assignments), searched,
    /// their entries read and changed, and exported to TMX, all through Trados' own TM API with the provider Trados opens
    /// (file TMs, and server TMs with Trados' own login and the user's rights on them).
    ///
    /// A change applies only to an entry still as it was read (its signature), only text between its tags changes (the
    /// tags stay, in their order), and every saved entry is read back before it is reported saved. Export uses Trados'
    /// own TMX export (TranslationMemoryExporter; a server's scheduled export). Translation content is never logged.
    /// </summary>
    internal sealed class TranslationMemoryManagement
    {
        /// <summary>One TM of the project, opened for one language pair.</summary>
        internal sealed class TmRef
        {
            public string Id;
            public string Name;
            public bool Server;
            public ITranslationProvider Provider;
            public ITranslationMemory Memory;
            public ITranslationMemoryLanguageDirection Direction;
            /// <summary>A file TM's provider (the QA lookups take turns on it too); a server TM: one per TM, for changes only.</summary>
            public object Gate;
        }

        internal sealed class FieldChange
        {
            public string Name;
            public List<string> Values;
        }

        private readonly TradosTranslationMemory _memories;
        private readonly ConcurrentDictionary<string, object> _serverGates = new ConcurrentDictionary<string, object>();
        private readonly ConcurrentDictionary<string, CancellationTokenSource> _operations = new ConcurrentDictionary<string, CancellationTokenSource>();

        public TranslationMemoryManagement(TradosTranslationMemory memories)
        {
            _memories = memories;
        }

        /// <summary>The TMs the project searches for a target language: its own list when it overrides the project's.</summary>
        private static IEnumerable<TranslationProviderReference> References(FileBasedProject project, Language target)
        {
            TranslationProviderConfiguration configuration = project.GetTranslationProviderConfiguration(target);
            if (configuration == null || !configuration.OverrideParent)
            {
                configuration = project.GetTranslationProviderConfiguration();
            }
            return (configuration?.Entries ?? new List<TranslationProviderCascadeEntry>())
                .Select(e => e?.MainTranslationProvider)
                .Where(r => r?.Uri != null && TradosTranslationMemory.IsTranslationMemory(r.Uri));
        }

        /// <summary>
        /// The project's TMs by language pair (source → each target), each with what the user can do with it and why
        /// not. UI thread: Trados may ask for a server login while opening.
        /// </summary>
        public Dictionary<string, object> List(FileBasedProject project)
        {
            ProjectInfo info = project.GetProjectInfo();
            string source = info.SourceLanguage.IsoAbbreviation;
            var pairs = new List<Dictionary<string, object>>();
            foreach (Language target in info.TargetLanguages ?? new Language[0])
            {
                var pair = new LanguagePair(new CultureCode(source), new CultureCode(target.IsoAbbreviation));
                pairs.Add(new Dictionary<string, object>
                {
                    ["source"] = source,
                    ["target"] = target.IsoAbbreviation,
                    ["tms"] = References(project, target).Select(r => Describe(r, pair, source + " → " + target.IsoAbbreviation)).ToList(),
                });
            }
            return new Dictionary<string, object> { ["pairs"] = pairs };
        }

        private Dictionary<string, object> Describe(TranslationProviderReference reference, LanguagePair pair, string pairName)
        {
            bool server = TradosTranslationMemory.IsServer(reference.Uri);
            var row = new Dictionary<string, object>
            {
                ["id"] = reference.Uri.OriginalString,
                ["name"] = TradosTranslationMemory.NameOf(reference.Uri),
                ["server"] = server,
                ["enabled"] = reference.Enabled,
                ["fields"] = new List<Dictionary<string, object>>(),
            };
            try
            {
                ITranslationProvider provider = _memories.Open(reference);
                row["name"] = provider.Name ?? row["name"];
                if (!provider.SupportsLanguageDirection(pair))
                {
                    row["error"] = "It has no " + pairName + " language pair.";
                    return row;
                }
                var memory = provider as ITranslationMemory;
                string view = memory == null ? "Trados offers no way to read the entries of this resource" : Denied(memory, TranslationMemoryPermissions.View, "viewing its entries");
                row["notSearchable"] = view;
                row["notEditable"] = view ?? WhyNotChanged(provider, memory, TranslationMemoryPermissions.Edit, "editing entries");
                row["notAddable"] = view ?? WhyNotChanged(provider, memory, TranslationMemoryPermissions.Add, "adding entries");
                // One right covers deleting one entry and many: Trados has no separate bulk-delete right.
                row["notDeletable"] = view ?? WhyNotChanged(provider, memory, TranslationMemoryPermissions.Delete, "deleting entries");
                // A server checks its own export right when the export starts.
                row["notExportable"] = view;
                row["fields"] = (memory?.FieldDefinitions?.OfType<FieldDefinition>() ?? Enumerable.Empty<FieldDefinition>())
                    .Select(f => new Dictionary<string, object> { ["name"] = f.Name, ["type"] = f.ValueType.ToString(), ["picklist"] = f.PicklistItemNames?.ToList() ?? new List<string>() })
                    .ToList();
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                row["error"] = ex.Message;
            }
            return row;
        }

        /// <summary>Why the user's rights on the TM do not allow this (null: they do).</summary>
        private static string Denied(ITranslationMemory memory, string permission, string what)
        {
            try
            {
                return memory.HasPermission(permission) ? null : "your access to it does not include " + what;
            }
            catch (Exception ex) when (!(ex is OutOfMemoryException))
            {
                return "Trados could not check your rights on it (" + ex.Message + ")";
            }
        }

        /// <summary>Why entries cannot be changed or added (null: they can, with the user's rights).</summary>
        private static string WhyNotChanged(ITranslationProvider provider, ITranslationMemory memory, string permission, string what)
        {
            if (provider.IsReadOnly)
            {
                return "Trados opens it read-only";
            }
            if (!provider.SupportsUpdate)
            {
                return "it does not accept changes";
            }
            if (memory is FileBasedTranslationMemory file && File.Exists(file.FilePath) && (File.GetAttributes(file.FilePath) & FileAttributes.ReadOnly) != 0)
            {
                return "its file is read-only";
            }
            return Denied(memory, permission, what);
        }

        /// <summary>
        /// A TM of the project for a language pair, by the id List gave (its URI); only TMs the project has assigned are
        /// opened. UI thread.
        /// </summary>
        public TmRef Resolve(FileBasedProject project, string id, string sourceIso, string targetIso)
        {
            ProjectInfo info = project.GetProjectInfo();
            Language target = (info.TargetLanguages ?? new Language[0]).FirstOrDefault(l => string.Equals(l.IsoAbbreviation, targetIso, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("The project has no target language " + targetIso + ".");
            TranslationProviderReference reference = References(project, target).FirstOrDefault(r => r.Uri.OriginalString == id)
                ?? throw new InvalidOperationException("This translation memory is no longer assigned to the project for " + sourceIso + " → " + targetIso + ". Refresh the list.");
            ITranslationProvider provider = _memories.Open(reference);
            var memory = provider as ITranslationMemory ?? throw new InvalidOperationException("Trados offers no way to read the entries of " + provider.Name + ".");
            bool server = TradosTranslationMemory.IsServer(reference.Uri);
            return new TmRef
            {
                Id = id,
                Name = provider.Name ?? TradosTranslationMemory.NameOf(reference.Uri),
                Server = server,
                Provider = provider,
                Memory = memory,
                Direction = memory.GetLanguageDirection(new LanguagePair(new CultureCode(sourceIso), new CultureCode(targetIso))),
                Gate = server ? _serverGates.GetOrAdd(id, _ => new object()) : provider,
            };
        }

        /// <summary>A file TM's database is used by one request at a time (QA lookups included); a server answers several.</summary>
        private static T Within<T>(TmRef tm, Func<T> work)
        {
            if (tm.Server)
            {
                return work();
            }
            lock (tm.Gate)
            {
                return work();
            }
        }

        // -------------------------------------------------------------------------------------------------- search

        /// <summary>Results a server TM is asked for at most per search.</summary>
        internal const int ServerMaxResults = 99;

        /// <summary>
        /// Searches the TMs for a text. In the source: Trados' segment search (match %, fuzzy matches of a whole
        /// segment) and its concordance search (the text anywhere in an entry); in the target: the target concordance
        /// search. An entry found by both is listed once, with its best score; different entries are never merged.
        /// limited: a search returned as many results as asked for, so there may be more. Worker thread.
        /// </summary>
        public static Dictionary<string, object> Search(IReadOnlyList<TmRef> tms, string text, string sourceIso, bool inTarget, int minScore, int maxResults, List<Dictionary<string, object>> failed)
        {
            int min = Math.Max(30, Math.Min(100, minScore));
            var found = new Dictionary<string, Dictionary<string, object>>();
            bool limited = false;
            foreach (TmRef tm in tms)
            {
                // GroupShare answers 400 (Bad Request) to a search for 100 results or more (measured: 99 works).
                int max = Math.Max(1, Math.Min(tm.Server ? ServerMaxResults : 500, maxResults));
                try
                {
                    var hits = new List<(SearchResults results, string kind)>();
                    Within(tm, () =>
                    {
                        if (inTarget)
                        {
                            hits.Add((tm.Direction.SearchText(new SearchSettings { Mode = SearchMode.TargetConcordanceSearch, MinScore = min, MaxResults = max }, text), "concordance"));
                        }
                        else
                        {
                            var segment = new Segment(new CultureCode(sourceIso));
                            segment.Add(text);
                            hits.Add((tm.Direction.SearchSegment(new SearchSettings { Mode = SearchMode.NormalSearch, MinScore = min, MaxResults = max }, segment), "match"));
                            hits.Add((tm.Direction.SearchText(new SearchSettings { Mode = SearchMode.ConcordanceSearch, MinScore = min, MaxResults = max }, text), "concordance"));
                        }
                        return true;
                    });
                    foreach ((SearchResults results, string kind) in hits)
                    {
                        List<SearchResult> list = results?.Results ?? new List<SearchResult>();
                        limited |= list.Count >= max;
                        foreach (SearchResult result in list)
                        {
                            TranslationUnit unit = result?.MemoryTranslationUnit;
                            if (unit?.SourceSegment == null || unit.TargetSegment == null)
                            {
                                continue;
                            }
                            int score = result.ScoringResult?.Match ?? 0;
                            string key = tm.Id + "|" + unit.ResourceId?.Id + "|" + unit.ResourceId?.Guid;
                            if (!found.TryGetValue(key, out Dictionary<string, object> known) || (int)known["score"] < score)
                            {
                                found[key] = Describe(tm, unit, score, kind);
                            }
                        }
                    }
                }
                catch (Exception ex) when (!(ex is OutOfMemoryException))
                {
                    failed.Add(new Dictionary<string, object> { ["tm"] = tm.Id, ["reason"] = ex.Message });
                }
            }
            List<Dictionary<string, object>> entries = found.Values.OrderByDescending(e => (int)e["score"]).ToList();
            return new Dictionary<string, object> { ["entries"] = entries, ["failed"] = failed, ["limited"] = limited };
        }

        // ------------------------------------------------------------------------------------------ entries as data

        private static string Date(DateTime value) => value == default ? null : value.ToUniversalTime().ToString("o", CultureInfo.InvariantCulture);

        /// <summary>A TU as the page shows and edits it: both segments as tokens (text and tags), its system and custom fields, its signature.</summary>
        internal static Dictionary<string, object> Describe(TmRef tm, TranslationUnit unit, int score, string kind)
        {
            SystemFields system = unit.SystemFields;
            return new Dictionary<string, object>
            {
                ["tm"] = tm.Id,
                ["tmName"] = tm.Name,
                ["id"] = unit.ResourceId?.Id ?? 0,
                ["guid"] = (unit.ResourceId?.Guid ?? Guid.Empty).ToString(),
                ["score"] = score,
                ["kind"] = kind,
                ["source"] = Tokens(unit.SourceSegment),
                ["target"] = Tokens(unit.TargetSegment),
                ["created"] = Date(system?.CreationDate ?? default),
                ["createdBy"] = system?.CreationDisplayUsername ?? system?.CreationUser,
                ["changed"] = Date(system?.ChangeDate ?? default),
                ["changedBy"] = system?.ChangeDisplayUsername ?? system?.ChangeUser,
                ["used"] = Date(system?.UseDate ?? default),
                ["useCount"] = system?.UseCount ?? 0,
                ["fields"] = (unit.FieldValues?.Values ?? new List<FieldValue>()).Select(f => new Dictionary<string, object> { ["name"] = f.Name, ["type"] = f.ValueType.ToString(), ["values"] = Values(f) }).ToList(),
                ["contexts"] = (unit.StructureContexts ?? new string[0]).Where(c => !string.IsNullOrEmpty(c)).ToList(),
                ["confirmation"] = unit.ConfirmationLevel.ToString(),
                ["origin"] = unit.Origin.ToString(),
                ["signature"] = Signature(unit),
            };
        }

        private static List<string> Values(FieldValue value)
        {
            switch (value)
            {
                case MultipleStringFieldValue strings:
                    return strings.Values.ToList();
                case MultiplePicklistFieldValue items:
                    return items.Values.Select(i => i.Name).ToList();
                case SinglePicklistFieldValue item:
                    return item.Value == null ? new List<string>() : new List<string> { item.Value.Name };
                default:
                    return new List<string> { value.GetValueString() };
            }
        }

        private static Dictionary<string, object> Token(string type, string value, string id = null)
        {
            var token = new Dictionary<string, object> { ["t"] = type, ["v"] = value ?? string.Empty };
            if (id != null)
            {
                token["id"] = id;
            }
            return token;
        }

        /// <summary>A segment as the page's segment editor reads it (TradosToken): text, tag pair ends, placeholders, locked content.</summary>
        internal static List<Dictionary<string, object>> Tokens(Segment segment)
        {
            var tokens = new List<Dictionary<string, object>>();
            foreach (SegmentElement element in segment?.Elements ?? new List<SegmentElement>())
            {
                if (element is Text text)
                {
                    tokens.Add(Token("text", text.Value));
                }
                else if (element is Tag tag)
                {
                    string kind = tag.Type == TagType.Start || tag.Type == TagType.UnmatchedStart ? "start"
                        : tag.Type == TagType.End || tag.Type == TagType.UnmatchedEnd ? "end"
                        : tag.Type == TagType.LockedContent ? "locked"
                        : "ph";
                    tokens.Add(Token(kind, Label(tag), tag.Anchor.ToString(CultureInfo.InvariantCulture)));
                }
                else
                {
                    // Anything else is kept as it is, like a tag.
                    tokens.Add(Token("locked", element?.ToString()));
                }
            }
            return tokens;
        }

        private static string Label(Tag tag)
        {
            if (!string.IsNullOrEmpty(tag.TextEquivalent) && tag.Type != TagType.Start && tag.Type != TagType.End)
            {
                return tag.TextEquivalent;
            }
            string id = string.IsNullOrEmpty(tag.TagID) ? tag.Anchor.ToString(CultureInfo.InvariantCulture) : tag.TagID;
            return tag.Type == TagType.Start || tag.Type == TagType.UnmatchedStart ? "<" + id + ">"
                : tag.Type == TagType.End || tag.Type == TagType.UnmatchedEnd ? "</" + id + ">"
                : "<" + id + "/>";
        }

        /// <summary>
        /// The segment with new text between its tags: texts[i] is the text before its i-th tag (the last, after the
        /// last tag). Tags and other elements are kept as they are, in their order.
        /// </summary>
        internal static Segment WithTexts(Segment segment, IReadOnlyList<string> texts)
        {
            List<SegmentElement> kept = segment.Elements.Where(e => !(e is Text)).ToList();
            if (texts.Count != kept.Count + 1)
            {
                throw new InvalidOperationException("The tags of this entry changed since it was opened. Open it again.");
            }
            Segment result = segment.Duplicate();
            result.Clear();
            for (int i = 0; i <= kept.Count; i++)
            {
                if (!string.IsNullOrEmpty(texts[i]))
                {
                    result.Add(new Text(texts[i]));
                }
                if (i < kept.Count)
                {
                    result.Add(kept[i].Duplicate());
                }
            }
            return result;
        }

        /// <summary>The entry's content (both segments with their tags, its fields) and when it was last changed: what a change must still match.</summary>
        internal static string Signature(TranslationUnit unit)
        {
            var text = new StringBuilder();
            text.Append(unit.SourceSegment?.ToString()).Append('\u0001').Append(unit.TargetSegment?.ToString()).Append('\u0001');
            foreach (FieldValue value in (unit.FieldValues?.Values ?? new List<FieldValue>()).OrderBy(v => v.Name, StringComparer.Ordinal))
            {
                text.Append(value.Name).Append('=').Append(string.Join("\u0002", Values(value).OrderBy(v => v, StringComparer.Ordinal))).Append('\u0001');
            }
            text.Append((unit.SystemFields?.ChangeDate ?? default).ToUniversalTime().Ticks.ToString(CultureInfo.InvariantCulture));
            using (SHA256 sha = SHA256.Create())
            {
                return Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(text.ToString())));
            }
        }

        private static PersistentObjectToken TokenOf(int id, string guid) =>
            new PersistentObjectToken(id, Guid.TryParse(guid, out Guid parsed) ? parsed : Guid.Empty);

        private static TranslationUnit Read(TmRef tm, PersistentObjectToken token) =>
            Within(tm, () => tm.Direction.GetTranslationUnit(token))
            ?? throw new InvalidOperationException("This entry is no longer in " + tm.Name + ": it was deleted or replaced. Search again.");

        /// <summary>One entry read afresh (before it is edited, and after a refused change). Worker thread.</summary>
        public static Dictionary<string, object> Get(TmRef tm, int id, string guid) => Describe(tm, Read(tm, TokenOf(id, guid)), 0, null);

        // ------------------------------------------------------------------------------------------------ changes

        /// <summary>Sets the TM's custom fields as given (an empty list clears a field); picklist values must be the field's own.</summary>
        internal static void ApplyFields(ITranslationMemory memory, TranslationUnit unit, IReadOnlyList<FieldChange> changes)
        {
            if (changes == null || changes.Count == 0)
            {
                return;
            }
            if (unit.FieldValues == null)
            {
                unit.FieldValues = new FieldValues();
            }
            foreach (FieldChange change in changes)
            {
                FieldDefinition definition = memory.FieldDefinitions?.OfType<FieldDefinition>().FirstOrDefault(f => string.Equals(f.Name, change.Name, StringComparison.OrdinalIgnoreCase))
                    ?? throw new InvalidOperationException("The TM has no field " + change.Name + ".");
                unit.FieldValues.Remove(definition.Name);
                List<string> values = (change.Values ?? new List<string>()).Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v.Trim()).Distinct().ToList();
                if (values.Count == 0)
                {
                    continue;
                }
                bool multiple = definition.ValueType == FieldValueType.MultipleString || definition.ValueType == FieldValueType.MultiplePicklist;
                FieldValue value = definition.CreateValue();
                foreach (string item in multiple ? values : values.Take(1))
                {
                    if (definition.IsPicklist && !(definition.PicklistItemNames ?? new List<string>()).Contains(item))
                    {
                        throw new InvalidOperationException("“" + item + "” is not a value of field " + definition.Name + ".");
                    }
                    if (multiple)
                    {
                        value.Add(item);
                    }
                    else
                    {
                        value.Parse(item);
                    }
                }
                unit.FieldValues.Add(value);
            }
        }

        /// <summary>
        /// Saves an edited entry to its TM: the text between the tags of its source and target (null: unchanged) and its
        /// fields. Applied only when the entry is still as the user opened it (expected: its signature); otherwise nothing
        /// is changed and the entry as it is now comes back (conflict). alternative: the edited entry is added as a new
        /// entry beside the existing one, which stays. The saved entry is read back before it is reported. Worker thread.
        /// </summary>
        public static Dictionary<string, object> Save(TmRef tm, int id, string guid, string expected, IReadOnlyList<string> sourceTexts, IReadOnlyList<string> targetTexts, IReadOnlyList<FieldChange> fields, bool alternative)
        {
            lock (tm.Gate)
            {
                PersistentObjectToken token = TokenOf(id, guid);
                TranslationUnit current = Read(tm, token);
                if (Signature(current) != expected)
                {
                    return new Dictionary<string, object> { ["conflict"] = true, ["current"] = Describe(tm, current, 0, null) };
                }
                TranslationUnit edited = current.Duplicate();
                // Duplicate leaves out the entry's identity: an update must replace this entry (an alternative is a new one).
                if (!alternative)
                {
                    edited.ResourceId = current.ResourceId;
                }
                if (sourceTexts != null)
                {
                    edited.SourceSegment = WithTexts(current.SourceSegment, sourceTexts);
                }
                if (targetTexts != null)
                {
                    edited.TargetSegment = WithTexts(current.TargetSegment, targetTexts);
                }
                ApplyFields(tm.Memory, edited, fields);
                if (edited.SourceSegment.IsEmpty || edited.TargetSegment.IsEmpty)
                {
                    throw new InvalidOperationException("The source and the translation of a TM entry cannot be empty.");
                }
                ErrorCode valid = edited.Validate();
                if (valid != ErrorCode.OK)
                {
                    throw new InvalidOperationException("Trados refuses the entry as edited (" + valid + ").");
                }
                ImportResult result;
                if (alternative)
                {
                    var settings = new ImportSettings
                    {
                        ExistingTUsUpdateMode = ImportSettings.TUUpdateMode.AddNew,
                        ExistingFieldsUpdateMode = ImportSettings.FieldUpdateMode.LeaveUnchanged,
                        NewFields = ImportSettings.NewFieldsOption.Ignore,
                    };
                    result = tm.Direction.AddTranslationUnitsMasked(new[] { edited }, settings, new[] { true })?.FirstOrDefault();
                }
                else
                {
                    result = tm.Direction.UpdateTranslationUnits(new[] { edited })?.FirstOrDefault();
                }
                if (result == null || result.Action == TuAction.Error || result.Action == TuAction.Discard)
                {
                    throw new InvalidOperationException("Trados did not save the entry" + (result == null ? "." : " (" + (result.Action == TuAction.Discard ? "discarded: the TM already has it" : result.ErrorCode.ToString()) + ")."));
                }
                // Read back: reported saved only as the TM has it now.
                TranslationUnit saved = Read(tm, result.TuId ?? token);
                if (saved.SourceSegment.ToString() != edited.SourceSegment.ToString() || saved.TargetSegment.ToString() != edited.TargetSegment.ToString())
                {
                    throw new InvalidOperationException("Trados reported the entry saved, but it reads back differently. Search again to see it as it is now.");
                }
                MartellLog.Info("tm", alternative ? "TM entry added as an alternative" : "TM entry updated", new { server = tm.Server, action = result.Action.ToString(), fields = fields?.Count ?? 0 });
                return new Dictionary<string, object> { ["entry"] = Describe(tm, saved, 0, null), ["action"] = result.Action.ToString() };
            }
        }

        // ------------------------------------------------------------------------------------------------- export

        /// <summary>Where an export goes: a .tmx file name in a full folder path (%DOWNLOADS% already expanded), and whether a file is there.</summary>
        public static Dictionary<string, object> ExportTarget(string folder, string fileName)
        {
            string name = (fileName ?? string.Empty).Trim();
            if (name.Length == 0 || Path.GetFileName(name) != name || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || !name.EndsWith(".tmx", StringComparison.OrdinalIgnoreCase))
            {
                throw new ArgumentException("Give a file name ending in .tmx, without a folder: " + fileName);
            }
            string target = (folder ?? string.Empty).Trim();
            if (target.Length == 0 || !Path.IsPathRooted(target))
            {
                throw new ArgumentException("Choose a full folder path, for example C:\\TM exports.");
            }
            if (!Directory.Exists(Path.GetPathRoot(target)))
            {
                throw new DirectoryNotFoundException("Drive " + Path.GetPathRoot(target) + " does not exist on this computer. Choose another folder.");
            }
            string path = Path.Combine(target, name);
            return new Dictionary<string, object> { ["path"] = path, ["exists"] = File.Exists(path) };
        }

        /// <summary>The conditions an export, a browse or a cleanup keeps entries by; empty ones are left out. Dates: yyyy-mm-dd, local.</summary>
        internal sealed class FilterSpec
        {
            public string SourceContains, TargetContains;
            public string CreatedFrom, CreatedBefore, ChangedFrom, ChangedBefore, UsedBefore;
            public int? MaxUses;
            public List<FieldChange> Fields = new List<FieldChange>();
        }

        internal static FilterExpression Filter(string sourceContains, string targetContains, string changedFrom) =>
            Filter(new FilterSpec { SourceContains = sourceContains, TargetContains = targetContains, ChangedFrom = changedFrom }, null);

        /// <summary>
        /// A filter of Trados' TM filter language (the fields src, trg, crd, chd, usd, usc and the TM's own fields): every
        /// condition must hold. A field the TM does not define is refused, never left out silently.
        /// </summary>
        internal static FilterExpression Filter(FilterSpec spec, ITranslationMemory memory)
        {
            FilterExpression filter = null;
            void And(FilterExpression expression) => filter = filter == null ? expression : new ComposedExpression(filter, ComposedExpression.Operator.And, expression);
            DateTime Day(string value)
            {
                if (!DateTime.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out DateTime date))
                {
                    throw new ArgumentException("Not a date: " + value);
                }
                return date.ToUniversalTime();
            }
            void Date(string field, string value, AtomicExpression.Operator op)
            {
                if (!string.IsNullOrWhiteSpace(value))
                {
                    And(new AtomicExpression(new DateTimeFieldValue(field, Day(value)), op));
                }
            }
            if (!string.IsNullOrWhiteSpace(spec.SourceContains))
            {
                And(new AtomicExpression(new SingleStringFieldValue("src", spec.SourceContains.Trim()), AtomicExpression.Operator.Contains));
            }
            if (!string.IsNullOrWhiteSpace(spec.TargetContains))
            {
                And(new AtomicExpression(new SingleStringFieldValue("trg", spec.TargetContains.Trim()), AtomicExpression.Operator.Contains));
            }
            Date("crd", spec.CreatedFrom, AtomicExpression.Operator.GreaterEqual);
            Date("crd", spec.CreatedBefore, AtomicExpression.Operator.Smaller);
            Date("chd", spec.ChangedFrom, AtomicExpression.Operator.GreaterEqual);
            Date("chd", spec.ChangedBefore, AtomicExpression.Operator.Smaller);
            Date("usd", spec.UsedBefore, AtomicExpression.Operator.Smaller);
            if (spec.MaxUses.HasValue)
            {
                And(new AtomicExpression(new IntFieldValue("usc", spec.MaxUses.Value), AtomicExpression.Operator.SmallerEqual));
            }
            foreach (FieldChange field in spec.Fields ?? new List<FieldChange>())
            {
                string wanted = (field.Values ?? new List<string>()).FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))?.Trim();
                if (wanted == null)
                {
                    continue;
                }
                FieldDefinition definition = memory?.FieldDefinitions?.OfType<FieldDefinition>().FirstOrDefault(f => string.Equals(f.Name, field.Name, StringComparison.OrdinalIgnoreCase))
                    ?? throw new ArgumentException("The translation memory has no field " + field.Name + ".");
                FieldValue value = definition.CreateValue();
                bool multiple = definition.ValueType == FieldValueType.MultipleString || definition.ValueType == FieldValueType.MultiplePicklist;
                if (multiple)
                {
                    value.Add(wanted);
                }
                else
                {
                    value.Parse(wanted);
                }
                // A text is looked for inside the field's values; a picklist value must be one of the entry's values.
                bool text = definition.ValueType == FieldValueType.SingleString || definition.ValueType == FieldValueType.MultipleString;
                And(new AtomicExpression(value, text || multiple ? AtomicExpression.Operator.Contains : AtomicExpression.Operator.Equal));
            }
            return filter;
        }

        /// <summary>
        /// Exports the TM (or the entries the filter keeps) to a TMX file with Trados' own export. Written to a temporary
        /// file next to the target, checked to be TMX, then moved in place: an existing file is replaced only when
        /// overwrite is set (the user confirmed it). progress(processed, exported, total). Worker thread.
        /// </summary>
        public Dictionary<string, object> Export(string exportId, TmRef tm, string path, bool overwrite, FilterExpression filter, Action<int, int, int> progress)
        {
            var cancel = new CancellationTokenSource();
            if (string.IsNullOrEmpty(exportId) || !_operations.TryAdd(exportId, cancel))
            {
                throw new InvalidOperationException("This export is already running.");
            }
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temporary = Path.Combine(Path.GetDirectoryName(path), "~" + Path.GetFileNameWithoutExtension(path) + "." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".fidelis.tmx");
            try
            {
                if (File.Exists(path) && !overwrite)
                {
                    throw new IOException(Path.GetFileName(path) + " already exists in " + Path.GetDirectoryName(path) + ".");
                }
                bool done = tm.Server ? ExportServer(tm, temporary, filter, progress, cancel.Token) : ExportFile(tm, temporary, filter, progress, cancel.Token);
                if (!done)
                {
                    MartellLog.Info("tm", "TM export cancelled", new { server = tm.Server });
                    return new Dictionary<string, object> { ["cancelled"] = true, ["path"] = null, ["units"] = 0 };
                }
                int units = CountUnits(temporary);
                if (overwrite && File.Exists(path))
                {
                    File.Delete(path);
                }
                File.Move(temporary, path);
                MartellLog.Info("tm", "TM exported", new { server = tm.Server, units, filtered = filter != null });
                return new Dictionary<string, object> { ["cancelled"] = false, ["path"] = path, ["units"] = units };
            }
            finally
            {
                _operations.TryRemove(exportId, out _);
                cancel.Dispose();
                try
                {
                    if (File.Exists(temporary))
                    {
                        File.Delete(temporary);
                    }
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    MartellLog.Warning("tm", "A partial TM export could not be deleted", ex);
                }
            }
        }

        // ----------------------------------------------------------------------------------------------- browsing

        /// <summary>
        /// One page of the TM's entries in its own order (by entry number), the filter's entries only when one is given:
        /// Trados' RegularIterator, continued from the position the previous page ended at (from, to: 0, 0 for the
        /// first page), so no entry is skipped or listed twice and the TM is never read whole. end: no entry after this
        /// page; total: the entries in the TM now (unfiltered), which tells the page when the TM changed. Worker thread.
        /// </summary>
        public static Dictionary<string, object> Browse(TmRef tm, int pageSize, int from, int to, FilterExpression filter)
        {
            int size = Math.Max(1, Math.Min(500, pageSize));
            var iterator = new RegularIterator(size) { PositionFrom = from, PositionTo = to, Filter = filter };
            TranslationUnit[] units = Within(tm, () => tm.Direction.GetTranslationUnits(ref iterator)) ?? new TranslationUnit[0];
            int total = Within(tm, () => tm.Direction.GetTranslationUnitCount());
            return new Dictionary<string, object>
            {
                ["entries"] = units.Where(u => u?.SourceSegment != null && u.TargetSegment != null).Select(u => Describe(tm, u, 0, null)).ToList(),
                ["from"] = iterator.PositionFrom,
                ["to"] = iterator.PositionTo,
                ["end"] = units.Length < size,
                ["scanned"] = iterator.ScannedTranslationUnits,
                ["total"] = total,
            };
        }

        // ----------------------------------------------------------------------------------------------- deletion

        internal sealed class EntryRef
        {
            public int Id;
            public string Guid;
            public string Signature;
        }

        private CancellationTokenSource Begin(string operationId)
        {
            var cancel = new CancellationTokenSource();
            if (string.IsNullOrEmpty(operationId) || !_operations.TryAdd(operationId, cancel))
            {
                cancel.Dispose();
                throw new InvalidOperationException("This operation is already running.");
            }
            return cancel;
        }

        private void End(string operationId, CancellationTokenSource cancel)
        {
            _operations.TryRemove(operationId, out _);
            cancel.Dispose();
        }

        private static Dictionary<string, object> Outcome(EntryRef entry, string outcome, string message) =>
            new Dictionary<string, object> { ["id"] = entry.Id, ["guid"] = entry.Guid, ["outcome"] = outcome, ["message"] = message };

        /// <summary>
        /// Deletes entries of the TM, a batch at a time (DeleteTranslationUnit for one, DeleteTranslationUnits for more),
        /// with the user's rights on it. Each entry is read first and deleted only if it is still as it was listed (its
        /// signature); an entry changed since is kept, one already gone is reported. What Trados reports deleted is
        /// checked by reading the entries again. Cancelling stops before the next batch. progress(done, deleted, total).
        /// Never deletes a whole TM (DeleteAllTranslationUnits is not used). Worker thread.
        /// </summary>
        public Dictionary<string, object> Delete(string operationId, TmRef tm, IReadOnlyList<EntryRef> entries, Action<int, int, int> progress)
        {
            string denied = WhyNotChanged(tm.Provider, tm.Memory, TranslationMemoryPermissions.Delete, "deleting entries");
            if (denied != null)
            {
                throw new InvalidOperationException("Entries of " + tm.Name + " cannot be deleted: " + denied + ".");
            }
            CancellationTokenSource cancel = Begin(operationId);
            var results = new List<Dictionary<string, object>>();
            try
            {
                const int Batch = 50;
                for (int start = 0; start < entries.Count; start += Batch)
                {
                    List<EntryRef> batch = entries.Skip(start).Take(Batch).ToList();
                    if (cancel.IsCancellationRequested)
                    {
                        results.AddRange(entries.Skip(start).Select(e => Outcome(e, "skipped", "Not deleted: the deletion was cancelled.")));
                        break;
                    }
                    try
                    {
                        lock (tm.Gate)
                        {
                            var verified = new List<EntryRef>();
                            foreach (EntryRef entry in batch)
                            {
                                TranslationUnit unit = tm.Direction.GetTranslationUnit(TokenOf(entry.Id, entry.Guid));
                                if (unit == null)
                                {
                                    results.Add(Outcome(entry, "gone", "It is no longer in the translation memory."));
                                }
                                else if (Signature(unit) != entry.Signature)
                                {
                                    results.Add(Outcome(entry, "changed", "It was changed since it was listed, so it was kept. List it again to review it."));
                                }
                                else
                                {
                                    verified.Add(entry);
                                }
                            }
                            if (verified.Count == 1)
                            {
                                tm.Direction.DeleteTranslationUnit(TokenOf(verified[0].Id, verified[0].Guid));
                            }
                            else if (verified.Count > 1)
                            {
                                tm.Direction.DeleteTranslationUnits(verified.Select(e => TokenOf(e.Id, e.Guid)).ToArray());
                            }
                            // Read back: reported deleted only when the TM no longer has it.
                            foreach (EntryRef entry in verified)
                            {
                                bool still = tm.Direction.GetTranslationUnit(TokenOf(entry.Id, entry.Guid)) != null;
                                results.Add(still ? Outcome(entry, "failed", "Trados did not delete it.") : Outcome(entry, "deleted", null));
                            }
                        }
                    }
                    catch (Exception ex) when (!(ex is OutOfMemoryException))
                    {
                        // A batch that failed as a whole (the server away, rights withdrawn): the rest is not asked for.
                        results.AddRange(batch.Where(e => !results.Any(r => (int)r["id"] == e.Id && (string)r["guid"] == e.Guid)).Select(e => Outcome(e, "failed", ex.Message)));
                        results.AddRange(entries.Skip(start + Batch).Select(e => Outcome(e, "skipped", "Not deleted: an earlier batch failed (" + ex.Message + ").")));
                        break;
                    }
                    progress(Math.Min(entries.Count, start + Batch), results.Count(r => (string)r["outcome"] == "deleted"), entries.Count);
                }
            }
            finally
            {
                End(operationId, cancel);
            }
            int Count(string outcome) => results.Count(r => (string)r["outcome"] == outcome);
            MartellLog.Info("tm", "TM entries deleted", new { server = tm.Server, selected = entries.Count, deleted = Count("deleted"), changed = Count("changed"), gone = Count("gone"), failed = Count("failed"), skipped = Count("skipped") });
            return new Dictionary<string, object> { ["results"] = results, ["deleted"] = Count("deleted"), ["user"] = Environment.UserName };
        }

        // --------------------------------------------------------------------------------------------- duplicates

        /// <summary>The text of a segment for near-identical comparison: no tags, case, extra spaces or end punctuation.</summary>
        internal static string Normalized(Segment segment)
        {
            string plain = segment?.ToPlain() ?? string.Empty;
            string collapsed = System.Text.RegularExpressions.Regex.Replace(plain, @"\s+", " ").Trim().ToLowerInvariant();
            return collapsed.TrimEnd('.', '!', '?', ':', ';', ',', '…', '。', '！', '？', '：', '；', '，', ' ');
        }

        /// <summary>
        /// Duplicate candidates of the TM, grouped by their source: Trados' own duplicate search (GetDuplicateTranslationUnits:
        /// entries with the same source), and with nearIdentical also a reading of every entry (RegularIterator) that
        /// finds sources differing only in tags, case, spaces or end punctuation. Nothing is judged a duplicate here:
        /// the page compares the entries' content. At most max entries are returned (limited: there are more).
        /// progress(read, found). Worker thread.
        /// </summary>
        public Dictionary<string, object> Duplicates(string operationId, TmRef tm, bool nearIdentical, int max, Action<int, int> progress)
        {
            CancellationTokenSource cancel = Begin(operationId);
            var groups = new Dictionary<string, List<TranslationUnit>>();
            var seen = new HashSet<string>();
            int found = 0, read = 0;
            bool limited = false, cancelled = false;
            string KeyOf(TranslationUnit unit) => unit.ResourceId?.Id + "|" + unit.ResourceId?.Guid;
            void Collect(TranslationUnit unit, string group)
            {
                if (unit?.SourceSegment == null || unit.TargetSegment == null || !seen.Add(KeyOf(unit)))
                {
                    return;
                }
                if (!groups.TryGetValue(group, out List<TranslationUnit> list))
                {
                    groups[group] = list = new List<TranslationUnit>();
                }
                list.Add(unit);
                found++;
            }
            try
            {
                var duplicates = new DuplicateIterator(500);
                while (!(limited = found >= max))
                {
                    if (cancel.IsCancellationRequested)
                    {
                        cancelled = true;
                        break;
                    }
                    TranslationUnit[] units = Within(tm, () => tm.Direction.GetDuplicateTranslationUnits(ref duplicates));
                    if (units == null || units.Length == 0)
                    {
                        break;
                    }
                    foreach (TranslationUnit unit in units)
                    {
                        Collect(unit, Normalized(unit.SourceSegment));
                    }
                    progress(read, found);
                }
                if (nearIdentical && !limited && !cancelled)
                {
                    // Every entry's normalized source; the entries are read again by number only where two share one.
                    var keys = new Dictionary<string, List<PersistentObjectToken>>();
                    var iterator = new RegularIterator(1000);
                    while (true)
                    {
                        if (cancel.IsCancellationRequested)
                        {
                            cancelled = true;
                            break;
                        }
                        TranslationUnit[] units = Within(tm, () => tm.Direction.GetTranslationUnits(ref iterator));
                        if (units == null || units.Length == 0)
                        {
                            break;
                        }
                        foreach (TranslationUnit unit in units.Where(u => u?.SourceSegment != null))
                        {
                            string key = Normalized(unit.SourceSegment);
                            if (!keys.TryGetValue(key, out List<PersistentObjectToken> tokens))
                            {
                                keys[key] = tokens = new List<PersistentObjectToken>();
                            }
                            tokens.Add(unit.ResourceId);
                        }
                        read += units.Length;
                        progress(read, found);
                    }
                    foreach (KeyValuePair<string, List<PersistentObjectToken>> key in keys.Where(k => k.Value.Count > 1))
                    {
                        if (cancelled || (limited = found >= max))
                        {
                            break;
                        }
                        foreach (PersistentObjectToken token in key.Value)
                        {
                            if (!seen.Contains(token.Id + "|" + token.Guid))
                            {
                                Collect(Within(tm, () => tm.Direction.GetTranslationUnit(token)), key.Key);
                            }
                        }
                    }
                }
            }
            finally
            {
                End(operationId, cancel);
            }
            List<Dictionary<string, object>> result = groups.Values
                .Where(g => g.Count > 1)
                .Select(g => new Dictionary<string, object> { ["entries"] = g.Select(u => Describe(tm, u, 0, null)).ToList() })
                .ToList();
            MartellLog.Info("tm", "TM duplicates searched", new { server = tm.Server, nearIdentical, groups = result.Count, entries = found, read, limited, cancelled });
            return new Dictionary<string, object> { ["groups"] = result, ["limited"] = limited, ["cancelled"] = cancelled, ["read"] = read };
        }

        // ------------------------------------------------------------------------------------------------- backup

        /// <summary>
        /// A TMX backup of entries before they are deleted, written by Trados' public TMX export: the entries are copied
        /// into a temporary file TM with the same languages and fields, which TranslationMemoryExporter exports. An entry
        /// identical to another one selected (the same source and translation) becomes one unit there, as a TM keeps one
        /// such unit (merged). Verified only when the file is TMX, every entry still in the TM is in it (as its own unit or
        /// in the unit of its identical copy) and Trados refused none. Never replaces a file. Worker thread.
        /// </summary>
        public static Dictionary<string, object> Backup(TmRef tm, IReadOnlyList<EntryRef> entries, string path)
        {
            if (File.Exists(path))
            {
                throw new IOException(Path.GetFileName(path) + " already exists in " + Path.GetDirectoryName(path) + ".");
            }
            List<TranslationUnit> units = entries.Select(e => Within(tm, () => tm.Direction.GetTranslationUnit(TokenOf(e.Id, e.Guid)))).Where(u => u != null).ToList();
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temporary = Path.Combine(Path.GetDirectoryName(path), "~" + Path.GetFileNameWithoutExtension(path) + "." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".fidelis.tmx");
            string work = Path.Combine(Path.GetTempPath(), "fidelis-backup-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(work);
            try
            {
                // Named as the TM: the TMX header names it.
                string name = new string((tm.Name ?? "TM").Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c).ToArray());
                var copy = new FileBasedTranslationMemory(Path.Combine(work, name + ".sdltm"), string.Empty, tm.Direction.SourceLanguage, tm.Direction.TargetLanguage, FuzzyIndexes.SourceWordBased, Sdl.LanguagePlatform.Core.Tokenization.BuiltinRecognizers.RecognizeAll, Sdl.LanguagePlatform.Core.Tokenization.TokenizerFlags.DefaultFlags, WordCountFlags.DefaultFlags);
                foreach (FieldDefinition field in tm.Memory.FieldDefinitions?.OfType<FieldDefinition>() ?? Enumerable.Empty<FieldDefinition>())
                {
                    var own = new FieldDefinition(field.Name, field.ValueType);
                    foreach (string item in field.PicklistItemNames ?? new List<string>())
                    {
                        own.PicklistItems.Add(item);
                    }
                    copy.FieldDefinitions.Add(own);
                }
                copy.Save();
                var settings = new ImportSettings
                {
                    ExistingTUsUpdateMode = ImportSettings.TUUpdateMode.AddNew,
                    ExistingFieldsUpdateMode = ImportSettings.FieldUpdateMode.Merge,
                    NewFields = ImportSettings.NewFieldsOption.AddToSetup,
                };
                int added = 0, merged = 0, refused = 0;
                for (int start = 0; start < units.Count; start += 200)
                {
                    TranslationUnit[] batch = units.Skip(start).Take(200).Select(u => u.Duplicate()).ToArray();
                    foreach (ImportResult result in copy.LanguageDirection.AddTranslationUnitsMasked(batch, settings, batch.Select(_ => true).ToArray()) ?? new ImportResult[0])
                    {
                        if (result == null || result.Action == TuAction.Error)
                        {
                            refused++;
                        }
                        else if (result.Action == TuAction.Add)
                        {
                            added++;
                        }
                        else
                        {
                            merged++;
                        }
                    }
                }
                new TranslationMemoryExporter(copy.LanguageDirection).Export(temporary, true);
                int written = CountUnits(temporary);
                File.Move(temporary, path);
                bool verified = units.Count > 0 && refused == 0 && written == added && added + merged == units.Count;
                MartellLog.Info("tm", "TM entries backed up", new { server = tm.Server, requested = entries.Count, units = written, merged, refused, verified });
                return new Dictionary<string, object> { ["path"] = path, ["units"] = written, ["found"] = units.Count, ["merged"] = merged, ["verified"] = verified };
            }
            finally
            {
                if (File.Exists(temporary))
                {
                    File.Delete(temporary);
                }
                try
                {
                    Directory.Delete(work, true);
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // The temporary TM may still be open: it stays in %TEMP% until the next clean-up.
                }
            }
        }

        /// <summary>The view closes: every running export, deletion and duplicate search stops at its next safe point.</summary>
        public void CancelAll()
        {
            foreach (string operationId in _operations.Keys.ToList())
            {
                Cancel(operationId);
            }
        }

        /// <summary>Stops a running export; false when there is none with this id (it finished).</summary>
        public bool Cancel(string exportId)
        {
            if (exportId == null || !_operations.TryGetValue(exportId, out CancellationTokenSource cancel))
            {
                return false;
            }
            try
            {
                cancel.Cancel();
                return true;
            }
            catch (ObjectDisposedException)
            {
                return false;
            }
        }

        private static bool ExportFile(TmRef tm, string path, FilterExpression filter, Action<int, int, int> progress, CancellationToken cancel)
        {
            // An unprotected file TM is read through a connection of its own, so lookups and edits are not held up meanwhile.
            ITranslationMemoryLanguageDirection direction = tm.Direction;
            object gate = tm.Gate;
            if (tm.Provider is FileBasedTranslationMemory file && !file.IsProtected)
            {
                direction = new FileBasedTranslationMemory(file.FilePath).LanguageDirection;
                gate = new object();
            }
            lock (gate)
            {
                int total = direction.GetTranslationUnitCount();
                bool cancelled = false;
                var exporter = new TranslationMemoryExporter(direction) { FilterExpression = filter };
                exporter.BatchExported += (sender, e) =>
                {
                    progress(e.TotalProcessed, e.TotalExported, total);
                    if (cancel.IsCancellationRequested)
                    {
                        e.Cancel = true;
                        cancelled = true;
                    }
                };
                exporter.Export(path, true);
                return !cancelled && !cancel.IsCancellationRequested;
            }
        }

        /// <summary>
        /// A server TM: the server's own scheduled export, downloaded when it completes. Cancelling stops waiting and
        /// downloads nothing; the Trados API cannot stop the export job on the server itself.
        /// </summary>
        private static bool ExportServer(TmRef tm, string path, FilterExpression filter, Action<int, int, int> progress, CancellationToken cancel)
        {
            var direction = tm.Direction as ServerBasedTranslationMemoryLanguageDirection ?? throw new InvalidOperationException("Trados offers no export of this server translation memory.");
            int total = direction.GetTranslationUnitCount();
            var export = new ScheduledServerTranslationMemoryExport(direction) { FilterExpression = filter };
            export.Queue();
            while (!export.IsFinished)
            {
                if (cancel.WaitHandle.WaitOne(1000))
                {
                    return false;
                }
                export.Refresh();
                progress(export.TranslationUnitsProcessed, export.TranslationUnitsExported, total);
            }
            if (export.Status != ScheduledOperationStatus.Completed)
            {
                throw new InvalidOperationException("The server did not export the translation memory (" + export.Status + (string.IsNullOrEmpty(export.ErrorMessage) ? ")." : ": " + export.ErrorMessage + ")."));
            }
            string download = path + ".download";
            try
            {
                using (FileStream stream = File.Create(download))
                {
                    if (!export.DownloadExport(stream))
                    {
                        throw new InvalidOperationException("The server's export could not be downloaded.");
                    }
                }
                Unpack(download, path);
            }
            finally
            {
                if (File.Exists(download))
                {
                    File.Delete(download);
                }
            }
            return true;
        }

        /// <summary>A server delivers its export gzip-compressed (.tmx.gz); anything else is taken as the TMX itself.</summary>
        private static void Unpack(string download, string path)
        {
            bool gzip;
            using (FileStream head = File.OpenRead(download))
            {
                gzip = head.ReadByte() == 0x1f && head.ReadByte() == 0x8b;
            }
            using (FileStream input = File.OpenRead(download))
            using (FileStream output = File.Create(path))
            {
                if (gzip)
                {
                    using (var unzipped = new GZipStream(input, CompressionMode.Decompress))
                    {
                        unzipped.CopyTo(output);
                    }
                }
                else
                {
                    input.CopyTo(output);
                }
            }
        }

        /// <summary>The translation units of a TMX file; refuses a file that is not TMX (well-formed, with a tmx root).</summary>
        internal static int CountUnits(string path)
        {
            int units = 0;
            var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null };
            try
            {
                using (XmlReader reader = XmlReader.Create(path, settings))
                {
                    reader.MoveToContent();
                    if (reader.LocalName != "tmx")
                    {
                        throw new InvalidOperationException("The exported file is not TMX.");
                    }
                    while (reader.Read())
                    {
                        if (reader.NodeType == XmlNodeType.Element && reader.LocalName == "tu")
                        {
                            units++;
                        }
                    }
                }
            }
            catch (XmlException ex)
            {
                throw new InvalidOperationException("The exported file is not valid TMX: " + ex.Message, ex);
            }
            return units;
        }
    }
}
