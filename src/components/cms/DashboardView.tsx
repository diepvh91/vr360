import React, { useMemo } from 'react';
import {
  Activity,
  Clock,
  Compass,
  Eye,
  HardDrive,
  Info,
  Layers,
  Navigation,
  Play,
  Sliders,
} from 'lucide-react';
import type { MediaAssetMeta, TourProject } from '../../types/vr';
import { formatFileSize } from '../../db/indexedDb';

interface DashboardViewProps {
  mode: 'dashboard' | 'statistics';
  tours: TourProject[];
  mediaList: MediaAssetMeta[];
  totalStorageBytes: number;
  onSelectTour: (tourId: string) => void;
  onPreviewTour: (tourId: string) => void;
  onManageScenes: (tourId: string) => void;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0p 00s';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}p ${String(s).padStart(2, '0')}s`;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  mode,
  tours,
  mediaList,
  totalStorageBytes,
  onSelectTour,
  onPreviewTour,
  onManageScenes,
}) => {
  const stats = useMemo(() => {
    const totalTours = tours.length;
    const totalScenes = tours.reduce((acc, t) => acc + t.scenes.length, 0);
    const totalHotspots = tours.reduce(
      (acc, t) => acc + t.scenes.reduce((sAcc, sc) => sAcc + sc.hotspots.length, 0),
      0,
    );
    const totalPois = tours.reduce(
      (acc, t) => acc + t.scenes.reduce((sAcc, sc) => sAcc + sc.pois.length, 0),
      0,
    );
    const totalViews = tours.reduce((acc, t) => acc + (t.views || 0), 0);
    const weightedDuration = tours.reduce(
      (acc, t) => acc + (t.avgDurationSec || 0) * Math.max(1, t.views || 0),
      0,
    );
    const totalWeight = tours.reduce((acc, t) => acc + Math.max(1, t.views || 0), 0);
    const avgDuration = totalWeight > 0 ? weightedDuration / totalWeight : 0;

    return {
      totalTours,
      totalScenes,
      totalHotspots,
      totalPois,
      totalViews,
      avgDuration,
      storageMb: (totalStorageBytes / (1024 * 1024)).toFixed(2),
    };
  }, [tours, totalStorageBytes]);

  const rankedTours = useMemo(
    () => [...tours].sort((a, b) => (b.views || 0) - (a.views || 0)),
    [tours],
  );
  const maxViews = Math.max(1, ...rankedTours.map((t) => t.views || 0));

  const storageByTour = useMemo(() => {
    const map = new Map<string, number>();
    mediaList.forEach((m) => {
      if (!m.tourId) return;
      map.set(m.tourId, (map.get(m.tourId) || 0) + m.size);
    });
    return map;
  }, [mediaList]);

  const kpiCards = [
    {
      label: 'Tổng số Tour du lịch ảo',
      value: String(stats.totalTours),
      sub: 'Dự án đang lưu trữ cục bộ',
      icon: Compass,
      accent: 'text-[#6C5CE7]',
    },
    {
      label: 'Tổng số Phòng (Scenes)',
      value: String(stats.totalScenes),
      sub: 'Không gian toàn cảnh 360°',
      icon: Layers,
      accent: 'text-indigo-600',
    },
    {
      label: 'Tổng số Điểm đánh dấu',
      value: String(stats.totalHotspots),
      sub: 'Hotspot liên kết chuyển cảnh',
      icon: Navigation,
      accent: 'text-violet-600',
    },
    {
      label: 'Tổng số POIs',
      value: String(stats.totalPois),
      sub: 'Điểm thông tin & thuyết minh',
      icon: Info,
      accent: 'text-amber-600',
    },
    {
      label: 'Dung lượng lưu trữ đã dùng',
      value: `${stats.storageMb} MB`,
      sub: `${mediaList.length} tệp trong IndexedDB`,
      icon: HardDrive,
      accent: 'text-sky-600',
    },
    {
      label: 'Tổng lượt xem',
      value: stats.totalViews.toLocaleString('vi-VN'),
      sub: 'Lượt tham quan thực tế ảo',
      icon: Eye,
      accent: 'text-emerald-600',
    },
    {
      label: 'Thời gian xem trung bình',
      value: formatDuration(stats.avgDuration),
      sub: 'Mỗi phiên tham quan 360°',
      icon: Clock,
      accent: 'text-slate-700',
    },
    {
      label: 'Trạng thái hệ thống',
      value: 'Ổn định',
      sub: 'IndexedDB & Three.js sẵn sàng',
      icon: Activity,
      accent: 'text-emerald-600',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 8 KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="relative overflow-hidden rounded-xl bg-white border border-slate-200 p-5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 z-10">
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                  {card.value}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 truncate">{card.sub}</p>
              </div>
              <div className={`shrink-0 opacity-20 ${card.accent}`}>
                <Icon className="w-11 h-11" strokeWidth={1.6} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Ranking Horizontal Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Xếp hạng lượt xem các Tour & Di tích
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động cập nhật mỗi khi mở chế độ Trình xem VR 360°
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {rankedTours.length} dự án
            </span>
          </div>

          {rankedTours.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Chưa có tour nào để thống kê lượt xem.
            </div>
          ) : (
            <div className="mt-5 space-y-4">
              {rankedTours.map((tour, index) => {
                const pct = Math.max(6, Math.round(((tour.views || 0) / maxViews) * 100));
                return (
                  <div key={tour.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <button
                        type="button"
                        onClick={() => onSelectTour(tour.id)}
                        className="font-semibold text-slate-800 hover:text-[#6C5CE7] text-left truncate transition-colors"
                      >
                        <span className="font-mono text-xs text-slate-400 mr-2 tabular-nums">
                          {String(index + 1).padStart(2, '0')}.
                        </span>
                        {tour.title}
                      </button>
                      <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums shrink-0">
                        {(tour.views || 0).toLocaleString('vi-VN')} lượt xem
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#6C5CE7] transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {tour.category} · {tour.scenes.length} phòng ·{' '}
                        {tour.scenes.reduce((a, s) => a + s.hotspots.length, 0)} hotspots ·{' '}
                        {tour.scenes.reduce((a, s) => a + s.pois.length, 0)} POIs
                      </span>
                      <span className="font-mono tabular-nums">
                        TB {formatDuration(tour.avgDurationSec)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Storage & Interactive Structure Breakdown */}
        <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-6">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-900">
              {mode === 'statistics'
                ? 'Phân bổ dung lượng IndexedDB theo dự án'
                : 'Truy cập nhanh dự án'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'statistics'
                ? 'Dung lượng thực tế của ảnh 360°, sơ đồ, thư viện ảnh và âm thanh'
                : 'Mở nhanh trình biên tập 360° hoặc xem trước toàn màn hình'}
            </p>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {tours.map((tour) => {
              const tourBytes = storageByTour.get(tour.id) || 0;
              return (
                <div
                  key={tour.id}
                  className="py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {tour.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      {tour.scenes.length} phòng · {formatFileSize(tourBytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onManageScenes(tour.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 hover:bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Biên tập</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onPreviewTour(tour.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-2.5 py-1.5 text-xs font-medium text-white whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Xem 360°</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Extra Detailed Statistics Table when on Statistics Page */}
      {mode === 'statistics' && (
        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-bold text-slate-900">
              Bảng chỉ số chi tiết từng Tour du lịch ảo
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5">Tên Tour / Di tích</th>
                  <th className="py-3 px-4">Danh mục</th>
                  <th className="py-3 px-4 text-right">Phòng</th>
                  <th className="py-3 px-4 text-right">Hotspots</th>
                  <th className="py-3 px-4 text-right">POIs</th>
                  <th className="py-3 px-4 text-right">Dung lượng</th>
                  <th className="py-3 px-4 text-right">Lượt xem</th>
                  <th className="py-3 px-5 text-right">Thời lượng TB</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {tours.map((t) => {
                  const hsCount = t.scenes.reduce((a, s) => a + s.hotspots.length, 0);
                  const poiCount = t.scenes.reduce((a, s) => a + s.pois.length, 0);
                  const sizeBytes = storageByTour.get(t.id) || 0;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-5 font-semibold text-slate-900">{t.title}</td>
                      <td className="py-3 px-4 text-slate-600 text-xs">{t.category}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {t.scenes.length}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {hsCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {poiCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatFileSize(sizeBytes)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {(t.views || 0).toLocaleString('vi-VN')}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-600">
                        {formatDuration(t.avgDurationSec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
