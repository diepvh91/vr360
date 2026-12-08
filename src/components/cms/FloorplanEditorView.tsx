import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, MapPin, RotateCw, Trash2, Upload } from 'lucide-react';
import { preloadMediaUrls, saveMediaAsset } from '../../db/indexedDb';
import type { TourProject } from '../../types/vr';

interface FloorplanEditorViewProps {
  tour: TourProject;
  onUpdateTour: (updated: TourProject, toast?: string) => Promise<void>;
  onMediaChanged: () => Promise<void>;
}

export const FloorplanEditorView: React.FC<FloorplanEditorViewProps> = ({
  tour,
  onUpdateTour,
  onMediaChanged,
}) => {
  const sortedScenes = useMemo(
    () => [...tour.scenes].sort((a, b) => a.order - b.order),
    [tour.scenes],
  );
  const [selectedSceneId, setSelectedSceneId] = useState<string>(sortedScenes[0]?.id || '');
  const [floorplanUrl, setFloorplanUrl] = useState<string | null>(null);
  const [draggingPinSceneId, setDraggingPinSceneId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!tour.scenes.some((s) => s.id === selectedSceneId)) {
      setSelectedSceneId(sortedScenes[0]?.id || '');
    }
  }, [tour.id, sortedScenes]);

  useEffect(() => {
    let active = true;
    if (!tour.floorplan.mediaId) {
      setFloorplanUrl(null);
      return;
    }
    preloadMediaUrls([tour.floorplan.mediaId]).then((urls) => {
      if (active) setFloorplanUrl(urls[tour.floorplan.mediaId!] ?? null);
    });
    return () => {
      active = false;
    };
  }, [tour.floorplan.mediaId]);

  const selectedScene = sortedScenes.find((s) => s.id === selectedSceneId) ?? null;

  const handleUploadFloorplan = async (file: File | undefined) => {
    if (!file) return;
    const saved = await saveMediaAsset({
      tourId: tour.id,
      name: file.name,
      kind: 'floorplan',
      blob: file,
    });
    await onUpdateTour(
      {
        ...tour,
        floorplan: {
          ...tour.floorplan,
          enabled: true,
          mediaId: saved.id,
        },
      },
      'Đã tải lên ảnh sơ đồ mặt bằng mới.',
    );
    await onMediaChanged();
  };

  const updatePinForScene = async (
    sceneId: string,
    x: number,
    y: number,
    radarOffset?: number,
  ) => {
    const clampedX = Math.max(2, Math.min(98, Math.round(x * 10) / 10));
    const clampedY = Math.max(2, Math.min(98, Math.round(y * 10) / 10));

    const nextTour: TourProject = {
      ...tour,
      scenes: tour.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        return {
          ...s,
          floorplanPin: {
            x: clampedX,
            y: clampedY,
            radarOffset: radarOffset ?? s.floorplanPin?.radarOffset ?? 180,
          },
        };
      }),
    };
    await onUpdateTour(nextTour);
  };

  const handleStageClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!selectedScene || !stageRef.current || draggingPinSceneId) return;
    const rect = stageRef.current.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    await updatePinForScene(selectedScene.id, xPct, yPct);
  };

  const handlePointerMoveStage = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingPinSceneId || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    await updatePinForScene(draggingPinSceneId, xPct, yPct);
  };

  const handleUpdateRadarOffset = async (offset: number) => {
    if (!selectedScene?.floorplanPin) return;
    await updatePinForScene(
      selectedScene.id,
      selectedScene.floorplanPin.x,
      selectedScene.floorplanPin.y,
      offset,
    );
  };

  const handleRemovePin = async (sceneId: string) => {
    const nextTour: TourProject = {
      ...tour,
      scenes: tour.scenes.map((s) =>
        s.id === sceneId ? { ...s, floorplanPin: undefined } : s,
      ),
    };
    await onUpdateTour(nextTour, 'Đã gỡ vị trí phòng khỏi sơ đồ mặt bằng.');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Main Floorplan Stage */}
      <div className="xl:col-span-8 rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[200px]">
            <input
              type="text"
              value={tour.floorplan.title || ''}
              onChange={(e) =>
                onUpdateTour({
                  ...tour,
                  floorplan: { ...tour.floorplan, title: e.target.value },
                })
              }
              placeholder="Tiêu đề sơ đồ mặt bằng..."
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-[#6C5CE7] focus:outline-none w-full max-w-xs"
            />
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={tour.floorplan.enabled}
                onChange={(e) =>
                  onUpdateTour({
                    ...tour,
                    floorplan: { ...tour.floorplan, enabled: e.target.checked },
                  })
                }
                className="accent-[#6C5CE7] w-4 h-4 rounded"
              />
              <span>Hiển thị trên Trình xem VR</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Tải ảnh sơ đồ</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleUploadFloorplan(e.target.files?.[0])}
          />
        </div>

        <div className="p-5 bg-slate-50">
          {floorplanUrl ? (
            <div className="space-y-3">
              <div
                ref={stageRef}
                onClick={handleStageClick}
                onPointerMove={handlePointerMoveStage}
                onPointerUp={() => setDraggingPinSceneId(null)}
                onPointerLeave={() => setDraggingPinSceneId(null)}
                className="relative mx-auto max-w-3xl rounded-xl overflow-hidden border border-slate-300 bg-white shadow-sm cursor-crosshair select-none"
              >
                <img
                  src={floorplanUrl}
                  alt="Sơ đồ mặt bằng kiến trúc"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-auto block pointer-events-none"
                />

                {/* Render live Radar Cone on currently selected scene */}
                {selectedScene?.floorplanPin && (
                  <svg
                    viewBox="0 0 100 100"
                    className="pointer-events-none absolute w-24 h-24"
                    style={{
                      left: `${selectedScene.floorplanPin.x}%`,
                      top: `${selectedScene.floorplanPin.y}%`,
                      transform: `translate(-50%, -50%) rotate(${
                        selectedScene.initialYaw + selectedScene.floorplanPin.radarOffset
                      }deg)`,
                    }}
                  >
                    <path
                      d="M50,50 L20,6 A48,48 0 0,1 80,6 Z"
                      fill="rgba(108, 92, 231, 0.32)"
                      stroke="rgba(108, 92, 231, 0.85)"
                      strokeWidth="1.4"
                    />
                  </svg>
                )}

                {/* Draggable Pins */}
                {sortedScenes.map((scene, index) => {
                  if (!scene.floorplanPin) return null;
                  const isSelected = scene.id === selectedSceneId;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedSceneId(scene.id);
                        setDraggingPinSceneId(scene.id);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSceneId(scene.id);
                      }}
                      style={{
                        left: `${scene.floorplanPin.x}%`,
                        top: `${scene.floorplanPin.y}%`,
                      }}
                      className={`group absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-white shadow-md flex items-center justify-center text-[11px] font-bold text-white cursor-move transition-transform ${
                        isSelected
                          ? 'bg-amber-500 scale-115 ring-4 ring-amber-400/35 z-20'
                          : 'bg-[#6C5CE7] hover:scale-110 z-10'
                      }`}
                      title={scene.title}
                    >
                      {index + 1}
                      <span className="pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white shadow">
                        {scene.title}
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-600 text-center">
                Chọn một phòng ở danh sách bên phải rồi <strong>nhấp lên sơ đồ</strong> để gắn vị trí, hoặc <strong>kéo thả trực tiếp</strong> chấm tròn để tinh chỉnh.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white py-16 px-6 text-center">
              <MapPin className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="mt-3 text-sm font-semibold text-slate-800">
                Chưa có ảnh Sơ đồ mặt bằng cho Tour này
              </p>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                Tải lên bản vẽ mặt bằng (JPG/PNG) để ghim vị trí các phòng và hiển thị nón radar xoay theo góc nhìn thực tế trong Trình xem 360°.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-xs font-semibold text-white"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Tải ảnh sơ đồ mặt bằng</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Scene Pin Assignment & Radar Calibration */}
      <div className="xl:col-span-4 rounded-xl bg-white border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-slate-900">
            Ghim phòng & Hiệu chuẩn Radar
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chọn phòng cần định vị và xoay góc hướng Bắc của radar
          </p>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-2 max-h-[340px] overflow-y-auto">
            {sortedScenes.length === 0 ? (
              <p className="text-xs text-slate-500">
                Tour chưa có phòng 360° nào. Vui lòng thêm phòng trước.
              </p>
            ) : (
              sortedScenes.map((scene, idx) => {
                const isSelected = scene.id === selectedSceneId;
                return (
                  <div
                    key={scene.id}
                    onClick={() => setSelectedSceneId(scene.id)}
                    className={`rounded-lg border p-3 cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'border-[#6C5CE7] bg-[#F4F2FF]/75'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        <span className="font-mono text-slate-400 mr-1.5">
                          {idx + 1}.
                        </span>
                        {scene.title}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                        {scene.floorplanPin
                          ? `Đã ghim (${scene.floorplanPin.x}%, ${scene.floorplanPin.y}%)`
                          : 'Chưa gắn vị trí trên sơ đồ'}
                      </p>
                    </div>
                    {scene.floorplanPin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemovePin(scene.id);
                        }}
                        className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600"
                        title="Gỡ ghim phòng này"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {selectedScene?.floorplanPin && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-[#6C5CE7]" />
                  <span>Góc xoay nón Radar (Hướng Bắc)</span>
                </span>
                <span className="font-mono tabular-nums font-semibold text-[#4E3ED4]">
                  {selectedScene.floorplanPin.radarOffset}°
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={360}
                step={5}
                value={selectedScene.floorplanPin.radarOffset}
                onChange={(e) => handleUpdateRadarOffset(Number(e.target.value))}
                className="w-full accent-[#6C5CE7]"
              />
              <button
                type="button"
                onClick={() => handleUpdateRadarOffset(180)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Đặt lại góc mặc định (180°)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
