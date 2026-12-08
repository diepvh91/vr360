import React, { useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Globe,
  Link2,
  Package,
  Upload,
} from 'lucide-react';
import type { TourProject } from '../../types/vr';
import {
  exportTourToJson,
  exportTourToStandaloneHtml,
  importTourFromJsonFile,
} from '../../utils/exportUtils';

interface PublishExportViewProps {
  tour: TourProject;
  onPreviewTour: () => void;
  onImportedTour: (tour: TourProject) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const PublishExportView: React.FC<PublishExportViewProps> = ({
  tour,
  onPreviewTour,
  onImportedTour,
  onNotify,
}) => {
  const [iframeWidth, setIframeWidth] = useState('100%');
  const [iframeHeight, setIframeHeight] = useState('600px');
  const [copiedKey, setCopiedKey] = useState<'link' | 'iframe' | null>(null);
  const [busyAction, setBusyAction] = useState<'json' | 'html' | 'import' | null>(null);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://vr360-studio.app/';
  const shareUrl = `${baseUrl}?tour=${encodeURIComponent(tour.id)}&view=vr`;

  const iframeCode = `<iframe\n  src="${shareUrl}"\n  title="${tour.title.replace(/"/g, '&quot;')}"\n  width="${iframeWidth}"\n  height="${iframeHeight}"\n  style="border:0;border-radius:12px;"\n  allow="fullscreen; gyroscope; accelerometer; xr-spatial-tracking"\n  allowfullscreen\n></iframe>`;

  const copyText = async (text: string, key: 'link' | 'iframe') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(
        'success',
        key === 'link' ? 'Đã sao chép liên kết chia sẻ.' : 'Đã sao chép mã nhúng iFrame.',
      );
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify('error', 'Trình duyệt không cho phép sao chép tự động.');
    }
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

  const handleExportHtml = async () => {
    setBusyAction('html');
    try {
      await exportTourToStandaloneHtml(tour);
      onNotify('success', 'Đã đóng gói và tải xuống tệp Web độc lập (.HTML).');
    } catch {
      onNotify('error', 'Không thể đóng gói tệp HTML độc lập.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Share Link + Standalone HTML Hero Export */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Standalone HTML Packager */}
        <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2.5 text-[#6C5CE7]">
              <Package className="w-5 h-5" />
              <span className="text-xs font-bold">Xuất bản Web Độc lập</span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">
              Đóng gói Tour thành một tệp HTML duy nhất (.HTML)
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Nhúng trọn vẹn ảnh toàn cảnh 360°, cấu hình phòng, điểm chuyển cảnh Hotspot, nội dung POI (ảnh & âm thanh thuyết minh), Logo, Nadir, nhạc nền và Sơ đồ Radar vào một tệp HTML tự chạy. Dễ dàng tải lên GitHub Pages, Vercel, Netlify hoặc mở trực tiếp trên trình duyệt.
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
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busyAction !== null || tour.scenes.length === 0}
              onClick={handleExportHtml}
              className="inline-flex items-center gap-2 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-5 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              <Globe className="w-4 h-4" />
              <span>
                {busyAction === 'html'
                  ? 'Đang đóng gói HTML...'
                  : 'Xuất bản gói Web độc lập (.HTML)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onPreviewTour}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 hover:bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700"
            >
              <ExternalLink className="w-4 h-4 text-[#6C5CE7]" />
              <span>Xem thử Trình chiếu</span>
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

      {/* Row 2: Share Link + Embed iFrame Code */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Share Link */}
        <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#6C5CE7]" />
            <h3 className="text-base font-bold text-slate-900">Chia sẻ liên kết trực tiếp</h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Liên kết tự động mở thẳng vào chế độ Trình xem 360° toàn màn hình cho dự án đang chọn trên trình duyệt hiện tại.
          </p>

          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-700 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              {copiedKey === 'link' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Đã chép</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Sao chép</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Auto-generated iFrame Embed Code */}
        <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-6 space-y-4">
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
    </div>
  );
};
