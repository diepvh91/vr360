import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Music,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteMediaAsset,
  formatFileSize,
  getMediaObjectUrl,
  preloadMediaUrls,
  preloadThumbnailUrls,
  saveMediaAsset,
} from '../../db/indexedDb';
import type { MediaAssetMeta, TourProject } from '../../types/vr';

interface MediaLibraryViewProps {
  mode: 'images' | 'audio';
  mediaList: MediaAssetMeta[];
  activeTour: TourProject | null;
  onUpdateTour: (updated: TourProject, toast?: string) => Promise<void>;
  onMediaChanged: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const KIND_LABELS: Record<MediaAssetMeta['kind'], string> = {
  panorama: 'Toàn cảnh 360°',
  image: 'Hình ảnh',
  logo: 'Logo thương hiệu',
  nadir: 'Biểu trưng Nadir',
  floorplan: 'Sơ đồ mặt bằng',
  audio: 'Âm thanh / Nhạc nền',
};

export const MediaLibraryView: React.FC<MediaLibraryViewProps> = ({
  mode,
  mediaList,
  activeTour,
  onUpdateTour,
  onMediaChanged,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [previewUrl, setPreviewUrl] = useState<{ name: string; url: string } | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaList.filter((item) => {
      const matchMode = mode === 'audio' ? item.kind === 'audio' : item.kind !== 'audio';
      const matchQuery = !q || item.name.toLowerCase().includes(q);
      return matchMode && matchQuery;
    });
  }, [mediaList, mode, search]);

  useEffect(() => {
    let active = true;
    const ids = filtered.map((m) => m.id);
    const loader = mode === 'audio' ? preloadMediaUrls : preloadThumbnailUrls;
    loader(ids).then((urls) => {
      if (active) setMediaUrls(urls);
    });
    return () => {
      active = false;
    };
  }, [filtered, mode]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let count = 0;
    for (const file of Array.from(files)) {
      if (mode === 'audio' && !file.type.startsWith('audio/')) continue;
      if (mode === 'images' && !file.type.startsWith('image/')) continue;

      await saveMediaAsset({
        tourId: activeTour?.id,
        name: file.name,
        kind: mode === 'audio' ? 'audio' : 'image',
        blob: file,
        optimizePreset: mode === 'images' ? 'balanced-4k' : undefined,
      });
      count += 1;
    }

    if (count === 0) {
      onNotify(
        'error',
        mode === 'audio'
          ? 'Vui lòng chọn tệp âm thanh hợp lệ (MP3, WAV, OGG).'
          : 'Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WEBP).',
      );
      return;
    }

    await onMediaChanged();
    onNotify('success', `Đã tối ưu & tải lên ${count} tệp vào thư viện IndexedDB.`);
    if (uploadRef.current) uploadRef.current.value = '';
  };

  const handleDelete = async (asset: MediaAssetMeta) => {
    await deleteMediaAsset(asset.id);
    await onMediaChanged();
    onNotify('info', `Đã xóa tệp "${asset.name}" khỏi bộ nhớ.`);
  };

  const handleAssignToActiveTour = async (asset: MediaAssetMeta) => {
    if (!activeTour) return;
    if (mode === 'audio') {
      await onUpdateTour(
        {
          ...activeTour,
          settings: { ...activeTour.settings, bgmMediaId: asset.id },
        },
        `Đã đặt "${asset.name}" làm nhạc nền cho tour "${activeTour.title}".`,
      );
    } else {
      if (activeTour.galleryMediaIds.includes(asset.id)) {
        onNotify('info', 'Ảnh này đã có trong bộ sưu tập của tour hiện tại.');
        return;
      }
      await onUpdateTour(
        {
          ...activeTour,
          galleryMediaIds: [...activeTour.galleryMediaIds, asset.id],
        },
        `Đã thêm "${asset.name}" vào bộ sưu tập của tour hiện tại.`,
      );
    }
  };

  const totalSize = filtered.reduce((acc, item) => acc + item.size, 0);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              mode === 'audio'
                ? 'Tìm kiếm tệp âm thanh, nhạc nền...'
                : 'Tìm kiếm tệp ảnh theo tên...'
            }
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {filtered.length} tệp · {formatFileSize(totalSize)}
          </span>
          <button
            type="button"
            onClick={() => uploadRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{mode === 'audio' ? 'Tải lên âm thanh' : 'Tải lên hình ảnh'}</span>
          </button>
          <input
            ref={uploadRef}
            type="file"
            accept={mode === 'audio' ? 'audio/*' : 'image/*'}
            multiple
            className="hidden"
            onChange={(e) => handleUpload(e.target.files)}
          />
        </div>
      </div>

      {/* Content */}
      {filtered.length === 0 ? (
        <div className="rounded-xl bg-white border border-slate-200 py-14 px-6 text-center">
          {mode === 'audio' ? (
            <Music className="w-10 h-10 text-slate-300 mx-auto" />
          ) : (
            <ImageIcon className="w-10 h-10 text-slate-300 mx-auto" />
          )}
          <p className="mt-3 text-sm font-semibold text-slate-800">
            {mode === 'audio'
              ? 'Chưa có tệp âm thanh nào trong thư viện'
              : 'Chưa có hình ảnh nào phù hợp'}
          </p>
          <button
            type="button"
            onClick={() => uploadRef.current?.click()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-xs font-semibold text-white"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Tải tệp lên ngay</span>
          </button>
        </div>
      ) : mode === 'images' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((asset) => {
            const url = mediaUrls[asset.id];
            const inGallery = activeTour?.galleryMediaIds.includes(asset.id);
            return (
              <div
                key={asset.id}
                className="rounded-xl bg-white border border-slate-200 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={async () => {
                    const fullUrl = await getMediaObjectUrl(asset.id);
                    if (fullUrl) setPreviewUrl({ name: asset.name, url: fullUrl });
                  }}
                  className="aspect-[16/10] w-full bg-slate-100 overflow-hidden relative text-left"
                >
                  {url ? (
                    <img
                      src={url}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                      Đang tải...
                    </div>
                  )}
                </button>
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 truncate" title={asset.name}>
                      {asset.name}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                      {KIND_LABELS[asset.kind]} · {formatFileSize(asset.size)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    {activeTour && (
                      <button
                        type="button"
                        onClick={() => handleAssignToActiveTour(asset)}
                        className={`inline-flex items-center gap-1 text-xs font-medium transition-colors ${
                          inGallery
                            ? 'text-emerald-700'
                            : 'text-[#6C5CE7] hover:text-[#4E3ED4]'
                        }`}
                      >
                        {inGallery ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Trong bộ sưu tập</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Thêm vào bộ sưu tập</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(asset)}
                      className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 ml-auto"
                      title="Xóa ảnh khỏi IndexedDB"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((asset) => {
            const url = mediaUrls[asset.id];
            const isBgm = activeTour?.settings.bgmMediaId === asset.id;
            return (
              <div
                key={asset.id}
                className="rounded-xl bg-white border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#F4F2FF] text-[#6C5CE7] flex items-center justify-center shrink-0">
                    <Music className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {asset.name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {asset.mimeType} · {formatFileSize(asset.size)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {url && <audio src={url} controls className="h-9 max-w-[260px]" />}
                  {activeTour && (
                    <button
                      type="button"
                      onClick={() => handleAssignToActiveTour(asset)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                        isBgm
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-[#F4F2FF] text-[#4E3ED4] hover:bg-[#EAE6FF]'
                      }`}
                    >
                      {isBgm ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Đang làm nhạc nền</span>
                        </>
                      ) : (
                        <span>Đặt làm nhạc nền Tour</span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(asset)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-red-50 text-slate-400 hover:text-red-600"
                    title="Xóa âm thanh"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Image Preview */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div
            className="relative max-w-4xl w-full rounded-2xl bg-slate-900 border border-white/15 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10 text-white">
              <span className="text-sm font-semibold truncate">{previewUrl.name}</span>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewUrl.url}
              alt={previewUrl.name}
              referrerPolicy="no-referrer"
              className="mt-4 max-h-[72vh] mx-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
