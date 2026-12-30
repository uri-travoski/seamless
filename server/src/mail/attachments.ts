import { createHash } from 'node:crypto';
import type { Attachment, ParsedMail } from 'mailparser';

// Leave the original at its old part number for cached links and signed URLs.
const expanded = new WeakSet<Attachment>();
export const isExpandedWrapper = (part: Attachment) => expanded.has(part);

function safeName(name: string): string {
  return (name.split(/[\\/]/).pop() ?? '').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/^[. ]+|[. ]+$/g, '').slice(-180);
}

// MS-OXTNEF legacy file records. Never execute embedded objects or inflate RTF.
// Reject the entire expansion on corruption or unsupported attachment records.
function unpack(bytes: Buffer): Attachment[] {
  const files: Attachment[] = [];
  let decoder = new TextDecoder('windows-1252');
  let filename = '';
  let data: Buffer | undefined;
  let started = false;
  function finish() {
    if (!data || files.length >= 100) return false;
    files.push({
      type: 'attachment', content: data, size: data.length, filename: filename || undefined,
      contentDisposition: 'attachment', contentType: 'application/octet-stream', related: false,
      headers: new Map(), headerLines: [], checksum: createHash('md5').update(data).digest('hex'),
    });
    return true;
  }
  for (let pos = 6, records = 0; pos < bytes.length;) {
    if (++records > 4096 || pos + 11 > bytes.length) return [];
    const level = bytes[pos];
    const tag = bytes.readUInt16LE(pos + 1);
    const length = bytes.readUInt32LE(pos + 5);
    pos += 9;
    if (pos + length + 2 > bytes.length) return [];
    const value = bytes.subarray(pos, pos + length);
    pos += length;
    let sum = 0;
    for (const byte of value) sum += byte;
    if ((sum & 0xffff) !== bytes.readUInt16LE(pos)) return [];
    pos += 2;
    if (level === 1 && tag === 0x9007 && length >= 4) {
      const cp = value.readUInt32LE();
      if (cp === 65001 || (cp >= 1250 && cp <= 1258)) decoder = new TextDecoder(cp === 65001 ? 'utf-8' : 'windows-' + cp);
    }
    if (level !== 2) continue;
    if (tag === 0x9002) { // attAttachRenddata begins a file
      if (started && !finish()) return [];
      started = true;
      filename = '';
      data = undefined;
    } else if (tag === 0x8010) {
      filename = safeName(decoder.decode(value.subarray(0, 1024)).split('\0')[0]!);
    } else if (tag === 0x800f) {
      if (data) return [];
      data = value;
    }
  }
  return finish() ? files : [];
}

export function normalizeAttachments(mail: ParsedMail): ParsedMail {
  const parts = mail.attachments;
  const originalCount = parts.length;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const bytes = part.content;
    const signature = bytes.length >= 6 && bytes.readUInt32LE() === 0x223e9f78;
    if (i < originalCount && !expanded.has(part) &&
        (signature || /^(application\/(ms-tnef|vnd.ms-tnef))$/i.test(part.contentType) || /^winmail\.dat$/i.test(part.filename ?? ''))) {
      part.contentDisposition = 'attachment';
      part.related = false;
      const files = signature && bytes.length <= 50 * 1024 * 1024 ? unpack(bytes) : [];
      if (files.length) {
        expanded.add(part);
        parts.push(...files);
      }
    }
    // Inline PDFs with a Content-ID are often invisible in both readers.
    const pdf = /^%PDF-\d\.\d/.test(bytes.toString('latin1', 0, 8));
    if (pdf || part.contentType === 'application/pdf') {
      part.contentType = 'application/pdf';
      part.contentDisposition = 'attachment';
      part.related = false;
      const name = safeName(part.filename ?? '') || 'attachment-' + i;
      part.filename = /\.pdf$/i.test(name) ? name : name.replace(/\.(bin|dat)$/i, '') + '.pdf';
    } else if (i >= originalCount) {
      if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') part.contentType = 'image/png';
      else if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') part.contentType = 'image/jpeg';
    }
  }
  return mail;
}
