using System;
using System.Collections.Generic;
using System.Linq;
using Sdl.Core.Globalization;
using Sdl.LanguagePlatform.Core;
using Sdl.LanguagePlatform.TranslationMemory;
using Sdl.LanguagePlatform.TranslationMemoryApi;
using Sdl.ProjectAutomation.Core;
using Sdl.ProjectAutomation.FileBased;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Translation memory lookups through Trados' own translation providers: the project's file-based and server
    /// (GroupShare) TMs, opened with the provider factories Trados uses. Read-only: only SearchSegments is called;
    /// nothing is added to or changed in a TM. Other providers (machine translation, plug-ins) are listed as skipped.
    /// </summary>
    internal sealed class TradosTranslationMemory
    {
        internal sealed class TmContext
        {
            public ITranslationProviderLanguageDirection Direction;
            public string Name;
            /// <summary>Requests come in parallel: a file TM's searches take turns; a server answers them at once.</summary>
            public object Gate;
        }

        private readonly Dictionary<string, ITranslationProvider> _providers = new Dictionary<string, ITranslationProvider>();

        /// <summary>Trados names TMs by their URI scheme: sdltm.file:///… for files, sdltm.http(s)://… for servers.</summary>
        internal static bool IsTranslationMemory(Uri uri) => uri != null && uri.Scheme.StartsWith("sdltm.", StringComparison.OrdinalIgnoreCase);

        internal static string NameOf(Uri uri)
        {
            string text = Uri.UnescapeDataString(uri.OriginalString);
            int tmName = text.IndexOf("tmName=", StringComparison.OrdinalIgnoreCase);
            if (tmName >= 0)
            {
                return text.Substring(tmName + 7).Split('&')[0];
            }
            string path = text.Split('?')[0].TrimEnd('/');
            return path.Substring(path.LastIndexOfAny(new[] { '/', '\\' }) + 1);
        }

        internal static bool IsServer(Uri uri) => uri.Scheme.IndexOf("http", StringComparison.OrdinalIgnoreCase) >= 0;

        /// <summary>
        /// A TM opened with the provider factory Trados uses, once per URI: the QA lookups, the Translation panels and
        /// TM management share it (one connection, and one lock of a file TM's database). UI thread: Trados may ask the
        /// user to log on to a server.
        /// </summary>
        internal ITranslationProvider Open(TranslationProviderReference reference)
        {
            string key = reference.Uri.OriginalString;
            ServerConnections.Allow(reference.Uri);
            lock (_providers)
            {
                if (!_providers.TryGetValue(key, out ITranslationProvider provider))
                {
                    ITranslationProviderFactory factory = TranslationProviderManager.GetTranslationProviderFactory(reference.Uri)
                        ?? throw new InvalidOperationException("Trados has no provider for this translation memory.");
#pragma warning disable CS0618 // The factories still take a credential store; an empty one lets server TMs use the login Trados has cached.
                    provider = factory.CreateTranslationProvider(reference.Uri, reference.State, new TranslationProviderCredentialStore());
#pragma warning restore CS0618
                    _providers[key] = provider;
                }
                return provider;
            }
        }

        /// <summary>
        /// Opens the TMs that the project searches for one target language (its language-specific list when it
        /// overrides the project list). Call on the UI thread: Trados may ask the user to log on to a server.
        /// Providers that are not TMs, do not cover the language pair or cannot be opened go to <paramref name="skipped"/>.
        /// </summary>
        public List<TmContext> Prepare(FileBasedProject project, string sourceIso, string targetIso, List<Dictionary<string, object>> skipped)
        {
            TranslationProviderConfiguration configuration = project.GetTranslationProviderConfiguration(new Language(targetIso));
            if (configuration == null || !configuration.OverrideParent)
            {
                configuration = project.GetTranslationProviderConfiguration();
            }
            var pair = new LanguagePair(new CultureCode(sourceIso), new CultureCode(targetIso));
            var contexts = new List<TmContext>();
            foreach (TranslationProviderCascadeEntry entry in configuration?.Entries ?? new List<TranslationProviderCascadeEntry>())
            {
                TranslationProviderReference reference = entry?.MainTranslationProvider;
                if (reference?.Uri == null || !reference.Enabled || !entry.PerformNormalSearch)
                {
                    continue;
                }
                // Machine translation and plug-in providers are not TMs: left out silently (the project's resource list
                // shows them); only TMs that could not be searched are reported.
                if (!IsTranslationMemory(reference.Uri))
                {
                    continue;
                }
                string name = NameOf(reference.Uri);
                try
                {
                    ITranslationProvider provider = Open(reference);
                    if (!provider.SupportsLanguageDirection(pair))
                    {
                        skipped.Add(new Dictionary<string, object> { ["tm"] = provider.Name ?? name, ["reason"] = "No " + sourceIso + " → " + targetIso + " language pair." });
                        continue;
                    }
                    contexts.Add(new TmContext { Direction = provider.GetLanguageDirection(pair), Name = provider.Name ?? name, Gate = IsServer(reference.Uri) ? new object() : provider });
                }
                catch (Exception ex)
                {
                    skipped.Add(new Dictionary<string, object> { ["tm"] = name, ["reason"] = ex.Message });
                }
            }
            return contexts;
        }

        /// <summary>
        /// Searches each text in every TM (on a worker thread: server TMs are network calls). Matches are sorted by
        /// score, highest first. A TM that fails is reported in <paramref name="failed"/> and the others are still searched.
        /// </summary>
        public List<List<Dictionary<string, object>>> Search(IReadOnlyList<TmContext> tms, IReadOnlyList<string> texts, string sourceIso, int minScore, int maxResults, List<Dictionary<string, object>> failed)
        {
            // ComputeTranslationProposal: the target as Trados inserts it, numbers and other placeables of the searched
            // text put in (a TM unit "1." → "1." is a 100% match for "2.", proposing "2.").
            var settings = new SearchSettings { Mode = SearchMode.NormalSearch, MinScore = Math.Max(30, Math.Min(100, minScore)), MaxResults = Math.Max(1, Math.Min(20, maxResults)), ComputeTranslationProposal = true };
            var culture = new CultureCode(sourceIso);
            Segment[] segments = texts.Select(text =>
            {
                var segment = new Segment(culture);
                segment.Add(text ?? string.Empty);
                return segment;
            }).ToArray();
            List<List<Dictionary<string, object>>> all = texts.Select(_ => new List<Dictionary<string, object>>()).ToList();
            foreach (TmContext tm in tms)
            {
                try
                {
                    SearchResults[] results;
                    lock (tm.Gate ?? tm)
                    {
                        results = tm.Direction.SearchSegmentsMasked(settings, segments, segments.Select(_ => true).ToArray()) ?? new SearchResults[0];
                    }
                    for (int i = 0; i < results.Length && i < all.Count; i++)
                    {
                        foreach (SearchResult result in results[i]?.Results ?? new List<SearchResult>())
                        {
                            Dictionary<string, object> match = Match(tm.Name, result);
                            if (match != null)
                            {
                                all[i].Add(match);
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    failed.Add(new Dictionary<string, object> { ["tm"] = tm.Name, ["reason"] = ex.Message });
                }
            }
            foreach (List<Dictionary<string, object>> matches in all)
            {
                matches.Sort((a, b) => ((int)b["score"]).CompareTo((int)a["score"]));
            }
            return all;
        }

        private static Dictionary<string, object> Match(string tmName, SearchResult result)
        {
            TranslationUnit unit = result?.MemoryTranslationUnit;
            if (unit?.SourceSegment == null || unit.TargetSegment == null)
            {
                return null;
            }
            SystemFields fields = unit.SystemFields;
            ScoringResult scoring = result.ScoringResult;
            string Date(DateTime value) => value == default ? null : value.ToUniversalTime().ToString("o");
            return new Dictionary<string, object>
            {
                ["tm"] = tmName,
                ["score"] = scoring?.Match ?? 0,
                // Context matches need the document context of the segment, which a text search does not have.
                ["context"] = scoring != null && scoring.TextContextMatch != TextContextMatch.NoMatch,
                ["source"] = unit.SourceSegment.ToPlain(),
                // The source as stored in the TM; the target adapted to the searched text, as the Trados Editor shows it.
                ["target"] = (result.TranslationProposal?.TargetSegment ?? unit.TargetSegment).ToPlain(),
                ["created"] = Date(fields?.CreationDate ?? default),
                ["createdBy"] = fields?.CreationUser,
                ["changed"] = Date(fields?.ChangeDate ?? default),
                ["changedBy"] = fields?.ChangeUser,
                ["useCount"] = fields?.UseCount ?? 0,
            };
        }
    }
}
