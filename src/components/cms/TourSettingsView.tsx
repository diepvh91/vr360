import React, { useEffect, useRef, useState } from 'react';
import {
  ImagePlus,
  Music,
  Shield,
  Sliders,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { preloadMediaUrls, saveMediaAsset } from '../../db/indexedDb';
import { TOUR_CATEGORIES } from '../../db/seedData';
import type { MediaAssetMeta, TourProject, TransitionEffect } from '../../types/vr';

interface TourSettingsViewProps {
  tour: TourProject;
  audioAssets: MediaAssetMeta[];
  onUpdateTour: (updated: TourProject, toast?: string) => Promise<void>;
  onMediaChanged: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type SettingsTab = 'general' | 'branding' | 'media';

export const TourSettingsView: React.FC<TourSettingsViewProps> = ({
  tour,
  audioAssets,
  onUpdateTour,
  onMediaChanged,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const nadirInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    const ids: Array<string | undefined> = [
      tour.settings.logoMediaId,
      tour.settings.nadirMediaId,
      tour.settings.bgmMediaId,
      ...tour.galleryMediaIds,
    ];
    preloadMediaUrls(ids).then((urls) => {
      if (active) setMediaUrls(urls);
    });
    return () => {
      active = false;
    };
  }, [tour]);

  const patchSettings = async (
    patch: Partial<TourProject['settings']>,
    toast?: string,
  ) => {
    await onUpdateTour(
      {
        ...tour,
        settings: { ...tour.settings, ...patch },
      },
      toast,
    );
  };

  const handleUploadSingleAsset = async (
    file: File | undefined,
    kind: 'logo' | 'nadir' | 'audio',
  ) => {
    if (!file) return;
    const saved = await saveMediaAsset({
      tourId: tour.id,
      name: file.name,
      kind,
      blob: file,
    });
    if (kind === 'logo') {
      await patchSettings({ logoMediaId: saved.id }, 'Đã cập nhật Logo thương hiệu.');
    } else if (kind === 'nadir') {
      await patchSettings({ nadirMediaId: saved.id }, 'Đã cập nhật Biểu trưng Nadir (-90°).');
    } else {
      await patchSettings({ bgmMediaId: saved.id }, 'Đã cập nhật nhạc nền cho tour.');
    }
    await onMediaChanged();
  };

  const handleUploadGallery = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const newIds: string[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const saved = await saveMediaAsset({
        tourId: tour.id,
        name: file.name,
        kind: 'image',
        blob: file,
      });
      newIds.push(saved.id);
    }
    if (newIds.length === 0) {
      onNotify('error', 'Vui lòng chọn tệp hình ảnh hợp lệ.');
      return;
    }
    await onUpdateTour(
      {
        ...tour,
        galleryMediaIds: [...tour.galleryMediaIds, ...newIds],
      },
      `Đã thêm ${newIds.length} ảnh vào bộ sưu tập của di tích.`,
    );
    await onMediaChanged();
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const handleRemoveGalleryItem = async (id: string) => {
    await onUpdateTour(
      {
        ...tour,
        galleryMediaIds: tour.galleryMediaIds.filter((item) => item !== id),
      },
      'Đã gỡ ảnh khỏi bộ sưu tập tour.',
    );
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'general', label: 'Cài đặt chung', icon: Sliders },
    { id: 'branding', label: 'Nhận diện & Nadir', icon: Shield },
    { id: 'media', label: 'Đa phương tiện', icon: Music },
  ];

  return (
    <div className="space-y-5">
      {/* Horizontal Tabs */}
      <div className="rounded-xl bg-white border border-slate-200 p-1.5 inline-flex flex-wrap gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#6C5CE7] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: General Settings */}
      {activeTab === 'general' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
              Thông tin dự án Tour
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tên Tour du lịch ảo
              </label>
              <input
                type="text"
                value={tour.title}
                onChange={(e) => onUpdateTour({ ...tour, title: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tác giả / Đơn vị sở hữu
                </label>
                <input
                  type="text"
                  value={tour.author}
                  onChange={(e) => onUpdateTour({ ...tour, author: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Danh mục
                </label>
                <select
                  value={tour.category}
                  onChange={(e) => onUpdateTour({ ...tour, category: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                >
                  {TOUR_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Mô tả chi tiết
              </label>
              <textarea
                rows={4}
                value={tour.description}
                onChange={(e) => onUpdateTour({ ...tour, description: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
              />
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-6 space-y-5">
            <h2 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
              Cấu hình Camera & Chuyển động 360°
            </h2>

            {/* Auto-Rotate */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Tự động xoay (Auto-rotate)</p>
                  <p className="text-xs text-slate-500">
                    Tự động xoay khung cảnh chậm khi mở trình xem VR
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => patchSettings({ autoRotate: !tour.settings.autoRotate })}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    tour.settings.autoRotate ? 'bg-[#6C5CE7]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      tour.settings.autoRotate ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-700">Tốc độ tự động xoay</span>
                  <span className="font-mono tabular-nums text-slate-900 font-semibold">
                    {tour.settings.autoRotateSpeed.toFixed(1)} °/giây
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={6}
                  step={0.1}
                  value={tour.settings.autoRotateSpeed}
                  onChange={(e) =>
                    patchSettings({ autoRotateSpeed: Number(e.target.value) })
                  }
                  className="w-full accent-[#6C5CE7]"
                />
              </div>
            </div>

            {/* Transition Effect */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Hiệu ứng chuyển tiếp giữa các phòng
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'fade', label: 'Mờ dần (Fade)' },
                    { id: 'zoom', label: 'Phóng tới mượt (Zoom)' },
                  ] as Array<{ id: TransitionEffect; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchSettings({ transitionEffect: opt.id })}
                    className={`rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      tour.settings.transitionEffect === opt.id
                        ? 'border-[#6C5CE7] bg-[#F4F2FF] text-[#4E3ED4]'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* HFOV controls */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold text-slate-700">Góc nhìn (HFOV - Độ)</p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Mặc định</label>
                  <input
                    type="number"
                    min={40}
                    max={110}
                    value={tour.settings.defaultHfov}
                    onChange={(e) =>
                      patchSettings({ defaultHfov: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Tối thiểu (Zoom vào)</label>
                  <input
                    type="number"
                    min={20}
                    max={75}
                    value={tour.settings.minHfov}
                    onChange={(e) => patchSettings({ minHfov: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Tối đa (Góc rộng)</label>
                  <input
                    type="number"
                    min={80}
                    max={120}
                    value={tour.settings.maxHfov}
                    onChange={(e) => patchSettings({ maxHfov: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Branding & Nadir */}
      {activeTab === 'branding' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Corner Logo */}
          <div className="rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Logo góc màn hình</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hiển thị cố định ở góc trên bên trái trong Trình xem 360° và gói xuất bản HTML.
              </p>
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 flex flex-col items-center justify-center text-center min-h-[210px]">
              {tour.settings.logoMediaId && mediaUrls[tour.settings.logoMediaId] ? (
                <img
                  src={mediaUrls[tour.settings.logoMediaId]}
                  alt="Logo thương hiệu"
                  referrerPolicy="no-referrer"
                  className="w-28 h-28 rounded-xl object-cover border border-slate-200 shadow-sm"
                />
              ) : (
                <ImagePlus className="w-10 h-10 text-slate-400" />
              )}

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3.5 py-2 text-xs font-semibold text-white"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Tải lên Logo</span>
                </button>
                {tour.settings.logoMediaId && (
                  <button
                    type="button"
                    onClick={() => patchSettings({ logoMediaId: undefined }, 'Đã gỡ Logo.')}
                    className="rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    Gỡ bỏ
                  </button>
                )}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadSingleAsset(e.target.files?.[0], 'logo')}
              />
            </div>
          </div>

          {/* Nadir Tripod Patch */}
          <div className="rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Biểu trưng Nadir (Che chân máy tripod ở góc -90°)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tự động phủ lên cực Nam của ảnh cầu 360° để che vị trí đặt chân máy ảnh.
              </p>
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 flex flex-col items-center justify-center text-center min-h-[210px]">
              {tour.settings.nadirMediaId && mediaUrls[tour.settings.nadirMediaId] ? (
                <div className="w-28 h-28 rounded-full overflow-hidden border-4 border-white shadow-md">
                  <img
                    src={mediaUrls[tour.settings.nadirMediaId]}
                    alt="Biểu trưng Nadir"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-24 h-24 rounded-full border-2 border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">
                  Nadir -90°
                </div>
              )}

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => nadirInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3.5 py-2 text-xs font-semibold text-white"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Tải ảnh Nadir</span>
                </button>
                {tour.settings.nadirMediaId && (
                  <button
                    type="button"
                    onClick={() =>
                      patchSettings({ nadirMediaId: undefined }, 'Đã tắt biểu trưng Nadir.')
                    }
                    className="rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    Tắt Nadir
                  </button>
                )}
              </div>
              <input
                ref={nadirInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadSingleAsset(e.target.files?.[0], 'nadir')}
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-slate-700">Kích thước đường kính Nadir</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {Math.round(tour.settings.nadirScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.12}
                max={0.48}
                step={0.02}
                value={tour.settings.nadirScale}
                onChange={(e) => patchSettings({ nadirScale: Number(e.target.value) })}
                className="w-full accent-[#6C5CE7]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Multimedia (BGM + Monument Photo Gallery) */}
      {activeTab === 'media' && (
        <div className="space-y-5">
          {/* Background Music */}
          <div className="rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">Nhạc nền cho Tour</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Phát lặp mượt mà khi người xem bật nút âm thanh trong chế độ trình chiếu 360°.
                </p>
              </div>
              <button
                type="button"
                onClick={() => bgmInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Tải nhạc nền mới</span>
              </button>
              <input
                ref={bgmInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => handleUploadSingleAsset(e.target.files?.[0], 'audio')}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Chọn từ Thư viện âm thanh
                </label>
                <select
                  value={tour.settings.bgmMediaId || ''}
                  onChange={(e) =>
                    patchSettings({
                      bgmMediaId: e.target.value || undefined,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                >
                  <option value="">— Không sử dụng nhạc nền —</option>
                  {audioAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-slate-700">Âm lượng mặc định</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {Math.round((tour.settings.bgmVolume ?? 0.5) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={tour.settings.bgmVolume ?? 0.5}
                  onChange={(e) => patchSettings({ bgmVolume: Number(e.target.value) })}
                  className="w-full accent-[#6C5CE7]"
                />
              </div>
            </div>

            {tour.settings.bgmMediaId && mediaUrls[tour.settings.bgmMediaId] && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-center gap-3">
                <Volume2 className="w-5 h-5 text-[#6C5CE7] shrink-0" />
                <audio
                  src={mediaUrls[tour.settings.bgmMediaId]}
                  controls
                  className="w-full h-9"
                />
              </div>
            )}
          </div>

          {/* Monument Gallery */}
          <div className="rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Bộ sưu tập ảnh của Di tích ({tour.galleryMediaIds.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hiển thị trong hộp thoại Thư viện ảnh trực tiếp trên Trình xem VR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3.5 py-2 text-xs font-semibold text-white"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Thêm ảnh bộ sưu tập</span>
              </button>
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleUploadGallery(e.target.files)}
              />
            </div>

            {tour.galleryMediaIds.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-xs text-slate-500">
                Chưa có hình ảnh nào trong bộ sưu tập của tour này.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                {tour.galleryMediaIds.map((id, idx) => (
                  <div
                    key={`${id}_${idx}`}
                    className="group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-[4/3]"
                  >
                    {mediaUrls[id] ? (
                      <img
                        src={mediaUrls[id]}
                        alt={`Ảnh thư viện ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                        Đang tải...
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveGalleryItem(id)}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-900/80 text-white opacity-0 group-hover:opacity-100 hover:bg-red-600 transition-all"
                      title="Gỡ ảnh khỏi bộ sưu tập"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
