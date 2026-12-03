import sharp from 'sharp';

const PREVIEW_THRESHOLD = 500;
const THUMBNAIL_SIZE = 480;
const RASTER_IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export async function hasImagePreview(contentType: string, content: Buffer): Promise<boolean> {
  if (!RASTER_IMAGES.has(contentType.toLowerCase())) return false;
  try {
    const { width = 0, height = 0, pageHeight, format } = await sharp(content).metadata();
    return format !== 'svg' && Math.max(width, pageHeight ?? height) > PREVIEW_THRESHOLD;
  } catch {
    return false;
  }
}

export async function imageThumbnail(content: Buffer): Promise<Buffer> {
  return sharp(content).autoOrient()
    .resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}
