/**
 * Prepares a picture for upload, on the phone, before anything leaves the device:
 *  - checks the real file type from its first bytes (not the file name or the browser's guess)
 *  - redraws it onto a canvas and saves a fresh JPEG, which drops all EXIF data
 *    (camera, date, GPS location) because a canvas never carries metadata
 *  - shrinks it until it is about 1.5 MB (never above 2 MB)
 * The database bucket repeats the type and size limits; this is the friendly first step.
 */

export type ImageErrorReason = 'type' | 'size' | 'decode' | 'compress';

export class ImageError extends Error {
  constructor(readonly reason: ImageErrorReason) {
    super(reason);
  }
}

export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const TARGET_BYTES = 1_500_000;
export const HARD_LIMIT_BYTES = 2_000_000;

const SIDES = [1600, 1280, 1024, 800];
const QUALITIES = [0.85, 0.75, 0.65, 0.55];

export type ImageKind = 'jpeg' | 'png' | 'webp';

/** Recognises JPEG, PNG and WebP by their opening bytes. Anything else is null. */
export function sniffImageType(bytes: Uint8Array): ImageKind | null {
  const starts = (signature: number[], offset = 0) =>
    signature.every((value, index) => bytes[offset + index] === value);

  if (bytes.length >= 3 && starts([0xff, 0xd8, 0xff])) return 'jpeg';
  if (bytes.length >= 8 && starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  // WebP: "RIFF" + 4 size bytes + "WEBP"
  if (bytes.length >= 12 && starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp';
  }
  return null;
}

/** Scales (width, height) down so the longer side is at most maxSide. Never scales up. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** Returns a clean JPEG of at most 2 MB, or throws an ImageError. */
export async function prepareImage(file: File): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) throw new ImageError('size');

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!sniffImageType(head)) throw new ImageError('type');

  let bitmap: ImageBitmap;
  try {
    // "from-image" applies the camera's rotation before the metadata is thrown away.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageError('decode');
  }

  try {
    let smallest: Blob | null = null;
    for (const side of SIDES) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, side);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new ImageError('decode');
      // JPEG has no transparency; a white background keeps transparent PNGs readable.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);

      for (const quality of QUALITIES) {
        const blob = await toJpeg(canvas, quality);
        if (!blob) continue;
        if (!smallest || blob.size < smallest.size) smallest = blob;
        if (blob.size <= TARGET_BYTES) return blob;
      }
    }
    if (smallest && smallest.size <= HARD_LIMIT_BYTES) return smallest;
    throw new ImageError('compress');
  } finally {
    bitmap.close();
  }
}
