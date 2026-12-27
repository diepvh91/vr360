export type ImageOptimizationPreset = 'balanced-4k' | 'light-2k' | 'original';

export interface ImageOptimizationOptions {
  preset: ImageOptimizationPreset;
  /** Prefer WebP when supported by the browser for ~30% smaller files than JPEG */
  preferWebp?: boolean;
  /** Thumbnail max width (default 360px, ~15-25KB) */
  thumbMaxWidth?: number;
}

export interface OptimizedImageResult {
  blob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  originalSize: number;
  optimizedSize: number;
  mimeType: string;
  savedPercent: number;
}

export const OPTIMIZATION_PRESETS: Array<{
  id: ImageOptimizationPreset;
  label: string;
  desc: string;
  maxWidth: number;
  quality: number;
}> = [
  {
    id: 'balanced-4k',
    label: 'Tối ưu 4K (Khuyên dùng)',
    desc: 'Chuẩn hóa tối đa 4096px, nén thông minh WebP/JPEG giảm 60–80% dung lượng',
    maxWidth: 4096,
    quality: 0.86,
  },
  {
    id: 'light-2k',
    label: 'Siêu nhẹ 2K (Di động)',
    desc: 'Chuẩn hóa tối đa 2048px, tải cực nhanh cho tour có 20–50+ phòng',
    maxWidth: 2048,
    quality: 0.82,
  },
  {
    id: 'original',
    label: 'Giữ nguyên ảnh gốc',
    desc: 'Không thay đổi độ phân giải gốc, vẫn tạo ảnh thu nhỏ riêng (~15KB)',
    maxWidth: Infinity,
    quality: 0.95,
  },
];

let webpSupportedCache: boolean | null = null;

function supportsWebpEncoding(): boolean {
  if (webpSupportedCache !== null) return webpSupportedCache;
  try {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    webpSupportedCache = c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

function loadBitmapOrImage(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể đọc dữ liệu ảnh để tối ưu hóa.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Không thể nén ảnh bằng Canvas.'))),
      mime,
      quality,
    );
  });
}

/**
 * Generates a lightweight thumbnail Blob (~15-25KB) from any image Blob.
 */
export async function generateThumbnailBlob(
  sourceBlob: Blob,
  maxWidth = 360,
): Promise<{ thumbBlob: Blob; width: number; height: number }> {
  const loaded = await loadBitmapOrImage(sourceBlob);
  try {
    const scale = Math.min(1, maxWidth / Math.max(1, loaded.width));
    const tw = Math.max(32, Math.round(loaded.width * scale));
    const th = Math.max(32, Math.round(loaded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(loaded.source, 0, 0, tw, th);

    const mime = supportsWebpEncoding() ? 'image/webp' : 'image/jpeg';
    const thumbBlob = await canvasToBlob(canvas, mime, 0.76);
    return { thumbBlob, width: loaded.width, height: loaded.height };
  } finally {
    loaded.cleanup();
  }
}

/**
 * Optimizes a high-resolution 360° panorama or 2D image according to the selected preset
 * and generates a dedicated lightweight thumbnail Blob for list/strip UI rendering.
 */
export async function optimizeImageForStorage(
  sourceBlob: Blob,
  options: ImageOptimizationOptions = { preset: 'balanced-4k', preferWebp: true, thumbMaxWidth: 360 },
): Promise<OptimizedImageResult> {
  const originalSize = sourceBlob.size;
  const loaded = await loadBitmapOrImage(sourceBlob);

  try {
    const presetConfig =
      OPTIMIZATION_PRESETS.find((p) => p.id === options.preset) ?? OPTIMIZATION_PRESETS[0];
    const thumbMaxW = options.thumbMaxWidth ?? 360;

    // 1. Always build a fast lightweight thumbnail (~360px wide)
    const tScale = Math.min(1, thumbMaxW / Math.max(1, loaded.width));
    const tw = Math.max(32, Math.round(loaded.width * tScale));
    const th = Math.max(32, Math.round(loaded.height * tScale));

    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = tw;
    thumbCanvas.height = th;
    const tCtx = thumbCanvas.getContext('2d')!;
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.drawImage(loaded.source, 0, 0, tw, th);

    const thumbMime = supportsWebpEncoding() ? 'image/webp' : 'image/jpeg';
    const thumbBlob = await canvasToBlob(thumbCanvas, thumbMime, 0.76);

    // 2. If preset is 'original', keep source blob untouched
    if (options.preset === 'original') {
      return {
        blob: sourceBlob,
        thumbBlob,
        width: loaded.width,
        height: loaded.height,
        originalSize,
        optimizedSize: sourceBlob.size,
        mimeType: sourceBlob.type || 'image/jpeg',
        savedPercent: 0,
      };
    }

    // 3. Resize (if exceeding maxWidth) & compress to WebP or JPEG
    const scale = Math.min(1, presetConfig.maxWidth / Math.max(1, loaded.width));
    const outW = Math.max(64, Math.round(loaded.width * scale));
    const outH = Math.max(64, Math.round(loaded.height * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d')!;
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(loaded.source, 0, 0, outW, outH);

    const useWebp = (options.preferWebp ?? true) && supportsWebpEncoding();
    // Preserve transparency for PNG logos/nadir if original is PNG and WebP isn't available
    const outMime = useWebp
      ? 'image/webp'
      : sourceBlob.type === 'image/png'
        ? 'image/png'
        : 'image/jpeg';

    const compressed = await canvasToBlob(outCanvas, outMime, presetConfig.quality);

    // Only replace original if we actually resized or saved space
    const shouldUseCompressed = scale < 1 || compressed.size < originalSize * 0.96;
    const finalBlob = shouldUseCompressed ? compressed : sourceBlob;
    const finalW = shouldUseCompressed ? outW : loaded.width;
    const finalH = shouldUseCompressed ? outH : loaded.height;
    const savedPercent =
      originalSize > 0
        ? Math.max(0, Math.round(((originalSize - finalBlob.size) / originalSize) * 100))
        : 0;

    return {
      blob: finalBlob,
      thumbBlob,
      width: finalW,
      height: finalH,
      originalSize,
      optimizedSize: finalBlob.size,
      mimeType: finalBlob.type || outMime,
      savedPercent,
    };
  } finally {
    loaded.cleanup();
  }
}

export function replaceFileExtension(filename: string, mimeType: string): string {
  const ext =
    mimeType === 'image/webp'
      ? 'webp'
      : mimeType === 'image/png'
        ? 'png'
        : mimeType === 'image/jpeg'
          ? 'jpg'
          : '';
  if (!ext) return filename;
  if (/\.[^/.]+$/.test(filename)) {
    return filename.replace(/\.[^/.]+$/, `.${ext}`);
  }
  return `${filename}.${ext}`;
}
