import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Compass,
  Crosshair,
  Home,
  ImagePlus,
  Info,
  Layers,
  MousePointerClick,
  Navigation,
  Plus,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  getMediaObjectUrl,
  preloadThumbnailUrls,
  saveMediaAsset,
} from '../../db/indexedDb';
import type {
  HotspotIconType,
  PoiIconType,
  SceneHotspot,
  ScenePoi,
  TourProject,
  TourScene,
  TransitionEffect,
} from '../../types/vr';
import {
  OPTIMIZATION_PRESETS,
  type ImageOptimizationPreset,
} from '../../utils/imageOptimizer';
import { CameraViewState, PanoramaCanvas360 } from '../viewer/PanoramaCanvas360';
import { PanoramaBuilderModal } from './PanoramaBuilderModal';

interface ScenesEditorViewProps {
  tour: TourProject;
  initialSceneId?: string | null;
  initialFocus?: { yaw: number; pitch: number; markerId?: string; nonce: number } | null;
  onUpdateTour: (updated: TourProject, toastMessage?: string) => Promise<void>;
  onMediaChanged: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const ScenesEditorView: React.FC<ScenesEditorViewProps> = ({
  tour,
  initialSceneId,
  initialFocus,
  onUpdateTour,
  onMediaChanged,
  onNotify,
}) => {
  const sortedScenes = useMemo(
    () => [...tour.scenes].sort((a, b) => a.order - b.order),
    [tour.scenes],
  );

  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    initialSceneId || tour.defaultSceneId || sortedScenes[0]?.id || '',
  );
  const [sceneThumbUrls, setSceneThumbUrls] = useState<Record<string, string>>({});
  const [activePanorama, setActivePanorama] = useState<{ sceneId: string; url: string | null }>({
    sceneId: '',
    url: null,
  });
  const [prefetchUrls, setPrefetchUrls] = useState<string[]>([]);
  const [nadirUrl, setNadirUrl] = useState<string | null>(null);
  const [poiMediaUrls, setPoiMediaUrls] = useState<Record<string, string>>({});
  const [optimizePreset, setOptimizePreset] = useState<ImageOptimizationPreset>('balanced-4k');
  const [placementMode, setPlacementMode] = useState<'none' | 'hotspot' | 'poi'>('none');
  const [selectedMarker, setSelectedMarker] = useState<{
    kind: 'hotspot' | 'poi';
    id: string;
  } | null>(null);
  const [cameraView, setCameraView] = useState<CameraViewState>({
    yaw: 0,
    pitch: 0,
    hfov: tour.settings.defaultHfov,
  });
  const [focusRequest, setFocusRequest] = useState<{
    yaw: number;
    pitch: number;
    nonce: number;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);

  const panoInputRef = useRef<HTMLInputElement | null>(null);
  const poiImgInputRef = useRef<HTMLInputElement | null>(null);
  const poiAudioInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialSceneId && tour.scenes.some((s) => s.id === initialSceneId)) {
      setSelectedSceneId(initialSceneId);
    } else if (!tour.scenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(tour.defaultSceneId || sortedScenes[0]?.id || '');
    }
  }, [tour.id, initialSceneId, sortedScenes]);

  useEffect(() => {
    if (!initialFocus) return;
    setFocusRequest({ yaw: initialFocus.yaw, pitch: initialFocus.pitch, nonce: initialFocus.nonce });
    if (initialFocus.markerId) {
      const sc = tour.scenes.find((s) => s.id === (initialSceneId || selectedSceneId));
      if (sc?.hotspots.some((h) => h.id === initialFocus.markerId)) {
        setSelectedMarker({ kind: 'hotspot', id: initialFocus.markerId });
      } else if (sc?.pois.some((p) => p.id === initialFocus.markerId)) {
        setSelectedMarker({ kind: 'poi', id: initialFocus.markerId });
      }
    }
  }, [initialFocus]);

  // 1. Load lightweight thumbnails (~15–25KB) for the left scene list
  useEffect(() => {
    let active = true;
    const ids = tour.scenes.map((s) => s.panoramaMediaId);
    preloadThumbnailUrls(ids).then((urls) => {
      if (active) setSceneThumbUrls(urls);
    });
    return () => {
      active = false;
    };
  }, [tour.scenes]);

  // 2. Load Nadir cap lazily if configured
  useEffect(() => {
    let active = true;
    if (!tour.settings.nadirMediaId) {
      setNadirUrl(null);
      return;
    }
    getMediaObjectUrl(tour.settings.nadirMediaId).then((url) => {
      if (active) setNadirUrl(url);
    });
    return () => {
      active = false;
    };
  }, [tour.settings.nadirMediaId]);

  const activeScene = useMemo(
    () => sortedScenes.find((s) => s.id === selectedSceneId) ?? sortedScenes[0] ?? null,
    [sortedScenes, selectedSceneId],
  );

  // 3. Lazy-load full-res panorama for active scene + prefetch up to 3 hotspot neighbors
  useEffect(() => {
    let active = true;
    if (!activeScene) {
      setActivePanorama({ sceneId: '', url: null });
      setPrefetchUrls([]);
      return;
    }

    const targetSceneId = activeScene.id;
    getMediaObjectUrl(activeScene.panoramaMediaId).then((url) => {
      if (active) setActivePanorama({ sceneId: targetSceneId, url });
    });

    const neighborMediaIds = Array.from(
      new Set(
        activeScene.hotspots
          .map((hs) => tour.scenes.find((s) => s.id === hs.targetSceneId)?.panoramaMediaId)
          .filter(
            (id): id is string => Boolean(id) && id !== activeScene.panoramaMediaId,
          ),
      ),
    ).slice(0, 3);

    Promise.all(neighborMediaIds.map((id) => getMediaObjectUrl(id))).then((urls) => {
      if (active) {
        setPrefetchUrls(urls.filter((u): u is string => Boolean(u)));
      }
    });

    return () => {
      active = false;
    };
  }, [activeScene?.id, activeScene?.panoramaMediaId, activeScene?.hotspots, tour.scenes]);

  const sceneTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    sortedScenes.forEach((s) => {
      map[s.id] = s.title;
    });
    return map;
  }, [sortedScenes]);

  const activeHotspot =
    selectedMarker?.kind === 'hotspot' && activeScene
      ? activeScene.hotspots.find((h) => h.id === selectedMarker.id) ?? null
      : null;

  const activePoi =
    selectedMarker?.kind === 'poi' && activeScene
      ? activeScene.pois.find((p) => p.id === selectedMarker.id) ?? null
      : null;

  // 4. Lazy-load image & audio attachments only for the currently inspected POI
  useEffect(() => {
    let active = true;
    if (!activePoi) return;
    const ids = [activePoi.imageMediaId, activePoi.audioMediaId].filter((id): id is string =>
      Boolean(id),
    );
    if (ids.length === 0) return;

    Promise.all(ids.map(async (id) => [id, await getMediaObjectUrl(id)] as const)).then(
      (entries) => {
        if (!active) return;
        setPoiMediaUrls((prev) => {
          const next = { ...prev };
          entries.forEach(([id, url]) => {
            if (url) next[id] = url;
          });
          return next;
        });
      },
    );
    return () => {
      active = false;
    };
  }, [activePoi?.id, activePoi?.imageMediaId, activePoi?.audioMediaId]);

  const handleUploadPanoramas = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const addedScenes: TourScene[] = [];
      let nextOrder = tour.scenes.length;
      let totalOriginalBytes = 0;
      let totalOptimizedBytes = 0;

      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        totalOriginalBytes += file.size;
        const saved = await saveMediaAsset({
          tourId: tour.id,
          name: file.name,
          kind: 'panorama',
          blob: file,
          optimizePreset,
        });
        totalOptimizedBytes += saved.size;
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ');
        addedScenes.push({
          id: `scene_${Date.now()}_${nextOrder}_${Math.random().toString(36).slice(2, 6)}`,
          title: cleanTitle || `Phòng ${nextOrder + 1}`,
          order: nextOrder,
          panoramaMediaId: saved.id,
          initialYaw: 0,
          initialPitch: 0,
          initialHfov: tour.settings.defaultHfov,
          hotspots: [],
          pois: [],
        });
        nextOrder += 1;
      }

      if (addedScenes.length === 0) {
        onNotify('error', 'Vui lòng chọn tệp ảnh JPG, PNG hoặc WebP hợp lệ.');
        return;
      }

      const nextScenes = [...tour.scenes, ...addedScenes];
      const nextTour: TourProject = {
        ...tour,
        defaultSceneId: tour.defaultSceneId || addedScenes[0].id,
        thumbnailMediaId: tour.thumbnailMediaId || addedScenes[0].panoramaMediaId,
        scenes: nextScenes,
      };

      const savedPct =
        totalOriginalBytes > 0
          ? Math.max(0, Math.round(((totalOriginalBytes - totalOptimizedBytes) / totalOriginalBytes) * 100))
          : 0;
      const optNote =
        savedPct >= 5
          ? ` (tối ưu giảm ${savedPct}% dung lượng)`
          : ' (đã tạo ảnh thu nhỏ riêng)';

      await onUpdateTour(
        nextTour,
        `Đã tải lên ${addedScenes.length} ảnh toàn cảnh 360°${optNote}.`,
      );
      await onMediaChanged();
      setSelectedSceneId(addedScenes[0].id);
      setSelectedMarker(null);
    } catch {
      onNotify('error', 'Có lỗi khi lưu ảnh toàn cảnh vào IndexedDB.');
    } finally {
      setUploading(false);
      if (panoInputRef.current) panoInputRef.current.value = '';
    }
  };

  const handleCreateSceneFromStitchedBlob = async (
    sceneTitle: string,
    blob: Blob,
    filename: string,
  ) => {
    const saved = await saveMediaAsset({
      tourId: tour.id,
      name: filename,
      kind: 'panorama',
      blob,
      optimizePreset,
    });

    const newScene: TourScene = {
      id: `scene_${Date.now()}_${tour.scenes.length}_${Math.random().toString(36).slice(2, 6)}`,
      title: sceneTitle,
      order: tour.scenes.length,
      panoramaMediaId: saved.id,
      initialYaw: 0,
      initialPitch: 0,
      initialHfov: tour.settings.defaultHfov,
      hotspots: [],
      pois: [],
    };

    const nextTour: TourProject = {
      ...tour,
      defaultSceneId: tour.defaultSceneId || newScene.id,
      thumbnailMediaId: tour.thumbnailMediaId || saved.id,
      scenes: [...tour.scenes, newScene],
    };

    const optNote = saved.savedPercent >= 5 ? ` · giảm ${saved.savedPercent}% dung lượng` : '';
    await onUpdateTour(
      nextTour,
      `Đã tạo phòng "${sceneTitle}" từ ảnh ghép 360° chuẩn tỷ lệ 2:1${optNote}.`,
    );
    await onMediaChanged();
    setSelectedSceneId(newScene.id);
    setSelectedMarker(null);
  };

  const updateActiveScene = async (
    updater: (scene: TourScene) => TourScene,
    toast?: string,
  ) => {
    if (!activeScene) return;
    const nextTour: TourProject = {
      ...tour,
      scenes: tour.scenes.map((s) => (s.id === activeScene.id ? updater(s) : s)),
    };
    await onUpdateTour(nextTour, toast);
  };

  const handleRenameScene = async (sceneId: string, newTitle: string) => {
    const nextTour: TourProject = {
      ...tour,
      scenes: tour.scenes.map((s) => (s.id === sceneId ? { ...s, title: newTitle } : s)),
    };
    await onUpdateTour(nextTour);
  };

  const handleMoveScene = async (sceneId: string, dir: -1 | 1) => {
    const idx = sortedScenes.findIndex((s) => s.id === sceneId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sortedScenes.length) return;

    const reordered = [...sortedScenes];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    const normalized = reordered.map((s, i) => ({ ...s, order: i }));
    await onUpdateTour({ ...tour, scenes: normalized });
  };

  const handleSetDefaultScene = async (sceneId: string) => {
    const scene = tour.scenes.find((s) => s.id === sceneId);
    await onUpdateTour(
      {
        ...tour,
        defaultSceneId: sceneId,
        thumbnailMediaId: scene?.panoramaMediaId || tour.thumbnailMediaId,
      },
      'Đã đặt phòng mặc định khi mở tour.',
    );
  };

  const handleDeleteScene = async (sceneId: string) => {
    const remaining = sortedScenes
      .filter((s) => s.id !== sceneId)
      .map((s, idx) => ({
        ...s,
        order: idx,
        hotspots: s.hotspots.filter((h) => h.targetSceneId !== sceneId),
      }));

    const nextDefault =
      tour.defaultSceneId === sceneId ? remaining[0]?.id || '' : tour.defaultSceneId;

    await onUpdateTour(
      {
        ...tour,
        defaultSceneId: nextDefault,
        scenes: remaining,
      },
      'Đã xóa phòng khỏi tour.',
    );
    if (selectedSceneId === sceneId) {
      setSelectedSceneId(remaining[0]?.id || '');
      setSelectedMarker(null);
    }
  };

  const handleSetInitialView = async () => {
    if (!activeScene) return;
    await updateActiveScene(
      (s) => ({
        ...s,
        initialYaw: cameraView.yaw,
        initialPitch: cameraView.pitch,
        initialHfov: cameraView.hfov,
      }),
      `Đã lưu góc nhìn mặc định (Yaw ${cameraView.yaw}°, Pitch ${cameraView.pitch}°, HFOV ${cameraView.hfov}°).`,
    );
  };

  const handlePickCoordinates = async (yaw: number, pitch: number) => {
    if (!activeScene) return;
    const mode = placementMode === 'none' ? 'hotspot' : placementMode;

    if (mode === 'hotspot') {
      const otherScene = sortedScenes.find((s) => s.id !== activeScene.id) ?? activeScene;
      const newHs: SceneHotspot = {
        id: `hs_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        yaw,
        pitch,
        targetSceneId: otherScene.id,
        label: otherScene.id !== activeScene.id ? `Đi tới ${otherScene.title}` : 'Điểm chuyển cảnh mới',
        iconType: 'arrow',
        transitionOverride: 'default',
      };
      await updateActiveScene(
        (s) => ({ ...s, hotspots: [...s.hotspots, newHs] }),
        'Đã gắn Hotspot chuyển cảnh mới lên không gian 360°.',
      );
      setSelectedMarker({ kind: 'hotspot', id: newHs.id });
      setPlacementMode('none');
    } else {
      const newPoi: ScenePoi = {
        id: `poi_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        yaw,
        pitch,
        title: `Điểm thông tin #${activeScene.pois.length + 1}`,
        description: '',
        iconType: 'info',
      };
      await updateActiveScene(
        (s) => ({ ...s, pois: [...s.pois, newPoi] }),
        'Đã gắn Điểm thông tin (POI) mới lên không gian 360°.',
      );
      setSelectedMarker({ kind: 'poi', id: newPoi.id });
      setPlacementMode('none');
    }
  };

  const handleUpdateHotspot = async (patch: Partial<SceneHotspot>) => {
    if (!activeHotspot) return;
    await updateActiveScene((s) => ({
      ...s,
      hotspots: s.hotspots.map((h) => (h.id === activeHotspot.id ? { ...h, ...patch } : h)),
    }));
  };

  const handleDeleteHotspot = async (id: string) => {
    await updateActiveScene(
      (s) => ({ ...s, hotspots: s.hotspots.filter((h) => h.id !== id) }),
      'Đã xóa Hotspot.',
    );
    setSelectedMarker(null);
  };

  const handleUpdatePoi = async (patch: Partial<ScenePoi>) => {
    if (!activePoi) return;
    await updateActiveScene((s) => ({
      ...s,
      pois: s.pois.map((p) => (p.id === activePoi.id ? { ...p, ...patch } : p)),
    }));
  };

  const handleDeletePoi = async (id: string) => {
    await updateActiveScene(
      (s) => ({ ...s, pois: s.pois.filter((p) => p.id !== id) }),
      'Đã xóa Điểm thông tin (POI).',
    );
    setSelectedMarker(null);
  };

  const handleUploadPoiAttachment = async (
    file: File | undefined,
    kind: 'image' | 'audio',
  ) => {
    if (!file || !activePoi) return;
    const saved = await saveMediaAsset({
      tourId: tour.id,
      name: file.name,
      kind,
      blob: file,
      optimizePreset: kind === 'image' ? 'balanced-4k' : undefined,
    });
    if (kind === 'image') {
      await handleUpdatePoi({ imageMediaId: saved.id });
      onNotify('success', 'Đã đính kèm hình ảnh minh họa cho POI.');
    } else {
      await handleUpdatePoi({ audioMediaId: saved.id });
      onNotify('success', 'Đã đính kèm âm thanh thuyết minh cho POI.');
    }
    await onMediaChanged();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Left Column: Scene List & Multi-Upload */}
      <div className="xl:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Danh sách Phòng (Scenes)</h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {sortedScenes.length} phòng 360°
              </p>
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => panoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Đang tải...' : 'Tải ảnh 360°'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setBuilderOpen(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#6C5CE7]/35 bg-[#F4F2FF] hover:bg-[#EAE6FF] px-3 py-2 text-xs font-semibold text-[#4E3ED4] transition-colors whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Ghép nhiều ảnh 2D → 360° (2:1)</span>
          </button>

          {/* Auto-Optimization Quality Preset */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1">
            <label
              htmlFor="pano-opt-preset"
              className="block text-[11px] font-semibold text-slate-700"
            >
              Chế độ tối ưu ảnh khi tải lên
            </label>
            <select
              id="pano-opt-preset"
              value={optimizePreset}
              onChange={(e) => setOptimizePreset(e.target.value as ImageOptimizationPreset)}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#6C5CE7] focus:outline-none"
            >
              {OPTIMIZATION_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <p className="text-[10px] leading-snug text-slate-500">
              {OPTIMIZATION_PRESETS.find((p) => p.id === optimizePreset)?.desc}
            </p>
          </div>

          <input
            ref={panoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => handleUploadPanoramas(e.target.files)}
          />
        </div>

        <div className="p-3 space-y-2 max-h-[620px] overflow-y-auto">
          {sortedScenes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
              <ImagePlus className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="mt-2 text-xs font-semibold text-slate-700">Chưa có ảnh 360° nào</p>
              <p className="mt-1 text-xs text-slate-500">
                Tải sẵn ảnh Equirectangular 2:1 hoặc ghép nhiều ảnh chụp 2D thông thường thành ảnh 360°.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => panoInputRef.current?.click()}
                  className="rounded-lg bg-[#6C5CE7] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#5646D1]"
                >
                  Tải ảnh 360° có sẵn
                </button>
                <button
                  type="button"
                  onClick={() => setBuilderOpen(true)}
                  className="rounded-lg border border-[#6C5CE7]/35 bg-white hover:bg-[#F4F2FF] px-3.5 py-2 text-xs font-semibold text-[#4E3ED4]"
                >
                  Ghép nhiều ảnh 2D → 360°
                </button>
              </div>
            </div>
          ) : (
            sortedScenes.map((scene, idx) => {
              const isSelected = scene.id === activeScene?.id;
              const isDefault = scene.id === tour.defaultSceneId;
              const thumb = sceneThumbUrls[scene.panoramaMediaId];

              return (
                <div
                  key={scene.id}
                  onClick={() => {
                    setSelectedSceneId(scene.id);
                    setSelectedMarker(null);
                  }}
                  className={`rounded-lg border p-2.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#6C5CE7] bg-[#F4F2FF]/70'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex gap-2.5">
                    <div className="relative w-18 h-12 rounded-md overflow-hidden bg-slate-100 shrink-0">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={scene.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">
                          360°
                        </div>
                      )}
                      {isDefault && (
                        <span
                          title="Phòng mặc định"
                          className="absolute top-1 left-1 rounded bg-[#6C5CE7] p-0.5 text-white"
                        >
                          <Home className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        value={scene.title}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleRenameScene(scene.id, e.target.value)}
                        className="w-full text-xs font-semibold text-slate-900 bg-transparent border-b border-transparent focus:border-[#6C5CE7] focus:outline-none truncate"
                        aria-label="Tên phòng"
                      />
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1 tabular-nums">
                        <span>{scene.hotspots.length} hotspot</span>
                        <span aria-hidden="true">·</span>
                        <span>{scene.pois.length} POI</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveScene(scene.id, -1);
                        }}
                        disabled={idx === 0}
                        className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                        title="Di chuyển lên"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveScene(scene.id, 1);
                        }}
                        disabled={idx === sortedScenes.length - 1}
                        className="p-1 rounded hover:bg-slate-100 text-slate-500 disabled:opacity-30"
                        title="Di chuyển xuống"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSetDefaultScene(scene.id);
                        }}
                        className={`p-1 rounded transition-colors ${
                          isDefault
                            ? 'text-[#6C5CE7] bg-[#EAE6FF]'
                            : 'text-slate-500 hover:bg-slate-100'
                        }`}
                        title="Đặt làm phòng mặc định (Ngôi nhà)"
                      >
                        <Home className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteScene(scene.id);
                      }}
                      className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                      title="Xóa phòng"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Center Column: Interactive Visual 360° Editor */}
      <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        {/* Visual Editor Toolbar */}
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setPlacementMode('none')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                placementMode === 'none'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>Xoay & Chọn</span>
            </button>

            <button
              type="button"
              disabled={!activeScene}
              onClick={() =>
                setPlacementMode((m) => (m === 'hotspot' ? 'none' : 'hotspot'))
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                placementMode === 'hotspot'
                  ? 'bg-[#6C5CE7] text-white'
                  : 'bg-[#F4F2FF] text-[#4E3ED4] hover:bg-[#EAE6FF]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>+ Thêm Hotspot</span>
            </button>

            <button
              type="button"
              disabled={!activeScene}
              onClick={() => setPlacementMode((m) => (m === 'poi' ? 'none' : 'poi'))}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                placementMode === 'poi'
                  ? 'bg-amber-500 text-white'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <Info className="w-3.5 h-3.5" />
              <span>+ Thêm POI</span>
            </button>
          </div>

          <button
            type="button"
            disabled={!activeScene}
            onClick={handleSetInitialView}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Crosshair className="w-3.5 h-3.5 text-[#6C5CE7]" />
            <span>Đặt làm góc nhìn mặc định</span>
          </button>
        </div>

        {/* 360° Interactive Canvas */}
        <div className="relative h-[470px] sm:h-[520px] w-full bg-[#0B1120]">
          {activeScene ? (
            <>
              <PanoramaCanvas360
                panoramaUrl={activePanorama.sceneId === activeScene.id ? activePanorama.url : null}
                previewUrl={sceneThumbUrls[activeScene.panoramaMediaId] ?? null}
                prefetchUrls={prefetchUrls}
                nadirUrl={nadirUrl}
                nadirScale={tour.settings.nadirScale}
                initialYaw={activeScene.initialYaw}
                initialPitch={activeScene.initialPitch}
                initialHfov={activeScene.initialHfov || tour.settings.defaultHfov}
                minHfov={tour.settings.minHfov}
                maxHfov={tour.settings.maxHfov}
                autoRotate={false}
                transitionEffect="fade"
                sceneKey={activeScene.id}
                hotspots={activeScene.hotspots}
                pois={activeScene.pois}
                sceneTitleMap={sceneTitleMap}
                selectedMarkerId={selectedMarker?.id ?? null}
                placementMode={placementMode}
                editorMode
                focusRequest={focusRequest}
                onHotspotClick={(hs) =>
                  setSelectedMarker({ kind: 'hotspot', id: hs.id })
                }
                onPoiClick={(poi) => setSelectedMarker({ kind: 'poi', id: poi.id })}
                onPickCoordinates={handlePickCoordinates}
                onCameraChange={setCameraView}
              />

              {/* Subtle center reticle for setting initial view */}
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                <div className="w-6 h-6 rounded-full border border-white/40 flex items-center justify-center">
                  <div className="w-1 h-1 rounded-full bg-white/80" />
                </div>
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 p-8 text-center">
              <Compass className="w-10 h-10 mb-2 opacity-60" />
              <p className="text-sm font-medium text-slate-200">
                Chọn hoặc tải lên một ảnh toàn cảnh 360° để bắt đầu biên tập
              </p>
            </div>
          )}
        </div>

        {/* Bottom Telemetry & Quick Hint Bar */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span>Yaw: {cameraView.yaw}°</span>
            <span>Pitch: {cameraView.pitch}°</span>
            <span>HFOV: {cameraView.hfov}°</span>
          </div>
          <span className="text-slate-500">
            Mẹo: Nhấp đúp trực tiếp lên ảnh 360° để gắn nhanh Hotspot chuyển cảnh.
          </span>
        </div>
      </div>

      {/* Right Column: Inspector Panel for Selected Hotspot / POI or Scene Summary */}
      <div className="xl:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">
            {activeHotspot
              ? 'Thuộc tính Hotspot chuyển cảnh'
              : activePoi
                ? 'Thuộc tính Điểm thông tin (POI)'
                : 'Thông tin Phòng hiện tại'}
          </h2>
        </div>

        <div className="p-4 space-y-4 max-h-[580px] overflow-y-auto">
          {activeHotspot ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nhãn hiển thị
                </label>
                <input
                  type="text"
                  value={activeHotspot.label}
                  onChange={(e) => handleUpdateHotspot({ label: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                  placeholder="Ví dụ: Tiến vào Tòa Đại Bái"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Phòng đích đến
                </label>
                <select
                  value={activeHotspot.targetSceneId}
                  onChange={(e) => handleUpdateHotspot({ targetSceneId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-[#6C5CE7] focus:outline-none"
                >
                  {sortedScenes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} {s.id === activeScene?.id ? '(Phòng hiện tại)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kiểu biểu tượng
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'arrow', label: 'Mũi tên' },
                      { id: 'chevron', label: 'Điều hướng' },
                      { id: 'circle', label: 'Vòng tròn' },
                    ] as Array<{ id: HotspotIconType; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleUpdateHotspot({ iconType: opt.id })}
                      className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                        activeHotspot.iconType === opt.id
                          ? 'border-[#6C5CE7] bg-[#F4F2FF] text-[#4E3ED4]'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Hiệu ứng chuyển cảnh
                </label>
                <select
                  value={activeHotspot.transitionOverride || 'default'}
                  onChange={(e) =>
                    handleUpdateHotspot({
                      transitionOverride: e.target.value as TransitionEffect | 'default',
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-[#6C5CE7] focus:outline-none"
                >
                  <option value="default">Theo cài đặt chung của Tour</option>
                  <option value="fade">Mờ dần (Fade)</option>
                  <option value="zoom">Phóng tới mượt (Zoom)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tọa độ Yaw (°)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={activeHotspot.yaw}
                    onChange={(e) => handleUpdateHotspot({ yaw: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tọa độ Pitch (°)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={activeHotspot.pitch}
                    onChange={(e) => handleUpdateHotspot({ pitch: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedMarker(null)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Đóng bảng
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteHotspot(activeHotspot.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-semibold text-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa Hotspot</span>
                </button>
              </div>
            </>
          ) : activePoi ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tiêu đề điểm thông tin
                </label>
                <input
                  type="text"
                  value={activePoi.title}
                  onChange={(e) => handleUpdatePoi({ title: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Biểu tượng hiển thị
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'info', label: 'Thông tin' },
                      { id: 'photo', label: 'Hình ảnh' },
                      { id: 'audio', label: 'Thuyết minh' },
                    ] as Array<{ id: PoiIconType; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleUpdatePoi({ iconType: opt.id })}
                      className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                        activePoi.iconType === opt.id
                          ? 'border-amber-500 bg-amber-50 text-amber-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mô tả chi tiết
                </label>
                <textarea
                  rows={4}
                  value={activePoi.description}
                  onChange={(e) => handleUpdatePoi({ description: e.target.value })}
                  placeholder="Nhập nội dung thuyết minh lịch sử, kiến trúc hoặc thông số kỹ thuật..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#6C5CE7] focus:outline-none"
                />
              </div>

              {/* Image attachment */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Hình ảnh minh họa
                </label>
                {activePoi.imageMediaId && poiMediaUrls[activePoi.imageMediaId] && (
                  <div className="relative mb-2 rounded-lg overflow-hidden border border-slate-200">
                    <img
                      src={poiMediaUrls[activePoi.imageMediaId]}
                      alt={activePoi.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-28 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdatePoi({ imageMediaId: undefined })}
                      className="absolute top-1.5 right-1.5 rounded bg-slate-900/80 px-2 py-0.5 text-[11px] text-white hover:bg-red-600"
                    >
                      Gỡ ảnh
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => poiImgInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 hover:border-[#6C5CE7] px-3 py-2 text-xs font-medium text-slate-700"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Tải ảnh minh họa (JPG/PNG)</span>
                </button>
                <input
                  ref={poiImgInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadPoiAttachment(e.target.files?.[0], 'image')}
                />
              </div>

              {/* Audio narration attachment */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Âm thanh thuyết minh
                </label>
                {activePoi.audioMediaId && poiMediaUrls[activePoi.audioMediaId] && (
                  <div className="mb-2 space-y-1.5">
                    <audio
                      src={poiMediaUrls[activePoi.audioMediaId]}
                      controls
                      className="w-full h-8"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdatePoi({ audioMediaId: undefined })}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Gỡ tệp thuyết minh
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => poiAudioInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 hover:border-[#6C5CE7] px-3 py-2 text-xs font-medium text-slate-700"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Tải file âm thanh (MP3/WAV)</span>
                </button>
                <input
                  ref={poiAudioInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => handleUploadPoiAttachment(e.target.files?.[0], 'audio')}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Yaw (°)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={activePoi.yaw}
                    onChange={(e) => handleUpdatePoi({ yaw: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pitch (°)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={activePoi.pitch}
                    onChange={(e) => handleUpdatePoi({ pitch: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedMarker(null)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Đóng bảng
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePoi(activePoi.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-semibold text-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa POI</span>
                </button>
              </div>
            </>
          ) : activeScene ? (
            <div className="space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
                <p className="font-semibold text-slate-900">{activeScene.title}</p>
                <p className="text-slate-600 font-mono tabular-nums">
                  Góc nhìn mặc định: Yaw {activeScene.initialYaw}° · Pitch{' '}
                  {activeScene.initialPitch}° · HFOV {activeScene.initialHfov}°
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Hotspots chuyển cảnh ({activeScene.hotspots.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setPlacementMode('hotspot')}
                    className="text-xs font-medium text-[#6C5CE7] hover:underline inline-flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> Thêm
                  </button>
                </div>
                {activeScene.hotspots.length === 0 ? (
                  <p className="text-xs text-slate-500">Chưa có hotspot nào trong phòng này.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeScene.hotspots.map((hs) => (
                      <button
                        key={hs.id}
                        type="button"
                        onClick={() => {
                          setSelectedMarker({ kind: 'hotspot', id: hs.id });
                          setFocusRequest({ yaw: hs.yaw, pitch: hs.pitch, nonce: Date.now() });
                        }}
                        className="w-full text-left rounded-lg border border-slate-200 hover:border-[#6C5CE7] px-3 py-2 transition-colors"
                      >
                        <p className="text-xs font-semibold text-slate-800 truncate">{hs.label}</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          Đích: {sceneTitleMap[hs.targetSceneId] || 'Chưa liên kết'}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Điểm thông tin POI ({activeScene.pois.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setPlacementMode('poi')}
                    className="text-xs font-medium text-amber-700 hover:underline inline-flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> Thêm
                  </button>
                </div>
                {activeScene.pois.length === 0 ? (
                  <p className="text-xs text-slate-500">Chưa có POI nào trong phòng này.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeScene.pois.map((poi) => (
                      <button
                        key={poi.id}
                        type="button"
                        onClick={() => {
                          setSelectedMarker({ kind: 'poi', id: poi.id });
                          setFocusRequest({ yaw: poi.yaw, pitch: poi.pitch, nonce: Date.now() });
                        }}
                        className="w-full text-left rounded-lg border border-slate-200 hover:border-amber-500 px-3 py-2 transition-colors"
                      >
                        <p className="text-xs font-semibold text-slate-800 truncate">{poi.title}</p>
                        <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          Yaw {poi.yaw}° · Pitch {poi.pitch}°
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Hãy tải lên ảnh toàn cảnh 360° ở cột bên trái để bắt đầu biên tập điểm tương tác.
            </p>
          )}
        </div>
      </div>

      {/* 2D-to-360° Equirectangular 2:1 Builder Modal */}
      <PanoramaBuilderModal
        open={builderOpen}
        defaultSceneNumber={tour.scenes.length + 1}
        nadirUrl={nadirUrl}
        nadirScale={tour.settings.nadirScale}
        onClose={() => setBuilderOpen(false)}
        onCreateSceneFromBlob={handleCreateSceneFromStitchedBlob}
      />
    </div>
  );
};
