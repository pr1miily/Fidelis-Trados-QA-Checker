/**
 * Minimal read-only ZIP reader (enough for .xlsx and .sdlppx packages).
 * Supports stored and deflated entries; inflation uses the platform's
 * DecompressionStream, available in Chromium (WebView2) and Node 18+.
 */

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
  modifiedAt?: Date;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

export class ZipFormatError extends Error {}

function dosDate(date: number, time: number): Date | undefined {
  if (date === 0) return undefined;
  return new Date(1980 + (date >> 9), ((date >> 5) & 0x0f) - 1, date & 0x1f, time >> 11, (time >> 5) & 0x3f, (time & 0x1f) * 2);
}

function decodeName(bytes: Uint8Array, utf8Flag: boolean): string {
  if (utf8Flag) return new TextDecoder('utf-8').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Legacy code-page names (e.g. GBK in Trados packages): keep them readable enough to list.
    return new TextDecoder('latin1').decode(bytes);
  }
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export class ZipArchive {
  private readonly byName = new Map<string, ZipEntry>();

  private constructor(
    private readonly bytes: Uint8Array,
    readonly entries: ZipEntry[],
  ) {
    for (const entry of entries) this.byName.set(entry.name.toLowerCase(), entry);
  }

  static isZip(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  }

  static open(bytes: Uint8Array): ZipArchive {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
      if (view.getUint32(i, true) === EOCD_SIGNATURE) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipFormatError('Not a ZIP archive (end of central directory not found)');
    const count = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    if (count === 0xffff || offset === 0xffffffff) throw new ZipFormatError('ZIP64 archives are not supported');

    const entries: ZipEntry[] = [];
    for (let n = 0; n < count; n++) {
      if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) throw new ZipFormatError('Corrupt ZIP central directory');
      const flags = view.getUint16(offset + 8, true);
      const method = view.getUint16(offset + 10, true);
      const time = view.getUint16(offset + 12, true);
      const date = view.getUint16(offset + 14, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const size = view.getUint32(offset + 24, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const localHeaderOffset = view.getUint32(offset + 42, true);
      const name = decodeName(bytes.subarray(offset + 46, offset + 46 + nameLength), (flags & 0x0800) !== 0);
      entries.push({ name, method, compressedSize, size, localHeaderOffset, modifiedAt: dosDate(date, time) });
      offset += 46 + nameLength + extraLength + commentLength;
    }
    return new ZipArchive(bytes, entries);
  }

  has(name: string): boolean {
    return this.byName.has(name.toLowerCase());
  }

  async read(name: string): Promise<Uint8Array | null> {
    const entry = this.byName.get(name.toLowerCase());
    if (!entry) return null;
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    const at = entry.localHeaderOffset;
    if (view.getUint32(at, true) !== LOCAL_SIGNATURE) throw new ZipFormatError(`Corrupt ZIP entry ${entry.name}`);
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const data = this.bytes.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) return data;
    if (entry.method === 8) return inflateRaw(data);
    throw new ZipFormatError(`Unsupported ZIP compression method ${entry.method} (${entry.name})`);
  }

  async readText(name: string): Promise<string | null> {
    const data = await this.read(name);
    return data ? new TextDecoder('utf-8').decode(data) : null;
  }
}
