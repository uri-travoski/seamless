import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const execute = promisify(execFile);
const MAX_PAGES = 10;
const TIMEOUT_MS = 15_000;
const MAX_OUTPUT = 200 * 1024;
const IMAGE_TYPES = /^(?:image\/(?:png|jpeg|webp|tiff|bmp)|\.(?:png|jpe?g|webp|tiff?|bmp))$/i;

export function ocrDocumentKind(filename: string, mime: string): 'pdf' | 'image' | null {
  const suffix = filename.match(/\.[^.]+$/)?.[0] ?? '';
  if (mime === 'application/pdf' || suffix.toLowerCase() === '.pdf') return 'pdf';
  return IMAGE_TYPES.test(mime) || IMAGE_TYPES.test(suffix) ? 'image' : null;
}

async function recognize(path: string, timeout: number) {
  const { stdout } = await execute('tesseract', [path, 'stdout', '-l', 'eng'], {
    timeout, maxBuffer: MAX_OUTPUT, env: { ...process.env, OMP_THREAD_LIMIT: '1' },
  });
  return stdout.replace(/\u0000/g, '').trim();
}

/** OCR runs on the server. Bound input, raster dimensions, pages and process time. */
export async function recognizeAttachment(content: Buffer, kind: 'pdf' | 'image', deadline: number) {
  const dir = await mkdtemp(join(tmpdir(), 'seamless-ocr-'));
  try {
    if (kind === 'image') {
      const image = join(dir, 'image.png');
      await sharp(content, { limitInputPixels: 40_000_000 })
        .rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).png().toFile(image);
      return [{ page: 0, text: await recognize(image, Math.max(1, Math.min(TIMEOUT_MS, deadline - Date.now()))) }];
    }
    const source = join(dir, 'source.pdf');
    await writeFile(source, content);
    await execute('pdftoppm', ['-f', '1', '-l', String(MAX_PAGES), '-scale-to', '2400', '-gray', '-png', source, join(dir, 'page')], {
      timeout: Math.max(1, Math.min(TIMEOUT_MS, deadline - Date.now())), maxBuffer: MAX_OUTPUT,
    });
    const pages = [];
    for (const file of (await readdir(dir)).sort()) {
      if (Date.now() >= deadline) break;
      const number = file.match(/^page-(\d+)\.png$/)?.[1];
      if (number) pages.push({ page: Number(number), text: await recognize(join(dir, file), Math.max(1, Math.min(TIMEOUT_MS, deadline - Date.now()))) });
    }
    return pages;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
