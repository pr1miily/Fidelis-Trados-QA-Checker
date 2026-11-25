import type {
  CheckOptionValue,
  FileReadMode,
  RelatedSegment,
  ResourceReference,
  SegmentConfirmationLevel,
  SourceRowRef,
  TextRange,
} from '../../models';

/** An inline tag inside segment text (from the bilingual file or a file type rule). */
export interface EngineTag {
  /** Identity used to pair source and target tags (the Trados tag id when available). */
  key: string;
  kind: 'start' | 'end' | 'standalone';
  text: string;
  start: number;
  end: number;
  formatting: boolean;
  /** True for runtime variables such as {0}, %s, #{0}. */
  placeholder: boolean;
  /** A piece of a tag pair Trados split at segment boundaries (SDL:AutoCloned): the pieces are one tag. */
  cloned?: boolean;
}

export interface EngineText {
  text: string;
  tags: EngineTag[];
}

/** One segment as the QA engine sees it. Built by the QA data layer, never written back. */
export interface QaSegment {
  fileId: string;
  fileName: string;
  /** Segment number as shown in the Trados editor. */
  number: number;
  id: string;
  paragraphUnitId: string;
  source: EngineText;
  target: EngineText;
  status: SegmentConfirmationLevel;
  locked: boolean;
  origin?: string;
  percent?: number;
  matchInfo?: string;
  comments: string[];
  sourceRef?: SourceRowRef;
  /** One of a run of short keyword segments (a hashtag list split at each #): never "untranslated". */
  inKeywordList?: boolean;
}

export interface QaFileInput {
  fileId: string;
  fileName: string;
  filePath: string;
  sourceLanguage: string;
  targetLanguage: string;
  mode: FileReadMode;
  segments: QaSegment[];
  /** Input files used (for the read-only integrity check). */
  inputPaths: string[];
  notes: string[];
}

/** A finding before it becomes a QaIssue (the engine adds ids, status and location). */
export interface Finding {
  checkId: string;
  message: string;
  detail: string;
  expected: string;
  sourceHighlights?: TextRange[];
  targetHighlights?: TextRange[];
  suggestion?: string;
  relatedSegments?: RelatedSegment[];
  /** TM and termbase findings: the match or entry compared with. */
  reference?: ResourceReference;
  /** 0..1, AI findings only. */
  confidence?: number;
  /** AI findings: the provider, sign-in and model that produced it. */
  aiModel?: string;
}

export interface CheckContext {
  sourceLanguage: string;
  targetLanguage: string;
  options: Record<string, CheckOptionValue>;
}

export type SegmentCheck = (segment: QaSegment, context: CheckContext) => Finding[];
