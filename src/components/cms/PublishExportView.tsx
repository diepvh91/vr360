import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FolderArchive,
  Globe,
  Link2,
  Package,
  QrCode,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { slugifyVietnamese } from '../../db/indexedDb';
import type { TourProject } from '../../types/vr';
import {
  exportTourToJson,
  exportTourToStandaloneHtml,
  exportTourToZipPackage,
  importTourFromJsonFile,
  triggerFileDownload,
} from '../../utils/exportUtils';

type LinkFormatMode = 'query' | 'hash';

interface PublishExportViewProps {
  tour: TourProject;
  existingSlugs?: string[];
  onPreviewTour: () => void;
  onUpdateTour?: (updated: TourProject, toastMessage?: string) => Promise<void>;
  onImportedTour: (tour: TourProject) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const QR_COLOR_PRESETS = [
  { label: 'Chàm đậm', value: '#1E1B4B' },
  { label: 'Tím thương hiệu', value: '#4E3ED4' },
  { label: 'Đen tối giản', value: '#0F172A' },
];

function generateShortCode(length = 6): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

function validateHttpUrl(raw: string): { valid: boolean; normalized: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, normalized: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, normalized: '' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, normalized: '' };
  }
}

export const PublishExportView: React.FC<PublishExportViewProps> = ({
  tour,
  existingSlugs = [],
  onPreviewTour,
  onUpdateTour,
  onImportedTour,
  onNotify,
}) => {
  const [iframeWidth, setIframeWidth] = useState('100%');
  const [iframeHeight, setIframeHeight] = useState('600px');
  const [copiedKey, setCopiedKey] = useState<'link' | 'iframe' | null>(null);
  const [busyAction, setBusyAction] = useState<'zip' | 'json' | 'html' | 'import' | 'slug' | null>(
    null,
  );
  const [zipProgress, setZipProgress] = useState<{ percent: number; label: string } | null>(null);

  // Standalone short link & QR state
  const [slugDraft, setSlugDraft] = useState<string>(tour.slug || slugifyVietnamese(tour.title));
  const [linkMode, setLinkMode] = useState<LinkFormatMode>('query');
  const [customBaseUrl, setCustomBaseUrl] = useState<string>('');
  const [appendSlugOnCustom, setAppendSlugOnCustom] = useState<boolean>(false);
  const [qrColor, setQrColor] = useState<string>(QR_COLOR_PRESETS[0].value);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrSvg, setQrSvg] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Sync slug input whenever active tour changes
  useEffect(() => {
    setSlugDraft(tour.slug || slugifyVietnamese(tour.title) || tour.id);
  }, [tour.id, tour.slug, tour.title]);

  const sanitizedDraftSlug = useMemo(() => slugifyVietnamese(slugDraft), [slugDraft]);
  const savedSlug = useMemo(
    () => (tour.slug && tour.slug.trim() ? slugifyVietnamese(tour.slug) : tour.id),
    [tour.slug, tour.id],
  );
  const effectiveSlug = sanitizedDraftSlug || savedSlug || tour.id;
  const isSlugDirty = Boolean(sanitizedDraftSlug) && sanitizedDraftSlug !== savedSlug;
  const isSlugDuplicate =
    Boolean(sanitizedDraftSlug) && existingSlugs.includes(sanitizedDraftSlug.toLowerCase());

  const currentOriginBase =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://vr360-studio.app/';

  const customUrlValidation = useMemo(() => validateHttpUrl(customBaseUrl), [customBaseUrl]);
  const isUsingCustomUrl = customBaseUrl.trim().length > 0;
  const isCustomHtmlFile = /\.html?(\?|#|$)/i.test(customUrlValidation.normalized);

  const directUrl = useMemo(() => {
    const encodedSlug = encodeURIComponent(effectiveSlug);
    if (isUsingCustomUrl) {
      if (!customUrlValidation.valid || !customUrlValidation.normalized) return '';
      const base = customUrlValidation.normalized;
      if (!appendSlugOnCustom || isCustomHtmlFile) {
        return base;
      }
      const cleanBase = base.split('#')[0];
      if (linkMode === 'hash') {
        return `${cleanBase.replace(/\/$/, '')}/#/${encodedSlug}`;
      }
      const separator = cleanBase.includes('?') ? '&' : '?';
      return `${cleanBase}${separator}xem=${encodedSlug}`;
    }

    const baseNoHash = currentOriginBase.split('#')[0].split('?')[0];
    if (linkMode === 'hash') {
      return `${baseNoHash}#/${encodedSlug}`;
    }
    return `${baseNoHash}?xem=${encodedSlug}`;
  }, [
    effectiveSlug,
    isUsingCustomUrl,
    customUrlValidation,
    appendSlugOnCustom,
    isCustomHtmlFile,
    linkMode,
    currentOriginBase,
  ]);

  // Generate QR code offline whenever directUrl or color changes
  useEffect(() => {
    let active = true;
    if (!directUrl) {
      setQrDataUrl('');
      setQrSvg('');
      setQrError(null);
      return;
    }

    Promise.all([
      QRCode.toDataURL(directUrl, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: qrColor, light: '#FFFFFF' },
      }),
      QRCode.toString(directUrl, {
        type: 'svg',
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: qrColor, light: '#FFFFFF' },
      }),
    ])
      .then(([dataUrl, svgStr]) => {
        if (!active) return;
        setQrDataUrl(dataUrl);
        setQrSvg(svgStr);
        setQrError(null);
      })
      .catch(() => {
        if (!active) return;
        setQrDataUrl('');
        setQrSvg('');
        setQrError('Không thể tạo mã QR cho đường dẫn này.');
      });

    return () => {
      active = false;
    };
  }, [directUrl, qrColor]);

  const iframeCode = `<iframe\n  src="${directUrl || currentOriginBase}"\n  title="${tour.title.replace(/"/g, '&quot;')}"\n  width="${iframeWidth}"\n  height="${iframeHeight}"\n  style="border:0;border-radius:12px;"\n  allow="fullscreen; gyroscope; accelerometer; xr-spatial-tracking"\n  allowfullscreen\n></iframe>`;

  const copyText = async (text: string, key: 'link' | 'iframe') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(
        'success',
        key === 'link'
          ? 'Đã sao chép liên kết xem trực tiếp độc lập.'
          : 'Đã sao chép mã nhúng iFrame.',
      );
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify('error', 'Trình duyệt không cho phép sao chép tự động.');
    }
  };

  const handleSaveSlug = async (slugToSave?: string) => {
    if (!onUpdateTour) return;
    const clean = slugifyVietnamese(slugToSave ?? slugDraft);
    if (!clean) {
      onNotify('error', 'Đường dẫn rút gọn không được để trống.');
      return;
    }
    if (existingSlugs.includes(clean.toLowerCase())) {
      onNotify('error', `Đường dẫn "${clean}" đã được dùng bởi một tour khác.`);
      return;
    }
    setBusyAction('slug');
    try {
      const updated: TourProject = {
        ...tour,
        slug: clean,
        updatedAt: new Date().toISOString(),
      };
      setSlugDraft(clean);
      await onUpdateTour(updated, `Đã cập nhật đường dẫn rút gọn thành "${clean}".`);
    } catch {
      onNotify('error', 'Không thể lưu đường dẫn rút gọn mới.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateShortSlug = async () => {
    let candidate = generateShortCode(6);
    for (let i = 0; i < 6 && existingSlugs.includes(candidate); i += 1) {
      candidate = generateShortCode(6);
    }
    setSlugDraft(candidate);
    if (onUpdateTour) {
      await handleSaveSlug(candidate);
    }
  };

  const handleSlugFromTitle = () => {
    const derived = slugifyVietnamese(tour.title) || tour.id;
    setSlugDraft(derived);
  };

  const handleDownloadQrPng = async () => {
    if (!directUrl) return;
    try {
      const hiResDataUrl = await QRCode.toDataURL(directUrl, {
        width: 1024,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: qrColor, light: '#FFFFFF' },
      });
      const res = await fetch(hiResDataUrl);
      const blob = await res.blob();
      triggerFileDownload(blob, `qr-${effectiveSlug}.png`);
      onNotify('success', `Đã tải mã QR độ nét cao (qr-${effectiveSlug}.png).`);
    } catch {
      onNotify('error', 'Không thể xuất tệp PNG cho mã QR.');
    }
  };

  const handleDownloadQrSvg = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    triggerFileDownload(blob, `qr-${effectiveSlug}.svg`);
    onNotify('success', `Đã tải mã QR vector (qr-${effectiveSlug}.svg).`);
  };

  const handleExportJson = async () => {
    setBusyAction('json');
    try {
      await exportTourToJson(tour);
      onNotify('success', 'Đã xuất tệp sao lưu dự án (.JSON) thành công.');
    } catch {
      onNotify('error', 'Không thể xuất dữ liệu JSON. Vui lòng thử lại.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportJson = async (file: File | undefined) => {
    if (!file) return;
    setBusyAction('import');
    try {
      const imported = await importTourFromJsonFile(file);
      await onImportedTour(imported);
      onNotify('success', `Đã nhập thành công dự án "${imported.title}".`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Lỗi khi đọc tệp JSON sao lưu.',
      );
    } finally {
      setBusyAction(null);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const handleExportZip = async () => {
    setBusyAction('zip');
    setZipProgress({ percent: 5, label: 'Đang chuẩn bị tài nguyên...' });
    try {
      await exportTourToZipPackage(tour, (percent, label) => {
        setZipProgress({ percent, label });
      });
      onNotify(
        'success',
        'Đã xuất gói Web tối ưu (.ZIP) với thư mục assets/ tách rời thành công.',
      );
    } catch {
      onNotify('error', 'Không thể đóng gói tệp Web (.ZIP). Vui lòng thử lại.');
    } finally {
      setBusyAction(null);
      window.setTimeout(() => setZipProgress(null), 900);
    }
  };

  const handleExportHtml = async () => {
    setBusyAction('html');
    try {
      await exportTourToStandaloneHtml(tour);
      onNotify('success', 'Đã đóng gói và tải xuống tệp Web đơn (.HTML).');
    } catch {
      onNotify('error', 'Không thể đóng gói tệp HTML độc lập.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Standalone Web Package (.ZIP + .HTML) & JSON Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Standalone Web Packager */}
        <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5 text-[#6C5CE7]">
              <Package className="w-5 h-5" />
              <span className="text-xs font-bold">Xuất bản Web Độc lập</span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">
              Đóng gói Tour 360° sẵn sàng triển khai Web (.ZIP / .HTML)
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Cả hai định dạng đều dùng nhân <strong>WebGL thuần (~4 KB), chạy 100% Offline không cần Internet hay thư viện ngoài</strong>.{' '}
              <strong>Gói Web (.ZIP — Khuyên dùng cho dự án nhiều phòng):</strong> Tách riêng thư mục ảnh{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">assets/</code> và ảnh thu nhỏ{' '}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">assets/thumbs/</code>, tích hợp nạp ảnh 2 lớp (Progressive), bộ nhớ đệm GPU (LRU) &amp; tải trước phòng liền kề cho GitHub Pages, Vercel, Netlify. Hoặc dùng <strong>Tệp đơn (.HTML)</strong> khi muốn nhấp đúp mở ngay offline mà không cần máy chủ.
            </p>

            <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs">
              <div>
                <span className="text-slate-500 block">Dự án đang xuất</span>
                <span className="font-semibold text-slate-900 truncate block mt-0.5">
                  {tour.title}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Số phòng 360°</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums block mt-0.5">
                  {tour.scenes.length} phòng
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Điểm tương tác</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums block mt-0.5">
                  {tour.scenes.reduce((a, s) => a + s.hotspots.length + s.pois.length, 0)} điểm
                </span>
              </div>
            </div>

            {zipProgress && (
              <div className="mt-4 rounded-lg bg-[#F4F2FF] border border-[#6C5CE7]/25 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-[#4E3ED4]">
                  <span className="truncate pr-2">{zipProgress.label}</span>
                  <span className="font-mono tabular-nums">{zipProgress.percent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white overflow-hidden">
                  <div
                    className="h-full bg-[#6C5CE7] transition-all duration-200"
                    style={{ width: `${zipProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null || tour.scenes.length === 0}
              onClick={handleExportZip}
              className="inline-flex items-center gap-2 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              <FolderArchive className="w-4 h-4" />
              <span>
                {busyAction === 'zip'
                  ? 'Đang đóng gói .ZIP...'
                  : 'Xuất gói Web tối ưu (.ZIP)'}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null || tour.scenes.length === 0}
              onClick={handleExportHtml}
              className="inline-flex items-center gap-2 rounded-lg border border-[#6C5CE7]/35 bg-[#F4F2FF] hover:bg-[#EAE6FF] px-4 py-2.5 text-sm font-semibold text-[#4E3ED4] transition-colors disabled:opacity-50"
            >
              <Globe className="w-4 h-4" />
              <span>
                {busyAction === 'html'
                  ? 'Đang đóng gói .HTML...'
                  : 'Xuất tệp đơn (.HTML)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onPreviewTour}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 hover:bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700"
            >
              <ExternalLink className="w-4 h-4 text-[#6C5CE7]" />
              <span>Xem thử</span>
            </button>
          </div>
        </div>

        {/* JSON Backup & Restore */}
        <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5 text-slate-700">
              <FileJson className="w-5 h-5 text-[#6C5CE7]" />
              <span className="text-xs font-bold">Sao lưu & Di chuyển dự án</span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">
              Xuất / Nhập dữ liệu sao lưu (.JSON)
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Lưu trữ bản dự phòng đầy đủ cả cấu trúc dự án và dữ liệu ảnh/âm thanh từ IndexedDB sang tệp JSON để khôi phục hoặc chuyển sang máy tính khác bất kỳ lúc nào.
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleExportJson}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#6C5CE7] bg-[#F4F2FF] hover:bg-[#EAE6FF] px-4 py-2.5 text-sm font-semibold text-[#4E3ED4] transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {busyAction === 'json'
                  ? 'Đang đóng gói JSON...'
                  : 'Xuất dữ liệu sao lưu (.JSON)'}
              </span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => importInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>
                {busyAction === 'import'
                  ? 'Đang khôi phục dự án...'
                  : 'Nhập dữ liệu từ tệp (.JSON)'}
              </span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => handleImportJson(e.target.files?.[0])}
            />
          </div>
        </div>
      </div>

      {/* Row 2: Standalone Direct-View Link Exporter + Friendly Slug Shortener + Offline QR Generator */}
      <div className="rounded-xl bg-white border border-slate-200 p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Link Configuration & Shortening */}
          <div className="lg:col-span-8 space-y-5 min-w-0">
            <div>
              <div className="flex items-center gap-2 text-[#6C5CE7]">
                <Link2 className="w-4 h-4" />
                <span className="text-xs font-bold">Chế độ xem độc lập (ẩn trình quản trị CMS)</span>
              </div>
              <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                Xuất link xem trực tiếp độc lập &amp; Mã QR Code
              </h3>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Tạo đường dẫn rút gọn thân thiện mở thẳng vào trình xem 360° toàn màn hình không kèm nút quay lại quản trị, đồng thời tự động sinh mã QR offline sẵn sàng in ấn hoặc chia sẻ nhanh.
              </p>
            </div>

            {/* Step 1: Friendly slug editor & shortener */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="friendly-slug-input"
                  className="text-xs font-semibold text-slate-800"
                >
                  Mã rút gọn thân thiện (Slug)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSlugFromTitle}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4E3ED4] hover:text-[#6C5CE7] transition-colors"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Lấy theo tên tour</span>
                  </button>
                  <span className="text-slate-300" aria-hidden="true">|</span>
                  <button
                    type="button"
                    disabled={busyAction === 'slug'}
                    onClick={handleGenerateShortSlug}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4E3ED4] hover:text-[#6C5CE7] transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Rút gọn ngẫu nhiên (6 ký tự)</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 flex items-center rounded-lg border border-slate-200 bg-slate-50 focus-within:border-[#6C5CE7] focus-within:bg-white overflow-hidden">
                  <span className="px-3 py-2 text-xs font-mono text-slate-500 border-r border-slate-200 bg-slate-100/80 select-none shrink-0">
                    {linkMode === 'hash' ? '#/' : '?xem='}
                  </span>
                  <input
                    id="friendly-slug-input"
                    type="text"
                    value={slugDraft}
                    onChange={(e) => setSlugDraft(e.target.value)}
                    placeholder="vd: dinh-cao-duong"
                    className="w-full bg-transparent px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none"
                  />
                </div>
                {onUpdateTour && (
                  <button
                    type="button"
                    disabled={
                      busyAction === 'slug' ||
                      !isSlugDirty ||
                      isSlugDuplicate ||
                      !sanitizedDraftSlug
                    }
                    onClick={() => handleSaveSlug()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#6C5CE7]/40 bg-[#F4F2FF] hover:bg-[#EAE6FF] px-3.5 py-2 text-xs font-semibold text-[#4E3ED4] transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Lưu slug</span>
                  </button>
                )}
              </div>

              {isSlugDuplicate ? (
                <p className="text-[11px] font-medium text-red-600">
                  Mã rút gọn &ldquo;{sanitizedDraftSlug}&rdquo; đã trùng với một dự án khác. Vui lòng chọn mã khác.
                </p>
              ) : isSlugDirty ? (
                <p className="text-[11px] text-amber-700">
                  Đang xem trước mã <span className="font-mono font-semibold">{sanitizedDraftSlug}</span>. Nhấn <strong>Lưu slug</strong> để link này hoạt động khi mở trên trình duyệt.
                </p>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Tự động bỏ dấu tiếng Việt và khoảng trắng khi lưu để URL gọn gàng, dễ nhớ và mã QR dễ quét hơn.
                </p>
              )}
            </div>

            {/* Step 2: Format & Optional Public Hosting URL */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5 space-y-1.5">
                <span className="text-xs font-semibold text-slate-800 block">
                  Kiểu liên kết rút gọn
                </span>
                <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setLinkMode('query')}
                    className={`rounded-md py-1.5 px-2 font-semibold transition-colors ${
                      linkMode === 'query'
                        ? 'bg-white text-[#4E3ED4] shadow-sm border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ?xem=slug
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkMode('hash')}
                    className={`rounded-md py-1.5 px-2 font-semibold transition-colors ${
                      linkMode === 'hash'
                        ? 'bg-white text-[#4E3ED4] shadow-sm border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    #/slug
                  </button>
                </div>
              </div>

              <div className="md:col-span-7 space-y-1.5">
                <label
                  htmlFor="custom-hosting-url"
                  className="text-xs font-semibold text-slate-800 block"
                >
                  Tên miền / Link Web đã xuất (tùy chọn)
                </label>
                <input
                  id="custom-hosting-url"
                  type="url"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                  placeholder="Để trống để dùng URL ứng dụng hiện tại, hoặc dán https://..."
                  className={`w-full rounded-lg border px-3 py-1.5 text-xs font-mono text-slate-900 focus:outline-none ${
                    isUsingCustomUrl && !customUrlValidation.valid
                      ? 'border-red-400 bg-red-50/40 focus:border-red-500'
                      : 'border-slate-200 bg-slate-50 focus:border-[#6C5CE7] focus:bg-white'
                  }`}
                />
                {isUsingCustomUrl && !customUrlValidation.valid ? (
                  <p className="text-[11px] text-red-600">
                    Vui lòng nhập đường dẫn hợp lệ bắt đầu bằng <span className="font-mono">https://</span> hoặc <span className="font-mono">http://</span>.
                  </p>
                ) : isUsingCustomUrl && !isCustomHtmlFile ? (
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={appendSlugOnCustom}
                      onChange={(e) => setAppendSlugOnCustom(e.target.checked)}
                      className="rounded border-slate-300 text-[#6C5CE7] focus:ring-[#6C5CE7]"
                    />
                    <span>
                      Gắn thêm mã rút gọn (<span className="font-mono">{linkMode === 'hash' ? `#/${effectiveSlug}` : `?xem=${effectiveSlug}`}</span>) vào cuối URL
                    </span>
                  </label>
                ) : null}
              </div>
            </div>

            {/* Step 3: Final standalone direct link output */}
            <div className="space-y-2 pt-1">
              <span className="text-xs font-semibold text-slate-800 block">
                Liên kết xem trực tiếp độc lập
              </span>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  readOnly
                  value={directUrl}
                  placeholder="Vui lòng kiểm tra lại đường dẫn tên miền..."
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-mono text-slate-800 focus:outline-none"
                />
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!directUrl}
                    onClick={() => copyText(directUrl, 'link')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-45"
                  >
                    {copiedKey === 'link' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Đã chép</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Sao chép link</span>
                      </>
                    )}
                  </button>

                  {directUrl ? (
                    <a
                      href={directUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#6C5CE7]/35 bg-[#F4F2FF] hover:bg-[#EAE6FF] px-3.5 py-2.5 text-xs font-semibold text-[#4E3ED4] whitespace-nowrap transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở độc lập</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-400 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở độc lập</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 leading-relaxed">
                {isUsingCustomUrl && customUrlValidation.valid ? (
                  <span>
                    Mã QR và liên kết đang trỏ trực tiếp tới địa chỉ web công khai bạn đã nhập — có thể quét xem ngay trên điện thoại và mọi thiết bị.
                  </span>
                ) : (
                  <span>
                    <strong>Lưu ý phạm vi dữ liệu:</strong> Khi dùng URL ứng dụng hiện tại, tour được nạp từ bộ nhớ trình duyệt (IndexedDB) trên máy này. Để chia sẻ cho người khác quét mã QR trên điện thoại, hãy xuất gói <strong>.ZIP / .HTML</strong> ở trên, đưa lên hosting (GitHub Pages, Vercel, Netlify...) rồi dán link công khai vào ô <em>Tên miền / Link Web đã xuất</em>.
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Live Offline QR Code Panel */}
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 flex flex-col items-center text-center gap-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <QrCode className="w-4 h-4 text-[#6C5CE7]" />
              <span>Mã QR tự động (Offline)</span>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm flex flex-col items-center gap-2 w-full max-w-[228px]">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`Mã QR xem tour ${tour.title}`}
                  className="w-44 h-44 object-contain"
                />
              ) : (
                <div className="w-44 h-44 rounded-lg bg-slate-100 flex items-center justify-center px-3 text-xs text-slate-400">
                  {qrError || 'Nhập URL hợp lệ để tạo mã QR'}
                </div>
              )}
              <div className="w-full border-t border-slate-100 pt-2">
                <p className="text-xs font-bold text-slate-900 truncate">{tour.title}</p>
                <p className="text-[10px] font-mono text-slate-500 truncate mt-0.5">
                  {isUsingCustomUrl && !appendSlugOnCustom
                    ? directUrl.replace(/^https?:\/\//, '')
                    : `${linkMode === 'hash' ? '#/' : '?xem='}${effectiveSlug}`}
                </p>
              </div>
            </div>

            {/* Subtle Color Swatches */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500">Màu mã:</span>
              {QR_COLOR_PRESETS.map((preset) => {
                const selected = qrColor === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setQrColor(preset.value)}
                    title={preset.label}
                    aria-label={preset.label}
                    className={`w-5 h-5 rounded-full border transition-transform ${
                      selected ? 'ring-2 ring-[#6C5CE7] ring-offset-1 scale-110' : 'border-slate-300'
                    }`}
                    style={{ backgroundColor: preset.value }}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 w-full">
              <button
                type="button"
                disabled={!qrDataUrl}
                onClick={handleDownloadQrPng}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-45"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải PNG</span>
              </button>
              <button
                type="button"
                disabled={!qrSvg}
                onClick={handleDownloadQrSvg}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors disabled:opacity-45"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải SVG</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Auto-generated iFrame Embed Code */}
      <div className="rounded-xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#6C5CE7]" />
            <h3 className="text-base font-bold text-slate-900">Mã nhúng iFrame cho Website</h3>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-500">Rộng:</label>
            <input
              type="text"
              value={iframeWidth}
              onChange={(e) => setIframeWidth(e.target.value)}
              className="w-20 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
            />
            <label className="text-slate-500">Cao:</label>
            <input
              type="text"
              value={iframeHeight}
              onChange={(e) => setIframeHeight(e.target.value)}
              className="w-20 rounded border border-slate-200 px-2 py-1 font-mono text-xs"
            />
          </div>
        </div>

        <div className="relative">
          <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
            <code>{iframeCode}</code>
          </pre>
          <button
            type="button"
            onClick={() => copyText(iframeCode, 'iframe')}
            className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-medium text-white"
          >
            {copiedKey === 'iframe' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Đã sao chép</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Sao chép mã</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
