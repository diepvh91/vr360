import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Images,
  LayoutGrid,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getMediaObjectUrl,
  preloadMediaUrls,
  preloadThumbnailUrls,
} from '../../db/indexedDb';
import type { SceneHotspot, ScenePoi, TourProject, TransitionEffect } from '../../types/vr';
import { CameraViewState, PanoramaCanvas360 } from './PanoramaCanvas360';

interface VrViewerModalProps {
  tour: TourProject;
  initialSceneId?: string;
  onExit: () => void;
  showExitToCms?: boolean;
}

export const VrViewerModal: React.FC<VrViewerModalProps> = ({
  tour,
  initialSceneId,
  onExit,
  showExitToCms = true,
}) => {
  const sortedScenes = useMemo(
    () => [...tour.scenes].sort((a, b) => a.order - b.order),
    [tour.scenes],
  );

  const [activeSceneId, setActiveSceneId] = useState<string>(
    initialSceneId || tour.defaultSceneId || sortedScenes[0]?.id || '',
  );
  const [transitionEffect, setTransitionEffect] = useState<TransitionEffect>(
    tour.settings.transitionEffect,
  );
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [sceneThumbUrls, setSceneThumbUrls] = useState<Record<string, string>>({});
  const [activePanorama, setActivePanorama] = useState<{ sceneId: string; url: string | null }>({
    sceneId: '',
    url: null,
  });
  const [prefetchUrls, setPrefetchUrls] = useState<string[]>([]);
  const [autoRotate, setAutoRotate] = useState<boolean>(tour.settings.autoRotate);
  const [bgmPlaying, setBgmPlaying] = useState<boolean>(false);
  const [gyroEnabled, setGyroEnabled] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [showThumbs, setShowThumbs] = useState<boolean>(true);
  const [showFloorplan, setShowFloorplan] = useState<boolean>(
    Boolean(tour.floorplan.enabled && tour.floorplan.mediaId),
  );
  const [selectedPoi, setSelectedPoi] = useState<ScenePoi | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [cameraView, setCameraView] = useState<CameraViewState>({
    yaw: 0,
    pitch: 0,
    hfov: tour.settings.defaultHfov,
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);

  const activeScene = useMemo(
    () => sortedScenes.find((s) => s.id === activeSceneId) ?? sortedScenes[0] ?? null,
    [sortedScenes, activeSceneId],
  );

  const sceneTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    sortedScenes.forEach((s) => {
      map[s.id] = s.title;
    });
    return map;
  }, [sortedScenes]);

  // 1. Load core UI assets (logo, nadir, BGM, floorplan) + tiny thumbnails (~15KB each) for all scenes
  useEffect(() => {
    let active = true;
    const coreIds: Array<string | undefined> = [
      tour.settings.logoMediaId,
      tour.settings.nadirMediaId,
      tour.settings.bgmMediaId,
      tour.floorplan.mediaId,
    ];
    const scenePanoIds = tour.scenes.map((s) => s.panoramaMediaId);

    Promise.all([preloadMediaUrls(coreIds), preloadThumbnailUrls(scenePanoIds)]).then(
      ([coreUrls, thumbUrls]) => {
        if (!active) return;
        setMediaUrls((prev) => ({ ...prev, ...coreUrls }));
        setSceneThumbUrls(thumbUrls);
      },
    );

    return () => {
      active = false;
    };
  }, [tour]);

  // 2. Lazy-load full-res panorama for active scene + prefetch up to 3 hotspot-linked neighbor scenes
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
          .map((h) => sortedScenes.find((s) => s.id === h.targetSceneId)?.panoramaMediaId)
          .filter((id): id is string => Boolean(id && id !== activeScene.panoramaMediaId)),
      ),
    ).slice(0, 3);

    if (neighborMediaIds.length > 0) {
      preloadMediaUrls(neighborMediaIds).then((urls) => {
        if (active) setPrefetchUrls(Object.values(urls));
      });
    } else {
      setPrefetchUrls([]);
    }

    return () => {
      active = false;
    };
  }, [activeScene, sortedScenes]);

  // 3. Lazy-load POI image/audio strictly when a POI modal is opened
  useEffect(() => {
    let active = true;
    if (!selectedPoi) return;
    const needed = [selectedPoi.imageMediaId, selectedPoi.audioMediaId].filter(
      (id): id is string => Boolean(id && !mediaUrls[id]),
    );
    if (needed.length === 0) return;
    preloadMediaUrls(needed).then((urls) => {
      if (active) setMediaUrls((prev) => ({ ...prev, ...urls }));
    });
    return () => {
      active = false;
    };
  }, [selectedPoi]);

  // 4. Lazy-load Gallery images only when the user opens the Photo Gallery modal
  useEffect(() => {
    let active = true;
    if (galleryIndex === null || tour.galleryMediaIds.length === 0) return;
    const needed = tour.galleryMediaIds.filter((id) => !mediaUrls[id]);
    if (needed.length === 0) return;
    preloadMediaUrls(needed).then((urls) => {
      if (active) setMediaUrls((prev) => ({ ...prev, ...urls }));
    });
    return () => {
      active = false;
    };
  }, [galleryIndex, tour.galleryMediaIds]);

  // Sync BGM playback
  useEffect(() => {
    const audio = bgmAudioRef.current;
    if (!audio) return;
    audio.volume = tour.settings.bgmVolume ?? 0.45;
    if (bgmPlaying) {
      audio.play().catch(() => setBgmPlaying(false));
    } else {
      audio.pause();
    }
  }, [bgmPlaying, tour.settings.bgmVolume, mediaUrls[tour.settings.bgmMediaId ?? '']]);

  // Fullscreen listener & H keyboard shortcut for Zen mode
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedPoi) setSelectedPoi(null);
        else if (galleryIndex !== null) setGalleryIndex(null);
      } else if (e.key.toLowerCase() === 'h' && !selectedPoi && galleryIndex === null) {
        setDockCollapsed((prev) => !prev);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedPoi, galleryIndex]);

  const handleSceneSwitch = (sceneId: string, override?: TransitionEffect | 'default') => {
    if (sceneId === activeSceneId) return;
    setSelectedPoi(null);
    setTransitionEffect(
      override && override !== 'default' ? override : tour.settings.transitionEffect,
    );
    setActiveSceneId(sceneId);
  };

  const handleHotspotClick = (hs: SceneHotspot) => {
    if (hs.targetSceneId) {
      handleSceneSwitch(hs.targetSceneId, hs.transitionOverride);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const toggleGyro = async () => {
    const DevOrient = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (!gyroEnabled && DevOrient && typeof DevOrient.requestPermission === 'function') {
      try {
        const res = await DevOrient.requestPermission();
        if (res === 'granted') setGyroEnabled(true);
      } catch {
        setGyroEnabled(false);
      }
    } else {
      setGyroEnabled((prev) => !prev);
    }
  };

  const logoUrl = tour.settings.logoMediaId ? mediaUrls[tour.settings.logoMediaId] : null;
  const nadirUrl = tour.settings.nadirMediaId ? mediaUrls[tour.settings.nadirMediaId] : null;
  const bgmUrl = tour.settings.bgmMediaId ? mediaUrls[tour.settings.bgmMediaId] : null;
  const floorplanUrl =
    tour.floorplan.enabled && tour.floorplan.mediaId ? mediaUrls[tour.floorplan.mediaId] : null;
  const galleryUrls = tour.galleryMediaIds.map((id) => mediaUrls[id]).filter(Boolean);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 w-screen h-screen bg-[#0B1120] text-white overflow-hidden"
    >
      {/* Hidden BGM Audio Element */}
      {bgmUrl && <audio ref={bgmAudioRef} src={bgmUrl} loop preload="auto" />}

      {/* 360° WebGL Viewport */}
      {activeScene ? (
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
          autoRotate={autoRotate}
          autoRotateSpeed={tour.settings.autoRotateSpeed}
          gyroEnabled={gyroEnabled}
          transitionEffect={transitionEffect}
          sceneKey={activeScene.id}
          hotspots={activeScene.hotspots}
          pois={activeScene.pois}
          sceneTitleMap={sceneTitleMap}
          onHotspotClick={handleHotspotClick}
          onPoiClick={(poi) => setSelectedPoi(poi)}
          onCameraChange={setCameraView}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="text-lg font-semibold">Tour này chưa có phòng 360° nào</p>
          <p className="text-sm text-slate-400">
            Vui lòng quay lại trình quản trị và tải lên ít nhất một ảnh toàn cảnh 360°.
          </p>
          {showExitToCms && (
            <button
              type="button"
              onClick={onExit}
              className="rounded-lg bg-[#6C5CE7] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5646D1] transition-colors"
            >
              Quay lại Quản trị
            </button>
          )}
        </div>
      )}

      {/* Top-Left Brand Logo & Active Scene Title (No backdrop-blur over WebGL) */}
      <div className="pointer-events-auto absolute top-4 left-4 z-30 flex items-center gap-3 rounded-xl bg-slate-950/85 border border-white/15 px-3.5 py-2.5 shadow-xl max-w-[min(440px,calc(100vw-130px))]">
        {logoUrl && (
          <img
            src={logoUrl}
            alt={tour.title}
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-lg object-cover border border-white/15 shrink-0"
          />
        )}
        <div className="min-w-0">
          <h1 className="text-sm font-bold text-white truncate">{tour.title}</h1>
          <div className="flex items-center gap-2 text-xs text-slate-300 mt-0.5">
            <span className="truncate">{activeScene?.title ?? 'Chưa chọn phòng'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
              {Math.round(cameraView.yaw)}° / {Math.round(cameraView.pitch)}°
            </span>
          </div>
        </div>
      </div>

      {/* Top-Right Quick Exit Button (CMS Return) */}
      {showExitToCms && (
        <button
          type="button"
          onClick={onExit}
          className="pointer-events-auto absolute top-4 right-4 z-30 inline-flex items-center gap-2 rounded-lg bg-slate-950/85 hover:bg-slate-900 border border-white/15 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại Quản trị</span>
        </button>
      )}

      {/* Interactive Floorplan Radar Mini-map (when toggled open) */}
      {floorplanUrl && showFloorplan && (
        <div className="pointer-events-auto absolute top-18 right-4 z-30 w-64 sm:w-72 rounded-xl bg-slate-950/90 border border-white/15 p-3 shadow-2xl">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-white truncate">
              {tour.floorplan.title || 'Sơ đồ mặt bằng'}
            </span>
            <button
              type="button"
              onClick={() => setShowFloorplan(false)}
              className="p-1 rounded hover:bg-white/10 text-slate-300"
              aria-label="Ẩn sơ đồ"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="relative w-full rounded-lg overflow-hidden bg-slate-900 border border-white/10">
            <img
              src={floorplanUrl}
              alt="Sơ đồ mặt bằng"
              referrerPolicy="no-referrer"
              className="w-full h-auto block"
            />
            {/* Live Radar Cone on active scene pin */}
            {activeScene?.floorplanPin && (
              <svg
                viewBox="0 0 100 100"
                className="pointer-events-none absolute w-16 h-16"
                style={{
                  left: `${activeScene.floorplanPin.x}%`,
                  top: `${activeScene.floorplanPin.y}%`,
                  transform: `translate(-50%, -50%) rotate(${
                    cameraView.yaw + (activeScene.floorplanPin.radarOffset || 0)
                  }deg)`,
                }}
              >
                <path
                  d="M50,50 L20,6 A48,48 0 0,1 80,6 Z"
                  fill="rgba(245, 158, 11, 0.42)"
                  stroke="rgba(251, 191, 36, 0.75)"
                  strokeWidth="1.2"
                />
              </svg>
            )}
            {/* Interactive Scene Pins */}
            {sortedScenes.map((scene) => {
              if (!scene.floorplanPin) return null;
              const isCurrent = scene.id === activeScene?.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => handleSceneSwitch(scene.id)}
                  title={scene.title}
                  style={{
                    left: `${scene.floorplanPin.x}%`,
                    top: `${scene.floorplanPin.y}%`,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow transition-transform hover:scale-125 ${
                    isCurrent ? 'bg-amber-500 scale-125' : 'bg-[#6C5CE7]'
                  }`}
                />
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Nhấn vào điểm đánh dấu trên sơ đồ để di chuyển nhanh giữa các phòng.
          </p>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2.5 max-w-[min(940px,94vw)] w-full px-2">
        {/* Collapse / Expand Cinema Mode Toggle */}
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-slate-950/85 hover:bg-slate-900 border border-white/15 px-3 py-1 text-[11px] font-medium text-slate-200 shadow-lg transition-colors"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Hiện điều khiển</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Thu gọn HUD</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <>
            {/* Collapsible Scene Thumbnails Strip */}
            {showThumbs && sortedScenes.length > 0 && (
              <div className="pointer-events-auto flex items-center gap-2 overflow-x-auto max-w-full rounded-xl bg-slate-950/88 border border-white/15 p-2 shadow-2xl">
                {sortedScenes.map((scene) => {
                  const thumb = sceneThumbUrls[scene.panoramaMediaId];
                  const isCurrent = scene.id === activeScene?.id;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => handleSceneSwitch(scene.id)}
                      className={`group relative w-28 sm:w-32 h-16 rounded-lg overflow-hidden border-2 shrink-0 transition-all ${
                        isCurrent
                          ? 'border-[#8B7CF8] ring-2 ring-[#6C5CE7]/40'
                          : 'border-white/15 hover:border-white/50'
                      }`}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={scene.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-slate-800 flex items-center justify-center text-[10px] text-slate-400">
                          360°
                        </div>
                      )}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-2 py-1 text-left">
                        <span className="block text-[11px] font-medium text-white truncate">
                          {scene.title}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Compact Control Bar */}
            <div className="pointer-events-auto flex items-center justify-center flex-wrap gap-1.5 rounded-xl bg-slate-950/90 border border-white/15 px-3 py-2 shadow-2xl">
              <button
                type="button"
                onClick={() => setShowThumbs((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  showThumbs
                    ? 'bg-[#6C5CE7] text-white'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Phòng ({sortedScenes.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  autoRotate
                    ? 'bg-[#6C5CE7] text-white'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Tự động xoay</span>
              </button>

              {bgmUrl && (
                <button
                  type="button"
                  onClick={() => setBgmPlaying((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    bgmPlaying
                      ? 'bg-[#6C5CE7] text-white'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {bgmPlaying ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>{bgmPlaying ? 'Tắt nhạc nền' : 'Bật nhạc nền'}</span>
                </button>
              )}

              {floorplanUrl && (
                <button
                  type="button"
                  onClick={() => setShowFloorplan((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    showFloorplan
                      ? 'bg-[#6C5CE7] text-white'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Sơ đồ</span>
                </button>
              )}

              {tour.galleryMediaIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setGalleryIndex(0)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  <Images className="w-3.5 h-3.5" />
                  <span>Thư viện ({tour.galleryMediaIds.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleGyro}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  gyroEnabled
                    ? 'bg-[#6C5CE7] text-white'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
                title="Bật/tắt cảm biến con quay hồi chuyển trên thiết bị di động"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Cảm biến</span>
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span>{isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* POI Information Popup Modal */}
      {selectedPoi && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          onClick={() => setSelectedPoi(null)}
        >
          <div
            className="w-full max-w-lg max-h-[86vh] overflow-y-auto rounded-2xl bg-slate-900 border border-white/15 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-amber-400">Điểm thông tin di tích</p>
                <h2 className="text-lg font-bold text-white mt-1">{selectedPoi.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPoi(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedPoi.imageMediaId && mediaUrls[selectedPoi.imageMediaId] && (
              <div className="mt-4 rounded-xl overflow-hidden border border-white/10 bg-slate-950">
                <img
                  src={mediaUrls[selectedPoi.imageMediaId]}
                  alt={selectedPoi.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-64 object-cover"
                />
              </div>
            )}

            <p className="mt-4 text-sm leading-relaxed text-slate-200 whitespace-pre-line">
              {selectedPoi.description || 'Chưa có mô tả chi tiết cho điểm thông tin này.'}
            </p>

            {selectedPoi.audioMediaId && mediaUrls[selectedPoi.audioMediaId] && (
              <div className="mt-4 rounded-xl bg-slate-950 border border-white/10 p-3">
                <p className="text-xs font-medium text-slate-300 mb-2">Âm thanh thuyết minh</p>
                <audio
                  src={mediaUrls[selectedPoi.audioMediaId]}
                  controls
                  className="w-full h-9"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Photo Gallery Modal */}
      {galleryIndex !== null && tour.galleryMediaIds.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/88 p-4"
          onClick={() => setGalleryIndex(null)}
        >
          <div
            className="relative w-full max-w-4xl rounded-2xl bg-slate-900 border border-white/15 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="text-sm font-semibold text-white">
                Bộ sưu tập hình ảnh — {tour.title}
                <span className="ml-2 font-mono text-xs text-slate-400 tabular-nums">
                  ({galleryIndex + 1}/{tour.galleryMediaIds.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setGalleryIndex(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative mt-4 flex items-center justify-center bg-slate-950 rounded-xl overflow-hidden min-h-[300px] max-h-[68vh]">
              {galleryUrls[galleryIndex] ? (
                <img
                  src={galleryUrls[galleryIndex]}
                  alt={`Ảnh thư viện ${galleryIndex + 1}`}
                  referrerPolicy="no-referrer"
                  className="max-h-[66vh] w-auto object-contain"
                />
              ) : (
                <div className="py-20 text-xs text-slate-400">Đang tải hình ảnh chất lượng cao...</div>
              )}
              {tour.galleryMediaIds.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setGalleryIndex(
                        (galleryIndex - 1 + tour.galleryMediaIds.length) %
                          tour.galleryMediaIds.length,
                      )
                    }
                    className="absolute left-3 p-2.5 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-white/15 text-white"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGalleryIndex((galleryIndex + 1) % tour.galleryMediaIds.length)
                    }
                    className="absolute right-3 p-2.5 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-white/15 text-white"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
