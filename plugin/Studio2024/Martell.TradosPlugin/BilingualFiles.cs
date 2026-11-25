using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Sdl.Core.Globalization;
using Sdl.FileTypeSupport.Framework.BilingualApi;
using Sdl.FileTypeSupport.Framework.Core.Utilities.IntegrationApi;
using Sdl.FileTypeSupport.Framework.IntegrationApi;

namespace Martell.TradosPlugin
{
    /// <summary>One target edit: new slot texts for a segment that must still have the expected content.</summary>
    internal sealed class SegmentEdit
    {
        public string ParagraphUnitId { get; set; }
        public string SegmentId { get; set; }
        public string Expected { get; set; }
        /// <summary>New slot texts; null changes only the status.</summary>
        public IReadOnlyList<string> Texts { get; set; }
        /// <summary>Placeholders of the source put back into the target, with Texts.</summary>
        public IReadOnlyList<SegmentContent.TagInsert> Inserts { get; set; }
        /// <summary>Copies of source placeholders deleted from the target (indexes among its tags), with Texts.</summary>
        public IReadOnlyList<int> Removes { get; set; }
        /// <summary>Status to set (a ConfirmationLevel name such as Translated); null keeps the status.</summary>
        public string Confirmation { get; set; }
        /// <summary>Tracked changes to accept (true) or reject (false), by index; never together with Texts.</summary>
        public IReadOnlyDictionary<int, bool> Decisions { get; set; }
    }

    /// <summary>
    /// Reads and edits bilingual files (.sdlxliff) without opening them in the Trados Editor,
    /// through Trados' File Type Support Framework (the parser and writer Trados itself uses).
    ///
    /// An edit is written to a temporary file next to the original and verified before anything
    /// is replaced: same segments in the same order, sources, statuses and every other segment
    /// unchanged, tags of the edited targets unchanged, and the edited segments' status the requested one. Only then is the original copied to the
    /// backup folder and replaced. Any failure leaves the original file as it was.
    /// </summary>
    internal static class BilingualFiles
    {
        private static readonly Lazy<IFileTypeManager> Manager = new Lazy<IFileTypeManager>(() => DefaultFileTypeManager.CreateInstance(true));
        private static readonly object WriteLock = new object();

        private static string Key(string paragraphUnitId, string segmentId) => paragraphUnitId + "|" + segmentId;

        /// <summary>A Trados confirmation level by name (Draft, Translated, ApprovedSignOff…); null or empty keeps the status.</summary>
        internal static ConfirmationLevel? ParseConfirmation(string name)
        {
            if (string.IsNullOrEmpty(name))
            {
                return null;
            }
            if (Enum.TryParse(name, false, out ConfirmationLevel level) && Enum.IsDefined(typeof(ConfirmationLevel), level))
            {
                return level;
            }
            throw new InvalidOperationException("Unknown segment status: " + name + ".");
        }

        public static List<Dictionary<string, object>> ReadSegments(string path)
        {
            var collector = new SegmentCollector();
            IMultiFileConverter converter = Manager.Value.GetConverter(path, null);
            converter.AddBilingualProcessor(collector);
            converter.Parse();
            return collector.Segments;
        }

        /// <returns>The edited segments as they are now in the file.</returns>
        public static List<Dictionary<string, object>> ApplyEdits(string path, IReadOnlyList<SegmentEdit> edits, string backupFolder, out string backupPath)
        {
            lock (WriteLock)
            {
                List<Dictionary<string, object>> before = ReadSegments(path);
                // Same folder (same drive) and extension: the framework recognises bilingual files by extension.
                string temp = Path.Combine(Path.GetDirectoryName(path), Path.GetFileNameWithoutExtension(path) + ".fidelis-" + Guid.NewGuid().ToString("N") + ".sdlxliff");
                try
                {
                    var writer = new SegmentWriter(edits);
                    IMultiFileConverter converter = Manager.Value.GetConverterToDefaultBilingual(path, temp, null);
                    converter.AddBilingualProcessor(writer);
                    converter.Parse();
                    writer.EnsureAllApplied();
                    List<Dictionary<string, object>> edited = Verify(before, ReadSegments(temp), edits, writer.Written);

                    Directory.CreateDirectory(backupFolder);
                    // Milliseconds: two writes in the same second must not overwrite the backup of the original.
                    backupPath = Path.Combine(backupFolder, DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + " " + Path.GetFileName(path));
                    File.Copy(path, backupPath, false);
                    File.Replace(temp, path, null, true);
                    PruneBackups(backupFolder, Path.GetFileName(path));
                    return edited;
                }
                finally
                {
                    if (File.Exists(temp))
                    {
                        File.Delete(temp);
                    }
                }
            }
        }

        /// <summary>Backups kept per file: the newest ones; older copies of client files are deleted.</summary>
        internal const int BackupsPerFile = 20;

        internal static void PruneBackups(string backupFolder, string fileName)
        {
            // Names start with a sortable time stamp: "20261019-021503-123 name.sdlxliff" (older: without "-123").
            var stamp = new System.Text.RegularExpressions.Regex(@"^\d{8}-\d{6}(-\d{3})? ");
            IEnumerable<string> ofThisFile = Directory.GetFiles(backupFolder).Where(f =>
            {
                string name = Path.GetFileName(f);
                System.Text.RegularExpressions.Match m = stamp.Match(name);
                return m.Success && string.Equals(name.Substring(m.Length), fileName, StringComparison.OrdinalIgnoreCase);
            });
            // Sorted by time stamp (digits only, so old and new names compare correctly).
            foreach (string old in ofThisFile.OrderByDescending(f => stamp.Match(Path.GetFileName(f)).Value.Replace("-", string.Empty).Trim().PadRight(17, '0'), StringComparer.Ordinal).Skip(BackupsPerFile))
            {
                try
                {
                    File.Delete(old);
                }
                catch (IOException)
                {
                    // In use (e.g. opened by the user): tried again after the next write.
                }
                catch (UnauthorizedAccessException)
                {
                }
            }
        }

        private static string Structure(object tokens) =>
            string.Join("\u0002", ((IEnumerable<Dictionary<string, object>>)tokens).Where(t => (string)t["t"] != "text").Select(t => t["t"] + "\u0001" + (t.TryGetValue("id", out object id) ? id : string.Empty) + "\u0001" + t["v"]));

        private static List<string> Slots(object tokens)
        {
            var slots = new List<string> { string.Empty };
            foreach (Dictionary<string, object> token in (IEnumerable<Dictionary<string, object>>)tokens)
            {
                if ((string)token["t"] == "text")
                {
                    slots[slots.Count - 1] += (string)token["v"];
                }
                else
                {
                    slots.Add(string.Empty);
                }
            }
            return slots;
        }

        /// <param name="written">Target signatures, as written, of the segments whose tracked changes were reviewed or tags put back.</param>
        private static List<Dictionary<string, object>> Verify(List<Dictionary<string, object>> before, List<Dictionary<string, object>> after, IReadOnlyList<SegmentEdit> edits, IReadOnlyDictionary<string, string> written)
        {
            const string Unchanged = " The file was not changed.";
            if (before.Count != after.Count)
            {
                throw new InvalidOperationException("Check failed: the number of segments would change." + Unchanged);
            }
            Dictionary<string, SegmentEdit> byKey = edits.ToDictionary(e => Key(e.ParagraphUnitId, e.SegmentId));
            var edited = new List<Dictionary<string, object>>();
            for (int i = 0; i < before.Count; i++)
            {
                Dictionary<string, object> b = before[i];
                Dictionary<string, object> a = after[i];
                string key = Key((string)b["paragraphUnitId"], (string)b["segmentId"]);
                if (key != Key((string)a["paragraphUnitId"], (string)a["segmentId"]))
                {
                    throw new InvalidOperationException("Check failed: the segmentation would change." + Unchanged);
                }
                byKey.TryGetValue(key, out SegmentEdit edit);
                // Only an edited segment may change status, and only to the status asked for.
                string confirmation = ParseConfirmation(edit?.Confirmation)?.ToString() ?? (string)b["confirmation"];
                if ((string)b["sourceSignature"] != (string)a["sourceSignature"] || !Equals(confirmation, a["confirmation"]) || !Equals(b["locked"], a["locked"]))
                {
                    throw new InvalidOperationException("Check failed: segment " + b["segmentId"] + " would change beyond its translation text and status." + Unchanged);
                }
                if (edit == null)
                {
                    if ((string)b["signature"] != (string)a["signature"])
                    {
                        throw new InvalidOperationException("Check failed: segment " + b["segmentId"] + ", which was not edited, would change." + Unchanged);
                    }
                    continue;
                }
                if (edit.Decisions != null || edit.Inserts?.Count > 0 || edit.Removes?.Count > 0)
                {
                    // Reviewing changes, putting tags back or deleting copies changes the tags: the file must read back exactly as written.
                    if (!written.TryGetValue(key, out string signature) || signature != (string)a["signature"])
                    {
                        throw new InvalidOperationException(edit.Decisions != null
                            ? "Check failed: the tracked changes of segment " + b["segmentId"] + " would not be saved as reviewed." + Unchanged
                            : "Check failed: segment " + b["segmentId"] + " would not contain exactly the edited text with its tags." + Unchanged);
                    }
                }
                else if (edit.Texts == null)
                {
                    if ((string)b["signature"] != (string)a["signature"])
                    {
                        throw new InvalidOperationException("Check failed: the translation of segment " + b["segmentId"] + " would change, but only its status was to change." + Unchanged);
                    }
                }
                else if (Structure(b["target"]) != Structure(a["target"]) || !Slots(a["target"]).SequenceEqual(edit.Texts.Select(t => t ?? string.Empty)))
                {
                    throw new InvalidOperationException("Check failed: segment " + b["segmentId"] + " would not contain exactly the edited text with its tags." + Unchanged);
                }
                edited.Add(a);
            }
            return edited;
        }

        private sealed class SegmentCollector : AbstractBilingualContentProcessor
        {
            public readonly List<Dictionary<string, object>> Segments = new List<Dictionary<string, object>>();

            public override void ProcessParagraphUnit(IParagraphUnit paragraphUnit)
            {
                if (!paragraphUnit.IsStructure)
                {
                    string unitId = paragraphUnit.Properties?.ParagraphUnitId.Id;
                    foreach (ISegmentPair pair in paragraphUnit.SegmentPairs)
                    {
                        Dictionary<string, object> segment = SegmentContent.Describe(pair, unitId);
                        segment["modified"] = false;
                        Segments.Add(segment);
                    }
                }
                base.ProcessParagraphUnit(paragraphUnit);
            }
        }

        private sealed class SegmentWriter : AbstractBilingualContentProcessor
        {
            private readonly Dictionary<string, SegmentEdit> _edits;
            private readonly HashSet<string> _applied = new HashSet<string>();

            /// <summary>Target signature of each segment whose tracked changes were reviewed or tags put back, as written.</summary>
            public readonly Dictionary<string, string> Written = new Dictionary<string, string>();

            public SegmentWriter(IReadOnlyList<SegmentEdit> edits)
            {
                _edits = edits.ToDictionary(e => Key(e.ParagraphUnitId, e.SegmentId));
            }

            public override void ProcessParagraphUnit(IParagraphUnit paragraphUnit)
            {
                if (!paragraphUnit.IsStructure)
                {
                    string unitId = paragraphUnit.Properties?.ParagraphUnitId.Id;
                    foreach (ISegmentPair pair in paragraphUnit.SegmentPairs)
                    {
                        string key = Key(unitId, pair.Properties?.Id.Id);
                        if (!_edits.TryGetValue(key, out SegmentEdit edit))
                        {
                            continue;
                        }
                        Dictionary<string, object> current = SegmentContent.Describe(pair, unitId);
                        // Reviewing tracked changes needs them; any other edit needs an editable segment.
                        if (edit.Decisions != null ? !current.ContainsKey("changes") : !(bool)current["editable"])
                        {
                            throw new InvalidOperationException(edit.Decisions != null
                                ? "Segment " + edit.SegmentId + " has no tracked changes any more. Reload it."
                                : "Fidelis cannot edit segment " + edit.SegmentId + " because " + current["notEditable"] + ". " + SegmentContent.EditHint((string)current["notEditable"]));
                        }
                        if ((string)current["signature"] != edit.Expected)
                        {
                            throw new InvalidOperationException("Segment " + edit.SegmentId + " changed in the file after you started editing. Reload it and edit it again.");
                        }
                        if (edit.Decisions != null)
                        {
                            SegmentContent.ReviewChanges(pair.Target, edit.Decisions);
                            Written[key] = SegmentContent.Signature(pair.Target);
                        }
                        else if (edit.Texts != null)
                        {
                            SegmentContent.ApplyTexts(pair.Target, edit.Texts, ItemFactory, ItemFactory.PropertiesFactory, pair.Source, edit.Inserts, edit.Removes);
                            if (edit.Inserts?.Count > 0 || edit.Removes?.Count > 0)
                            {
                                Written[key] = SegmentContent.Signature(pair.Target);
                            }
                        }
                        ConfirmationLevel? level = ParseConfirmation(edit.Confirmation);
                        if (level.HasValue)
                        {
                            pair.Properties.ConfirmationLevel = level.Value;
                        }
                        _applied.Add(key);
                    }
                }
                base.ProcessParagraphUnit(paragraphUnit);
            }

            public void EnsureAllApplied()
            {
                List<string> missing = _edits.Keys.Where(k => !_applied.Contains(k)).ToList();
                if (missing.Count > 0)
                {
                    throw new InvalidOperationException("Segment " + string.Join(", ", missing.Select(k => k.Split('|').Last())) + " was not found in the file. The file was not changed.");
                }
            }
        }
    }
}
