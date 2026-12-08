import React, { useMemo, useState } from 'react';
import { Crosshair, Image as ImageIcon, Info, Navigation, Search, Trash2, Volume2 } from 'lucide-react';
import type { TourProject } from '../../types/vr';

interface MarkersOverviewViewProps {
  mode: 'hotspots' | 'pois';
  tour: TourProject;
  onJumpToMarker: (sceneId: string, yaw: number, pitch: number, markerId: string) => void;
  onUpdateTour: (updated: TourProject, toast?: string) => Promise<void>;
}

export const MarkersOverviewView: React.FC<MarkersOverviewViewProps> = ({
  mode,
  tour,
  onJumpToMarker,
  onUpdateTour,
}) => {
  const [sceneFilter, setSceneFilter] = useState('all');
  const [search, setSearch] = useState('');

  const sceneTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    tour.scenes.forEach((s) => {
      map[s.id] = s.title;
    });
    return map;
  }, [tour.scenes]);

  const hotspotRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tour.scenes
      .filter((s) => sceneFilter === 'all' || s.id === sceneFilter)
      .flatMap((scene) =>
        scene.hotspots
          .filter(
            (h) =>
              !q ||
              h.label.toLowerCase().includes(q) ||
              (sceneTitleMap[h.targetSceneId] || '').toLowerCase().includes(q),
          )
          .map((hs) => ({ scene, hs })),
      );
  }, [tour.scenes, sceneFilter, search, sceneTitleMap]);

  const poiRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tour.scenes
      .filter((s) => sceneFilter === 'all' || s.id === sceneFilter)
      .flatMap((scene) =>
        scene.pois
          .filter(
            (p) =>
              !q ||
              p.title.toLowerCase().includes(q) ||
              p.description.toLowerCase().includes(q),
          )
          .map((poi) => ({ scene, poi })),
      );
  }, [tour.scenes, sceneFilter, search]);

  const handleDeleteHotspot = async (sceneId: string, hotspotId: string) => {
    const nextTour: TourProject = {
      ...tour,
      scenes: tour.scenes.map((s) =>
        s.id === sceneId
          ? { ...s, hotspots: s.hotspots.filter((h) => h.id !== hotspotId) }
          : s,
      ),
    };
    await onUpdateTour(nextTour, 'Đã xóa điểm đánh dấu chuyển cảnh.');
  };

  const handleDeletePoi = async (sceneId: string, poiId: string) => {
    const nextTour: TourProject = {
      ...tour,
      scenes: tour.scenes.map((s) =>
        s.id === sceneId ? { ...s, pois: s.pois.filter((p) => p.id !== poiId) } : s,
      ),
    };
    await onUpdateTour(nextTour, 'Đã xóa điểm thông tin (POI).');
  };

  const count = mode === 'hotspots' ? hotspotRows.length : poiRows.length;

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                mode === 'hotspots'
                  ? 'Tìm theo nhãn hotspot hoặc phòng đích...'
                  : 'Tìm theo tiêu đề hoặc mô tả POI...'
              }
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
            />
          </div>

          <select
            value={sceneFilter}
            onChange={(e) => setSceneFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-[#6C5CE7] focus:outline-none"
          >
            <option value="all">Tất cả phòng ({tour.scenes.length})</option>
            {tour.scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>

        <span className="text-xs font-mono tabular-nums text-slate-500">
          Tổng cộng: {count} {mode === 'hotspots' ? 'Hotspots' : 'POIs'}
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {count === 0 ? (
          <div className="py-12 px-6 text-center">
            {mode === 'hotspots' ? (
              <Navigation className="w-9 h-9 text-slate-300 mx-auto" />
            ) : (
              <Info className="w-9 h-9 text-slate-300 mx-auto" />
            )}
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {mode === 'hotspots'
                ? 'Chưa có Hotspot chuyển cảnh nào'
                : 'Chưa có Điểm thông tin (POI) nào'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Chuyển sang mục Phòng (Scenes) để đặt trực tiếp các điểm tương tác trên không gian 360°.
            </p>
          </div>
        ) : mode === 'hotspots' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5">Nhãn hiển thị</th>
                  <th className="py-3 px-4">Phòng nguồn</th>
                  <th className="py-3 px-4">Phòng đích đến</th>
                  <th className="py-3 px-4">Biểu tượng</th>
                  <th className="py-3 px-4 text-right">Tọa độ (Yaw / Pitch)</th>
                  <th className="py-3 px-5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {hotspotRows.map(({ scene, hs }) => (
                  <tr key={hs.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5 font-semibold text-slate-900">{hs.label}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">{scene.title}</td>
                    <td className="py-3 px-4 text-xs font-medium text-[#4E3ED4]">
                      {sceneTitleMap[hs.targetSceneId] || 'Không xác định'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {hs.iconType === 'arrow'
                        ? 'Mũi tên'
                        : hs.iconType === 'chevron'
                          ? 'Điều hướng'
                          : 'Vòng tròn'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                      {hs.yaw}° / {hs.pitch}°
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onJumpToMarker(scene.id, hs.yaw, hs.pitch, hs.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 hover:bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          <Crosshair className="w-3.5 h-3.5 text-[#6C5CE7]" />
                          <span>Sửa trên 360°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteHotspot(scene.id, hs.id)}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600"
                          title="Xóa hotspot"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-5">Tiêu đề POI</th>
                  <th className="py-3 px-4">Phòng chứa</th>
                  <th className="py-3 px-4">Đính kèm</th>
                  <th className="py-3 px-4 text-right">Tọa độ (Yaw / Pitch)</th>
                  <th className="py-3 px-5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {poiRows.map(({ scene, poi }) => (
                  <tr key={poi.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5">
                      <p className="font-semibold text-slate-900">{poi.title}</p>
                      {poi.description && (
                        <p className="text-xs text-slate-500 line-clamp-1 mt-0.5 max-w-md">
                          {poi.description}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{scene.title}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="flex items-center gap-3">
                        <span className={poi.imageMediaId ? 'text-slate-800 inline-flex items-center gap-1' : 'text-slate-400'}>
                          <ImageIcon className="w-3.5 h-3.5" />
                          {poi.imageMediaId ? 'Có ảnh' : 'Không ảnh'}
                        </span>
                        <span className={poi.audioMediaId ? 'text-slate-800 inline-flex items-center gap-1' : 'text-slate-400'}>
                          <Volume2 className="w-3.5 h-3.5" />
                          {poi.audioMediaId ? 'Có thuyết minh' : 'Không audio'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                      {poi.yaw}° / {poi.pitch}°
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onJumpToMarker(scene.id, poi.yaw, poi.pitch, poi.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 hover:bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          <Crosshair className="w-3.5 h-3.5 text-amber-600" />
                          <span>Sửa trên 360°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePoi(scene.id, poi.id)}
                          className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600"
                          title="Xóa POI"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
