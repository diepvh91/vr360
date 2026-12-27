import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  Download,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  Sliders,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatFileSize } from '../../db/indexedDb';
import { triggerFileDownload } from '../../utils/exportUtils';
import {
  buildEquirectangularPanorama,
  DEFAULT_STITCH_OPTIONS,
  type PanoramaStitchOptions,
  type PolarFillMode,
} from '../../utils/panoramaStitcher';
import { PanoramaCanvas360 } from '../viewer/PanoramaCanvas360';

interface SourcePhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  width?: number;
  height?: number;
}

interface PanoramaBuilderModalProps {
  open: boolean;
  defaultSceneNumber: number;
  nadirUrl?: string | null;
  nadirScale?: number;
  onClose: () => void;
  onCreateSceneFromBlob: (sceneTitle: string, blob: Blob, filename: string) => Promise<void>;
}

export const PanoramaBuilderModal: React.FC<PanoramaBuilderModalProps> = ({
  open,
  defaultSceneNumber,
  nadirUrl = null,
  nadirScale = 0.24,
  onClose,
  onCreateSceneFromBlob,
}) => {
  const [sceneTitle, setSceneTitle] = useState(`Phòng 360° ghép mới #${defaultSceneNumber}`);
  const [photos, setPhotos] = useState<SourcePhotoItem[]>([]);
  const [options, setOptions] = useState<PanoramaStitchOptions>({ ...DEFAULT_STITCH_OPTIONS });
  const [previewMode, setPreviewMode] = useState<'flat' | 'sphere'>('flat');

  const [stitching, setStitching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    blob: Blob;
    url: string;
    width: number;
    height: number;
    detectedOverlaps: number[];
    version: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resultUrlRef = useRef<string | null>(null);

  // Sync default title when opened
  useEffect(() => {
    if (open) {
      setSceneTitle(`Phòng 360° ghép #${defaultSceneNumber}`);
      setError(null);
    }
  }, [open, defaultSceneNumber]);

  // Cleanup all object URLs on unmount
  useEffect(() => {
    return () => {
      photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  // Automatically re-build preview whenever photos or stitch options change (debounced)
  useEffect(() => {
    if (!open) return;
    if (photos.length === 0) {
      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = null;
      }
      setResult(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setStitching(true);
      setError(null);
      try {
        // Use fast 2048x1024 for live interactive preview, full selected resolution when saving/downloading
        const previewWidth: 2048 | 4096 | 6144 =
          options.outputWidth === 2048 ? 2048 : 2048;
        const built = await buildEquirectangularPanorama(
          photos.map((p) => p.file),
          { ...options, outputWidth: previewWidth, quality: 0.86 },
        );
        if (cancelled) return;

        const nextUrl = URL.createObjectURL(built.blob);
        if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = nextUrl;

        setResult({
          blob: built.blob,
          url: nextUrl,
          width: options.outputWidth,
          height: options.outputWidth / 2,
          detectedOverlaps: built.detectedOverlaps,
          version: Date.now(),
        });
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Không thể ghép bộ ảnh 2D sang 360°.',
          );
        }
      } finally {
        if (!cancelled) setStitching(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, photos, options]);

  if (!open) return null;

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const validFiles = Array.from(fileList)
      .filter((f) => f.type.startsWith('image/'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    if (validFiles.length === 0) {
      setError('Vui lòng chọn các tệp hình ảnh 2D hợp lệ (JPG, PNG, WEBP).');
      return;
    }

    const newItems: SourcePhotoItem[] = validFiles.map((file, idx) => ({
      id: `src_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));

    setPhotos((prev) => [...prev, ...newItems]);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleMovePhoto = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleClearAll = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPhotos([]);
    setResult(null);
  };

  const buildFinalHighRes = async (): Promise<Blob> => {
    const built = await buildEquirectangularPanorama(
      photos.map((p) => p.file),
      { ...options, quality: 0.92 },
    );
    return built.blob;
  };

  const handleDownloadJpg = async () => {
    if (photos.length === 0) return;
    setSaving(true);
    try {
      const highResBlob = await buildFinalHighRes();
      const safeName =
        sceneTitle
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9\u00C0-\u1EF9]+/gi, '-')
          .replace(/^-|-$/g, '') || 'panorama-360';
      triggerFileDownload(
        highResBlob,
        `${safeName}-${options.outputWidth}x${options.outputWidth / 2}.jpg`,
      );
    } catch {
      setError('Không thể xuất ảnh 360° độ phân giải cao.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateScene = async () => {
    if (photos.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const highResBlob = await buildFinalHighRes();
      const title = sceneTitle.trim() || `Phòng 360° ghép #${defaultSceneNumber}`;
      const filename = `pano-ghep-${options.outputWidth}x${options.outputWidth / 2}-${Date.now()}.jpg`;
      await onCreateSceneFromBlob(title, highResBlob, filename);
      handleClearAll();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Có lỗi khi tạo phòng mới từ ảnh ghép 360°.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[92vh] rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Ghép nhiều ảnh 2D thành ảnh 360° chuẩn tỷ lệ 2:1 (Equirectangular)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tải lên chuỗi ảnh chụp xoay vòng 2D từ trái sang phải — hệ thống tự căn chỉnh độ chồng mép, cân bằng sáng và mở rộng cực trên/dưới đúng chuẩn 2:1.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Side: Source 2D Photos + Live Preview (8 cols) */}
          <div className="lg:col-span-8 space-y-5">
            {/* 1. Source Photos Strip */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-800">
                    1. Ảnh nguồn 2D theo thứ tự từ trái sang phải ({photos.length} ảnh)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Khuyến nghị chụp xoay 360° liên tiếp có phần giao nhau khoảng 15%–25% giữa các ảnh.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {photos.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 px-2.5 py-1.5 text-xs font-medium text-slate-600"
                    >
                      Xóa tất cả
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Chọn nhiều ảnh 2D</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    className="hidden"
                    onChange={(e) => handleAddFiles(e.target.files)}
                  />
                </div>
              </div>

              {photos.length === 0 ? (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleAddFiles(e.dataTransfer.files);
                  }}
                  className="cursor-pointer rounded-xl border-2 border-dashed border-slate-300 hover:border-[#6C5CE7] bg-white py-9 px-6 text-center transition-colors"
                >
                  <Layers className="w-9 h-9 text-[#6C5CE7]/70 mx-auto" />
                  <p className="mt-2.5 text-sm font-semibold text-slate-800">
                    Kéo thả hoặc nhấn để chọn nhiều ảnh 2D (JPG / PNG)
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Hỗ trợ ghép từ 1 đến 24 ảnh thường chụp bằng điện thoại hoặc máy ảnh thành ảnh toàn cảnh 360° chuẩn 2:1.
                  </p>
                </div>
              ) : (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {photos.map((photo, idx) => (
                    <div
                      key={photo.id}
                      className="w-32 shrink-0 rounded-lg border border-slate-200 bg-white overflow-hidden flex flex-col"
                    >
                      <div className="relative h-20 bg-slate-100">
                        <img
                          src={photo.previewUrl}
                          alt={photo.file.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1 left-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-white tabular-nums">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(photo.id)}
                          className="absolute top-1 right-1 rounded bg-slate-900/80 hover:bg-red-600 p-1 text-white"
                          title="Xóa ảnh này"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="p-1.5 space-y-1">
                        <p className="text-[10px] text-slate-700 truncate" title={photo.file.name}>
                          {photo.file.name}
                        </p>
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMovePhoto(idx, -1)}
                            className="p-0.5 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-25"
                            title="Dịch sang trái"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                            {formatFileSize(photo.file.size)}
                          </span>
                          <button
                            type="button"
                            disabled={idx === photos.length - 1}
                            onClick={() => handleMovePhoto(idx, 1)}
                            className="p-0.5 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-25"
                            title="Dịch sang phải"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Output 2:1 Equirectangular / Live 360° Preview */}
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    2. Kết quả ảnh 360° chuẩn 2:1
                  </span>
                  {result && (
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      {result.width} × {result.height} px (Tỷ lệ 2:1)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('flat')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      previewMode === 'flat'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Ảnh phẳng 2:1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('sphere')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      previewMode === 'sphere'
                        ? 'bg-white text-[#4E3ED4] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Xem thử 360°</span>
                  </button>
                </div>
              </div>

              <div className="relative bg-[#0B1120] aspect-[2/1] w-full flex items-center justify-center overflow-hidden">
                {stitching && (
                  <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60">
                    <div className="inline-flex items-center gap-2 rounded-lg bg-slate-900 border border-white/15 px-4 py-2 text-xs font-semibold text-white shadow-lg">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang phân tích mép ảnh & dựng khung 360° tỷ lệ 2:1...</span>
                    </div>
                  </div>
                )}

                {!result ? (
                  <div className="text-center px-6 text-slate-400">
                    <Compass className="w-9 h-9 mx-auto opacity-50" />
                    <p className="mt-2 text-xs">
                      Kết quả ảnh toàn cảnh 360° (tỷ lệ 2:1) sẽ hiển thị tự động sau khi bạn tải ảnh 2D lên.
                    </p>
                  </div>
                ) : previewMode === 'flat' ? (
                  <img
                    src={result.url}
                    alt="Xem trước ảnh 360° tỷ lệ 2:1"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <PanoramaCanvas360
                    panoramaUrl={result.url}
                    nadirUrl={nadirUrl}
                    nadirScale={nadirScale}
                    initialYaw={0}
                    initialPitch={0}
                    initialHfov={78}
                    autoRotate={false}
                    transitionEffect="fade"
                    sceneKey={`stitch_preview_${result.version}`}
                    hotspots={[]}
                    pois={[]}
                  />
                )}
              </div>

              {result && result.detectedOverlaps.length > 0 && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    {options.autoDetectOverlap
                      ? 'Độ chồng mép tự nhận diện giữa các ảnh:'
                      : 'Độ chồng mép thủ công:'}{' '}
                    <span className="font-mono tabular-nums font-semibold text-slate-800">
                      {result.detectedOverlaps.map((v) => `${v}%`).join(' · ')}
                    </span>
                  </span>
                  <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Đạt chuẩn 2:1 Equirectangular
                  </span>
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-medium text-red-700">
                {error}
              </div>
            )}
          </div>

          {/* Right Side: Stitching Parameters & Output Controls (4 cols) */}
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 space-y-4 h-fit">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <Sliders className="w-4 h-4 text-[#6C5CE7]" />
              <h3 className="text-sm font-bold text-slate-900">Thông số dựng ảnh 360°</h3>
            </div>

            {/* Scene Name */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tên Phòng (Scene) sau khi tạo
              </label>
              <input
                type="text"
                value={sceneTitle}
                onChange={(e) => setSceneTitle(e.target.value)}
                placeholder="Ví dụ: Sảnh chính tầng 1"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
              />
            </div>

            {/* Output 2:1 Resolution */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Độ phân giải đầu ra (Chuẩn 2:1)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([2048, 4096, 6144] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, outputWidth: w }))}
                    className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                      options.outputWidth === w
                        ? 'border-[#6C5CE7] bg-[#F4F2FF] text-[#4E3ED4]'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-xs font-bold font-mono tabular-nums">
                      {w === 2048 ? '2K' : w === 4096 ? '4K' : '6K'}
                    </span>
                    <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                      {w}×{w / 2}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Overlap & Auto-Detect */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <span>Tự động nhận diện độ chồng mép ảnh</span>
                <input
                  type="checkbox"
                  checked={options.autoDetectOverlap}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, autoDetectOverlap: e.target.checked }))
                  }
                  className="accent-[#6C5CE7] w-4 h-4"
                />
              </label>

              {!options.autoDetectOverlap && (
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">Độ chồng mép thủ công</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {options.overlapPercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={options.overlapPercent}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, overlapPercent: Number(e.target.value) }))
                    }
                    className="w-full accent-[#6C5CE7]"
                  />
                </div>
              )}

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">Độ mượt chuyển tiếp mối nối</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {Math.round(options.featherStrength * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={options.featherStrength}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, featherStrength: Number(e.target.value) }))
                  }
                  className="w-full accent-[#6C5CE7]"
                />
              </div>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <span>Cân bằng ánh sáng giữa các ảnh</span>
                <input
                  type="checkbox"
                  checked={options.equalizeExposure}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, equalizeExposure: e.target.checked }))
                  }
                  className="accent-[#6C5CE7] w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <span>Khép vòng liền mạch 360° (ảnh cuối ↔ đầu)</span>
                <input
                  type="checkbox"
                  checked={options.seamlessLoop}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, seamlessLoop: e.target.checked }))
                  }
                  className="accent-[#6C5CE7] w-4 h-4"
                />
              </label>
            </div>

            {/* Zenith / Nadir Polar Handling */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <label className="block text-xs font-semibold text-slate-700">
                Xử lý vùng Trần (+90°) & Đáy (-90°)
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'edge-blur', label: 'Tự nhiên' },
                    { id: 'stretch', label: 'Phủ kín' },
                    { id: 'gradient', label: 'Chuyển màu' },
                  ] as Array<{ id: PolarFillMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setOptions((o) => ({ ...o, polarFillMode: mode.id }))}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                      options.polarFillMode === mode.id
                        ? 'border-[#6C5CE7] bg-[#F4F2FF] text-[#4E3ED4]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {options.polarFillMode !== 'stretch' && (
                <>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">Độ phủ dọc của dải ảnh 2D</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {Math.round(options.verticalCoverage * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.45}
                      max={0.96}
                      step={0.02}
                      value={options.verticalCoverage}
                      onChange={(e) =>
                        setOptions((o) => ({
                          ...o,
                          verticalCoverage: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#6C5CE7]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600">Dịch chuyển đường chân trời</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {options.horizonOffset > 0 ? `+${options.horizonOffset}` : options.horizonOffset}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-20}
                      max={20}
                      step={1}
                      value={options.horizonOffset}
                      onChange={(e) =>
                        setOptions((o) => ({
                          ...o,
                          horizonOffset: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#6C5CE7]"
                    />
                  </div>
                </>
              )}

              {options.polarFillMode === 'gradient' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Màu trần / trời</label>
                    <input
                      type="color"
                      value={options.zenithColor || '#93c5fd'}
                      onChange={(e) =>
                        setOptions((o) => ({ ...o, zenithColor: e.target.value }))
                      }
                      className="w-full h-8 rounded border border-slate-200 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Màu sàn / đáy</label>
                    <input
                      type="color"
                      value={options.nadirColor || '#475569'}
                      onChange={(e) =>
                        setOptions((o) => ({ ...o, nadirColor: e.target.value }))
                      }
                      className="w-full h-8 rounded border border-slate-200 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={photos.length === 0 || saving || stitching}
            onClick={handleDownloadJpg}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-45"
          >
            <Download className="w-4 h-4" />
            <span>Tải ảnh 360° (.JPG) về máy</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={photos.length === 0 || saving || stitching}
              onClick={handleCreateScene}
              className="inline-flex items-center gap-2 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-5 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-45"
            >
              <Check className="w-4 h-4" />
              <span>
                {saving
                  ? 'Đang dựng ảnh 4K & lưu...'
                  : 'Tạo Phòng 360° từ ảnh ghép'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
