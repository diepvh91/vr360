import type { MediaAssetMeta, MediaAssetRecord, MediaKind, TourProject } from '../types/vr';
import {
  generateThumbnailBlob,
  optimizeImageForStorage,
  replaceFileExtension,
  type ImageOptimizationPreset,
} from '../utils/imageOptimizer';

const DB_NAME = 'vr360_studio_db';
const DB_VERSION = 1;
const STORE_TOURS = 'tours';
const STORE_MEDIA = 'media';

/** Keep at most 18 full-resolution Object URLs in memory simultaneously (LRU). */
const MAX_FULL_URL_CACHE = 18;
const fullUrlCache = new Map<string, string>();
/** Dedicated cache for tiny (~15-25KB) thumbnails used in lists and bottom strips. */
const thumbUrlCache = new Map<string, string>();

let dbPromise: Promise<IDBDatabase> | null = null;

function touchLruFullUrl(id: string, url: string): void {
  if (fullUrlCache.has(id)) {
    fullUrlCache.delete(id);
  }
  fullUrlCache.set(id, url);

  while (fullUrlCache.size > MAX_FULL_URL_CACHE) {
    const oldestKey = fullUrlCache.keys().next().value;
    if (!oldestKey || oldestKey === id) break;
    const oldUrl = fullUrlCache.get(oldestKey);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    fullUrlCache.delete(oldestKey);
  }
}

export function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_TOURS)) {
        db.createObjectStore(STORE_TOURS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
        mediaStore.createIndex('kind', 'kind', { unique: false });
        mediaStore.createIndex('tourId', 'tourId', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Không thể khởi tạo cơ sở dữ liệu IndexedDB.'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Giao dịch IndexedDB bị hủy.'));
  });
}

export async function getAllTours(): Promise<TourProject[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TOURS, 'readonly');
  const rows = await reqToPromise(tx.objectStore(STORE_TOURS).getAll());
  return (rows as TourProject[]).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

export async function saveTour(tour: TourProject): Promise<TourProject> {
  const updated: TourProject = {
    ...tour,
    updatedAt: new Date().toISOString(),
  };
  const db = await openDatabase();
  const tx = db.transaction(STORE_TOURS, 'readwrite');
  tx.objectStore(STORE_TOURS).put(updated);
  await txDone(tx);
  return updated;
}

export async function deleteTourById(tourId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TOURS, 'readwrite');
  tx.objectStore(STORE_TOURS).delete(tourId);
  await txDone(tx);
}

export interface SaveMediaResult extends MediaAssetMeta {
  savedPercent: number;
}

export async function saveMediaAsset(params: {
  id?: string;
  tourId?: string;
  name: string;
  kind: MediaKind;
  blob: Blob;
  optimizePreset?: ImageOptimizationPreset;
}): Promise<SaveMediaResult> {
  const id = params.id ?? `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let finalBlob = params.blob;
  let finalName = params.name;
  let thumbBlob: Blob | undefined;
  let width: number | undefined;
  let height: number | undefined;
  const originalSize = params.blob.size;
  let savedPercent = 0;

  const isImage = params.kind !== 'audio' && (params.blob.type.startsWith('image/') || !params.blob.type);

  if (isImage) {
    try {
      // Only compress when an optimizePreset is supplied (or auto-thumb without touching blob if omitted)
      const preset: ImageOptimizationPreset = params.optimizePreset ?? 'original';
      const opt = await optimizeImageForStorage(params.blob, {
        preset,
        preferWebp: true,
        thumbMaxWidth: 360,
      });
      finalBlob = opt.blob;
      thumbBlob = opt.thumbBlob;
      width = opt.width;
      height = opt.height;
      savedPercent = opt.savedPercent;
      if (preset !== 'original' && opt.mimeType !== params.blob.type) {
        finalName = replaceFileExtension(params.name, opt.mimeType);
      }
    } catch {
      // Fall back gracefully to raw blob if canvas decode fails
      finalBlob = params.blob;
    }
  }

  const record: MediaAssetRecord = {
    id,
    tourId: params.tourId,
    name: finalName,
    kind: params.kind,
    mimeType: finalBlob.type || 'application/octet-stream',
    size: finalBlob.size,
    originalSize,
    width,
    height,
    blob: finalBlob,
    thumbBlob,
    createdAt: new Date().toISOString(),
  };

  const db = await openDatabase();
  const tx = db.transaction(STORE_MEDIA, 'readwrite');
  tx.objectStore(STORE_MEDIA).put(record);
  await txDone(tx);

  // Invalidate stale cached URLs if overwritten
  if (fullUrlCache.has(id)) {
    URL.revokeObjectURL(fullUrlCache.get(id)!);
    fullUrlCache.delete(id);
  }
  if (thumbUrlCache.has(id)) {
    URL.revokeObjectURL(thumbUrlCache.get(id)!);
    thumbUrlCache.delete(id);
  }

  return {
    id: record.id,
    tourId: record.tourId,
    name: record.name,
    kind: record.kind,
    mimeType: record.mimeType,
    size: record.size,
    originalSize: record.originalSize,
    width: record.width,
    height: record.height,
    hasThumb: Boolean(record.thumbBlob),
    createdAt: record.createdAt,
    savedPercent,
  };
}

export async function getMediaRecord(id: string): Promise<MediaAssetRecord | undefined> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_MEDIA, 'readonly');
  return reqToPromise(tx.objectStore(STORE_MEDIA).get(id));
}

export async function getAllMediaMeta(): Promise<MediaAssetMeta[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_MEDIA, 'readonly');
  const records = (await reqToPromise(tx.objectStore(STORE_MEDIA).getAll())) as MediaAssetRecord[];
  return records
    .map((r) => ({
      id: r.id,
      tourId: r.tourId,
      name: r.name,
      kind: r.kind,
      mimeType: r.mimeType,
      size: r.size,
      originalSize: r.originalSize,
      width: r.width,
      height: r.height,
      hasThumb: Boolean(r.thumbBlob),
      createdAt: r.createdAt,
    }))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function deleteMediaAsset(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_MEDIA, 'readwrite');
  tx.objectStore(STORE_MEDIA).delete(id);
  await txDone(tx);

  if (fullUrlCache.has(id)) {
    URL.revokeObjectURL(fullUrlCache.get(id)!);
    fullUrlCache.delete(id);
  }
  if (thumbUrlCache.has(id)) {
    URL.revokeObjectURL(thumbUrlCache.get(id)!);
    thumbUrlCache.delete(id);
  }
}

/**
 * Retrieves full-resolution Object URL backed by an LRU cache (max 18 active blobs)
 * so high-res 4K/8K panoramas do not accumulate unbounded RAM.
 */
export async function getMediaObjectUrl(id: string | undefined): Promise<string | null> {
  if (!id) return null;
  if (fullUrlCache.has(id)) {
    const existing = fullUrlCache.get(id)!;
    touchLruFullUrl(id, existing);
    return existing;
  }
  const record = await getMediaRecord(id);
  if (!record?.blob) return null;
  const url = URL.createObjectURL(record.blob);
  touchLruFullUrl(id, url);
  return url;
}

/**
 * Retrieves lightweight (~15-25KB) thumbnail Object URL for UI lists, tour cards,
 * media grids, and VR bottom thumbnail strips. Lazily creates & persists thumbBlob
 * for legacy records that predate thumbnail support.
 */
export async function getMediaThumbnailUrl(id: string | undefined): Promise<string | null> {
  if (!id) return null;
  if (thumbUrlCache.has(id)) {
    return thumbUrlCache.get(id)!;
  }
  const record = await getMediaRecord(id);
  if (!record?.blob) return null;

  if (record.kind === 'audio') {
    return getMediaObjectUrl(id);
  }

  let tBlob = record.thumbBlob;
  if (!tBlob) {
    try {
      const generated = await generateThumbnailBlob(record.blob, 360);
      tBlob = generated.thumbBlob;
      // Persist lazily back to IndexedDB so future loads never regenerate
      const db = await openDatabase();
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).put({
        ...record,
        thumbBlob: tBlob,
        width: record.width ?? generated.width,
        height: record.height ?? generated.height,
      });
    } catch {
      tBlob = record.blob;
    }
  }

  const url = URL.createObjectURL(tBlob);
  thumbUrlCache.set(id, url);
  return url;
}

export async function preloadMediaUrls(ids: Array<string | undefined>): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const result: Record<string, string> = {};
  await Promise.all(
    uniqueIds.map(async (id) => {
      const url = await getMediaObjectUrl(id);
      if (url) result[id] = url;
    }),
  );
  return result;
}

export async function preloadThumbnailUrls(
  ids: Array<string | undefined>,
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const result: Record<string, string> = {};
  await Promise.all(
    uniqueIds.map(async (id) => {
      const url = await getMediaThumbnailUrl(id);
      if (url) result[id] = url;
    }),
  );
  return result;
}

export function getCachedMediaUrl(id: string | undefined): string | undefined {
  if (!id) return undefined;
  return fullUrlCache.get(id);
}

export async function getTotalStorageBytes(): Promise<number> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_MEDIA, STORE_TOURS], 'readonly');
  const mediaRecords = (await reqToPromise(tx.objectStore(STORE_MEDIA).getAll())) as MediaAssetRecord[];
  const tours = (await reqToPromise(tx.objectStore(STORE_TOURS).getAll())) as TourProject[];

  const mediaBytes = mediaRecords.reduce(
    (sum, item) => sum + (item.size || item.blob?.size || 0) + (item.thumbBlob?.size || 0),
    0,
  );
  const metadataBytes = new Blob([JSON.stringify(tours)]).size;
  return mediaBytes + metadataBytes;
}

export function collectTourMediaIds(tour: TourProject): string[] {
  const ids = new Set<string>();
  if (tour.thumbnailMediaId) ids.add(tour.thumbnailMediaId);
  if (tour.settings.logoMediaId) ids.add(tour.settings.logoMediaId);
  if (tour.settings.nadirMediaId) ids.add(tour.settings.nadirMediaId);
  if (tour.settings.bgmMediaId) ids.add(tour.settings.bgmMediaId);
  if (tour.floorplan.mediaId) ids.add(tour.floorplan.mediaId);
  tour.galleryMediaIds.forEach((id) => ids.add(id));
  tour.scenes.forEach((scene) => {
    if (scene.panoramaMediaId) ids.add(scene.panoramaMediaId);
    scene.pois.forEach((poi) => {
      if (poi.imageMediaId) ids.add(poi.imageMediaId);
      if (poi.audioMediaId) ids.add(poi.audioMediaId);
    });
  });
  return Array.from(ids);
}

export async function cleanupUnusedMedia(activeTours: TourProject[], candidateIds: string[]): Promise<void> {
  const stillReferenced = new Set<string>();
  activeTours.forEach((t) => {
    collectTourMediaIds(t).forEach((id) => stillReferenced.add(id));
  });

  for (const id of candidateIds) {
    if (!stillReferenced.has(id)) {
      await deleteMediaAsset(id);
    }
  }
}

export async function cloneTourWithMedia(source: TourProject): Promise<TourProject> {
  const now = new Date().toISOString();
  const newTourId = `tour_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const mediaIds = collectTourMediaIds(source);
  const idMap = new Map<string, string>();

  for (const oldId of mediaIds) {
    const rec = await getMediaRecord(oldId);
    if (rec) {
      const saved = await saveMediaAsset({
        tourId: newTourId,
        name: rec.name,
        kind: rec.kind,
        blob: rec.blob,
      });
      idMap.set(oldId, saved.id);
    }
  }

  const mapMedia = (id?: string) => (id ? idMap.get(id) ?? id : undefined);

  const sceneIdMap = new Map<string, string>();
  source.scenes.forEach((s, idx) => {
    sceneIdMap.set(s.id, `scene_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`);
  });

  const clonedScenes = source.scenes.map((scene) => ({
    ...scene,
    id: sceneIdMap.get(scene.id)!,
    panoramaMediaId: mapMedia(scene.panoramaMediaId) || scene.panoramaMediaId,
    floorplanPin: scene.floorplanPin ? { ...scene.floorplanPin } : undefined,
    hotspots: scene.hotspots.map((hs, i) => ({
      ...hs,
      id: `hs_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      targetSceneId: sceneIdMap.get(hs.targetSceneId) ?? hs.targetSceneId,
    })),
    pois: scene.pois.map((poi, i) => ({
      ...poi,
      id: `poi_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      imageMediaId: mapMedia(poi.imageMediaId),
      audioMediaId: mapMedia(poi.audioMediaId),
    })),
  }));

  const clonedTour: TourProject = {
    ...source,
    id: newTourId,
    title: `${source.title} (Bản sao)`,
    slug: `${source.slug}-ban-sao-${Date.now().toString().slice(-4)}`,
    createdAt: now,
    updatedAt: now,
    views: 0,
    defaultSceneId: sceneIdMap.get(source.defaultSceneId) ?? clonedScenes[0]?.id ?? '',
    thumbnailMediaId: mapMedia(source.thumbnailMediaId),
    settings: {
      ...source.settings,
      logoMediaId: mapMedia(source.settings.logoMediaId),
      nadirMediaId: mapMedia(source.settings.nadirMediaId),
      bgmMediaId: mapMedia(source.settings.bgmMediaId),
    },
    floorplan: {
      ...source.floorplan,
      mediaId: mapMedia(source.floorplan.mediaId),
    },
    galleryMediaIds: source.galleryMediaIds.map((id) => mapMedia(id) || id),
    scenes: clonedScenes,
  };

  return saveTour(clonedTour);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Không thể chuyển đổi tệp sang Base64.'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] ?? '';
  const body = parts[1] ?? '';
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function slugifyVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
