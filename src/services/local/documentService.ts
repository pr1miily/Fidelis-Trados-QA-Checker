import type { ProjectFile, TradosProject } from '../../models';
import type { QaSegment } from '../../qa/engine/types';
import type { DocumentSegment, DocumentSegments, DocumentService, ExcelCellResult } from '../types';
import type { QaDataService } from './qaDataService';

export function fromSaved(segment: QaSegment): DocumentSegment {
  return {
    paragraphUnitId: segment.paragraphUnitId,
    id: segment.id,
    source: segment.source.text,
    target: segment.target.text,
    confirmation: segment.status,
    locked: segment.locked,
    savedTarget: segment.target.text,
    modified: false,
  };
}

const NEEDS_TRADOS = 'Editing translations needs the Fidelis plug-in in Trados Studio.';

/** Segments as saved in the project's bilingual files: the same input the QA engine reads. */
export class SavedDocumentService implements DocumentService {
  readonly canEdit = false;

  constructor(private readonly data: QaDataService) {}

  async getSegments(project: TradosProject, file: ProjectFile): Promise<DocumentSegments> {
    const input = await this.data.loadFile(project, file);
    return { origin: 'saved', isDirty: false, segments: input.segments.map(fromSaved) };
  }

  getExcelCell(project: TradosProject, file: ProjectFile, paragraphUnitId: string): Promise<ExcelCellResult> {
    return this.data.excelCell(project, file, paragraphUnitId);
  }

  async updateSegment(): Promise<never> {
    throw new Error(NEEDS_TRADOS);
  }

  async setStatus(): Promise<never> {
    throw new Error(NEEDS_TRADOS);
  }

  async updateSegments(): Promise<never> {
    throw new Error(NEEDS_TRADOS);
  }

  async saveDocument(): Promise<never> {
    throw new Error(NEEDS_TRADOS);
  }

  async openInEditor(): Promise<never> {
    throw new Error('Opening the Trados Editor needs the Fidelis plug-in in Trados Studio.');
  }
}
