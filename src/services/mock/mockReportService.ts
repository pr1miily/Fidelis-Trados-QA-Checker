import type { ReportRecord, ReportRequest } from '../../models';
import { makeId } from '../../lib/ids';
import { estimateReportSize, issuesForReport, issuesToCsv, runToHtml } from '../../qa/reportFormatters';
import type { PlatformService, QaResultsRepository, ReportService } from '../types';
import { latency, storage } from './storage';

const REPORTS_KEY = 'reports';

/**
 * MOCK ONLY. Report generation is simulated and nothing is written to the
 * output folder. CSV and HTML can be downloaded because the browser can build
 * them; Excel and PDF are produced by the future backend.
 */
export class MockReportService implements ReportService {
  private reports: ReportRecord[] = storage.read<ReportRecord[]>(REPORTS_KEY, []);

  constructor(
    private readonly results: QaResultsRepository,
    private readonly platform: PlatformService,
  ) {}

  seed(reports: ReportRecord[]): void {
    this.reports = reports;
    storage.write(REPORTS_KEY, reports);
  }

  async listReports(): Promise<ReportRecord[]> {
    await latency(30, 80);
    return [...this.reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async generateReport(request: ReportRequest): Promise<ReportRecord> {
    const run = await this.results.getRun(request.runId);
    if (!run) throw new Error('The selected QA run no longer exists.');
    const issues = await this.results.getIssues(request.runId);
    await latency(900, 1600);
    const included = issuesForReport(issues, request.options);
    const folder = request.outputFolder.replace(/[\\/]+$/, '');
    const record: ReportRecord = {
      id: makeId('rpt'),
      runId: run.id,
      runNumber: run.number,
      projectName: run.projectName,
      format: request.format,
      fileName: `${request.fileName}.${request.format}`,
      outputPath: `${folder}\\${request.fileName}.${request.format}`,
      createdAt: new Date().toISOString(),
      sizeBytes: estimateReportSize(request.format, request.options.includeIssueList ? included.length : 0),
      issueCount: included.length,
      options: request.options,
    };
    this.reports = [record, ...this.reports];
    storage.write(REPORTS_KEY, this.reports);
    return record;
  }

  canDownload(record: ReportRecord): boolean {
    return record.format === 'csv' || record.format === 'html';
  }

  async download(record: ReportRecord): Promise<void> {
    const run = await this.results.getRun(record.runId);
    if (!run) throw new Error('The QA run for this report no longer exists.');
    const issues = await this.results.getIssues(record.runId);
    if (record.format === 'csv') {
      this.platform.downloadFile(record.fileName, issuesToCsv(run, issues, record.options), 'text/csv;charset=utf-8');
    } else if (record.format === 'html') {
      this.platform.downloadFile(record.fileName, runToHtml(run, issues, record.options), 'text/html;charset=utf-8');
    } else {
      throw new Error('Excel and PDF export are not available in the mock build.');
    }
  }

  async deleteReport(reportId: string): Promise<void> {
    await latency(30, 70);
    this.reports = this.reports.filter((r) => r.id !== reportId);
    storage.write(REPORTS_KEY, this.reports);
  }
}
