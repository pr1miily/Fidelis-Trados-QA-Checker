import type { ReactNode } from 'react';

// A punctuation mark or symbol standing on its own ("before : ; ! ?", "(..)", "$ → €"), not one ending a word;
// one character, or the same one repeated (.. ...).
// "·" is also the UI's separator ("fr-FR · de-DE"): it counts only in parentheses, as in "spaces (·)".
const STANDALONE = /(^|[\s(“"'])(([,.;:!?%¿¡«»…°。？！：；，、؟؛۔‰$€£¥®©™])\3{0,2})(?=[\s)”"',]|$)|(\()(·)(?=\))/g;

/** Splits text into plain parts and the standalone symbols in it. */
export function splitSymbols(text: string): { text: string; symbol: boolean }[] {
  const parts: { text: string; symbol: boolean }[] = [];
  let at = 0;
  for (const match of text.matchAll(STANDALONE)) {
    const prefix = match[1] ?? match[4];
    const symbol = match[2] ?? match[5];
    const start = match.index + prefix.length;
    if (start > at) parts.push({ text: text.slice(at, start), symbol: false });
    parts.push({ text: symbol, symbol: true });
    at = start + symbol.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), symbol: false });
  return parts;
}

/** Text whose standalone punctuation is shown as small keycaps, so ": ; ! ?" is readable at description size. */
export function Symbols({ children }: { children: string }): ReactNode {
  return splitSymbols(children).map((part, i) => (part.symbol ? <kbd key={i} className="sym">{part.text}</kbd> : part.text));
}
