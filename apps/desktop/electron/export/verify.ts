import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

export interface ExportCheck {
  path?: string;
  format: string;
  valid: boolean;
  widthPx?: number;
  heightPx?: number;
  dpi?: number;
  compression?: number;
  fonts?: string[];
  embeddedFontStreams?: number;
  issues: string[];
}

function png(bytes: Buffer): Omit<ExportCheck, 'format' | 'issues'> {
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('Invalid PNG signature.');
  let widthPx: number | undefined;
  let heightPx: number | undefined;
  let dpi: number | undefined;
  let data = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const payload = offset + 8;
    if (payload + length + 4 > bytes.length) throw new Error('Truncated PNG chunk.');
    if (offset === 8 && (type !== 'IHDR' || length !== 13)) throw new Error('Missing PNG header.');
    if (type === 'IHDR' && length === 13) {
      widthPx = bytes.readUInt32BE(payload);
      heightPx = bytes.readUInt32BE(payload + 4);
    }
    if (type === 'pHYs' && length === 9 && bytes[payload + 8] === 1) dpi = bytes.readUInt32BE(payload) * 0.0254;
    if (type === 'IDAT') data = true;
    if (type === 'IEND' && length === 0 && data && widthPx && heightPx) return { valid: true, widthPx, heightPx, dpi };
    offset = payload + length + 4;
  }
  throw new Error('Incomplete PNG image.');
}

function tiff(bytes: Buffer): Omit<ExportCheck, 'format' | 'issues'> {
  const order = bytes.toString('ascii', 0, 2);
  if (order !== 'II' && order !== 'MM') throw new Error('Invalid TIFF byte order.');
  const u16 = (offset: number) => order === 'II' ? bytes.readUInt16LE(offset) : bytes.readUInt16BE(offset);
  const u32 = (offset: number) => order === 'II' ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset);
  if (u16(2) !== 42) throw new Error('Unsupported TIFF header.');
  const directory = u32(4);
  if (directory < 8) throw new Error('Missing TIFF directory.');
  const count = u16(directory);
  const tags = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const offset = directory + 2 + i * 12;
    const tag = u16(offset);
    const field = u16(offset + 2);
    if (u32(offset + 4) !== 1) continue;
    if (field === 3) tags.set(tag, u16(offset + 8));
    if (field === 4) tags.set(tag, u32(offset + 8));
    if (field === 5 && [282, 283].includes(tag)) {
      const fraction = u32(offset + 8);
      const denominator = u32(fraction + 4);
      if (denominator) tags.set(tag, u32(fraction) / denominator);
    }
  }
  const widthPx = tags.get(256);
  const heightPx = tags.get(257);
  if (!widthPx || !heightPx || directory + 2 + count * 12 + 4 > bytes.length) throw new Error('Incomplete TIFF directory.');
  const unit = tags.get(296) ?? 2;
  const x = tags.get(282);
  const dpi = x && unit !== 1 ? x * (unit === 3 ? 2.54 : 1) : undefined;
  return { valid: true, widthPx, heightPx, dpi, compression: tags.get(259) };
}

function pdf(bytes: Buffer): Omit<ExportCheck, 'format' | 'issues'> {
  const contents = bytes.toString('latin1');
  if (!/^%PDF-\d\.\d/.test(contents) || !/%%EOF[\x00\t\r\n\f ]*$/.test(contents)) throw new Error('Incomplete PDF document.');
  const fontNames = [...contents.matchAll(/\/BaseFont\s*\/([^\s/<>()\[\]%]+)/g)].map((match) => match[1]);
  return { valid: true, fonts: [...new Set(fontNames)], embeddedFontStreams: [...contents.matchAll(/\/FontFile[23]?\s+\d+\s+\d+\s+R\b/g)].length };
}

export function inspectExport(bytes: Buffer, format: string, expected?: { widthMm: number; heightMm: number; dpi: number }): ExportCheck {
  const issues: string[] = [];
  try {
    let details: Omit<ExportCheck, 'format' | 'issues'>;
    switch (format) {
      case 'png': details = png(bytes); break;
      case 'tiff':
      case 'tif': details = tiff(bytes); break;
      case 'pdf': details = pdf(bytes); break;
      case 'svg': details = { valid: /<svg[\s>]/.test(bytes.toString('utf8')) && /<\/svg>\s*$/.test(bytes.toString('utf8')) }; break;
      case 'jpeg': details = { valid: bytes.length >= 4 && bytes.readUInt16BE(0) === 0xffd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9 }; break;
      case 'eps': details = { valid: bytes.toString('ascii', 0, 32).startsWith('%!PS-Adobe-') }; break;
      default: throw new Error('Unknown file format.');
    }
    if (!details.valid) issues.push('Invalid file signature or ending.');
    if (expected && details.widthPx && details.heightPx) {
      if (Math.abs(details.widthPx - Math.round(expected.widthMm / 25.4 * expected.dpi)) > 1 ||
          Math.abs(details.heightPx - Math.round(expected.heightMm / 25.4 * expected.dpi)) > 1) issues.push('Unexpected pixel dimensions.');
      if (details.dpi === undefined || Math.abs(details.dpi - expected.dpi) > 1) issues.push('Unexpected or missing DPI metadata.');
    }
    if (['tif', 'tiff'].includes(format) && details.compression !== 5) issues.push('TIFF does not use LZW compression.');
    if (format === 'pdf' && details.fonts?.length && !details.embeddedFontStreams) issues.push('No embedded PDF font streams detected.');
    return { ...details, format, valid: !issues.length, issues };
  } catch (error) {
    return { format, valid: false, issues: [error instanceof Error ? error.message : String(error)] };
  }
}

export async function verifyExport(path: string, expected?: Parameters<typeof inspectExport>[2]): Promise<ExportCheck> {
  const format = extname(path).slice(1).toLowerCase();
  try {
    return { path, ...inspectExport(await readFile(path), format, expected) };
  } catch (error) {
    return { path, format, valid: false, issues: [error instanceof Error ? error.message : String(error)] };
  }
}
