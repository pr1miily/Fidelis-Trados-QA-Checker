import { FileText } from 'lucide-react';
import { cx } from '../lib/cx';

/**
 * Trados bilingual file names are often long, e.g.
 * "Client#en-US_fr-FR#<task title>_fr#task-1234567.xlsx.sdlxliff".
 * Show the meaningful part first and keep the task id visible; the full name is in the tooltip.
 */
export function splitFileName(name: string): { head: string; tail: string } {
  const vendor = /^[^#]+#[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})+_[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})+#(.+)#(task-\d+)\..+$/.exec(name);
  if (vendor) return { head: vendor[1], tail: `#${vendor[2]}` };
  const task = /^(.*?)(#task-\d+.*)$/.exec(name);
  if (task) return { head: task[1], tail: task[2] };
  return { head: name, tail: '' };
}

/** Line-break opportunities before . _ - # so a narrow column breaks "homepage.sdlxliff" as "homepage" / ".sdlxliff". */
function breakable(text: string) {
  return text.split(/(?=[._#-])/).map((part, i) => (i === 0 ? part : [<wbr key={i} />, part]));
}

/** A file path that wraps at folder boundaries (after \ and /) rather than inside a folder name. */
export function BreakablePath({ path }: { path: string }) {
  return <>{path.split(/(?<=[\\/])/).map((part, i) => (i === 0 ? part : [<wbr key={i} />, part]))}</>;
}

export function FileName({ name, icon, className, strong }: { name: string; icon?: boolean; className?: string; strong?: boolean }) {
  const { head, tail } = splitFileName(name);
  return (
    <span className={cx('file-name', strong && 'is-strong', className)} title={name}>
      {icon && <FileText size={14} className="file-name-icon" aria-hidden />}
      <span className="fn-head">{breakable(head)}</span>
      {tail && <span className="fn-tail">{tail}</span>}
    </span>
  );
}
