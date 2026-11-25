using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using Sdl.FileTypeSupport.Framework.BilingualApi;
using Sdl.FileTypeSupport.Framework.NativeApi;
using Sdl.TranslationStudioAutomation.IntegrationApi;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Segment content for the Fidelis segment view, and target edits that keep the segment's
    /// structure intact.
    ///
    /// Content is a flat token list: text, tag pair start/end, placeholder and locked content.
    /// An edit only replaces the text between those structural tokens ("slots"): tags,
    /// placeholders, locked content, segment ids, the source segment and the segment properties
    /// (confirmation level, translation origin, lock) are never changed.
    /// </summary>
    internal static class SegmentContent
    {
        public static List<Dictionary<string, object>> Tokens(ISegment segment, out string notEditable) => Tokens(segment, out notEditable, null);

        /// <param name="changes">Filled with the segment's tracked changes, when given.</param>
        public static List<Dictionary<string, object>> Tokens(ISegment segment, out string notEditable, TrackedChanges changes)
        {
            var tokens = new List<Dictionary<string, object>>();
            string reason = null;
            if (segment != null)
            {
                Walk(segment, tokens, changes, ref reason);
            }
            notEditable = reason;
            return tokens;
        }

        internal const string TrackedChangesReason = "it has tracked changes to review";

        /// <summary>What to do instead, for a segment Fidelis does not edit.</summary>
        internal static string EditHint(string reason) => reason == TrackedChangesReason
            ? "Accept or reject its tracked changes first (Edit translation in Fidelis lists them), or edit it in the Trados Editor."
            : "Edit it in the Trados Editor.";

        /// <summary>Tracked changes of a segment, as the Trados Editor shows them.</summary>
        internal sealed class TrackedChanges
        {
            /// <summary>Every token, deleted text included; a token inside a change has "rev": the change's index.</summary>
            public readonly List<Dictionary<string, object>> Tokens = new List<Dictionary<string, object>>();

            /// <summary>The changes in document order (the index decisions refer to): type, author, date and text.</summary>
            public readonly List<Dictionary<string, object>> Changes = new List<Dictionary<string, object>>();

            internal int Current = -1;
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

        private static string Display(IAbstractBasicTagProperties properties) =>
            string.IsNullOrEmpty(properties?.TagContent) ? properties?.DisplayText ?? string.Empty : properties.TagContent;

        private static string PlainText(IEnumerable<IAbstractMarkupData> items) =>
            string.Concat(items.Select(item =>
                item is IText text ? text.Properties?.Text :
                item is IAbstractMarkupDataContainer container ? PlainText(container) : string.Empty));

        /// <summary>A token of the translation (null tokens: deleted text) and of the review view of the changes.</summary>
        private static void Emit(List<Dictionary<string, object>> tokens, TrackedChanges changes, Dictionary<string, object> token)
        {
            tokens?.Add(token);
            if (changes != null)
            {
                var copy = new Dictionary<string, object>(token);
                if (changes.Current >= 0)
                {
                    copy["rev"] = changes.Current;
                }
                changes.Tokens.Add(copy);
            }
        }

        private static bool IsReviewable(IRevisionMarker revision) =>
            revision.Properties?.RevisionType == RevisionType.Insert || revision.Properties?.RevisionType == RevisionType.Delete;

        private static void Walk(IAbstractMarkupDataContainer container, List<Dictionary<string, object>> tokens, TrackedChanges changes, ref string reason)
        {
            foreach (IAbstractMarkupData item in container)
            {
                switch (item)
                {
                    case IText text:
                        Emit(tokens, changes, Token("text", text.Properties?.Text));
                        break;
                    case ITagPair pair:
                        string id = pair.StartTagProperties?.TagId.Id;
                        Emit(tokens, changes, Token("start", Display(pair.StartTagProperties), id));
                        Walk(pair, tokens, changes, ref reason);
                        Emit(tokens, changes, Token("end", Display(pair.EndTagProperties), id));
                        break;
                    case IPlaceholderTag placeholder:
                        Emit(tokens, changes, Token("ph", Display(placeholder.Properties), placeholder.Properties?.TagId.Id));
                        break;
                    case ILockedContent locked:
                        Emit(tokens, changes, Token("locked", locked.Content == null ? string.Empty : PlainText(locked.Content)));
                        break;
                    case IRevisionMarker revision:
                        RevisionType type = revision.Properties?.RevisionType ?? RevisionType.Unchanged;
                        // Feedback (TQA) is reviewed in the Trados Editor only.
                        reason = reason ?? (IsReviewable(revision) ? TrackedChangesReason : "it contains review feedback");
                        int outer = changes?.Current ?? -1;
                        if (changes != null)
                        {
                            changes.Current = changes.Changes.Count;
                            changes.Changes.Add(new Dictionary<string, object>
                            {
                                ["index"] = changes.Current,
                                ["type"] = type == RevisionType.Insert ? "insert" : type == RevisionType.Delete ? "delete" : "other",
                                ["author"] = revision.Properties?.Author,
                                // As Trados stores it (no time zone conversion).
                                ["date"] = revision.Properties?.Date?.ToString("yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture),
                            });
                        }
                        // Deleted text is not part of the translation, only of the review view.
                        Walk(revision, type == RevisionType.Delete || type == RevisionType.FeedbackDeleted ? null : tokens, changes, ref reason);
                        if (changes != null)
                        {
                            changes.Current = outer;
                        }
                        break;
                    case ICommentMarker comment:
                        reason = reason ?? "it contains a comment";
                        Walk(comment, tokens, changes, ref reason);
                        break;
                    case IAbstractMarkupDataContainer other:
                        reason = reason ?? "it contains markers";
                        Walk(other, tokens, changes, ref reason);
                        break;
                    default:
                        reason = reason ?? "it contains markers";
                        break;
                }
            }
        }

        /// <summary>The tracked changes of a segment in document order, the order Walk numbers them in.</summary>
        private static void CollectRevisions(IAbstractMarkupDataContainer container, List<IRevisionMarker> markers)
        {
            foreach (IAbstractMarkupData item in container)
            {
                if (item is IRevisionMarker revision)
                {
                    markers.Add(revision);
                }
                if (item is IAbstractMarkupDataContainer inner)
                {
                    CollectRevisions(inner, markers);
                }
            }
        }

        /// <summary>
        /// Accepts (true) or rejects (false) tracked changes of a target segment by index (as Describe lists them), the
        /// way the Trados Editor does: an accepted insertion or a rejected deletion keeps its content (tags included)
        /// without the change mark; a rejected insertion or an accepted deletion removes it. Changes without a decision
        /// stay as they are, with their author and date; a change whose content holds an undecided one is refused, so
        /// no change is ever dropped without a decision.
        /// </summary>
        public static void ReviewChanges(ISegment target, IReadOnlyDictionary<int, bool> accept)
        {
            if (accept == null || accept.Count == 0)
            {
                throw new InvalidOperationException("No tracked change was accepted or rejected.");
            }
            var markers = new List<IRevisionMarker>();
            CollectRevisions(target, markers);
            foreach (int index in accept.Keys)
            {
                if (index < 0 || index >= markers.Count)
                {
                    throw new InvalidOperationException("Tracked change " + (index + 1) + " is not in the segment any more. Reload it and review it again.");
                }
                if (!IsReviewable(markers[index]))
                {
                    throw new InvalidOperationException("Change " + (index + 1) + " is review feedback: review it in the Trados Editor.");
                }
            }
            bool Keeps(int i) => (markers[i].Properties.RevisionType == RevisionType.Insert) == accept[i];
            // Checked before anything changes: removing a change's content must not drop a change inside it undecided.
            foreach (int i in accept.Keys.Where(i => !Keeps(i)))
            {
                // A typed walk: segments read from a file do not enumerate as a plain IEnumerable (LINQ OfType).
                var inside = new List<IRevisionMarker>();
                CollectRevisions(markers[i], inside);
                if (inside.Any(inner => !accept.ContainsKey(markers.IndexOf(inner))))
                {
                    throw new InvalidOperationException("Tracked change " + (i + 1) + " contains other tracked changes: accept or reject those first.");
                }
            }
            // An inner change comes after its outer one: last first, so it is resolved before the outer one moves.
            for (int i = markers.Count - 1; i >= 0; i--)
            {
                if (!accept.ContainsKey(i))
                {
                    continue;
                }
                IRevisionMarker marker = markers[i];
                IAbstractMarkupDataContainer parent = marker.Parent;
                if (Keeps(i))
                {
                    marker.MoveAllItemsTo(parent, marker.IndexInParent);
                }
                marker.RemoveFromParent();
            }
        }

        /// <summary>Fingerprint of a segment's content, used to refuse edits made against an outdated copy.</summary>
        public static string Signature(ISegment segment)
        {
            var builder = new StringBuilder();
            var changes = new TrackedChanges();
            foreach (Dictionary<string, object> token in Tokens(segment, out _, changes))
            {
                builder.Append(token["t"]).Append('\u0001').Append(token.TryGetValue("id", out object id) ? id : string.Empty).Append('\u0001').Append(token["v"]).Append('\u0002');
            }
            // Tracked changes count too (accepting one changes the segment); a segment without any keeps its signature.
            if (changes.Changes.Count > 0)
            {
                builder.Append('\u0003');
                foreach (Dictionary<string, object> token in changes.Tokens)
                {
                    builder.Append(token["t"]).Append('\u0001').Append(token.TryGetValue("rev", out object rev) ? rev : string.Empty).Append('\u0001').Append(token["v"]).Append('\u0002');
                }
                foreach (Dictionary<string, object> change in changes.Changes)
                {
                    builder.Append(change["type"]).Append('\u0001').Append(change["author"]).Append('\u0001').Append(change["date"]).Append('\u0002');
                }
            }
            using (SHA256 sha = SHA256.Create())
            {
                return Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(builder.ToString())));
            }
        }

        public static Dictionary<string, object> Describe(ISegmentPair pair, string paragraphUnitId)
        {
            ISegmentPairProperties properties = pair.Properties;
            var changes = new TrackedChanges();
            List<Dictionary<string, object>> target = Tokens(pair.Target, out string reason, changes);
            if (pair.Target == null)
            {
                reason = "it has no target segment";
            }
            else if (properties?.IsLocked == true)
            {
                reason = "it is locked";
            }
            var described = new Dictionary<string, object>
            {
                ["paragraphUnitId"] = paragraphUnitId,
                ["segmentId"] = properties?.Id.Id,
                ["source"] = Tokens(pair.Source, out _),
                ["target"] = target,
                ["confirmation"] = properties?.ConfirmationLevel.ToString(),
                ["locked"] = properties?.IsLocked ?? false,
                ["editable"] = reason == null,
                ["notEditable"] = reason,
                ["signature"] = Signature(pair.Target),
                ["sourceSignature"] = Signature(pair.Source),
            };
            if (changes.Changes.Count > 0)
            {
                // Each change's text: the tokens directly inside it (an inner change has its own).
                foreach (Dictionary<string, object> change in changes.Changes)
                {
                    change["text"] = string.Concat(changes.Tokens.Where(t => t.TryGetValue("rev", out object rev) && Equals(rev, change["index"])).Select(t => (string)t["v"]));
                }
                described["changes"] = changes.Changes;
                described["review"] = changes.Tokens;
            }
            return described;
        }

        /// <summary>The text items between two structural items of a segment.</summary>
        private sealed class Slot
        {
            public IAbstractMarkupDataContainer Container;
            public int InsertAt;
            public readonly List<IText> Texts = new List<IText>();
        }

        /// <summary>Slots in document order: one before the first structural item and one after each.</summary>
        private static void CollectSlots(IAbstractMarkupDataContainer container, List<Slot> slots)
        {
            var slot = new Slot { Container = container, InsertAt = 0 };
            slots.Add(slot);
            for (int i = 0; i < container.Count; i++)
            {
                IAbstractMarkupData item = container[i];
                if (item is IText text)
                {
                    slot.Texts.Add(text);
                    continue;
                }
                if (item is ITagPair pair)
                {
                    CollectSlots(pair, slots);
                }
                else if (!(item is IPlaceholderTag) && !(item is ILockedContent))
                {
                    throw new InvalidOperationException("This segment contains tracked changes, comments or markers. Edit it in the Trados Editor.");
                }
                slot = new Slot { Container = container, InsertAt = i + 1 };
                slots.Add(slot);
            }
        }

        public static int SlotCount(ISegment segment)
        {
            var slots = new List<Slot>();
            CollectSlots(segment, slots);
            return slots.Count;
        }

        /// <summary>A placeholder tag of the source put back into the target: at character <see cref="At"/> of slot <see cref="Slot"/>'s new text.</summary>
        internal sealed class TagInsert
        {
            public int Slot;
            public int At;
            public string TagId;
        }

        private static void CollectTags(IAbstractMarkupDataContainer container, List<IAbstractMarkupData> tags)
        {
            foreach (IAbstractMarkupData item in container)
            {
                if (item is IPlaceholderTag || item is ITagPair)
                {
                    tags.Add(item);
                }
                if (item is IAbstractMarkupDataContainer inner)
                {
                    CollectTags(inner, tags);
                }
            }
        }

        private static string TagIdOf(IAbstractMarkupData tag) =>
            tag is IPlaceholderTag placeholder ? placeholder.Properties?.TagId.Id : (tag as ITagPair)?.StartTagProperties?.TagId.Id;

        /// <summary>
        /// A copy of each source placeholder to put back, checked first: a placeholder of the source (same tag id, so
        /// Trados pairs it with the source's), not in the target already, each once, at a place inside its slot's text.
        /// </summary>
        private static List<IAbstractMarkupData> Restored(ISegment target, ISegment source, IReadOnlyList<TagInsert> inserts, IReadOnlyList<string> texts)
        {
            var restored = new List<IAbstractMarkupData>();
            if (inserts == null || inserts.Count == 0)
            {
                return restored;
            }
            var sourceTags = new List<IAbstractMarkupData>();
            if (source != null)
            {
                CollectTags(source, sourceTags);
            }
            var targetTags = new List<IAbstractMarkupData>();
            CollectTags(target, targetTags);
            var inTarget = new HashSet<string>(targetTags.Select(TagIdOf).Where(id => id != null));
            foreach (TagInsert insert in inserts)
            {
                if (insert.Slot < 0 || insert.Slot >= texts.Count || insert.At < 0 || insert.At > (texts[insert.Slot] ?? string.Empty).Length)
                {
                    throw new InvalidOperationException("A tag to put back has no valid place. Reload the segment and edit it again.");
                }
                if (!(sourceTags.FirstOrDefault(t => TagIdOf(t) == insert.TagId) is IPlaceholderTag placeholder))
                {
                    throw new InvalidOperationException("Tag " + insert.TagId + " is not a placeholder of the source: only those can be put back here. Use the Trados Editor for other tags.");
                }
                if (!inTarget.Add(insert.TagId))
                {
                    throw new InvalidOperationException("Tag " + insert.TagId + " is in the translation already.");
                }
                restored.Add((IAbstractMarkupData)placeholder.Clone());
            }
            return restored;
        }

        /// <summary>
        /// The tags to delete (<paramref name="removes"/>: indexes among the target's tags, the slot after each tag), checked
        /// first: each a placeholder whose id the target has more often than the source, never below the source's count,
        /// with nothing in the slot after it.
        /// </summary>
        private static HashSet<int> Removed(List<Slot> slots, ISegment target, ISegment source, IReadOnlyList<int> removes, IReadOnlyList<string> texts)
        {
            var removed = new HashSet<int>();
            if (removes == null || removes.Count == 0)
            {
                return removed;
            }
            var sourceTags = new List<IAbstractMarkupData>();
            if (source != null)
            {
                CollectTags(source, sourceTags);
            }
            var targetTags = new List<IAbstractMarkupData>();
            CollectTags(target, targetTags);
            var surplus = targetTags.Select(TagIdOf).Where(id => id != null).GroupBy(id => id)
                .ToDictionary(g => g.Key, g => g.Count() - sourceTags.Count(t => t is IPlaceholderTag && TagIdOf(t) == g.Key));
            foreach (int index in removes)
            {
                // Tag index i ends slot i: the tag is the item just before slot i + 1.
                Slot after = index >= 0 && index + 1 < slots.Count ? slots[index + 1] : null;
                if (after == null || after.InsertAt < 1 || !(after.Container[after.InsertAt - 1] is IPlaceholderTag placeholder) || !removed.Add(index))
                {
                    throw new InvalidOperationException("A tag to delete is not a placeholder of this segment. Reload the segment and edit it again.");
                }
                string id = placeholder.Properties?.TagId.Id;
                if (id == null || !surplus.TryGetValue(id, out int extra) || extra < 1 || sourceTags.All(t => TagIdOf(t) != id))
                {
                    throw new InvalidOperationException("Only a copy of a source tag the translation has too many of can be deleted here. Use the Trados Editor for other tags.");
                }
                surplus[id] = extra - 1;
                if (!string.IsNullOrEmpty(texts[index + 1]))
                {
                    throw new InvalidOperationException("A deleted tag must leave no text of its own. Reload the segment and edit it again.");
                }
            }
            return removed;
        }

        /// <summary>
        /// Replaces the text of each slot, puts back placeholders of the source (<paramref name="inserts"/>, copied from
        /// <paramref name="source"/>) and deletes copies of source placeholders the target has too many of
        /// (<paramref name="removes"/>). Text properties are replaced, never changed in place: a cloned segment pair can
        /// share them with the source segment.
        /// </summary>
        public static void ApplyTexts(ISegment target, IReadOnlyList<string> texts, IDocumentItemFactory items, IPropertiesFactory properties, ISegment source = null, IReadOnlyList<TagInsert> inserts = null, IReadOnlyList<int> removes = null)
        {
            var slots = new List<Slot>();
            CollectSlots(target, slots);
            if (slots.Count != texts.Count)
            {
                throw new InvalidOperationException("The tags of the segment changed. Reload the segment and edit it again.");
            }
            List<IAbstractMarkupData> restored = Restored(target, source, inserts, texts);
            HashSet<int> removed = Removed(slots, target, source, removes, texts);
            // Last slot first: earlier insert positions in the same container stay valid.
            for (int s = slots.Count - 1; s >= 0; s--)
            {
                Slot slot = slots[s];
                ApplySlot(slot, texts[s] ?? string.Empty, Enumerable.Range(0, restored.Count).Where(i => inserts[i].Slot == s).OrderBy(i => inserts[i].At).ToList(), restored, inserts, items, properties);
                // A deleted copy is the item before this slot: this slot is done, earlier positions stay valid.
                if (removed.Contains(s - 1))
                {
                    slot.Container[slot.InsertAt - 1].RemoveFromParent();
                }
            }
        }

        private static void ApplySlot(Slot slot, string text, List<int> here, List<IAbstractMarkupData> restored, IReadOnlyList<TagInsert> inserts, IDocumentItemFactory items, IPropertiesFactory properties)
        {
            if (here.Count > 0)
            {
                // The slot's texts are next to each other from InsertAt: replaced by the pieces and the tags between them.
                for (int i = slot.Texts.Count - 1; i >= 0; i--)
                {
                    slot.Texts[i].RemoveFromParent();
                }
                int at = slot.InsertAt, from = 0;
                void Add(string piece)
                {
                    if (piece.Length > 0)
                    {
                        slot.Container.Insert(at++, items.CreateText(properties.CreateTextProperties(piece)));
                    }
                }
                foreach (int i in here)
                {
                    Add(text.Substring(from, inserts[i].At - from));
                    slot.Container.Insert(at++, restored[i]);
                    from = inserts[i].At;
                }
                Add(text.Substring(from));
                return;
            }
            if (string.Concat(slot.Texts.Select(t => t.Properties?.Text)) == text)
            {
                return;
            }
            if (slot.Texts.Count == 0)
            {
                slot.Container.Insert(slot.InsertAt, items.CreateText(properties.CreateTextProperties(text)));
                return;
            }
            int keep = text.Length > 0 ? 1 : 0;
            if (keep == 1)
            {
                slot.Texts[0].Properties = properties.CreateTextProperties(text);
            }
            for (int i = slot.Texts.Count - 1; i >= keep; i--)
            {
                slot.Texts[i].RemoveFromParent();
            }
        }

        /// <summary>XML 1.0 cannot store most control characters; Trados would fail to save them.</summary>
        public static bool HasInvalidCharacters(string text) =>
            text != null && text.Any(c => (c < 0x20 && c != '\t' && c != '\n' && c != '\r') || c == '￾' || c == '￿');
    }

    /// <summary>
    /// Follows every document open in the Trados Editor: subscribes to ContentChanged and
    /// SegmentsConfirmationLevelChanged when a document opens (and for documents already open),
    /// and detaches when it closes. EditorController hands out one cached IStudioDocument per
    /// open document, so a reference set prevents duplicate subscriptions.
    /// </summary>
    internal sealed class DocumentWatcher : IDisposable
    {
        private readonly EditorController _editor;
        private readonly Action<IStudioDocument> _changed;
        // Segment ids changed since the document was opened or last saved, per document.
        private readonly Dictionary<IStudioDocument, HashSet<string>> _watched = new Dictionary<IStudioDocument, HashSet<string>>();

        public DocumentWatcher(EditorController editor, Action<IStudioDocument> changed)
        {
            _editor = editor;
            _changed = changed;
            _editor.Opened += OnOpened;
            _editor.Closed += OnClosed;
            _editor.Saved += OnSaved;
            foreach (IStudioDocument document in _editor.GetDocuments() ?? Enumerable.Empty<IStudioDocument>())
            {
                Attach(document);
            }
        }

        public int Count => _watched.Count;

        private void OnOpened(object sender, DocumentEventArgs e) => Attach(e.Document);

        private void OnClosed(object sender, DocumentEventArgs e) => Detach(e.Document);

        private void OnSaved(object sender, DocumentEventArgs e)
        {
            if (e.Document != null && _watched.TryGetValue(e.Document, out HashSet<string> modified))
            {
                modified.Clear();
            }
        }

        /// <summary>Ids of the segments changed in the document since it was opened or saved.</summary>
        public bool IsModified(IStudioDocument document, string segmentId) =>
            segmentId != null && _watched.TryGetValue(document, out HashSet<string> modified) && modified.Contains(segmentId);

        private void Attach(IStudioDocument document)
        {
            if (document == null || _watched.ContainsKey(document))
            {
                return;
            }
            _watched[document] = new HashSet<string>();
            document.ContentChanged += OnContentChanged;
            document.SegmentsConfirmationLevelChanged += OnConfirmationChanged;
        }

        private void Detach(IStudioDocument document)
        {
            if (document == null || !_watched.Remove(document))
            {
                return;
            }
            document.ContentChanged -= OnContentChanged;
            document.SegmentsConfirmationLevelChanged -= OnConfirmationChanged;
        }

        private void OnContentChanged(object sender, DocumentContentEventArgs e)
        {
            IStudioDocument document = e?.Document ?? sender as IStudioDocument;
            if (document != null && _watched.TryGetValue(document, out HashSet<string> modified))
            {
                foreach (ISegment segment in e?.Segments ?? Enumerable.Empty<ISegment>())
                {
                    string id = segment?.Properties?.Id.Id;
                    if (id != null)
                    {
                        modified.Add(id);
                    }
                }
            }
            _changed(document);
        }

        private void OnConfirmationChanged(object sender, EventArgs e) => _changed(sender as IStudioDocument);

        public void Dispose()
        {
            _editor.Opened -= OnOpened;
            _editor.Closed -= OnClosed;
            _editor.Saved -= OnSaved;
            foreach (IStudioDocument document in _watched.Keys.ToList())
            {
                Detach(document);
            }
        }
    }
}
