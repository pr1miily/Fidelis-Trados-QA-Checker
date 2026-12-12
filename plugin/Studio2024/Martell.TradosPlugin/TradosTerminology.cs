using System;
using System.Collections.Generic;
using System.Linq;
using System.Xml.Linq;
using Sdl.ProjectAutomation.Core;
using Sdl.ProjectAutomation.FileBased;
using Sdl.Terminology.TerminologyProvider.Core;

namespace Martell.TradosPlugin
{
    /// <summary>A project termbase opened through Trados, with its source and target index.</summary>
    internal sealed class TermbaseContext
    {
        public ITerminologyProvider Provider { get; set; }
        public ILanguage Source { get; set; }
        public ILanguage Target { get; set; }
        public string Name { get; set; }
    }

    /// <summary>
    /// Termbase search for the QA termbase check, through Trados' terminology providers
    /// (TerminologyProviderManager). Server termbases (GroupShare) are opened with the login Trados
    /// has stored, as in the Trados Editor. Each source text is searched like Trados' term recognition
    /// does: the whole text, SearchMode.Fuzzy, hits at or above the project's minimum match value.
    /// Read-only: nothing is written to the termbases.
    /// </summary>
    /// <summary>
    /// .NET Framework opens two connections per server unless told otherwise, and Trados sets no other limit, so parallel
    /// requests to GroupShare queue on this computer (measured: 3 and 6 requests at once took the same time). .NET also
    /// forgets a limit once a server has been idle for 100 seconds, so it is set again before every search, not only on opening
    /// (measured: the next QA run took 103 s instead of 38 s).
    /// </summary>
    internal static class ServerConnections
    {
        internal const int Limit = 6;

        /// <summary>Allows more connections to the server of a provider URI (sdltb.https://server/…, sdltm.https://server/…); others are left alone.</summary>
        public static void Allow(Uri providerUri)
        {
            try
            {
                string text = providerUri.OriginalString;
                string address = text.Substring(text.IndexOf('.') + 1);
                if (!address.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }
                System.Net.ServicePoint point = System.Net.ServicePointManager.FindServicePoint(new Uri(new Uri(address).GetLeftPart(UriPartial.Authority)));
                if (point.ConnectionLimit < Limit)
                {
                    point.ConnectionLimit = Limit;
                }
            }
            catch (Exception ex) when (ex is UriFormatException || ex is ArgumentException || ex is InvalidOperationException)
            {
                // Only for speed: requests then keep to the default limit.
            }
        }
    }

    internal sealed class TradosTerminology
    {
        private const int MaxCachedEntries = 5000;
        private readonly Dictionary<string, ITerminologyProvider> _providers = new Dictionary<string, ITerminologyProvider>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, EntryInfo> _entryTargets = new Dictionary<string, EntryInfo>();
        private readonly object _cacheLock = new object();

        /// <summary>Provider URI of a project termbase: the rules of Sdl.ProjectApi.Implementation.Xml.TermbaseSettings.GetProviderUri.</summary>
        internal static Uri ProviderUri(Termbase termbase)
        {
            const string Scheme = "sdltb.";
            const string Separator = "\\%\\";
            string path = null;
            bool local = termbase is LocalTermbase;
            bool custom = false;
            if (!string.IsNullOrEmpty(termbase.SettingsXML))
            {
                XElement settings = XDocument.Parse(termbase.SettingsXML).Root;
                path = (string)settings?.Element("Path");
                local = (bool?)settings?.Element("Local") ?? local;
                custom = (bool?)settings?.Element("IsCustom") ?? false;
            }
            if (string.IsNullOrEmpty(path) && termbase is LocalTermbase file)
            {
                path = file.FilePath;
                local = true;
            }
            if (string.IsNullOrEmpty(path))
            {
                throw new InvalidOperationException("Termbase " + termbase.Name + " has no location in the project settings.");
            }
            if (path.StartsWith(Scheme, StringComparison.Ordinal))
            {
                return new Uri(path);
            }
            if (custom)
            {
                return new Uri(path.Substring(0, path.LastIndexOf(Separator, StringComparison.Ordinal)));
            }
            if (local)
            {
                var uri = new Uri(path);
                return uri.IsUnc ? new Uri(Scheme + uri.AbsoluteUri) : new Uri(Scheme + "file://" + uri.AbsolutePath);
            }
            if (!path.StartsWith("http", StringComparison.Ordinal))
            {
                return new Uri(Scheme + "http://" + path.Substring(0, path.LastIndexOf(Separator, StringComparison.Ordinal)));
            }
            return new Uri(Scheme + path);
        }

        /// <summary>The file of a local termbase (null for a server or custom termbase), as ProviderUri reads it.</summary>
        internal static string LocalPath(Termbase termbase)
        {
            string path = null;
            bool local = termbase is LocalTermbase;
            if (!string.IsNullOrEmpty(termbase.SettingsXML))
            {
                XElement settings = XDocument.Parse(termbase.SettingsXML).Root;
                path = (string)settings?.Element("Path");
                local = (bool?)settings?.Element("Local") ?? local;
                if ((bool?)settings?.Element("IsCustom") ?? false)
                {
                    return null;
                }
            }
            if (string.IsNullOrEmpty(path) && termbase is LocalTermbase file)
            {
                path = file.FilePath;
                local = true;
            }
            return local && !string.IsNullOrEmpty(path) && !path.StartsWith("sdltb.", StringComparison.Ordinal) ? path : null;
        }

        /// <summary>
        /// A project termbase's provider, opened once. Call on the UI thread: Trados may ask the user to log on to
        /// GroupShare when a server termbase is opened.
        /// </summary>
        internal ITerminologyProvider Open(Termbase termbase)
        {
            Uri uri = ProviderUri(termbase);
            ServerConnections.Allow(uri);
            if (!_providers.TryGetValue(uri.OriginalString, out ITerminologyProvider provider))
            {
                provider = TerminologyProviderManager.Instance.GetTerminologyProvider(uri)
                    ?? throw new InvalidOperationException("Trados has no terminology provider for termbase " + termbase.Name + ".");
                _providers[uri.OriginalString] = provider;
            }
            if (!provider.IsInitialized && !provider.Initialize())
            {
                throw new InvalidOperationException("Trados could not open termbase " + termbase.Name + ". Check the GroupShare connection in Trados (File > Setup > GroupShare Servers).");
            }
            return provider;
        }

        /// <summary>Entries of this termbase read before a change are read again (QA termbase check, Translation panel).</summary>
        internal void Forget(ITerminologyProvider provider)
        {
            string prefix = provider.Uri + "|";
            lock (_cacheLock)
            {
                foreach (string key in _entryTargets.Keys.Where(k => k.StartsWith(prefix, StringComparison.Ordinal)).ToList())
                {
                    _entryTargets.Remove(key);
                }
            }
        }

        private static ILanguage FindIndex(IList<ILanguage> languages, TermbaseConfiguration configuration, string iso)
        {
            string index = configuration.LanguageIndexes?.FirstOrDefault(l => string.Equals(l.ProjectLanguage?.IsoAbbreviation, iso, StringComparison.OrdinalIgnoreCase))?.TermbaseIndex;
            return languages.FirstOrDefault(l => index != null && string.Equals(l.Name, index, StringComparison.OrdinalIgnoreCase))
                ?? languages.FirstOrDefault(l => string.Equals(l.Locale?.Name, iso, StringComparison.OrdinalIgnoreCase))
                ?? languages.FirstOrDefault(l => l.Locale?.Name != null && iso.StartsWith(l.Locale.Name + "-", StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>
        /// Opens the enabled termbases of the project. Call on the UI thread: Trados may ask the user
        /// to log on to GroupShare when a server termbase is opened.
        /// </summary>
        public List<TermbaseContext> Prepare(FileBasedProject project, string sourceIso, string targetIso, out int minimumMatch, out int searchDepth)
        {
            TermbaseConfiguration configuration = project.GetTermbaseConfiguration(true);
            minimumMatch = configuration?.TermRecognitionOptions?.MinimumMatchValue ?? 70;
            searchDepth = Math.Max(1, Math.Min(500, configuration?.TermRecognitionOptions?.SearchDepth ?? 200));
            var contexts = new List<TermbaseContext>();
            foreach (Termbase termbase in configuration?.Termbases ?? new List<Termbase>())
            {
                if (termbase == null || !termbase.Enabled)
                {
                    continue;
                }
                ITerminologyProvider provider = Open(termbase);
                IList<ILanguage> languages = provider.GetLanguages() ?? new List<ILanguage>();
                ILanguage source = FindIndex(languages, configuration, sourceIso);
                ILanguage target = FindIndex(languages, configuration, targetIso);
                if (source == null || target == null)
                {
                    throw new InvalidOperationException("Termbase " + termbase.Name + " has no index for " + (source == null ? sourceIso : targetIso) + ".");
                }
                contexts.Add(new TermbaseContext { Provider = provider, Source = source, Target = target, Name = termbase.Name });
            }
            if (contexts.Count == 0)
            {
                throw new InvalidOperationException("The project has no enabled termbase.");
            }
            return contexts;
        }

        private static bool SameLanguage(EntryLanguage language, ILanguage index) =>
            string.Equals(language.Name, index.Name, StringComparison.OrdinalIgnoreCase)
            || (language.Locale?.Name != null && string.Equals(language.Locale.Name, index.Locale?.Name, StringComparison.OrdinalIgnoreCase));

        /// <summary>What Fidelis reads from a termbase entry: approved and forbidden target terms, definition, term status.</summary>
        internal sealed class EntryInfo
        {
            public string[] Approved;
            public string[] Forbidden;
            public string Definition;
            public List<Dictionary<string, object>> Details;
        }

        /// <summary>
        /// A term is forbidden when one of its own or its language's field values says so. Termbases have no standard
        /// status field, so this works only for termbases whose definition has such a field (e.g. Status = Forbidden).
        /// </summary>
        private static readonly System.Text.RegularExpressions.Regex ForbiddenValue =
            new System.Text.RegularExpressions.Regex(@"\b(forbidden|prohibited|deprecated|banned|rejected|not allowed|do not use|don't use)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

        private static IEnumerable<EntryField> Flatten(IEnumerable<EntryField> fields) =>
            (fields ?? Enumerable.Empty<EntryField>()).SelectMany(f => new[] { f }.Concat(Flatten(f.Fields)));

        internal static EntryInfo Describe(Entry entry, Func<EntryLanguage, bool> isTarget)
        {
            var approved = new List<string>();
            var forbidden = new List<string>();
            var details = new List<Dictionary<string, object>>();
            foreach (EntryLanguage language in (entry?.Languages ?? new List<EntryLanguage>()).Where(isTarget))
            {
                foreach (EntryTerm term in language.Terms ?? new List<EntryTerm>())
                {
                    if (string.IsNullOrWhiteSpace(term.Value))
                    {
                        continue;
                    }
                    List<EntryField> fields = Flatten(term.Fields).ToList();
                    string status = string.Join(" · ", fields.Where(f => !string.IsNullOrWhiteSpace(f.Value)).Select(f => f.Name + ": " + f.Value));
                    bool isForbidden = fields.Concat(Flatten(language.Fields)).Any(f => f.Value != null && ForbiddenValue.IsMatch(f.Value));
                    (isForbidden ? forbidden : approved).Add(term.Value);
                    details.Add(new Dictionary<string, object> { ["term"] = term.Value, ["status"] = status, ["forbidden"] = isForbidden });
                }
            }
            string definition = Flatten(entry?.Fields)
                .Concat((entry?.Languages ?? new List<EntryLanguage>()).SelectMany(l => Flatten(l.Fields)))
                .FirstOrDefault(f => f.Name != null && f.Name.IndexOf("definition", StringComparison.OrdinalIgnoreCase) >= 0 && !string.IsNullOrWhiteSpace(f.Value))?.Value;
            return new EntryInfo { Approved = approved.Distinct().ToArray(), Forbidden = forbidden.Distinct().ToArray(), Definition = definition, Details = details };
        }

        /// <summary>Target side of a termbase entry (cached: entries repeat across segments).</summary>
        private EntryInfo TargetTerms(TermbaseContext context, int entryId)
        {
            string key = context.Provider.Uri + "|" + entryId;
            lock (_cacheLock)
            {
                if (_entryTargets.TryGetValue(key, out EntryInfo cached))
                {
                    return cached;
                }
            }
            EntryInfo info = Describe(context.Provider.GetEntry(entryId), l => SameLanguage(l, context.Target));
            lock (_cacheLock)
            {
                if (_entryTargets.Count >= MaxCachedEntries)
                {
                    _entryTargets.Clear();
                }
                _entryTargets[key] = info;
            }
            return info;
        }

        /// <summary>
        /// Searches one text. GroupShare termbases treat a text starting with * (a footnote mark) as a wildcard search
        /// and build that query without escaping it, so a straight apostrophe ("*a product's price") is a syntax
        /// error ("Incorrect syntax near 's'"); the text is then searched again with ’, which they accept and fuzzy
        /// search still matches. Other failures are reported as before.
        /// </summary>
        internal static IList<SearchResult> SearchText(Func<string, IList<SearchResult>> search, string text)
        {
            try
            {
                return search(text);
            }
            catch (Exception) when (text.IndexOf('\'') >= 0)
            {
                return search(text.Replace('\'', '’'));
            }
        }

        private static readonly System.Text.RegularExpressions.Regex NoSpaceScript =
            new System.Text.RegularExpressions.Regex(@"[\p{IsCJKUnifiedIdeographs}\p{IsHiragana}\p{IsKatakana}\p{IsThai}\p{IsLao}\p{IsKhmer}\p{IsMyanmar}]");

        /// <summary>
        /// Whether a term occurs in the text: case-insensitive, as a whole word (as a substring in scripts written
        /// without spaces).
        /// </summary>
        internal static bool Occurs(string term, string text)
        {
            string needle = (term ?? string.Empty).Trim();
            if (needle.Length == 0 || string.IsNullOrEmpty(text))
            {
                return false;
            }
            if (NoSpaceScript.IsMatch(needle))
            {
                return text.IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0;
            }
            return System.Text.RegularExpressions.Regex.IsMatch(text, @"(?<![\p{L}\p{N}])" + System.Text.RegularExpressions.Regex.Escape(needle) + @"(?![\p{L}\p{N}])",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
        }

        /// <summary>
        /// A search result is a recognised term when its score reaches the project's minimum match, or when the term
        /// itself occurs in the text. Server termbases (GroupShare) score a result against the whole searched text,
        /// so a term inside a sentence ("Shop on Contoso today") scores far below the minimum although it is there;
        /// Trados' term recognition scores it against the matching part of the segment.
        /// </summary>
        internal static bool Recognised(SearchResult result, string text, int minimumMatch) =>
            result != null && (result.Score >= minimumMatch || Occurs(result.Text, text));

        /// <summary>Recognised termbase entries per text. Runs on a worker thread (network calls).</summary>
        public List<List<Dictionary<string, object>>> Search(IReadOnlyList<TermbaseContext> contexts, IReadOnlyList<string> texts, int minimumMatch, int searchDepth)
        {
            var all = new List<List<Dictionary<string, object>>>();
            foreach (string text in texts)
            {
                var hits = new List<Dictionary<string, object>>();
                var seen = new HashSet<string>();
                foreach (TermbaseContext context in contexts)
                {
                    foreach (SearchResult result in SearchText(t => context.Provider.Search(t, context.Source, context.Target, searchDepth, SearchMode.Fuzzy, true), text) ?? new List<SearchResult>())
                    {
                        if (!Recognised(result, text, minimumMatch) || !seen.Add(context.Name + "|" + result.Id))
                        {
                            continue;
                        }
                        EntryInfo entry = TargetTerms(context, result.Id);
                        hits.Add(new Dictionary<string, object>
                        {
                            ["sourceTerm"] = result.Text,
                            // Approved target terms only; terms marked forbidden by a field of the termbase are separate.
                            ["targetTerms"] = entry.Approved,
                            ["forbiddenTerms"] = entry.Forbidden,
                            ["definition"] = entry.Definition,
                            ["details"] = entry.Details,
                            ["termbase"] = context.Name,
                            // The entry's number: Bulk Termbase Correction follows one entry through the project.
                            ["entryId"] = result.Id,
                            ["score"] = result.Score,
                        });
                    }
                }
                all.Add(hits);
            }
            return all;
        }
    }
}
