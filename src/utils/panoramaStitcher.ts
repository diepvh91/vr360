export type PolarFillMode = 'edge-blur' | 'stretch' | 'gradient';

export interface PanoramaStitchOptions {
  /** Output width in pixels. Height is always outputWidth / 2 (strict 2:1 equirectangular). */
  outputWidth: 2048 | 4096 | 6144;
  /** Auto-detect overlap between consecutive 2D images via edge strip matching. */
  autoDetectOverlap: boolean;
  /** Manual overlap percentage (0..40) used when autoDetectOverlap is false or as fallback. */
  overlapPercent: number;
  /** Feathering strength across overlap seam (0.2..1.0). */
  featherStrength: number;
  /** Vertical coverage of the 2D band inside the 2:1 equirectangular canvas (0.45..1.0). */
  verticalCoverage: number;
  /** Vertical horizon shift in percentage (-20..20). */
  horizonOffset: number;
  /** Smoothly match exposure/brightness across adjacent photos. */
  equalizeExposure: boolean;
  /** Blend last photo into first photo for a seamless 360° loop. */
  seamlessLoop: boolean;
  /** How to fill zenith (top) and nadir (bottom) poles outside the 2D band. */
  polarFillMode: PolarFillMode;
  /** Custom colors used when polarFillMode === 'gradient'. */
  zenithColor?: string;
  nadirColor?: string;
  /** Output JPEG quality (0.75..0.96). */
  quality?: number;
}

export interface PanoramaStitchResult {
  blob: Blob;
  width: number;
  height: number;
  detectedOverlaps: number[];
  sourceCount: number;
}

export const DEFAULT_STITCH_OPTIONS: PanoramaStitchOptions = {
  outputWidth: 4096,
  autoDetectOverlap: true,
  overlapPercent: 16,
  featherStrength: 0.85,
  verticalCoverage: 0.68,
  horizonOffset: 0,
  equalizeExposure: true,
  seamlessLoop: true,
  polarFillMode: 'edge-blur',
  zenithColor: '#93c5fd',
  nadirColor: '#475569',
  quality: 0.9,
};

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể giải mã tệp ảnh 2D.'));
    };
    img.src = url;
  });
}

function renderToCanvas(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  gain = 1,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(targetW));
  c.height = Math.max(1, Math.round(targetH));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (Math.abs(gain - 1) > 0.015) {
    ctx.filter = `brightness(${gain.toFixed(3)})`;
  }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  ctx.filter = 'none';
  return c;
}

interface PairAlignment {
  overlapRatio: number; // fraction of right image width
  dyRatio: number; // vertical shift fraction of band height
  exposureRatio: number; // luminance ratio (leftEdge / rightEdge)
}

/**
 * Fast strip-matching edge alignment between adjacent photos on downscaled canvases.
 */
function detectPairAlignment(
  imgA: HTMLImageElement,
  imgB: HTMLImageElement,
  fallbackOverlapPct: number,
  autoDetect: boolean,
): PairAlignment {
  const probeH = 128;
  const wA = Math.max(32, Math.round(probeH * (imgA.naturalWidth / Math.max(1, imgA.naturalHeight))));
  const wB = Math.max(32, Math.round(probeH * (imgB.naturalWidth / Math.max(1, imgB.naturalHeight))));

  const cA = renderToCanvas(imgA, wA, probeH);
  const cB = renderToCanvas(imgB, wB, probeH);
  const dataA = cA.getContext('2d')!.getImageData(0, 0, wA, probeH).data;
  const dataB = cB.getContext('2d')!.getImageData(0, 0, wB, probeH).data;

  const lumaAt = (data: Uint8ClampedArray, w: number, x: number, y: number) => {
    const idx = (y * w + x) * 4;
    return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  };

  let bestOverlap = Math.max(0.02, Math.min(0.4, fallbackOverlapPct / 100));
  let bestDy = 0;

  if (autoDetect) {
    const minW = Math.min(wA, wB);
    const minOv = Math.max(6, Math.round(minW * 0.05));
    const maxOv = Math.max(minOv + 2, Math.round(minW * 0.36));
    const stepOv = Math.max(2, Math.round((maxOv - minOv) / 14));
    const maxShiftY = Math.round(probeH * 0.05);

    let bestScore = Infinity;

    for (let ov = minOv; ov <= maxOv; ov += stepOv) {
      for (let dy = -maxShiftY; dy <= maxShiftY; dy += 2) {
        let diffSum = 0;
        let samples = 0;
        const yStart = Math.max(6, 6 - dy);
        const yEnd = Math.min(probeH - 6, probeH - 6 - dy);

        for (let y = yStart; y < yEnd; y += 3) {
          for (let x = 0; x < ov; x += 3) {
            const xA = wA - ov + x;
            const xB = x;
            const lA = lumaAt(dataA, wA, xA, y);
            const lB = lumaAt(dataB, wB, xB, y + dy);
            diffSum += Math.abs(lA - lB);
            samples += 1;
          }
        }

        if (samples > 0) {
          // Slight regularization toward moderate overlap so flat sky doesn't pick extreme overlap
          const meanDiff = diffSum / samples + Math.abs(ov / minW - 0.16) * 4.5;
          if (meanDiff < bestScore) {
            bestScore = meanDiff;
            bestOverlap = ov / wB;
            bestDy = dy / probeH;
          }
        }
      }
    }
  }

  // Estimate luminance ratio across the chosen overlap strip for smooth exposure balance
  const stripW = Math.max(4, Math.min(wA, wB, Math.round(wB * Math.max(0.06, bestOverlap))));
  let sumA = 0;
  let sumB = 0;
  let count = 0;
  for (let y = 8; y < probeH - 8; y += 2) {
    for (let x = 0; x < stripW; x += 2) {
      sumA += lumaAt(dataA, wA, wA - stripW + x, y);
      sumB += lumaAt(dataB, wB, x, y);
      count += 1;
    }
  }
  const meanA = count > 0 ? sumA / count : 128;
  const meanB = count > 0 ? sumB / count : 128;
  const exposureRatio = meanB > 8 ? Math.max(0.84, Math.min(1.18, meanA / meanB)) : 1;

  return {
    overlapRatio: Math.max(0, Math.min(0.42, bestOverlap)),
    dyRatio: Math.max(-0.05, Math.min(0.05, bestDy)),
    exposureRatio,
  };
}

function sampleRowAverageColor(
  ctx: CanvasRenderingContext2D,
  width: number,
  y: number,
  sampleHeight: number,
): [number, number, number] {
  const safeY = Math.max(0, Math.min(ctx.canvas.height - 1, Math.round(y)));
  const safeH = Math.max(1, Math.min(ctx.canvas.height - safeY, Math.round(sampleHeight)));
  const data = ctx.getImageData(0, safeY, width, safeH).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  const step = Math.max(1, Math.floor(width / 128));
  for (let row = 0; row < safeH; row += 1) {
    for (let x = 0; x < width; x += step) {
      const idx = (row * width + x) * 4;
      r += data[idx];
      g += data[idx + 1];
      b += data[idx + 2];
      count += 1;
    }
  }
  if (count === 0) return [30, 41, 59];
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

/**
 * Composites a horizontal strip of images with smooth cosine-eased alpha feathering
 * across overlap seams and optional 360° wrap-around seam blending.
 */
function stitchHorizontalStrip(
  images: HTMLImageElement[],
  targetBandHeight: number,
  options: PanoramaStitchOptions,
): { stripCanvas: HTMLCanvasElement; detectedOverlaps: number[] } {
  const n = images.length;
  const detectedOverlaps: number[] = [];

  if (n === 1) {
    const img = images[0];
    const naturalAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
    const w = Math.max(256, Math.round(targetBandHeight * naturalAspect));
    const single = renderToCanvas(img, w, targetBandHeight);

    // Optional subtle 360 wrap seam blend on single wide image
    if (options.seamlessLoop && w > 120) {
      const blendW = Math.min(Math.round(w * 0.08), 160);
      const out = document.createElement('canvas');
      out.width = w - blendW;
      out.height = targetBandHeight;
      const ctx = out.getContext('2d')!;
      ctx.drawImage(single, 0, 0, out.width, targetBandHeight, 0, 0, out.width, targetBandHeight);

      // Blend right tail onto left edge with cosine feather
      const tail = document.createElement('canvas');
      tail.width = blendW;
      tail.height = targetBandHeight;
      const tctx = tail.getContext('2d')!;
      tctx.drawImage(single, out.width, 0, blendW, targetBandHeight, 0, 0, blendW, targetBandHeight);
      const imgData = tctx.getImageData(0, 0, blendW, targetBandHeight);
      const d = imgData.data;
      for (let x = 0; x < blendW; x += 1) {
        const t = x / Math.max(1, blendW - 1);
        const alpha = Math.round((0.5 * (1 + Math.cos(Math.PI * t))) * 255);
        for (let y = 0; y < targetBandHeight; y += 1) {
          d[(y * blendW + x) * 4 + 3] = alpha;
        }
      }
      tctx.putImageData(imgData, 0, 0);
      ctx.drawImage(tail, 0, 0);
      return { stripCanvas: out, detectedOverlaps: [Math.round((blendW / w) * 100)] };
    }

    return { stripCanvas: single, detectedOverlaps: [] };
  }

  // Compute pairwise alignments & cumulative exposure gains
  const alignments: PairAlignment[] = [];
  const gains: number[] = [1];

  for (let i = 0; i < n - 1; i += 1) {
    const pair = detectPairAlignment(
      images[i],
      images[i + 1],
      options.overlapPercent,
      options.autoDetectOverlap,
    );
    alignments.push(pair);
    detectedOverlaps.push(Math.round(pair.overlapRatio * 100));

    if (options.equalizeExposure) {
      // Gently dampen cumulative drift so images don't blow out across long sequences
      const nextGain = Math.max(0.8, Math.min(1.25, gains[i] * (0.5 + 0.5 * pair.exposureRatio)));
      gains.push(nextGain);
    } else {
      gains.push(1);
    }
  }

  // Normalize average gain back to 1.0
  const avgGain = gains.reduce((a, b) => a + b, 0) / gains.length;
  const normalizedGains = gains.map((g) => g / avgGain);

  // Prepare scaled canvases and X positions
  const widths = images.map((img) =>
    Math.max(128, Math.round(targetBandHeight * (img.naturalWidth / Math.max(1, img.naturalHeight)))),
  );

  const positionsX: number[] = [0];
  const positionsY: number[] = [0];
  let cumDy = 0;

  for (let i = 1; i < n; i += 1) {
    const align = alignments[i - 1];
    const overlapPx = Math.round(widths[i] * align.overlapRatio);
    positionsX.push(positionsX[i - 1] + widths[i - 1] - overlapPx);
    cumDy = Math.max(
      -targetBandHeight * 0.06,
      Math.min(targetBandHeight * 0.06, cumDy - align.dyRatio * targetBandHeight),
    );
    positionsY.push(Math.round(cumDy));
  }

  const rawTotalWidth = positionsX[n - 1] + widths[n - 1];
  const wrapOverlapPx = options.seamlessLoop
    ? Math.min(
        Math.round(Math.min(widths[0], widths[n - 1]) * Math.max(0.06, options.overlapPercent / 100)),
        Math.round(rawTotalWidth * 0.15),
      )
    : 0;

  const finalStripW = Math.max(256, rawTotalWidth - wrapOverlapPx);
  const stripCanvas = document.createElement('canvas');
  stripCanvas.width = finalStripW;
  stripCanvas.height = targetBandHeight;
  const ctx = stripCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Draw first image cleanly
  const firstCanvas = renderToCanvas(images[0], widths[0], targetBandHeight, normalizedGains[0]);
  ctx.drawImage(firstCanvas, 0, positionsY[0]);

  // Draw subsequent images with smooth feathered left overlap
  for (let i = 1; i < n; i += 1) {
    const imgCanvas = renderToCanvas(images[i], widths[i], targetBandHeight, normalizedGains[i]);
    const prevRight = positionsX[i - 1] + widths[i - 1];
    const currLeft = positionsX[i];
    const overlapPx = Math.max(0, prevRight - currLeft);
    const featherPx = Math.max(
      4,
      Math.min(overlapPx, Math.round(overlapPx * Math.max(0.2, options.featherStrength))),
    );

    if (featherPx > 1) {
      // Apply smooth horizontal cosine alpha ramp on the leading overlap edge of imgCanvas
      const icCtx = imgCanvas.getContext('2d', { willReadFrequently: true })!;
      const edgeData = icCtx.getImageData(0, 0, featherPx, targetBandHeight);
      const d = edgeData.data;
      for (let x = 0; x < featherPx; x += 1) {
        const t = x / Math.max(1, featherPx - 1);
        const alpha = Math.round((0.5 * (1 - Math.cos(Math.PI * t))) * 255);
        for (let y = 0; y < targetBandHeight; y += 1) {
          d[(y * featherPx + x) * 4 + 3] = alpha;
        }
      }
      icCtx.putImageData(edgeData, 0, 0);
    }

    ctx.drawImage(imgCanvas, currLeft, positionsY[i]);

    // If this is the last image and seamlessLoop is enabled, wrap its trailing tail onto x = 0
    if (i === n - 1 && wrapOverlapPx > 4) {
      const tailStartInImg = finalStripW - currLeft;
      if (tailStartInImg >= 0 && tailStartInImg < widths[i]) {
        const tailW = Math.min(wrapOverlapPx, widths[i] - tailStartInImg);
        if (tailW > 2) {
          const tailCanvas = document.createElement('canvas');
          tailCanvas.width = tailW;
          tailCanvas.height = targetBandHeight;
          const tctx = tailCanvas.getContext('2d', { willReadFrequently: true })!;
          tctx.drawImage(
            imgCanvas,
            tailStartInImg,
            0,
            tailW,
            targetBandHeight,
            0,
            0,
            tailW,
            targetBandHeight,
          );

          const td = tctx.getImageData(0, 0, tailW, targetBandHeight);
          const arr = td.data;
          for (let x = 0; x < tailW; x += 1) {
            const t = x / Math.max(1, tailW - 1);
            const alpha = Math.round((0.5 * (1 + Math.cos(Math.PI * t))) * 255);
            for (let y = 0; y < targetBandHeight; y += 1) {
              arr[(y * tailW + x) * 4 + 3] = alpha;
            }
          }
          tctx.putImageData(td, 0, 0);
          ctx.drawImage(tailCanvas, 0, positionsY[i]);
        }
      }
    }
  }

  return { stripCanvas, detectedOverlaps };
}

/**
 * Builds a strict 2:1 Equirectangular 360° panorama Blob from 1 or more 2D photos.
 */
export async function buildEquirectangularPanorama(
  files: Blob[],
  options: PanoramaStitchOptions = DEFAULT_STITCH_OPTIONS,
): Promise<PanoramaStitchResult> {
  if (files.length === 0) {
    throw new Error('Vui lòng tải lên ít nhất 1 bức ảnh 2D.');
  }

  const images = await Promise.all(files.map(loadImageFromBlob));
  const outW = options.outputWidth;
  const outH = Math.round(outW / 2); // Strict 2:1 equirectangular ratio

  const coverage =
    options.polarFillMode === 'stretch'
      ? 1
      : Math.max(0.4, Math.min(1, options.verticalCoverage));
  const bandH = Math.max(128, Math.round(outH * coverage));
  const offsetPx = Math.round((options.horizonOffset / 100) * outH);
  const bandTop = Math.max(0, Math.min(outH - bandH, Math.round((outH - bandH) / 2) + offsetPx));
  const bandBottom = bandTop + bandH;

  // 1. Stitch 2D photos horizontally with overlap detection, exposure match & loop blend
  const { stripCanvas, detectedOverlaps } = stitchHorizontalStrip(images, bandH, options);

  // 2. Resample stitched strip cleanly onto outW × bandH
  const bandCanvas = document.createElement('canvas');
  bandCanvas.width = outW;
  bandCanvas.height = bandH;
  const bandCtx = bandCanvas.getContext('2d', { willReadFrequently: true })!;
  bandCtx.imageSmoothingEnabled = true;
  bandCtx.imageSmoothingQuality = 'high';
  bandCtx.drawImage(stripCanvas, 0, 0, stripCanvas.width, stripCanvas.height, 0, 0, outW, bandH);

  // 3. Compose final 2:1 Equirectangular Canvas
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = outW;
  finalCanvas.height = outH;
  const ctx = finalCanvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const topAvg = sampleRowAverageColor(bandCtx, outW, 0, Math.min(14, bandH));
  const bottomAvg = sampleRowAverageColor(
    bandCtx,
    outW,
    Math.max(0, bandH - 14),
    Math.min(14, bandH),
  );

  // Fill Zenith (top) & Nadir (bottom) regions
  if (bandTop > 0) {
    if (options.polarFillMode === 'edge-blur') {
      // Stretch top edge strip with progressive blur into natural zenith color
      ctx.save();
      ctx.filter = `blur(${Math.max(14, Math.round(outW * 0.008))}px)`;
      ctx.drawImage(
        bandCanvas,
        0,
        0,
        outW,
        Math.max(12, Math.round(bandH * 0.08)),
        -40,
        -20,
        outW + 80,
        bandTop + 40,
      );
      ctx.restore();

      const zenithGrad = ctx.createLinearGradient(0, 0, 0, bandTop + 24);
      zenithGrad.addColorStop(0, `rgba(${topAvg[0]},${topAvg[1]},${topAvg[2]},0.95)`);
      zenithGrad.addColorStop(0.55, `rgba(${topAvg[0]},${topAvg[1]},${topAvg[2]},0.45)`);
      zenithGrad.addColorStop(1, `rgba(${topAvg[0]},${topAvg[1]},${topAvg[2]},0)`);
      ctx.fillStyle = zenithGrad;
      ctx.fillRect(0, 0, outW, bandTop + 24);
    } else if (options.polarFillMode === 'gradient') {
      const zColor = options.zenithColor || `rgb(${topAvg[0]},${topAvg[1]},${topAvg[2]})`;
      const g = ctx.createLinearGradient(0, 0, 0, bandTop + 20);
      g.addColorStop(0, zColor);
      g.addColorStop(1, `rgb(${topAvg[0]},${topAvg[1]},${topAvg[2]})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, outW, bandTop + 20);
    }
  }

  const bottomGap = outH - bandBottom;
  if (bottomGap > 0) {
    if (options.polarFillMode === 'edge-blur') {
      const sampleH = Math.max(12, Math.round(bandH * 0.08));
      ctx.save();
      ctx.filter = `blur(${Math.max(14, Math.round(outW * 0.008))}px)`;
      ctx.drawImage(
        bandCanvas,
        0,
        bandH - sampleH,
        outW,
        sampleH,
        -40,
        bandBottom - 20,
        outW + 80,
        bottomGap + 40,
      );
      ctx.restore();

      const nadirGrad = ctx.createLinearGradient(0, bandBottom - 24, 0, outH);
      nadirGrad.addColorStop(0, `rgba(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]},0)`);
      nadirGrad.addColorStop(0.45, `rgba(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]},0.5)`);
      nadirGrad.addColorStop(1, `rgba(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]},0.96)`);
      ctx.fillStyle = nadirGrad;
      ctx.fillRect(0, bandBottom - 24, outW, bottomGap + 24);
    } else if (options.polarFillMode === 'gradient') {
      const nColor = options.nadirColor || `rgb(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]})`;
      const g = ctx.createLinearGradient(0, bandBottom - 20, 0, outH);
      g.addColorStop(0, `rgb(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]})`);
      g.addColorStop(1, nColor);
      ctx.fillStyle = g;
      ctx.fillRect(0, bandBottom - 20, outW, bottomGap + 20);
    }
  }

  // Draw the sharp stitched 2D panorama band
  ctx.drawImage(bandCanvas, 0, bandTop);

  // Softly feather the top & bottom borders of the band into polar fills when not full stretch
  if (options.polarFillMode !== 'stretch') {
    const edgeFeather = Math.min(44, Math.round(bandH * 0.08));
    if (bandTop > 0 && edgeFeather > 4) {
      const topBlend = ctx.createLinearGradient(0, bandTop - 2, 0, bandTop + edgeFeather);
      topBlend.addColorStop(0, `rgba(${topAvg[0]},${topAvg[1]},${topAvg[2]},0.75)`);
      topBlend.addColorStop(1, `rgba(${topAvg[0]},${topAvg[1]},${topAvg[2]},0)`);
      ctx.fillStyle = topBlend;
      ctx.fillRect(0, bandTop - 2, outW, edgeFeather + 2);
    }
    if (bottomGap > 0 && edgeFeather > 4) {
      const botBlend = ctx.createLinearGradient(
        0,
        bandBottom - edgeFeather,
        0,
        bandBottom + 2,
      );
      botBlend.addColorStop(0, `rgba(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]},0)`);
      botBlend.addColorStop(1, `rgba(${bottomAvg[0]},${bottomAvg[1]},${bottomAvg[2]},0.75)`);
      ctx.fillStyle = botBlend;
      ctx.fillRect(0, bandBottom - edgeFeather, outW, edgeFeather + 2);
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Không thể xuất ảnh 360° chuẩn 2:1.'))),
      'image/jpeg',
      options.quality ?? 0.9,
    );
  });

  return {
    blob,
    width: outW,
    height: outH,
    detectedOverlaps,
    sourceCount: images.length,
  };
}
