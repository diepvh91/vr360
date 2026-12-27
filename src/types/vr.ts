export type HotspotIconType = 'arrow' | 'circle' | 'chevron';
export type PoiIconType = 'info' | 'photo' | 'audio';
export type TransitionEffect = 'fade' | 'zoom';
export type MediaKind = 'panorama' | 'image' | 'audio' | 'logo' | 'nadir' | 'floorplan';

export interface SceneHotspot {
  id: string;
  yaw: number; // degrees -180..180
  pitch: number; // degrees -90..90
  targetSceneId: string;
  label: string;
  iconType: HotspotIconType;
  transitionOverride?: TransitionEffect | 'default';
}

export interface ScenePoi {
  id: string;
  yaw: number;
  pitch: number;
  title: string;
  description: string;
  iconType: PoiIconType;
  imageMediaId?: string;
  audioMediaId?: string;
}

export interface FloorplanPin {
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  radarOffset: number; // degrees 0..360 calibration
}

export interface TourScene {
  id: string;
  title: string;
  order: number;
  panoramaMediaId: string;
  initialYaw: number;
  initialPitch: number;
  initialHfov: number;
  floorplanPin?: FloorplanPin;
  hotspots: SceneHotspot[];
  pois: ScenePoi[];
}

export interface TourSettings {
  autoRotate: boolean;
  autoRotateSpeed: number; // degrees per second
  transitionEffect: TransitionEffect;
  defaultHfov: number;
  minHfov: number;
  maxHfov: number;
  logoMediaId?: string;
  nadirMediaId?: string;
  nadirScale: number; // 0.1..0.5
  bgmMediaId?: string;
  bgmVolume: number; // 0..1
}

export interface TourFloorplan {
  enabled: boolean;
  mediaId?: string;
  title?: string;
}

export interface TourProject {
  id: string;
  title: string;
  slug: string;
  category: string;
  author: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  views: number;
  avgDurationSec: number;
  defaultSceneId: string;
  thumbnailMediaId?: string;
  settings: TourSettings;
  floorplan: TourFloorplan;
  galleryMediaIds: string[];
  scenes: TourScene[];
}

export interface MediaAssetRecord {
  id: string;
  tourId?: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  size: number;
  originalSize?: number;
  width?: number;
  height?: number;
  blob: Blob;
  thumbBlob?: Blob;
  createdAt: string;
}

export interface MediaAssetMeta {
  id: string;
  tourId?: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  size: number;
  originalSize?: number;
  width?: number;
  height?: number;
  hasThumb?: boolean;
  createdAt: string;
}

export type CmsPageId =
  | 'dashboard'
  | 'statistics'
  | 'tours'
  | 'scenes'
  | 'hotspots'
  | 'pois'
  | 'floorplan'
  | 'settings'
  | 'media-images'
  | 'media-audio'
  | 'publish';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface TourBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  app: 'VR360 Studio';
  tour: TourProject;
  media: Array<{
    id: string;
    name: string;
    kind: MediaKind;
    mimeType: string;
    size: number;
    createdAt: string;
    dataUrl: string;
  }>;
}
