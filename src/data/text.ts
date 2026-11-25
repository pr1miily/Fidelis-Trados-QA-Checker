/** Decodes file bytes to text, honouring a UTF-8 / UTF-16 byte-order mark (UTF-8 otherwise). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  // TextDecoder drops a UTF-8 BOM by default.
  return new TextDecoder('utf-8').decode(bytes);
}

/** "D:\\a\\b\\c.xlsx" -> "c.xlsx" (both separators). */
export function baseName(path: string): string {
  const index = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return index >= 0 ? path.slice(index + 1) : path;
}

/** "D:\\a\\b\\c.xlsx" -> "D:\\a\\b". */
export function dirName(path: string): string {
  const index = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return index >= 0 ? path.slice(0, index) : '';
}

/** Joins a Windows or POSIX directory with a relative path, keeping the directory's separator style. */
export function joinPath(directory: string, relative: string): string {
  const separator = directory.includes('\\') || !directory.includes('/') ? '\\' : '/';
  const cleaned = relative.replace(/[\\/]+/g, separator).replace(new RegExp(`^\\${separator}+`), '');
  return directory.endsWith(separator) ? `${directory}${cleaned}` : `${directory}${separator}${cleaned}`;
}

/** File name without its last extension: "a.xlsx.sdlxliff" -> "a.xlsx". */
export function stripExtension(name: string): string {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(0, index) : name;
}

export function extensionOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(index + 1).toLowerCase() : '';
}

/** Case-insensitive path comparison key (Windows paths are case-insensitive). */
export function pathKey(path: string): string {
  return path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}
