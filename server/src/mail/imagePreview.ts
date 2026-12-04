import sharp from 'sharp';

const INLINE_PREVIEW_THRESHOLD = 450;
const THUMBNAIL_SIZE = 450;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const RASTER_IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export async function imagePreviewInfo(contentType: string, content: Buffer): Promise<{ oversized: boolean } | null> {
  if (!RASTER_IMAGES.has(contentType.toLowerCase())) return null;
  try {
    const { width = 0, height = 0, pageHeight, format } = await sharp(content).metadata();
    if (format === 'svg' || !width || !height) return null;
    return { oversized: Math.max(width, pageHeight ?? height) > INLINE_PREVIEW_THRESHOLD };
  } catch {
    return null;
  }
}

function imageThumbnail(content: Buffer): Promise<Buffer> {
  return sharp(content).autoOrient()
    .resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

export function canPreviewPdf(contentType: string, bytes: number): boolean {
  return contentType.toLowerCase() === 'application/pdf' && bytes <= MAX_PDF_BYTES;
}

export async function attachmentThumbnail(contentType: string, content: Buffer): Promise<Buffer | null> {
  if (canPreviewPdf(contentType, content.length)) {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({
      data: new Uint8Array(content),
      isEvalSupported: false,
      maxImageSize: 16_000_000,
    });
    try {
      const { pages: [page] } = await parser.getInfo({ partial: [1], parsePageInfo: true });
      const longestSide = Math.max(page?.width ?? 0, page?.height ?? 0);
      if (!Number.isFinite(longestSide) || longestSide < 1) return null;
      const screenshot = await parser.getScreenshot({
        partial: [1], scale: THUMBNAIL_SIZE / longestSide, imageDataUrl: false, imageBuffer: true,
      });
      const data = screenshot.pages[0]?.data;
      return data?.length ? imageThumbnail(Buffer.from(data)) : null;
    } finally {
      await parser.destroy();
    }
  }
  return await imagePreviewInfo(contentType, content) ? imageThumbnail(content) : null;
}
