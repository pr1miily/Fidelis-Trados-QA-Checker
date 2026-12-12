# Termbase management

Screen: *Termbases* (`Ctrl+4`), inside Trados only. Source: [`src/screens/termbases/TermbasesScreen.tsx`](../../src/screens/termbases/TermbasesScreen.tsx), [`src/qa/termbaseEntries.ts`](../../src/qa/termbaseEntries.ts), [`src/qa/termExchange.ts`](../../src/qa/termExchange.ts), `entryStore.ts` (the entries kept and read in the background), `TermbaseSync.tsx`, `TermbaseExport.tsx`, `TermbaseProfiles.tsx`, `TermbaseManagement.cs` (`TermbaseManagement`, `TermbaseEntryXml`, `MultiTermEntries`), `TradosTermbaseEditor.cs`, `HostBridge.cs` (`listTermbases`, `indexTermbase`, `getTermbaseEntries`, `getTermbaseEntry`, `editTermbaseEntry`, `deleteTermbaseEntry`, `addInTrados`, `editInTrados`, `openInMultiTerm`).

The termbases of the selected Trados project, local and GroupShare, searched and read in full; entries added, edited and deleted in both (GroupShare: through Trados' own editor and Trados' own GroupShare provider, with the user's rights). Nothing is changed without the user saving or confirming, and translations are never changed.

## What Fidelis can and cannot change

Two write paths, each used only where it was found to work:

- **Trados' own termbase editor** (the editor of the Termbase Viewer in the Editor view): the Trados Studio SDK's `ITerminologyProviderViewerWinFormsUI`, obtained from `TerminologyProviderManager.GetTerminologyProviderViewerWinFormsUI` ([RWS API reference](https://developers.rws.com/studio-api-docs/api/terminology/Sdl.Terminology.TerminologyProvider.Core.ITerminologyProviderViewerWinFormsUI.html), [Adding terms](https://developers.rws.com/studio-api-docs/apiconcepts/terminology/adding_terms.html)). Fidelis opens it in a window of its own with `AddTerm` (a new entry), `AddAndEditTerm` (a term added to an existing entry) or `EditTerm`, and the user saves there (`SaveTerm`). It goes through Trados' connection to the termbase, local or GroupShare, with Trados' GroupShare login and the user's rights on the termbase.
- **MultiTerm's object model** (TMO, `Sdl.MultiTerm.TMO.Interop`, installed with Trados' termbase engine): Fidelis's own editor and Delete, for local termbases.
- **Trados' own termbase provider** behind the Termbase Viewer (`ITermbaseViewerTerminologyProvider` in `Sdl.TranslationStudio.Terminology.dll`, implemented by Trados' file and GroupShare providers; not part of the Trados SDK, reached by reflection in `TradosProviderInternals`): `DeleteEntry` (the Termbase Viewer's own delete), `AccessPermissions` (the user's rights: export, and per language index read, write and remove) and the entry count. Used for GroupShare termbases only, where the SDK offers nothing.

| Operation | Local termbase | GroupShare termbase |
|---|---|---|
| Search, view the whole entry | Fidelis (Trados' provider) | Fidelis (Trados' provider, Trados' GroupShare login) |
| Download the terminology (MultiTerm XML, TBX, Excel, CSV) | Fidelis (Trados' export, `ITerminologyExport`) | Fidelis: every entry read through Trados' provider (`Search` per language index, `GetEntry`), checked against the number of entries Trados counts; refused without the GroupShare export right |
| Native backup (.sdltb) | Fidelis (a copy of the termbase file) | Not offered: a GroupShare termbase has no file Fidelis can reach |
| Synchronize: changes to existing entries, obsolete marks, term removal, entry deletion | Fidelis (MultiTerm's object model), after a review and a confirmation | Not offered (see below) |
| Synchronize: new entries | Trados' import (`ITerminologyImport`), counted only when read back | Trados' import, counted only when read back |
| Add an entry, after Fidelis's duplicate check | Trados' editor | Trados' editor, with the user's GroupShare rights |
| Add a term to an existing entry (from the duplicate check) | Trados' editor | Trados' editor |
| Edit an entry | Fidelis's editor (terms, text and picklist fields) | Trados' editor |
| Delete an entry (the whole entry, all languages) | Fidelis, after a confirmation | Fidelis, through Trados' own GroupShare provider (`DeleteEntry`), after a confirmation and a check of the user's remove rights; read back |
| Remove one term of an entry | Fidelis's editor | Trados' editor |
| Add a language to an entry; remove a language's last term; date, number, Boolean and multimedia fields | Trados' editor or MultiTerm (not in Fidelis's editor) | Trados' editor |

Limits found, and why:

- **`ITerminologyProvider` is read-only.** It has no add, edit or delete. Its `IsReadOnly` is what Trados reports for the user: Fidelis uses it, and does not treat every server termbase as read-only.
- **Exporting a GroupShare termbase.** Trados' GroupShare provider (`ServerBasedTerminologyProvider`) implements `ITerminologyProvider` and the Termbase Viewer's interface, but not `ITerminologyExport` (checked in `Sdl.TranslationStudio.Terminology.dll`): calling Trados' export failed with *its terminology provider has no export*. Fidelis reads every entry through the provider instead and writes it as MultiTerm XML: ids, fields at every level (cross references kept as MultiTerm writes them), terms and history. On a copy of MultiTerm's sample termbase this matches Trados' own export entry for entry. When Trados counts more entries than the search listed, the missing ones are looked for by number; a read still short of the count is refused, never exported short.
- **Deleting a GroupShare entry.** The Trados SDK has no delete (neither `ITerminologyProvider` nor the viewer interface `ITerminologyProviderViewerWinFormsUI`), and MultiTerm's object model reaches GroupShare only through `Connect(user, password)` with the user's GroupShare password, which Fidelis does not ask for. The GroupShare REST API has entry endpoints, but needs a GroupShare login of its own. Trados' own GroupShare provider has `DeleteEntry`, the delete of the Termbase Viewer, through Trados' connection and the user's rights: Fidelis uses it, after the same steps the viewer takes (`InitTermbaseInfo` for the language pair). It is not part of the SDK, so a Trados update may change it; Fidelis then says Trados' provider has no delete. It runs only inside Trados (outside it, MultiTerm's engine fails with an access violation), and has not been observed on a GroupShare server yet.
- **Adding an entry through MultiTerm's object model** fails in native code (every variant tried on copies of MultiTerm's sample termbase), and a scripted import adds nothing. Trados' editor adds entries instead.
- **MultiTerm's object model keeps a language left out of a saved entry.** So Fidelis's editor does not remove a language's last term; Trados' editor does.
- **Bulk changes on GroupShare.** The Trados SDK has no update or delete for terminology providers, and MultiTerm's object model needs the user's GroupShare password: a synchronization changes GroupShare entries only by adding new ones (Trados' import); other changes are listed, and made one at a time with Edit and Delete entry or in MultiTerm.
- **Trados' import outside Trados.** `ITerminologyImport.Import` returned without an error but added nothing when tested on a copy of MultiTerm's sample termbase outside Trados (both overloads; MultiTerm still counted 30 entries). Inside Trados it has not been confirmed yet. Fidelis therefore counts an entry as added only when it finds it in the termbase afterwards, and says so when nothing was added.
- **Trados' editor needs Trados.** It runs only in Trados' process (outside Trados it stops with a stack overflow), so its tests are in Trados, not in the automated suite.

A termbase shows the reason in a note, with the actions it cannot do disabled. Reasons include: Trados opens it read-only (for GroupShare: the user's rights allow reading only), Trados has no termbase editor for it, its file is missing or read-only, or MultiTerm's object model is not installed.

## Loading, refresh and kept state

- **One loader.** While the termbases open, a search runs, the termbase is read for an export or a comparison, or a synchronization is applied, the Fidelis cat of the TM and Termbase panels shows in the place of the content. A search over entries already shown dims them with the cat on top, after a moment, so a quick search does not flicker; buttons are disabled meanwhile rather than showing a second spinner.
- **Kept while away.** The screen stays open while another screen shows (`AppShell`, `ScreenHiddenContext`): returning keeps the termbase, language, search, status filter, selection, scroll position, the section, uploads, a comparison and an export read, without reading the termbase again. A dialog left open waits until the screen shows again.
- **Read again only when needed.** *Read the termbases again* (the refresh button) reads the list and the search again. After a change made here the entry is updated in place; after a change elsewhere in Fidelis (a synchronization) the search is read again. An export read made before a change is marked as such, with *Read again*. A search with the same termbase, language and text is not sent twice at once, and an older answer never replaces a newer one.
- **Failures keep what was read.** A failed list or search (an expired GroupShare login, a server away) shows its error above the entries read before, with the time they were read and *Try again*; a failed export read keeps the termbase read before.

## Adding and editing in Trados' editor

1. **Add entry** checks the term against the termbase first (Unicode-normalized, case aside). A duplicate is listed with *Add the translation to this entry*; *Add a new entry anyway* stays possible.
2. Trados' editor opens with the source term, and the translation when one was typed, filled in; the second language is the project's target language when the termbase has it.
3. The user completes the entry there and clicks **Save to termbase** (Trados saves it), then **Close**. Closing with unsaved changes asks first.
4. Fidelis opens the termbase again and reads it back. A new entry is the one with the term that was not there before; an edited entry must read differently from before. Only then does Fidelis report it saved, show it and select it; otherwise it says what it found (*closed without saving*, *Trados reported a change, but…*).

Local termbases are copied to the backups folder before Trados' editor changes them, as before Fidelis's own changes.

## Import and synchronization

*Import & synchronize* compares uploaded terminology with the selected termbase and applies only what the user approves. Upload → map columns → termbase and profile → compare → resolve → preview → apply → verify.

**Files.** Drag and drop, or *Browse files*, one or several: `.xlsx` (each visible sheet), `.xls` (converted to `.xlsx` by Microsoft Excel, read-only; without Excel, the reason), `.csv` (comma, semicolon, tab or bar, quoted cells), `.tbx` (TBX v2 or v3), MultiTerm XML (`.xml`), and `.sdltb` (read through Trados from a temporary copy, deleted afterwards; its entry numbers are not used). Files over 200 MB, empty files and other formats are refused with the reason; languages a TBX or MultiTerm XML file has but the termbase does not are named and left out.

**Columns.** Any number of columns in any order: the first row with text is the header. Fidelis suggests what each column holds from its header: the entry number (`ID`, `Entry ID`), a language (the termbase's language names, locale codes such as `en-US`, or Trados' language names), a field of the termbase (also `Status (en-US)`, `German - Note`, `de_Status` for one language's terms), or nothing. Each column shows two example values and can be changed: ignored, entry number, terms of a language, or a field (entry, language or term level). Synonyms in one cell are split at the separator (`;` by default).

**Mode and scope.**

| Mode | What it proposes |
|---|---|
| Add only | New entries. Existing terminology is listed but kept |
| Add & update | New entries, and changes to existing entries by the rules below |
| Full synchronization | Additions, changes, duplicates, conflicts, unchanged terminology and, for a complete file, terminology missing from it |

Before comparing, the user must choose whether the file is **a partial update** or **complete for the chosen languages** (an authoritative replacement). Terminology missing from the file is proposed only for a complete file in Full synchronization.

**Matching.** An uploaded entry is matched by its entry number when the file has one; otherwise by a term in the same language, compared after Unicode normalization, space variants and (unless *Case-sensitive*) case. An entry whose terms are in several termbase entries, an entry number whose entry has none of the terms, and an entry that shares terms of one language only while its other languages have no term in common and a context field (*Fields that tell meanings apart*, e.g. Definition, Subject) differs are **conflicts**: possibly another meaning, never an update. A term the entry does not have in a language it has is a **new term** (a synonym or alternative translation). Matching source terms alone never overwrite anything.

**Review.** Totals per change type (new entry, new term, changed field, unchanged, duplicate in file, conflict, term not in file, entry not in file; click one to filter), a search, sorting by column, and a table with *Existing term*, *Uploaded term*, *Language*, *Change type*, *Existing value*, *Proposed value* and the *Action*. Rows can be selected (all shown, or one by one) and given an action in bulk; only actions a row allows are applied to it.

| Change | Actions (default first) |
|---|---|
| New entry | Add as new entry, Skip |
| New term | Add term to entry, Skip (*Add only*: Skip) |
| Changed field | by the rule: *Fill empty fields only* (keep existing values, fill empty ones), *Replace values*, *Merge values*, *Keep existing values*; each row: Replace, Merge, Keep |
| Duplicate in file | Skip |
| Conflict | Keep existing, Add as separate entry (and Add term to entry when it may be the same concept) |
| Term not in file | Keep existing, Mark obsolete (when the termbase has a status picklist and a value is chosen), Remove this term (not a language's last term) |
| Entry not in file | Keep existing, Mark obsolete, Delete whole entry (all languages) |

Removing a term and deleting a whole entry are never chosen by default, not even by a profile.

**Apply.** The summary lists new entries, updated entries, obsolete marks, removed terms and deleted entries (removals in red). *Apply* asks for confirmation, naming the removals (*Apply and remove N*). For a local termbase the plug-in then copies the termbase file to the backups folder; changes each entry in one MultiTerm session only if it still has the terms it had at the comparison (otherwise *skipped: compare again*); collects a result per entry (updated, deleted, skipped, failed with the reason: one failure does not stop the others); imports the new entries through Trados and counts the ones it finds in the termbase; and compares again, showing what still differs. A change report (CSV) can be saved before and after applying.

## Download / export

*Download / export* works on its own: choose any termbase of the project and download its terminology, without uploading or synchronizing.

| Format | What it is |
|---|---|
| Termbase backup (`.sdltb`) | A copy of the local termbase file itself: the native backup, with its definition, entries and history. Local termbases only |
| MultiTerm XML, TBX, Excel, CSV | Terminology data: a local termbase read with Trados' export (`ITerminologyExport`, MTF), a GroupShare termbase read entry by entry through Trados' provider (see above): entries, languages, terms, fields and history (MultiTerm XML and TBX; TBX as `transacGrp`). The whole termbase with every language and field is written to MultiTerm XML exactly as read, cross references included. Not a termbase backup: the definition, layouts and filters are not in it |

Options: the languages and fields, entries with a field value (a picklist field's values, or any text), entries whose term in a language contains a text, and for Excel and CSV the columns (included or not, order, header text), the separator between synonyms, and one row per entry or per term. The preview shows the number of entries, terms and rows, and the first rows (or the first entries of an XML file). The file is saved in the chosen folder (`%DOWNLOADS%`: the Downloads folder) under the chosen name, never over an existing file; the termbase is only read. Export settings can be saved in a profile.

## Saved profiles

A profile keeps settings only: name, client, project, termbase, the column mapping (by header text), the separator, the default mode, matching and field rules, what terminology missing from a complete file defaults to (*Keep* or *Mark obsolete*, never removal), and export preferences. No terminology and no login. Profiles can be created, edited (and renamed), duplicated, deleted, exported to and imported from a JSON file (only known settings are kept), and set as the default for the project or a termbase. Choosing a profile fills in the import, synchronization and export settings, which can still be changed; a profile never applies anything.

## Searching

- **Termbase** and **language**: the language index searched (the project's source language first).
- **Every entry:** **Search** with an empty box lists every entry of the termbase: first the entries in the order of the language's index, then those without a term in that language (local termbases: the termbase's own entry numbers; GroupShare: the other language indexes). Trados' SDK has no paging or cursor for termbases, so the plug-in asks the index search (`*`) for more hits than any termbase has and returns only entry numbers (`indexTermbase`); the entries are read in full by number (`getTermbaseEntries`, at most 200 a request).
- **Pages:** *Previous* / *Next*, page numbers, 25, 50, 100 or 200 entries a page, the range shown and the number of entries listed. A page is read when it is shown. Entries read once are kept for the Trados session (per project, termbase and its location): a page seen before shows at once, also after another section or screen. The termbase, language, search, filter, sort and page stay as they were.
- **Background reading:** once listed, every entry is read a batch at a time (local termbases 100 a batch; GroupShare 20, with a short pause between batches), the page shown and the two after it first, while the table can be used. *Pause* / *Resume*; the progress shows *N of M entries read*. *All N entries read* appears only when Trados' own count of the termbase is listed and every entry is read. A batch that fails entirely (a server away) stops the reading with the reason and *Retry*; single entries that cannot be read are counted, with the reason.
- **Total:** Trados' own count of the termbase's entries (local: its entry numbers; GroupShare: the server's count). When the language indexes list fewer entries than Trados counts (an entry with no term in any index), a note gives both numbers; an export reads every entry and checks the count. Without a count from Trados, the note says so. No total is estimated.
- **Search:** a term lists every entry whose term in that language starts with it, across the whole termbase (Trados' index search, as the Trados Editor's termbase search); the matches page and are read like the full list.
- **Sort:** by term (the index's order) or entry number covers the whole list at once. Sorting by last change and the *Status* filter need each entry read: until every entry is read they cover the entries read so far and say how many are still to read.
- **Status**: when the termbase has a picklist field named *Status* (or *Usage*), entries with a term, language or entry of that value (with counts once every entry of the list is read).
- **Changes:** an entry saved, added or deleted in Fidelis or in Trados' editor is updated in the kept entries; a synchronization or import makes the entries it changed, deleted or added read again and lists the termbase again, keeping the other entries. **Refresh** reads the termbases and every entry again (for changes made in MultiTerm or by others).
- The table: entry number, the terms in the language, the other languages' terms, the status and the last change. The panel beside it shows the selected entry in full: its fields, each language with its fields, each term with its fields and who created and changed it.

## Editing an entry in Fidelis (local termbases)

In a GroupShare termbase, **Edit** opens Trados' editor (above). In a local termbase, **Edit** (or `Enter` on a row) reads the entry again, with the revision of its content in MultiTerm, and opens it with its terms per language and the fields the termbase's definition has at each level. A picklist field is a list, a text field a box; a mandatory field is marked `*`.

**Save to termbase** sends only what changed (`TermbaseEntryXml.Change`: `setTerm`, `addTerm`, `removeTerm`, `setField`), each naming its term by the text it was read with (Trados' provider and MultiTerm may list terms in another order; the position only tells identical terms apart), removals last. The plug-in then:

1. reads the entry with MultiTerm's object model and checks that it is still the revision the user opened, otherwise refuses: *The entry changed in the termbase after you opened it*. The check is MultiTerm's own content, not Trados' provider, which can be behind just after a save;
2. copies the termbase file to `%LOCALAPPDATA%\Martell.TradosPlugin\backups\termbases\<termbase>\` before its first change in the Trados session (the newest five copies are kept);
3. reads the entry's MultiTerm XML, applies the changes (only the parts named change; history, cross references and other fields stay), and saves it with TMO while the entry is locked, if it is still the XML it read (refused while someone edits it in MultiTerm: *The entry is being edited by …*);
4. opens Trados' provider again and reads the entry until two reads agree (Trados' connection can see a saved entry a moment late), and returns it with the revision MultiTerm saved, so the next edit can follow at once.

The table keeps its selection, filters and scroll position. After a refused save the entry is read again; the dialog keeps the draft, so nothing typed is lost.

**Delete entry** reads the entry again, asks for a confirmation naming its terms and the number of its languages (the whole entry is deleted; to remove one term, use Edit), then makes the same revision check and backup and deletes it with TMO. In a GroupShare termbase it checks that the entry is still as shown (its signature) and that the user may remove terms in each of its languages, deletes it through Trados' own GroupShare provider, and reads the termbase again: an entry still found is reported, not taken as deleted. Fidelis cannot back up a GroupShare termbase; the confirmation says so.

## Bulk Termbase Correction

*Correct in project* (an entry of the Termbases screen) or *Correct in the project…* (a *Termbase terms* finding) follows one termbase entry through the project, for one target language at a time.

1. **Scan** (read-only): every file of the target language is read; the segments whose source has one of the entry's source terms **as an exact whole word** are searched with Trados' termbase search, as the termbase check does, and only those where Trados recognises this entry (its number) count. The entry's approved and forbidden terms are taken as Trados reads them. Each segment is *already correct* (an approved term is used, none forbidden; inflected forms that keep the term's stem count), *to correct* (a forbidden term, or none of the approved terms), *skipped* (not translated, locked, tracked changes, comments, not editable) or *to review* (no approved term in this language). Outside Trados (demo data) only the whole-word match counts, and the dialog says so.

   **Whole words only.** For the term *item*: *Add item to cart*, *Select an item*, *Item details*, *(item)*, *item-level* and *the item's price* have it; *Items available*, *Itemized billing*, *Myitem* and *item2* do not. Any case counts; punctuation, symbols and tags around the term do not stop a match; a term never counts inside a longer word, and there is no stemming, plural or fuzzy matching (a plural in the termbase is a term of its own). Word boundaries follow Unicode word segmentation in the source language, so in scripts without spaces (Chinese, Japanese, Thai, Khmer, Lao, Myanmar) words come from the dictionary of the Fidelis view's browser engine, not from single characters. When an entry has a longer term that contains a shorter one (*item list*, *item*), the longer one is the match. Whole-word matching only decides which segments are listed: the translation may still use an inflected form of the approved term.
2. **Corrections**: with several approved terms, choose the one to use or *By context*. With AI on (AI Settings: provider, model, content approval), *Generate corrections with AI* sends each segment to correct, with the entry, after a confirmation: the model fits the approved term into the sentence (its grammatical form, agreement, articles, prepositions, contractions) and changes nothing else; tags and placeholders must come back unchanged. Each answer is checked: tags, no forbidden term, the approved (or chosen) term present, no more than half of the words changed; anything else, or a model that was unsure, is *Review required*. Without AI, a forbidden term written as itself is replaced by the single approved (or chosen) term, and every proposal is *Review required*; the others are left for you to edit. *Stop* keeps what was generated.
3. **Review**: every segment with why it is listed (the source term as written there, for example *Found in the source as a whole word: “Item” (entry term “item”); Trados recognises this entry in it*), its status and reason, the source with the term marked, the translation and the proposal with the differences marked; proposals can be edited (checked again as you type). *Ready to apply* ones are chosen; review ones only when you tick them.
4. **Apply**: as Apply to matching segments: each segment read again (skipped if changed since), one verified write per closed file with a backup (each segment alone when that write is refused), open Trados documents segment by segment (unsaved until saved), then re-checked; applied, not applied and failed are listed with the reasons.

## Effect on QA and the Translation screen

A change through Fidelis clears the plug-in's termbase cache for that termbase, and the Termbase panel of the Translation screen searches again. The next QA run checks against the changed termbase. Existing findings and translations are not changed; run QA again to check translations against the change.

## Threading and safety

Termbases are opened on Trados' UI thread (Trados may ask for the GroupShare login), searched and changed by Fidelis on a worker thread; Trados' editor runs on the UI thread as a modal window, and the request waits up to 30 minutes for the user. TMO runs in Trados' process, one operation at a time on a thread of its own (it is an apartment-threaded COM server); the termbase is added to MultiTerm's list only for the operation when it is not there, and taken off again (the file stays). A separate helper process was tried first, so that a MultiTerm failure could not stop Trados; Microsoft Defender's attack surface reduction rule *Block executable files unless they meet a prevalence, age, or trusted list criterion*, which organizations use, blocked it. Fidelis therefore offers only the operations that were verified not to fail.

## Tests

- `TermbaseManagementTests.cs` (`npm run plugin:test`): XML changes and refusals; read, edit, delete, a refused outdated save and unlocking with TMO; search, edit, re-read, refusals and delete through Trados' provider, with the backup checked. All on copies of MultiTerm's `Sample.sdltb` in `%TEMP%`, deleted afterwards.
- `tests/termbaseEntries.test.ts` (`npm test`): editable fields, the change list and its order, the status filter.
- `tests/termExchange.test.ts` (`npm test`): MultiTerm XML, TBX and CSV read and written; column suggestions (languages, IDs, fields, language fields); new entries, synonyms, changed fields with the field rules, duplicates, conflicts (other meanings, several entries, a wrong entry number), removals only for a complete file in Full synchronization, the payload's order, exports per entry and per term, filters, profiles without credentials.
- `TermbaseManagementTests.cs`: the whole termbase exported by Trados' provider, an uploaded `.sdltb` read from its bytes (no copy left in %TEMP%), the native copy (never over a file), and a synchronization applied with a backup, an update, a deletion, a skip for an entry changed since, and Trados' import read back (it adds nothing outside Trados, and the result says so).
- Browser preview with a stand-in service: export (Excel), upload of a CSV, mapping, comparison, actions, the confirmation naming the removals, the payload sent, the result, profiles.
- `TermbaseManagementTests.cs`: the GroupShare export path (every entry read through Trados' provider) gives the ids, terms, fields, cross references and history of Trados' own export, entry for entry, on a copy of MultiTerm's sample; a read short of Trados' count is refused. The GroupShare delete path reaches Trados' provider (delete present, rights read) and refuses an entry that changed before deleting anything; the delete itself runs only inside Trados.
- `tests/termExchange.test.ts`: history kept in MultiTerm XML and TBX (not in new entries for an import); a read with fewer entries than Trados counts refused.
- Browser preview with a stand-in service: the compact layout at 620 to 1366 pixels, one loader, the screen kept while away (no new requests on return, selection kept), the export read with the count, the GroupShare delete confirmation.
- In Trados 2024, on a GroupShare termbase (read only): the screen, one loader, the state kept on return (selection and read time), and the export read through Trados' provider: 298 of the 298 entries Trados counts, written as MultiTerm XML, TBX, Excel and CSV, with both languages, every term and the history (structure and counts checked; the files deleted afterwards).
- Not observed in a running Trados yet: import and delete on a GroupShare server (not tried on client termbases), Trados' import inside Trados, `.xls` conversion.
- Browser preview with a stand-in service: notes, enabled actions and the requests sent for a GroupShare termbase (Edit, the duplicate check, adding a translation to an entry).
- Not observed in a running Trados yet: Trados' editor (add, add to an entry, edit) on a local and on a GroupShare termbase, and its read-back.
