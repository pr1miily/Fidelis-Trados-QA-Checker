/**
 * Puts an HTML report into the page for printing only (the screen does not change), runs the
 * host's PDF printer on the page (Trados: WebView2 PrintToPdfStreamAsync), then removes it again.
 */
export async function printReport<T>(html: string, print: () => Promise<T>): Promise<T> {
  const report = new DOMParser().parseFromString(html, 'text/html');
  const css = [...report.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const style = document.createElement('style');
  // The report's own page styles apply to the print container, in print only.
  style.textContent = `@media print {
    html, body { background: #fff !important; color: #16181d !important; }
    body > :not(#print-root) { display: none !important; }
    #print-root { display: block !important; }
    ${css.replace(/:root/g, '#print-root').replace(/\bbody\b/g, '#print-root')}
  }`;
  const root = document.createElement('div');
  root.id = 'print-root';
  root.style.display = 'none';
  root.innerHTML = report.body.innerHTML;
  document.body.append(style, root);
  try {
    // No wait before printing: the content is in the page now, and the host prints after this script yields.
    // (Frames and timers are paused or throttled while the page is hidden.)
    return await print();
  } finally {
    style.remove();
    root.remove();
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
