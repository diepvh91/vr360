import type { TourProject } from '../types/vr';
import { saveMediaAsset, saveTour, slugifyVietnamese } from './indexedDb';

const SAMPLE_ASSETS = {
  sanDinh: '/src/assets/images/pano_san_dinh_1796568750795.jpg',
  daiBai: '/src/assets/images/pano_dai_bai_1796568750899.jpg',
  hauCung: '/src/assets/images/pano_hau_cung_1796568752685.jpg',
  floorplan: '/src/assets/images/floorplan_dinh_co_1796568753126.jpg',
  poiWood: '/src/assets/images/poi_cham_khac_go_1796568753441.jpg',
  nadirEmblem: '/src/assets/images/nadir_heritage_emblem_1796568753506.jpg',
};

/**
 * Generates a gentle looping Vietnamese pentatonic ambient WAV audio blob
 * (pure client-side synthesis, zero external audio files or 404s).
 */
export function createAmbientHeritageWavBlob(durationSeconds = 10): Blob {
  const sampleRate = 22050;
  const numSamples = sampleRate * durationSeconds;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Pentatonic Vietnamese scale frequencies (D4, F4, G4, A4, C5, D5)
  const notes = [
    { time: 0.0, freq: 293.66, dur: 2.2 },
    { time: 1.4, freq: 349.23, dur: 2.0 },
    { time: 2.8, freq: 392.0, dur: 2.2 },
    { time: 4.1, freq: 440.0, dur: 2.4 },
    { time: 5.5, freq: 523.25, dur: 2.1 },
    { time: 6.9, freq: 440.0, dur: 2.0 },
    { time: 8.2, freq: 392.0, dur: 1.8 },
  ];

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    // Soft warm drone pad
    let sample =
      Math.sin(2 * Math.PI * 146.83 * t) * 0.045 +
      Math.sin(2 * Math.PI * 220.0 * t) * 0.03;

    // Gentle plucked zither / chime envelope
    for (const n of notes) {
      const dt = t - n.time;
      if (dt >= 0 && dt < n.dur) {
        const attack = Math.min(1, dt / 0.035);
        const decay = Math.exp(-dt * 1.9);
        const env = attack * decay;
        sample +=
          (Math.sin(2 * Math.PI * n.freq * dt) * 0.14 +
            Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.04) *
          env;
      }
    }

    // Smooth loop fade in/out at edges
    const loopFade = Math.min(1, t / 0.35, (durationSeconds - t) / 0.35);
    const clamped = Math.max(-0.9, Math.min(0.9, sample * loopFade));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Fallback procedural equirectangular canvas generator if an image fetch fails.
 */
export async function createProceduralPanoramaBlob(
  title: string,
  topColor = '#1e293b',
  horizonColor = '#d97706',
  bottomColor = '#334155',
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, topColor);
  grad.addColorStop(0.48, horizonColor);
  grad.addColorStop(0.52, '#78350f');
  grad.addColorStop(1, bottomColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= canvas.width; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, canvas.width / 2, canvas.height / 2 - 20);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? new Blob()), 'image/jpeg', 0.88);
  });
}

async function fetchImageAsBlob(url: string, fallbackTitle: string): Promise<Blob> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (blob.size > 0) return blob;
    throw new Error('Empty blob');
  } catch {
    return createProceduralPanoramaBlob(fallbackTitle);
  }
}

export async function seedSampleHeritageTour(): Promise<TourProject> {
  const tourId = 'tour_dinh_cao_duong_sample';
  const now = new Date().toISOString();

  const [sanDinhBlob, daiBaiBlob, hauCungBlob, floorplanBlob, poiWoodBlob, nadirBlob] =
    await Promise.all([
      fetchImageAsBlob(SAMPLE_ASSETS.sanDinh, 'Sân Đình Cao Dương 360°'),
      fetchImageAsBlob(SAMPLE_ASSETS.daiBai, 'Tòa Đại Bái 360°'),
      fetchImageAsBlob(SAMPLE_ASSETS.hauCung, 'Hậu Cung - Thượng Điện 360°'),
      fetchImageAsBlob(SAMPLE_ASSETS.floorplan, 'Sơ đồ mặt bằng Đình Cao Dương'),
      fetchImageAsBlob(SAMPLE_ASSETS.poiWood, 'Nghệ thuật chạm khắc gỗ thế kỷ XVII'),
      fetchImageAsBlob(SAMPLE_ASSETS.nadirEmblem, 'Biểu trưng Di tích Đình Cao Dương'),
    ]);

  const bgmBlob = createAmbientHeritageWavBlob(10);

  const [
    sanDinhMedia,
    daiBaiMedia,
    hauCungMedia,
    floorplanMedia,
    poiWoodMedia,
    nadirMedia,
    bgmMedia,
  ] = await Promise.all([
    saveMediaAsset({
      id: 'media_sample_san_dinh',
      tourId,
      name: 'pano-san-dinh-cao-duong.jpg',
      kind: 'panorama',
      blob: sanDinhBlob,
    }),
    saveMediaAsset({
      id: 'media_sample_dai_bai',
      tourId,
      name: 'pano-dai-bai-dinh-cao-duong.jpg',
      kind: 'panorama',
      blob: daiBaiBlob,
    }),
    saveMediaAsset({
      id: 'media_sample_hau_cung',
      tourId,
      name: 'pano-hau-cung-dinh-cao-duong.jpg',
      kind: 'panorama',
      blob: hauCungBlob,
    }),
    saveMediaAsset({
      id: 'media_sample_floorplan',
      tourId,
      name: 'so-do-mat-bang-dinh-cao-duong.jpg',
      kind: 'floorplan',
      blob: floorplanBlob,
    }),
    saveMediaAsset({
      id: 'media_sample_poi_wood',
      tourId,
      name: 'cham-khac-go-dinh-cao-duong.jpg',
      kind: 'image',
      blob: poiWoodBlob,
    }),
    saveMediaAsset({
      id: 'media_sample_nadir',
      tourId,
      name: 'bieu-trung-nadir-dinh-cao-duong.jpg',
      kind: 'nadir',
      blob: nadirBlob,
    }),
    saveMediaAsset({
      id: 'media_sample_bgm',
      tourId,
      name: 'nhac-nen-di-san-ngu-cung.wav',
      kind: 'audio',
      blob: bgmBlob,
    }),
  ]);

  const sceneSanDinhId = 'scene_san_dinh';
  const sceneDaiBaiId = 'scene_dai_bai';
  const sceneHauCungId = 'scene_hau_cung';

  const sampleTour: TourProject = {
    id: tourId,
    title: 'Di tích lịch sử văn hóa - Đình Cao Dương',
    slug: 'di-tich-lich-su-van-hoa-dinh-cao-duong',
    category: 'Di tích lịch sử',
    author: 'Ban Quản lý Di sản Văn hóa',
    description:
      'Chuyến tham quan thực tế ảo 360° toàn cảnh kiến trúc nghệ thuật Đình Cao Dương — ngôi đình cổ tiêu biểu vùng đồng bằng Bắc Bộ với kết cấu hình chữ Đinh, mái đao cong mềm mại và nghệ thuật chạm khắc gỗ thời Lê Trung Hưng.',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 6).toISOString(),
    updatedAt: now,
    views: 1284,
    avgDurationSec: 218,
    defaultSceneId: sceneSanDinhId,
    thumbnailMediaId: sanDinhMedia.id,
    settings: {
      autoRotate: true,
      autoRotateSpeed: 1.8,
      transitionEffect: 'zoom',
      defaultHfov: 78,
      minHfov: 42,
      maxHfov: 105,
      logoMediaId: nadirMedia.id,
      nadirMediaId: nadirMedia.id,
      nadirScale: 0.24,
      bgmMediaId: bgmMedia.id,
      bgmVolume: 0.45,
    },
    floorplan: {
      enabled: true,
      mediaId: floorplanMedia.id,
      title: 'Mặt bằng tổng thể kiến trúc chữ Đinh',
    },
    galleryMediaIds: [sanDinhMedia.id, daiBaiMedia.id, hauCungMedia.id, poiWoodMedia.id],
    scenes: [
      {
        id: sceneSanDinhId,
        title: 'Sân Đình & Chính diện',
        order: 0,
        panoramaMediaId: sanDinhMedia.id,
        initialYaw: 0,
        initialPitch: 2,
        initialHfov: 78,
        floorplanPin: { x: 50, y: 29, radarOffset: 180 },
        hotspots: [
          {
            id: 'hs_san_to_daibai',
            yaw: 0,
            pitch: -6,
            targetSceneId: sceneDaiBaiId,
            label: 'Tiến vào Tòa Đại Bái',
            iconType: 'arrow',
            transitionOverride: 'default',
          },
        ],
        pois: [
          {
            id: 'poi_mai_dao',
            yaw: -26,
            pitch: 14,
            title: 'Hệ mái đao cong & Đầu rồng gốm',
            description:
              'Mái đình lợp ngói mũi hài cổ truyền, bốn góc đao uốn cong vút thanh thoát tạo cảm giác nhẹ nhàng cho khối kiến trúc gỗ lim đồ sộ. Bờ nóc đắp lưỡng long chầu nguyệt theo phong cách nghệ thuật thế kỷ XVII.',
            iconType: 'info',
            imageMediaId: sanDinhMedia.id,
          },
          {
            id: 'poi_cay_da',
            yaw: 48,
            pitch: 6,
            title: 'Cây đa cổ thụ & Sân gạch Bát Tràng',
            description:
              'Không gian sân đình lát gạch Bát Tràng cổ rộng rãi là nơi tổ chức lễ hội làng truyền thống, rước kiệu và các sinh hoạt văn hóa cộng đồng qua nhiều thế hệ.',
            iconType: 'photo',
            imageMediaId: poiWoodMedia.id,
          },
        ],
      },
      {
        id: sceneDaiBaiId,
        title: 'Tòa Đại Bái (Trung Đình)',
        order: 1,
        panoramaMediaId: daiBaiMedia.id,
        initialYaw: 4,
        initialPitch: 0,
        initialHfov: 76,
        floorplanPin: { x: 50, y: 56, radarOffset: 180 },
        hotspots: [
          {
            id: 'hs_daibai_to_haucung',
            yaw: 2,
            pitch: -5,
            targetSceneId: sceneHauCungId,
            label: 'Vào Hậu Cung (Thượng Điện)',
            iconType: 'arrow',
            transitionOverride: 'default',
          },
          {
            id: 'hs_daibai_to_san',
            yaw: 178,
            pitch: -8,
            targetSceneId: sceneSanDinhId,
            label: 'Quay ra Sân Đình',
            iconType: 'chevron',
            transitionOverride: 'fade',
          },
        ],
        pois: [
          {
            id: 'poi_cham_khac',
            yaw: -32,
            pitch: 16,
            title: 'Mảng chạm khắc gỗ thời Lê Trung Hưng',
            description:
              'Các vì kèo, cốn nách và đầu dư trong Tòa Đại Bái được chạm bong kênh tinh xảo với đề tài rồng ổ, phượng vũ, tiên cưỡi rồng và hoa lá cách điệu trên chất liệu gỗ lim xanh nguyên khối.',
            iconType: 'photo',
            imageMediaId: poiWoodMedia.id,
            audioMediaId: bgmMedia.id,
          },
          {
            id: 'poi_hoanh_phi',
            yaw: 24,
            pitch: 12,
            title: 'Hệ thống Hoành phi & Câu đối sơn son thếp vàng',
            description:
              'Gian giữa treo đại tự cổ ca ngợi công đức Thành hoàng làng, hai bên hàng cột cái ốp câu đối chữ Hán sơn son thếp vàng vẫn giữ nguyên nét bút uy nghiêm.',
            iconType: 'info',
            imageMediaId: daiBaiMedia.id,
          },
        ],
      },
      {
        id: sceneHauCungId,
        title: 'Hậu Cung (Thượng Điện)',
        order: 2,
        panoramaMediaId: hauCungMedia.id,
        initialYaw: 0,
        initialPitch: 1,
        initialHfov: 74,
        floorplanPin: { x: 50, y: 78, radarOffset: 180 },
        hotspots: [
          {
            id: 'hs_haucung_to_daibai',
            yaw: 176,
            pitch: -7,
            targetSceneId: sceneDaiBaiId,
            label: 'Trở ra Tòa Đại Bái',
            iconType: 'arrow',
            transitionOverride: 'default',
          },
        ],
        pois: [
          {
            id: 'poi_nhang_an',
            yaw: 0,
            pitch: 2,
            title: 'Khám thờ & Long ngai Thành hoàng làng',
            description:
              'Khu vực linh thiêng nhất của Đình Cao Dương, đặt hương án chạm tứ linh, bộ đỉnh đồng cổ và ngai thờ sơn son thếp vàng được bảo tồn nguyên vẹn qua nhiều đợt trùng tu.',
            iconType: 'audio',
            imageMediaId: hauCungMedia.id,
            audioMediaId: bgmMedia.id,
          },
        ],
      },
    ],
  };

  return saveTour(sampleTour);
}

export function createNewTourTemplate(input: {
  title: string;
  category: string;
  author: string;
  description: string;
}): TourProject {
  const now = new Date().toISOString();
  const id = `tour_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    title: input.title.trim(),
    slug: slugifyVietnamese(input.title.trim()) || id,
    category: input.category || 'Di tích lịch sử',
    author: input.author.trim() || 'Quản trị viên VR360',
    description: input.description.trim(),
    createdAt: now,
    updatedAt: now,
    views: 0,
    avgDurationSec: 0,
    defaultSceneId: '',
    settings: {
      autoRotate: false,
      autoRotateSpeed: 1.5,
      transitionEffect: 'fade',
      defaultHfov: 78,
      minHfov: 40,
      maxHfov: 105,
      nadirScale: 0.24,
      bgmVolume: 0.5,
    },
    floorplan: {
      enabled: false,
      title: 'Sơ đồ mặt bằng',
    },
    galleryMediaIds: [],
    scenes: [],
  };
}

export const TOUR_CATEGORIES = [
  'Di tích lịch sử',
  'Bảo tàng & Triển lãm',
  'Du lịch & Danh thắng',
  'Bất động sản & Kiến trúc',
  'Khách sạn & Nghỉ dưỡng',
  'Giáo dục & Trường học',
  'Khác',
];
