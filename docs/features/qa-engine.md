# QA engine and rule reference

The QA engine reads the target bilingual files of a project and returns findings. It never writes: every rule is a pure function from a segment (or a set of segments) to findings. This page explains how a run works and documents every rule.

Source: [`src/services/local/localQaEngine.ts`](../../src/services/local/localQaEngine.ts) (run pipeline), [`src/qa/engine/`](../../src/qa/engine) (rules), [`src/qa/checkCatalog.ts`](../../src/qa/checkCatalog.ts) (names, defaults and options), [`src/qa/markets.ts`](../../src/qa/markets.ts) (language rules).

## Contents

- [How a run works](#how-a-run-works)
- [Scope](#scope)
- [Severities](#severities)
- [Rule summary](#rule-summary)
- Rule reference: [Spacing](#spacing) · [Numbers](#numbers) · [Punctuation](#punctuation) · [Tags](#html--xml-tags) · [Special characters](#special-characters) · [Placeholders](#variables--placeholders) · [Capitalization](#capitalization) · [Repeated words](#repeated-words) · [Length](#source--target-length) · [Untranslated](#untranslated-text) · [Terminology](#terminology-termbase) · [Consistency](#consistency-translation-memory-and-repeated-segments) · [Custom and Trados rules](#custom-rules-and-trados-qa-checker-rules) · [AI checks](#ai-assisted-checks)
- [Built-in profiles](#built-in-profiles)
- [Trados QA settings import](#trados-qa-settings-import)
- [Language rules](#language-rules)
- [Re-check after an edit](#re-check-after-an-edit)
- [Limitations](#limitations)

## How a run works

A run is planned as a list of stages, each shown on the *QA Run* screen with its own status and issue count:

| Stage | What happens |
|---|---|
| Loading project | Project metadata, files in scope (target languages of the profile scope). |
| Reading files (read-only) | Every target `.sdlxliff` is parsed (`src/data/sdlxliff.ts`) or, inside Trados, documents open in the Editor are read from the Editor. Every input file is fingerprinted with SHA-256 before the checks start. |
| One stage per category | In this order: untranslated text, tags, placeholders, numbers, spacing, punctuation, special characters, capitalization, repeated words, length, custom and Trados rules. Only categories with at least one enabled check get a stage. |
| Checking translation consistency | `terminology.inconsistentTarget` and `terminology.inconsistentSource`, across all files of a target language. |
| Checking terminology | `terminology.termbase`, only inside Trados (the termbases are searched through Trados' terminology providers). |
| Running AI-assisted checks | Only with AI assistance on, a connected provider and at least one enabled AI check. |
| Verifying files are unchanged | The SHA-256 fingerprints are taken again and compared. A file that changed during the run (saved by Trados, for example) is named in the run log. |
| Compiling results | Summary, statistics per file and check, run record. |

Rules that hold for every run:

- **Read-only.** The engine opens files only for reading. The verify stage proves it for each run: the log line *Read-only check passed: all N input files are unchanged* is written only when every fingerprint matches.
- **Empty translations** are only checked by `untranslated.empty`. Every other check skips segments without a translation, so an untranslated segment produces one finding, not twenty.
- **Every error of a segment is a finding of its own.** All enabled checks run on every segment; none stops at the first error. A check reports each place separately (two double spaces are two *Double space* findings, each with its own range, description and suggestion that fixes only that place). Problems that are a count rather than a place stay one finding per kind: an unpaired bracket kind, a missing symbol (®), a symbol whose count differs (currencies together, so `$` → `€` is one finding), missing non-breaking spaces, tag order, the whole-segment case, length. Words of one untranslated phrase in a non-Latin translation (`add to cart`) are one finding.
- **Identical duplicates are dropped**: the same check, segment, message, description and ranges (for example an AI model that returns the same finding twice). A finding with another range or description is kept.
- **A failing check does not stop the run.** The error is logged with a reference, the check is reported as *not run* and the other checks continue.
- **Checks that could not run are never reported as passed.** A skipped termbase search, an AI step that failed or a check that threw an error is removed from the passed/failed statistics and named in the run notes.
- **Unreadable files are not counted as checked.**
- **Cancel** stops the run between slices of work (about 40 ms each) and also aborts an AI request in progress.
- **Ignore rules** are applied to each finding as it is created: a matching finding is stored with status *ignored* and the rule that ignored it.

Diagram: [QA execution flow](../architecture/system-diagrams.md#5-qa-execution-workflow).

## Scope

The *Scope* section of a QA profile (`QaScope`, defaults in [`configuration.ts`](../../src/qa/configuration.ts)):

| Setting | Default | Effect |
|---|---|---|
| Segment statuses | all seven (Not translated, Draft, Translated, Translation rejected, Translation approved, Sign-off rejected, Signed off) | Segments with another status are not checked. |
| Include locked segments | off | Locked segments are skipped. |
| Skip repetitions | off | Only the first occurrence of a source text (per target language, compared without tags and case) is checked. |
| Skip exact matches | off | Segments with a 100% or context match from a translation memory are skipped. |
| Skip PerfectMatch segments | off | Segments with origin `document-match` are skipped. Not shown on the *QA Configuration* screen; set only by the Trados QA settings import (*Exclude PerfectMatch segments*). |
| Target languages | all | Only files of the listed target languages are read. |

The run log states how many segments were outside the scope.

## Severities

Each check has a severity in the profile: **Error**, **Warning** or **Info**. The engine does not change a finding's severity; it takes the severity of the check that produced it. Trados severities are mapped on import: Error → Error, Warning → Warning, Note and Unspecified → Info.

## Rule summary

32 rule-based checks (28 per segment, 4 across segments), 5 AI checks, plus any number of custom and imported Trados rules.

| ID | Name | Level | Default | Severity | Suggested correction |
|---|---|---|---|---|---|
| `spacing.doubleSpaces` | Double spaces | segment | on | Warning | yes |
| `spacing.leadingTrailing` | Leading/trailing spaces | segment | on | Warning | yes |
| `spacing.missingSpaces` | Missing spaces | segment | on | Warning | yes (after punctuation) |
| `spacing.nonBreaking` | Non-breaking spaces | segment | on | Warning | no |
| `spacing.beforePunctuation` | Spaces before punctuation | segment | on | Warning | yes |
| `numbers.missing` | Missing numbers | segment | on | Error | no |
| `numbers.changed` | Changed numbers | segment | on | Error | yes (changed values) |
| `numbers.formatting` | Number formatting | segment | on | Warning | yes |
| `punctuation.missing` | Missing punctuation | segment | on | Warning | yes |
| `punctuation.extra` | Extra punctuation | segment | on | Warning | yes |
| `punctuation.mismatch` | Punctuation mismatch | segment | on | Warning | yes (end mark) |
| `punctuation.brackets` | Brackets | segment | on | Warning | no |
| `tags.missing` | Missing tags | segment | on | Error | no |
| `tags.extra` | Extra tags | segment | on | Error | no |
| `tags.order` | Tag order | segment | on | Warning | no |
| `tags.attributes` | Modified tag attributes | segment | on | Error | no |
| `specialCharacters.missing` | Missing characters | segment | on | Warning | no |
| `specialCharacters.unexpected` | Unexpected characters | segment | on | Error | no |
| `specialCharacters.symbols` | Symbols | segment | on | Warning | no |
| `placeholders.missing` | Missing placeholders | segment | on | Error | no |
| `placeholders.modified` | Modified placeholders | segment | on | Error | yes (modified) |
| `capitalization.initial` | Initial capitalization | segment | on | Info | yes |
| `capitalization.uppercase` | Uppercase words | segment | on | Warning | yes |
| `repeatedWords.repeated` | Repeated words | segment | on | Warning | yes |
| `length.deviation` | Length difference | segment | on | Info | no |
| `length.maxCharacters` | Maximum length | cell / paragraph | **off** | Warning | no |
| `untranslated.identical` | Target same as source | segment | on | Error | no |
| `untranslated.empty` | Empty translation | segment | on | Error | no |
| `untranslated.partial` | Untranslated words | segment | on | Warning | no |
| `terminology.termbase` | Termbase terms | segment + termbase | on | Warning | no |
| `terminology.inconsistentTarget` | Inconsistent translations | project | on | Warning | no |
| `terminology.inconsistentSource` | Inconsistent sources | project | **off** | Info | no |
| `terminology.tmConsistency` | Translation memory consistency | segment + TMs (Trados) | **off** | Warning | the TM translation (100 % matches, segments without tags) |
| `ai.mistranslation` | Mistranslations | AI | on* | Error | AI correction |
| `ai.omissionsAdditions` | Omissions & additions | AI | on* | Warning | AI correction |
| `ai.terminology` | Contextual terminology | AI | on* | Warning | AI correction |
| `ai.suspicious` | Suspicious translations | AI | on* | Warning | AI correction |
| `ai.contextual` | Contextual comparison | AI | **off** | Info | AI correction |

\* AI checks run only when AI assistance is on in *AI Settings*; it is off by default.

*Suggested correction* means the finding carries a corrected translation, shown in the issue details (*Suggestion only · not applied*). A rule-based suggestion is never written to the file: the user corrects the segment with *Edit translation*, in the Trados Editor, or with *Fix with AI* (which receives the findings and their suggestions as input). Findings marked "AI correction" carry the correction returned by the AI model.

## How rules read a segment

Common steps, from [`text.ts`](../../src/qa/engine/text.ts):

- **Tag masking.** Inline tags are replaced by a private-use character of the same length (`maskTags`), so offsets still match the original text while the tag content is not searched. `maskTagsAndUrls` also masks URLs and e-mail addresses.
- **Space tags.** Bilingual Excel and some other file types store spaces as tags. These count as spaces for the spacing checks, not as markup for the tag checks.
- **Placeholders.** `PLACEHOLDER_TEXT` recognises `{name}`, `{{name}}`, `${name}`, `#{name}`, `%s`, `%d`, `%i`, `%f`, `%@`, `%1$s`, `%(name)s`. Placeholder tags (Trados placeholder tags such as `{0}` marked by the file type) count too.
- **Numbers.** Digits of other scripts (Arabic-Indic, Devanagari, Thai, Khmer, full-width…) are normalised to ASCII before comparison. Group separators (`,`, `.`, spaces including no-break and thin spaces, `'` and `’`) are recognised, so `1 299,99`, `1.299,99`, `1,299.99` and `1’299.99` are the same number.
- **Language.** `languageOf('fr-CA')` is `fr`. Number separators and scripts come from the browser's CLDR locale data, per market (es-ES writes `1.299,99`, es-MX `1,299.99`).
- **Visible length.** Lengths are counted in grapheme clusters (`Intl.Segmenter`), so Thai and Khmer combining marks are not counted as separate characters.

## Spacing

### `spacing.doubleSpaces` — Double spaces

- **Purpose:** catch accidental runs of spaces between words.
- **Detection:** runs of two or more spaces (U+0020, U+00A0, U+202F) between two non-space characters, in the tag-masked target. Reported only when the target has more such runs than the source.
- **Options:** none.
- **False positives avoided:** spaces next to tags (the tag is masked, so a space on each side of a tag is not a run); runs the source already has (aligned tables, deliberate layout).
- **Suggested correction:** each run becomes one space.
- **Example:** `Click  Save` → *Double space*, fix `Click Save`.
- **Trados:** QA Checker *Check for multiple spaces*.

### `spacing.leadingTrailing` — Leading/trailing spaces

- **Detection:** compares the whitespace at the start and at the end of source and target (tag-masked). Reports extra or missing space at each end.
- **Suggested correction:** the target's leading and trailing whitespace are replaced by the source's.
- **Example:** source `Total: `, target `Total:` → *Missing space at the end*.
- **Trados:** *Check for extra spaces at the end of target segments* (Fidelis also checks the start).

### `spacing.missingSpaces` — Missing spaces

- **Detection, languages written with spaces:** a sentence mark (`. ! ?`) between two lowercase letters and a capitalised word (`done.Next`), or a comma between letters (`red,blue`), in the target with tags, URLs and e-mail addresses masked. Not reported when the same sequence is in the source.
- **Detection, languages written without spaces** (Japanese, Chinese, Thai, Khmer, Lao, Burmese, Tibetan): two Latin words separated by whitespace in the source written together in the target (`Apple Watch` → `AppleWatch`).
- **Suggested correction:** a space after the punctuation (first case only).
- **False positives avoided:** URLs, file names and domains (`example.com`), abbreviations the source has (`e.g.Text` is not reported if the source contains it).

### `spacing.nonBreaking` — Non-breaking spaces

- **Detection:** counts no-break spaces (U+00A0, U+202F, U+2007) in source and target, excluding those used for French punctuation (before `; : ! ? % »`, after `«`) and between two digits (number grouping). Reported when the target has fewer than the source.
- **Language behaviour:** not run for languages written without spaces between words.
- **Example:** source `10 kg`, target `10 kg` (normal space) → *Non-breaking space missing*.
- **Not in Trados QA Checker.**

### `spacing.beforePunctuation` — Spaces before punctuation

- **Options:**
  - *French targets: no-break space before : ; ! ? and %* (`frenchTypography`, default on).
  - *Accepted space character* (`nbspType`): `either` (U+00A0 or U+202F, default), `nbsp`, `narrow`, `any` (any space, as the Trados QA Checker does).
  - *Characters that must not follow a space (other languages)* (`characters`, default `,.;:!?`).
- **Detection, French targets** (option on): a space is required before `; : ! ? % »` and after `«`. In modes other than `any` it must be a no-break space; a normal space is reported as *Normal space before punctuation (French)*.
  - fr-CA and fr-CH: before `; ! ?` the space is optional (OQLF usage); before `:` and `%` it is still required.
  - Not reported: `10:30` (time), `%` that does not follow a digit or space, the `%` of a placeholder such as `%d` or `%1$s`, marks after another mark (`?!`), marks after a tag.
- **Detection, other languages:** any space before a listed character is reported. Not reported: ` ...`, ` .5`, a file extension or name (` .jpg`, ` .NET`), the same word, space and mark in the source (`Qn ,` in a technical source), and markup written as text (`<span style="font-size: 13px">`), in French targets too.
- **Suggested correction:** inserts or replaces the space (French: U+202F in `narrow` mode, otherwise U+00A0); removes it for other languages.
- **Example:** fr-FR `Attention: lisez` → *Missing space before punctuation (French)*, fix `Attention : lisez` with a no-break space.
- **Trados:** *Check for unintentional spaces before* and *Apply French typography*. Imported Trados settings use mode `any`, because the QA Checker accepts any space.

## Numbers

All three checks share one comparison (`compareNumbers`): numbers are extracted from source and target (tags, URLs and placeholders masked) and matched by value, so localised formats match each other. A number written inside a word on one side (`iPhone 17` / `Iphone17promax`, `PD3.1` / `PD 3.1`) still matches; a decimal glued to letters is one number (`PD3.1` is not the number `1`).

Numbers written another way are equal (`equivalentNumbers`): an English number word of the source written as digits (*one* … *twenty*, *thirty* … *ninety*, *hundred*, *dozen*, *first* … *tenth*, *single*, *double*, *triple*); an imperial measure of the source converted to metric in the translation (inches, feet, yards, miles, ounces, pounds, gallons, °F to mm, cm, m, km, ml, l, g, kg, °C, also written 公分, 厘米, 毫升, 公斤 …; within 5 % or 0.6), also in a dimension chain (`23.62 x 19.69 Inches` → `60 x 50 cm`) and for a measure glued to its unit (`40Oz`); a number with *thousand*, *million*, *billion* written with Chinese, Japanese or Korean units (`16 Million` → `1,600만`, `1600万`); for Chinese and Japanese targets a percentage off written as 折 or 割 (`35% off` → `65 折`); for Chinese a double-day festival (`11.11` → `雙 11`). A source number written once more in the translation (`150 brushes (150 pieces)`) is not reported.

### `numbers.missing` — Missing numbers

- **Detection:** a source number with no match in the target and no unmatched target number to pair with. When the number is in the translation too, but fewer times, the finding is *Number written fewer times* (`“2” occurs 2 times in the source and once in the translation`).
- **Example:** source `Pack of 3`, target `Lot` → *Missing number* `3`.

### `numbers.changed` — Changed numbers

- **Detection:** unmatched source and target numbers are paired in order: each pair is a *Number mismatch*; target numbers left over are *Number not in source*.
- **Suggested correction:** the target number is replaced with the source value (mismatches only).
- **Example:** source `Save 20% today`, target `Économisez 30 % aujourd’hui` → *Number mismatch*: `20` appears as `30`.
- **False positives avoided:** localised separators, other digit scripts, Swiss `’` grouping, the equivalents above.

### `numbers.formatting` — Number formatting

- **Option:** *Expect the separators of each target market* (`localeAware`, default on).
- **Detection:** only when the source and target markets use different decimal separators (for example en-US → de-DE). A matched number is reported when the translation keeps the source separators and the number is clearly a quantity:
  - next to a currency (symbol or ISO code), `%`, `‰`, `°` or a unit (kg, cm, GB, mAh, Hz, px, kcal …), or
  - grouped (`1,299`), or
  - a decimal that cannot be a date (`12.99` is reported; `11.11`, `6.18`, `9.9` are not, they can be day.month or month.day).
- **Never reported:** dotted sequences (versions `1.2.3`, dates `11.11.2026`, IP addresses).
- **Suggested correction:** the number formatted for the target market with `Intl.NumberFormat`, keeping the number of decimals.
- **Example:** en-US → de-DE `€12.99` → *Number format not localized*, fix `12,99`.
- **Trados:** *Check numbers*, *times*, *dates*, *measurements* all map to the three number checks.

## Punctuation

End punctuation is read after trailing closing quotes, brackets, tags and spaces (`endPunctuation`). Classes: full stop (`.` `。` `।` `။` `۔` `።` `։` `។` `៕`), question (`?` `？` `؟`, Greek `;`), exclamation, colon, semicolon, ellipsis (`…`, `...`), comma. The period of an abbreviation (`Min.`, `Max.`, `etc.`, `enz.`, `usw.`, `ecc.`, `approx.`, `incl.`, `e.g.` …) is not a sentence end: a source ending with one needs no end punctuation in the translation, and a translation ending with one is not *extra* or *different*.

### `punctuation.missing` — Missing punctuation

- **Detection:** the source ends with punctuation (not a comma), the target ends with none.
- **Language behaviour:** Thai: a missing full stop is not reported. Armenian: `՞`/`՜` on the stressed word stands for `?`/`!`.
- **Suggested correction:** appends the target market's mark (Japanese `。`, Arabic `؟` …) before trailing quotes.

### `punctuation.extra` — Extra punctuation

- **Options:** *Flag multiple dots (..)* (default on), *Accept an ellipsis (...)* (default on).
- **Detection:** (1) the target ends with punctuation and the source with none; (2) repeated marks `!!`, `??`, `,,`, `;;`, `::` and multiple dots, unless the same sequence is in the source.
- **Suggested correction:** removes the extra end mark; reduces repeats to one mark.

### `punctuation.mismatch` — Punctuation mismatch

- **Options:** *Treat locale equivalents as equal* (`。` = `.`, `？` = `?`, `؟` = `?`; default on), *Spanish: require the opening ¿ and ¡* (default on).
- **Detection:** different end-punctuation classes (or different marks with the equivalents option off). For Spanish targets, every `?` or `!` whose sentence has no opening `¿` or `¡`. A source ending with a comma and a translation ending with a colon is a salutation (`Dear Valued Customer,` / `親愛的消費者：`) and is not reported.
- **Example:** source `Ready?`, target `Prêt.` → *Different end punctuation*; es-ES `Listo?` → *Missing opening ¿ (Spanish)*.

### `punctuation.brackets` — Brackets

- **Detection:** counts opening and closing round `( （` and square `[ ［ 【` brackets (placeholders, tags and URLs masked). Reported only when the target has an unpaired bracket and its imbalance differs from the source's, because a segment may split inside a bracket. A translation with every bracket paired is not reported, also when the source has a list marker (`c) …`) or an unpaired bracket.
- **Example:** target `Voir (page 4` with source `See (page 4)` → *Unpaired bracket*.

## HTML / XML tags

Tags are those of the bilingual file (Trados inline tags) and markup in the text. Placeholder tags and space tags are excluded from these four checks; placeholders are checked by the placeholder checks. Tags are matched by identity and kind (opening, closing, standalone).

| ID | Detection |
|---|---|
| `tags.missing` | A source tag with no target tag of the same identity and kind. A standalone tag replaced by another (an emoji `&#x1f5a4;` → `&#x1f440;`) is one finding, *Tag changed*, instead of a missing and an extra tag. |
| `tags.extra` | A target tag with no source tag of the same identity and kind. |
| `tags.order` | Same tags on both sides but in a different sequence. Only when no tag is missing or extra and the source has at least two tags. Option *Ignore the position of standalone tags (e.g. `<br/>`)* (default on). |
| `tags.attributes` | A target tag whose text differs from its source counterpart while the source tag has attributes (`href=`, `class=`). |

Trados: the Tag Verifier, when enabled in the project, turns on the four tag checks and the two placeholder checks.

## Special characters

### `specialCharacters.missing` — Missing characters

- **Option:** *Characters to compare* (default `®, ©, ™, °`). Trados *Trademark characters* list is imported.
- **Detection:** for each listed character, the target has fewer occurrences than the source. `(c)`, `(r)` and `(tm)` count as `©`, `®` and `™`.

### `specialCharacters.unexpected` — Unexpected characters

- **Detection:** in the target, more than in the source: the replacement character `�`; mis-encoded UTF-8 read as Windows-1252 (`Ã©`, `â€™`, `Â `); control characters; byte-order marks.
- **Example:** `Lâ€™offre` → *Unexpected characters: mis-encoded text*.

### `specialCharacters.symbols` — Symbols

- **Option:** *Allow currency symbol localization ($ → €)* (default off).
- **Detection:** counts currency symbols, `%`, `+`, `=`, `#`, `×`, `±`, `÷` in source and target (tags, URLs and placeholders masked) and reports each symbol whose count differs. Full-width forms (`％`, `＄`) count as their ASCII form (NFKC), the Arabic `٪` as `%`, and the `x`, `X` or `*` of a dimension (`8*30`, `8.8 X 6.4In`) as `×`. With the option on, all currency symbols count as one kind.
- **May be written as a word in the translation** (a source symbol the translation may keep or leave out): a `+` between words (`Code + Campaign Benefit`, also with Khmer or Hindi letters and their marks); a `+` after a number or variable (`Ages 3+`, `{0}+`: *dai 3 anni in su*, *以上*); a `#` before a number (`#1`); a letter `x` or `*` between numbers (`1 X 4.5L Air Fryer`). For Chinese and Japanese targets, a `%` written as 折 or 割. A `+` between words of the translation may stand for an *and*, *&*, *plus* or *with* of the source (as many as the source has).
- **Detail:** the symbol and its code point, with both counts: `“+” (U+002B): 0 in the source, 1 in the translation.`

## Variables / placeholders

Placeholders are compared as tokens. The option *Placeholder formats* (`patterns`, on `placeholders.modified`, default `{name}, {{name}}, %s, %d, %1$s, ${name}`) adds project-specific formats; `name` stands for any name.

| ID | Detection | Fix |
|---|---|---|
| `placeholders.missing` | A source placeholder with no identical or loosely equal target placeholder. | no |
| `placeholders.modified` | A placeholder that matches only loosely (case, spaces, the letter `o` for zero): *Placeholder modified*. A target placeholder the source does not have: *Placeholder not in source*. | the source form |

Example: source `Hello {userName}`, target `Bonjour {username}` → *Placeholder modified*.

## Capitalization

Not run for Georgian (no capitals in practice). Turkish and Azerbaijani use `İ`/`ı` (`toLocaleUpperCase` with the market locale).

### `capitalization.initial` — Initial capitalization

- **Detection:** the first word that starts with a letter decides. Reported when its first letter is upper case on one side and lower case on the other, and both are cased letters. Not reported:
  - when only one side has a variable before that word (`{0} credit applied.` / `Đã áp dụng {0} tín dụng.`): the translation moved the variable, so its first word starts the sentence;
  - when something other than spaces, tags or opening quotes and brackets comes before that word on either side: a quantity (`1 set of toilet brush kit` / `Kit scopino per WC, 1 set`; `20G draagbare …`), a list marker (`a.`, `f)`, `12.`) or a comma of a continued sentence (`, Puzzle Toy`);
  - when either first word is a name with a capital inside (`iPhone`, `eBay`), or the source's is an acronym (`DIY craft creators`);
  - for targets written in a script without capitals (Korean, Chinese, Japanese, Thai …): a Latin first word there is a name (`iPhone 17 시리즈와 호환`).
- **Suggested correction:** changes the case of that letter.

### `capitalization.uppercase` — Uppercase words

- **Detection:**
  1. *Uppercase word changed:* an all-caps word of the source (two or more capitals, like `SKU`, `PDF`, `USB3`) found in the target only with different case. Several capitalised words in a row are emphasis (`WITHIN 30 DAYS`), not acronyms, and are skipped. Not reported: `APP` (the word app in capitals); a brand spelled with its own capitals (`IOS` / `iOS`); an acronym the target language writes in lowercase (Dutch `led`, `gps`, `tv`, `pc`, `uv`, `usb`, `wifi`, `hifi`, `cd`, `dvd`, `lcd`, `sms`, `pdf`, `btw`, `eva`, `abs`, `pvc`, `hd`; Spanish and French `led`), also capitalised at a sentence start (`Led-hoofdlamp`); the letters inside a domain or file name (`shop.example.uk`).
  2. *Whole segment:* the source is entirely upper (or lower) case and the target is not (a lone acronym of up to three letters, such as `CTA`, is not a heading in capitals); the target words in the other case are highlighted. For a lowercase source, the first word of each sentence of the translation may start with a capital (the initial-capital check reports the first letter) and an acronym of the translation (`WC`) keeps its capitals.
- **Suggested correction:** restores the source spelling; upper-cases the whole target in case 2.
- **Trados:** *Check global capitalisation* maps here.

## Repeated words

### `repeatedWords.repeated`

- **Options:** *Ignore repeated numbers* (default on), *Ignore case* (default on).
- **Detection:** the same word twice in a row separated by spaces or no-break spaces.
- **Not reported:** grammatical repetitions — French `nous nous`, `vous vous`; English `that that`, `had had`; German `die die`, `der der`, `das das`, `den den`, `dem dem`; Dutch `dat dat`, `die die`; Sinhala `එක් එක්` (each); Hindi `धीरे धीरे`, `अलग अलग`, `साथ साथ`, `बार बार`, `कभी कभी`, `जगह जगह`, `घर घर` — repetitions the source also has, and the same letters in another case mid-sentence (Bosnian `nova Nova kolekcija`: "new", then the brand Nova). `The the` is still reported.
- **Suggested correction:** removes the duplicate.

## Source / target length

### `length.deviation` — Length difference

- **Options:** *Flag when longer than source by* (default 60 %), *shorter by* (default 50 %), *Check translations that are longer* / *shorter* (both on), *Ignore sources shorter than* (20 characters), *Ignore sources with fewer than* (0 words).
- **Detection:** the expected target length is the source length times a language ratio (Japanese 0.45, Chinese 0.32, Korean 0.55, French 1.15, German 1.2, Spanish 1.15, Italian 1.12, Portuguese 1.15, Dutch 1.15, Filipino 1.3, Greek 1.1, Russian 1.1, Vietnamese 1.1, Khmer 0.62, Thai 0.85; others 1). A finding is created when the target is longer than `expected × (1 + longer%) + 8` or shorter than `expected × (1 − shorter%) − 8` characters. The 8-character slack keeps short UI strings out.
- Lengths are visible characters without tags.

### `length.maxCharacters` — Maximum length

- **Off by default.** On in the *Software / UI strings* profile (60 characters).
- **Options:** *Character limit* (120), *Apply this limit to every segment* (on), *Use the "Length Limit" column of the source workbook when it is filled* (on).
- **Detection:** segments of the same Excel cell (or the same paragraph) are measured together. The limit is the workbook's *Length Limit* value when present and enabled, otherwise the profile limit. Overflow is highlighted when the cell is one segment.
- **Trados:** *Check length limitation* (file-type limits) and *Check absolute length*.

## Untranslated text

### `untranslated.empty` — Empty translation

- **Detection:** the target has no text. A target that has only the tags (copied from the source) is reported as *Translation has only tags* when the source has letters or digits between its tags. A segment whose source is also empty is not reported.
- The only check that runs on empty targets.

### `untranslated.identical` — Target same as source

- **Option:** *Ignore segments shorter than* (4 characters). Also `ignoreCase` (on; set from Trados).
- **Detection:** source and target identical after removing tags and normalising whitespace; the source must contain letters.
- **Not reported:** hashtags and @mentions, standard and model codes (`EN 13899`, `ISO 9001`), numbers with units (`360 mm`), and keyword lists: three or more consecutive short segments of one paragraph (one or two words, no sentence punctuation), as a hashtag list becomes when Trados segments it at every `#`.
- **False positives:** product names and brand slogans that stay in English are true positives of this rule; ignore them with an ignore rule (*exact segment*).

### `untranslated.partial` — Untranslated words

- **Detection, non-Latin target script** (Cyrillic, Greek, CJK, Thai, Arabic …): lowercase Latin words of three or more letters that also occur in the source. Capitalised words (names, brands) are not reported.
- **Detection, Latin-script target:** runs of at least three consecutive source words (word trigrams of the source) found in the target that contain at least one lowercase English function word (`the`, `and`, `of`, `your` …). This keeps shared names and cognates out. A hyphenated compound is one word (`back-to-school`, `4-in-1`, `plug-and-play`, `all-over`), and `4 in 1`, `plug and play`, `all in one` count as compounds; `in` after a number is the inch (`59 in`); a function word that is also a word of the target language does not count (Dutch `is`, `in`, `of`, `was`, `we`, `as`; Italian `a`, `in`; German `in`, `an`, `was`, `will`; French `a`, `on`, `as`, `or`; Czech, Slovak and Polish `a`, `to`, `on`, `by` …), so `Deze zachte mat is perfect` is Dutch.
- Placeholders, tags and URLs are masked first. Not run when the whole segment is identical (that is `untranslated.identical`).

## Terminology (termbase)

Category *Terminology*: the project's termbases (TB) only. Translation memories are never searched here.

### `terminology.termbase` — Termbase terms

- **Where:** inside Trados only. In the browser preview the stage is skipped with the reason *Termbase lookups need the Fidelis plug-in in Trados Studio*; without enabled project termbases it is skipped with *The project has no termbase*.
- **Search:** the plug-in (`TradosTerminology.cs`) opens each enabled project termbase through `TerminologyProviderManager` and searches source texts with `SearchMode.Fuzzy`, using the project's term recognition settings (minimum match value, default 70; search depth, default 200).
- **Detection** ([`terminology.ts`](../../src/qa/engine/terminology.ts)): for each recognised source term that has target terms, the finding is created when none of them is present in the target. Presence is case-insensitive and tolerates inflection: a word matches when it starts with the first three quarters of the term's word (`facture` finds `factures`). For scripts without spaces a substring match is used. Each term is reported once per segment.
- **Failure:** if a termbase cannot be searched, the check is reported as *not run* with the reason, never as passed.
- **Trados:** the Terminology Verifier, when enabled, turns this check on.

## Consistency (translation memory and repeated segments)

Category *Consistency*: the project's translation memories (TM, [`terminology.tmConsistency`](#translation-memory-consistency-terminologytmconsistency)) and the repeated segments of the project's own files. Termbases are never searched here. The check ids keep their `terminology.` prefix: profiles, ignore rules and past runs refer to them. Runs saved before 0.21.2 show these findings under Consistency too (read from their per-check counts; nothing stored is rewritten).

### `terminology.inconsistentTarget` — Inconsistent translations

- **Options:** *Ignore case* (on), *Ignore tags* (on).
- **Detection:** segments are grouped by target language and normalised source text. In a group with two or more different translations, if one translation is used more often than any other, only the segments that deviate from it are reported; otherwise every segment of the group is. Translations that differ only in their end punctuation, or (Khmer, Thai, Chinese, Japanese, Lao, Myanmar, Tibetan) in spaces, are the same translation.
- **Related segments:** each finding lists every other occurrence with its file, segment number and ID, source and translation; the details panel shows them after this segment and opens any of them.

### `terminology.inconsistentSource` — Inconsistent sources

- **Off by default.** The same translation (three characters or more, with letters) used for different source texts, grouped and reported like the previous check. Sources that differ only in end punctuation, a leading list marker (`a.`, `c)`, `11.`, `-`), quotes or the articles *a*, *an*, *the* are the same source; for target languages without plural (Chinese, Japanese, Korean, Thai, Vietnamese, Khmer, Lao, Myanmar, Indonesian, Malay, Filipino) so are singular and plural (`Day left` / `Days left`: 剩餘天數).

## Custom rules and Trados QA Checker rules

Custom rules are part of a QA profile (*QA Configuration → Custom checks*). Each rule becomes a check with the id `custom.<ruleId>`.

| Field | Meaning |
|---|---|
| Name, description | Shown as the finding's message and expected text. |
| Severity | Error, Warning or Info. |
| Match mode | `text` (literal), `wholeWord` (literal with letter/digit boundaries), `regex` (JavaScript regular expression, Unicode mode when valid). |
| Case-sensitive | on/off. |
| Source pattern | Optional. When filled, the rule only applies to segments whose source matches. |
| Translation pattern | Required. |
| Condition | `targetMatches` (report when the translation matches; forbidden term) or `targetDoesNotMatch` (report when it does not; required term). |
| Target languages | Empty = all. |

Tags are masked before matching, so a pattern never matches inside a tag.

Rules imported from Trados keep the QA Checker's own condition (`tradosCondition`), evaluated on match counts:

| Condition | Reported when |
|---|---|
| `SourceOnly` | the source matches |
| `TargetOnly` | the translation matches |
| `TargetAndSource` | both match |
| `TargetNotSource` | the translation matches and the source does not |
| `SourceNotTarget` | the source matches and the translation does not |
| `DifferentCount` | both match a different number of times |

A pattern that is invalid (for example .NET-only syntax) is reported in the run log and the rule is not run. Trados word lists (*wrong word → correct word*) become `targetMatches` rules; *forbidden characters* become a character-class rule.

## AI-assisted checks

The five AI checks are a second layer that reviews meaning. They run only when AI assistance is on and connected (see [AI integration](ai-integration.md)).

- The segments sent are the ones in scope with a translation, and by default only those already flagged by a rule-based check (*Segments to send: flagged only*). Neighbouring translations are included as context when *Include context* is on.
- Requests are made in batches (25 segments by default) per language pair, within the usage limits.
- Each answer is validated: it must name a known segment and an enabled AI check, describe a problem, and give a confidence between 0 and 1; a correction must differ from the translation. Findings record the provider, sign-in method and model.
- If the provider cannot be reached or rejects the request, the AI checks are reported as *not run*. Findings received before a failure are kept, and the log says where it stopped.

| ID | Looks for |
|---|---|
| `ai.mistranslation` | Meaning errors that rule-based checks cannot detect. |
| `ai.omissionsAdditions` | Content missing from, or added to, the translation. |
| `ai.terminology` | Terms inconsistent with the rest of the project in context. |
| `ai.suspicious` | Negation flips, wrong entities, unnatural phrasing. |
| `ai.contextual` | Each segment compared with its neighbours and the document context (off by default). |

AI findings are opinions of a language model. They are labelled *AI* in the results and the reports (*Origin* column) and should be reviewed like any other suggestion.

## Built-in profiles

From [`builtInProfiles.ts`](../../src/qa/builtInProfiles.ts). Built-in profiles cannot be overwritten; they can be copied.

| Profile | Differences from Default |
|---|---|
| **Project QA settings** (the default choice) | Uses each project's own Trados QA settings, converted as described below. Falls back to *Default* when the project has none. |
| **Default** | Catalog defaults (table above). |
| **Full QA (strict)** | Every check on, including *Maximum length*, *Inconsistent sources* and *Contextual comparison*; length deviation flags at 40 % longer; initial capitalization is a warning; termbase terms are errors; locked segments included. |
| **Quick check: tags, numbers & placeholders** | Only tags, missing and changed numbers, placeholders, empty and identical translations. Custom rules off. |
| **Software / UI strings** | *Maximum length* on at 60 characters; length deviation at 35 % and a warning; initial capitalization a warning; extra punctuation an error. |

## Trados QA settings import

[`tradosQaSettings.ts`](../../src/qa/tradosQaSettings.ts) reads the QA Checker, Tag Verifier and Terminology Verifier settings stored in the project (`.sdlproj`) or its template. Setting ids and their defaults were taken from Trados Studio 2024 (18.1.4.6694), `Sdl.Verification.QAChecker.dll`. A value the project does not store is the QA Checker's default.

| Trados setting | Fidelis check / option |
|---|---|
| Check untranslated segments | `untranslated.empty` |
| Check for identical source and target (ignore case) | `untranslated.identical` (`ignoreCase`) |
| Check target shorter / longer, by %, minimal word count | `length.deviation` (`flagShorter`, `flagLonger`, `maxShorterPercent`, `maxLongerPercent`, `minSourceWords`); the more severe of the two severities |
| Check for multiple spaces | `spacing.doubleSpaces` |
| Check extra spaces at end | `spacing.leadingTrailing` |
| Check unintentional spaces before, French typography | `spacing.beforePunctuation` (`characters`, `frenchTypography`, `nbspType = any`) |
| Check punctuation differences | `punctuation.missing`, `punctuation.mismatch`, `punctuation.extra` |
| Check multiple dots, ignore three dots | `punctuation.extra` (`multipleDots`, `ignoreEllipsis`) |
| Check brackets | `punctuation.brackets` |
| Check initial caps / global caps | `capitalization.initial` / `capitalization.uppercase` |
| Check numbers, times, dates, measurements | the three number checks; the most severe severity |
| Check inconsistencies (ignore case, ignore tags) | `terminology.inconsistentTarget` |
| Check repeated words (numbers, ignore case) | `repeatedWords.repeated` |
| Check length limitation, file-type limits, absolute length | `length.maxCharacters` |
| Check trademarks, trademark characters | `specialCharacters.missing` (`symbols`) |
| Regular expressions | custom rules with `tradosCondition`; unsupported conditions are imported switched off |
| Word list | custom `targetMatches` rules |
| Forbidden characters | one custom rule |
| Exclude locked / exact matches / PerfectMatch / repetitions / confirmed | profile scope |
| Tag Verifier enabled | four tag checks, two placeholder checks |
| Terminology Verifier enabled | `terminology.termbase` |

Checks Trados does not have (missing spaces, non-breaking spaces, untranslated words, symbols, number formatting, unexpected characters) keep Fidelis's defaults. The *QA Configuration* screen shows a summary of what was imported.

## Language rules

QA works with every language Trados Studio 2024 offers (889: 600 with a region, 289 neutral), read from the project, not from a list of markets. [`markets.ts`](../../src/qa/markets.ts) is the language layer: the Trados language registry ([`src/data/tradosLanguages.json`](../../src/data/tradosLanguages.json), exported from the SDK's `LanguageRegistryApi` by `npm run languages:export`), how a code is read, and the rules CLDR does not provide. Number separators come from CLDR per locale, so region variants (es-ES vs es-MX, pt-PT vs pt-BR, ar-SA vs ar-MA) are correct automatically. The script is the one in the code (`pa-Arab-PK`), else the one Trados records (its `sr` is Latin, its `ku` Arabic), else CLDR's. Trados private-use codes follow their real language (`en-x-bi-SDL` is Bislama, `es-x-int-SDL` Spanish). A language without rules of its own gets the rules of its writing system and the language-neutral checks, never another language's. The coverage of each language is in the [language compatibility matrix](../testing/language-compatibility.md).

Rules by writing system (any language written in it) and by language:

| Rule | Languages |
|---|---|
| End marks of the script: suggested, and counted as the source's mark (`. 。 । ॥ ။ ۔ ። ։ ។ ៕ །`, `? ？ ؟ ፧`, `: ： ៖ ፥`, `; ； ؛ ፤`) | Han and Japanese scripts `。？！`, Arabic script `؟ ؛`, Devanagari, Bengali, Gurmukhi, Odia `।`, Myanmar `။`, Ethiopic `።`, Tibetan `།`, Armenian `։`, Khmer `។ ៖` |
| End marks of a language | el (`;` for `?`), ur (`۔`), mr (the full stop, not `।`) |
| A missing full stop is not reported | th, lo |
| `՞ ՜` on the stressed word | hy |
| Opening `¿ ¡` | es |
| No capitals | ka |
| Dotted capital `İ` | tr, az |
| No-break space before `: ; ! ? %` and inside `« »` | fr (fr-CA, fr-CH: optional before `; ! ?`) |
| No spaces between words | ja, zh, th, km, lo, my, bo, dz |
| Capitalization checks | cased scripts only (Latin, Cyrillic, Greek, Armenian), not Georgian |
| "Untranslated words" in a Latin-script translation | source languages with function words: en, de, fr, es, it, pt, nl; any Latin-script source for a translation in another script |
| English articles and plurals ignored by *Same translation for different sources* | an English source only |

Same language in the same script (en-US → en-GB, pt-PT → pt-BR): *Translation identical to source* and *Untranslated words* do not report (zh-Hans → zh-Hant still does). Texts are compared after Unicode NFC normalization.

Locale aliases: `es-LA` is read as `es-419` (CLDR's LA is Laos), `ar-AR` as `ar`, `cnr-ME` (Montenegrin, not in CLDR) as `sr-Latn-ME`, Trados' `hmn-mww` as `mww`.

## Re-check after an edit

When the user saves an edit from *QA Results*, the file is read again and the run's segment checks, custom rules and maximum length are run on the edited segments with the run's scope; inside Trados, the edited segments are also searched again in the termbases and TMs when the run had the termbase or TM consistency check (an edit replaces the whole translation, so it can fix several term findings at once). When the termbase or TM cannot be searched, those findings stay as they were ([`recheck.ts`](../../src/qa/recheck.ts), `LocalQaEngine.recheckSegments`). A finding found again keeps its id, review status and note; a fixed one stays as *Reviewed* with the note *Fixed by edit* (`fixedAt`, not counted in the run totals; open again if the problem comes back); a new one is added. Consistency (*Inconsistent translation*, *Same translation for different sources*) and AI checks need the whole project or a provider: their findings stay until the next run, showing the current text.

## Tests

| Area | Tests |
|---|---|
| Every check has an implementation; every implementation is in the catalog | `tests/catalog.test.ts` |
| Per-segment rules, including multilingual regressions (French placeholder `%`, full-width symbols, German/Dutch repeats, Swiss grouping) | `tests/segmentChecks.test.ts` |
| Space tags, languages without spaces, French, Korean, Arabic/Hebrew, mixed Chinese/English | `tests/whitespace.test.ts` (one test runs only when the local Khmer reference project is present; it is skipped otherwise) |
| Language layer: every Trados language resolves and runs every check as target and source; separators, scripts, punctuation, capitals | `tests/markets.test.ts` |
| Writing systems, regional variants, private-use codes, same-language projects, source languages, digits, direction marks, composed letters | `tests/languages.test.ts` |
| Term presence, termbase findings, termbase failure reported as not run | `tests/terminology.test.ts` |
| Re-check after an edit | `tests/recheck.test.ts` |

A multilingual accuracy probe run during the 0.18 audit (35 correct translations in 22 target locales, 18 seeded errors) is described in [Test results](../testing/test-results.md#qa-engine-accuracy).

## Limitations

- Rules are heuristics. Language-specific grammar (agreement, inflection beyond the stem match, word order) is not checked by the rule-based layer; that is what the AI checks are for.
- `untranslated.partial` for Latin-script targets needs English function words in the copied run; it is tuned for English sources.
- Length ratios are averages; the 8-character slack and the minimum source length keep short strings out, but long legal or marketing texts can still differ legitimately.
- The termbase check needs Trados; it uses Trados' fuzzy search for recognition but its own stem match for presence in the target.
- Translation-memory lookups are not part of QA.

## Translation memory consistency (`terminology.tmConsistency`)

Off by default; Trados only. Each translated segment in scope is searched in the TMs the project searches for its target language (`TradosTranslationMemory.cs`: `GetTranslationProviderFactory` → `CreateTranslationProvider` → `SearchSegmentsMasked`, read-only). Options: threshold (70–100 %, default 100) and *Ignore case*. A segment is consistent when a match at or above the threshold has its translation; every character counts (quote marks, punctuation, no-break spaces), only runs of ordinary spaces are collapsed and case follows *Ignore case* (`compareTmTarget`). Otherwise the best match (a context match first) is reported: 100 % same source: *TM target inconsistency* (the source match is not in question; the detail names the TM target and how many different translations the TMs hold); below 100 %: a difference to check. MT and plug-in providers are not searched; failing TMs are logged; with no searchable TM the check is reported as not run. Context matches are not searched (no document context). Tests: `tests/translationMemory.test.ts`.

Terms marked forbidden by a termbase field and used in the translation are reported by `terminology.termbase` as *Forbidden term used*.
