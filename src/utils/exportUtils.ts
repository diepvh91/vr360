import {
  blobToDataUrl,
  collectTourMediaIds,
  dataUrlToBlob,
  getMediaRecord,
  saveMediaAsset,
  saveTour,
} from '../db/indexedDb';
import type { TourBackupPayload, TourProject } from '../types/vr';

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function exportTourToJson(tour: TourProject): Promise<void> {
  const mediaIds = collectTourMediaIds(tour);
  const mediaEntries: TourBackupPayload['media'] = [];

  for (const id of mediaIds) {
    const record = await getMediaRecord(id);
    if (!record) continue;
    const dataUrl = await blobToDataUrl(record.blob);
    mediaEntries.push({
      id: record.id,
      name: record.name,
      kind: record.kind,
      mimeType: record.mimeType,
      size: record.size,
      createdAt: record.createdAt,
      dataUrl,
    });
  }

  const payload: TourBackupPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'VR360 Studio',
    tour,
    media: mediaEntries,
  };

  const jsonBlob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerFileDownload(jsonBlob, `${tour.slug || tour.id}-backup.json`);
}

export async function importTourFromJsonFile(file: File): Promise<TourProject> {
  const text = await file.text();
  let parsed: TourBackupPayload;
  try {
    parsed = JSON.parse(text) as TourBackupPayload;
  } catch {
    throw new Error('Tệp JSON không đúng định dạng hoặc bị lỗi cú pháp.');
  }

  if (!parsed || !parsed.tour || !Array.isArray(parsed.tour.scenes)) {
    throw new Error('Tệp sao lưu không chứa cấu trúc dữ liệu Tour VR360 hợp lệ.');
  }

  const newTourId = `tour_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const mediaIdMap = new Map<string, string>();

  if (Array.isArray(parsed.media)) {
    for (const entry of parsed.media) {
      if (!entry.dataUrl) continue;
      const blob = dataUrlToBlob(entry.dataUrl, entry.mimeType);
      const saved = await saveMediaAsset({
        tourId: newTourId,
        name: entry.name || 'imported-asset',
        kind: entry.kind || 'image',
        blob,
      });
      mediaIdMap.set(entry.id, saved.id);
    }
  }

  const mapMedia = (id?: string) => (id ? mediaIdMap.get(id) ?? id : undefined);
  const src = parsed.tour;

  const sceneIdMap = new Map<string, string>();
  src.scenes.forEach((s, idx) => {
    sceneIdMap.set(s.id, `scene_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`);
  });

  const importedTour: TourProject = {
    ...src,
    id: newTourId,
    title: `${src.title} (Đã nhập)`,
    slug: `${src.slug || 'tour'}-${Date.now().toString().slice(-4)}`,
    createdAt: src.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    defaultSceneId: sceneIdMap.get(src.defaultSceneId) ?? sceneIdMap.get(src.scenes[0]?.id ?? '') ?? '',
    thumbnailMediaId: mapMedia(src.thumbnailMediaId),
    settings: {
      ...src.settings,
      logoMediaId: mapMedia(src.settings.logoMediaId),
      nadirMediaId: mapMedia(src.settings.nadirMediaId),
      bgmMediaId: mapMedia(src.settings.bgmMediaId),
    },
    floorplan: {
      ...src.floorplan,
      mediaId: mapMedia(src.floorplan?.mediaId),
    },
    galleryMediaIds: (src.galleryMediaIds || []).map((id) => mapMedia(id) || id),
    scenes: src.scenes.map((scene) => ({
      ...scene,
      id: sceneIdMap.get(scene.id)!,
      panoramaMediaId: mapMedia(scene.panoramaMediaId) || scene.panoramaMediaId,
      hotspots: (scene.hotspots || []).map((hs, i) => ({
        ...hs,
        id: `hs_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        targetSceneId: sceneIdMap.get(hs.targetSceneId) ?? hs.targetSceneId,
      })),
      pois: (scene.pois || []).map((poi, i) => ({
        ...poi,
        id: `poi_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        imageMediaId: mapMedia(poi.imageMediaId),
        audioMediaId: mapMedia(poi.audioMediaId),
      })),
    })),
  };

  return saveTour(importedTour);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Packages the entire active tour (scenes, panoramas, hotspots, POIs, floorplan,
 * logo, nadir, gallery, BGM and POI narration audio as embedded base64)
 * into a single self-contained standalone .html file powered by Three.js CDN.
 */
export async function exportTourToStandaloneHtml(tour: TourProject): Promise<void> {
  const mediaIds = collectTourMediaIds(tour);
  const mediaMap: Record<string, string> = {};

  for (const id of mediaIds) {
    const rec = await getMediaRecord(id);
    if (!rec) continue;
    mediaMap[id] = await blobToDataUrl(rec.blob);
  }

  const safeJson = JSON.stringify({ tour, mediaMap }).replace(/<\/script/gi, '<\\/script');

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${escapeHtml(tour.title)} — Tour 360° Độc lập</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #0b1120; color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    #viewer { position: fixed; inset: 0; cursor: grab; touch-action: none; }
    #viewer:active { cursor: grabbing; }
    #fade-mask { position: fixed; inset: 0; background: #000; opacity: 0; pointer-events: none; transition: opacity 360ms ease; z-index: 15; }
    .top-brand { position: fixed; top: 18px; left: 18px; z-index: 25; display: flex; align-items: center; gap: 12px; background: rgba(15,23,42,0.78); border: 1px solid rgba(255,255,255,0.14); padding: 10px 16px; border-radius: 14px; max-width: min(420px, calc(100vw - 36px)); }
    .top-brand img { width: 42px; height: 42px; border-radius: 10px; object-fit: cover; flex-shrink: 0; }
    .top-brand h1 { font-size: 15px; font-weight: 700; line-height: 1.25; }
    .top-brand p { font-size: 12px; color: #cbd5e1; margin-top: 2px; }
    #markers-layer { position: fixed; inset: 0; pointer-events: none; z-index: 20; overflow: hidden; }
    .marker-btn { position: absolute; transform: translate(-50%, -50%); pointer-events: auto; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: transform 160ms ease; }
    .marker-btn:hover { transform: translate(-50%, -50%) scale(1.12); }
    .hs-btn { width: 46px; height: 46px; border-radius: 999px; background: rgba(108, 92, 231, 0.92); color: #fff; border: 2px solid #fff; box-shadow: 0 8px 24px rgba(0,0,0,0.45); font-size: 18px; font-weight: 700; }
    .hs-btn::before { content: ""; position: absolute; inset: -2px; border-radius: 999px; border: 2px solid rgba(255,255,255,0.85); animation: pulse 2s infinite; }
    @keyframes pulse { 0% { transform: scale(1); opacity: 0.9; } 75% { transform: scale(1.85); opacity: 0; } 100% { transform: scale(1.85); opacity: 0; } }
    .poi-btn { width: 38px; height: 38px; border-radius: 999px; background: rgba(245, 158, 11, 0.94); color: #fff; border: 2px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,0.4); font-size: 15px; font-weight: 700; }
    .marker-tip { position: absolute; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%); background: rgba(15,23,42,0.92); color: #fff; padding: 4px 10px; border-radius: 6px; font-size: 12px; white-space: nowrap; pointer-events: none; border: 1px solid rgba(255,255,255,0.12); }
    .dock-wrap { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 30; display: flex; flex-direction: column; align-items: center; gap: 10px; max-width: min(920px, 94vw); }
    .thumbs { display: flex; gap: 8px; overflow-x: auto; padding: 8px; background: rgba(15,23,42,0.82); border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; max-width: 92vw; }
    .thumb { position: relative; width: 112px; height: 64px; border-radius: 8px; overflow: hidden; border: 2px solid transparent; cursor: pointer; flex-shrink: 0; background: #1e293b; }
    .thumb.active { border-color: #8b7cf8; }
    .thumb img { width: 100%; height: 100%; object-fit: cover; }
    .thumb span { position: absolute; inset: auto 0 0 0; padding: 3px 6px; font-size: 11px; background: linear-gradient(transparent, rgba(0,0,0,0.85)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
    .controls { display: flex; align-items: center; gap: 6px; padding: 7px 12px; background: rgba(15,23,42,0.88); border: 1px solid rgba(255,255,255,0.14); border-radius: 999px; flex-wrap: wrap; justify-content: center; }
    .ctrl-btn { background: transparent; color: #e2e8f0; border: 1px solid rgba(255,255,255,0.12); border-radius: 999px; padding: 6px 12px; font-size: 12px; cursor: pointer; white-space: nowrap; }
    .ctrl-btn.on { background: #6c5ce7; color: #fff; border-color: #6c5ce7; }
    .modal-bg { position: fixed; inset: 0; background: rgba(2,6,23,0.72); z-index: 40; display: none; align-items: center; justify-content: center; padding: 20px; }
    .modal-bg.open { display: flex; }
    .modal-card { width: min(560px, 100%); max-height: 86vh; overflow-y: auto; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 16px; padding: 20px; }
    .modal-card img { width: 100%; max-height: 280px; object-fit: cover; border-radius: 10px; margin: 12px 0; }
    .modal-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .close-btn { background: rgba(255,255,255,0.1); color: #fff; border: none; border-radius: 8px; padding: 6px 12px; cursor: pointer; }
    .floorplan-box { position: fixed; top: 18px; right: 18px; width: 250px; background: rgba(15,23,42,0.88); border: 1px solid rgba(255,255,255,0.15); border-radius: 14px; padding: 10px; z-index: 26; display: none; }
    .floorplan-box.open { display: block; }
    .fp-stage { position: relative; width: 100%; border-radius: 8px; overflow: hidden; margin-top: 6px; }
    .fp-stage img { width: 100%; display: block; }
    .fp-pin { position: absolute; width: 14px; height: 14px; border-radius: 999px; background: #6c5ce7; border: 2px solid #fff; transform: translate(-50%, -50%); cursor: pointer; }
    .fp-pin.active { background: #f59e0b; transform: translate(-50%, -50%) scale(1.25); }
    .fp-radar { position: absolute; width: 54px; height: 54px; transform: translate(-50%, -50%); pointer-events: none; }
  </style>
</head>
<body>
  <div id="viewer"></div>
  <div id="fade-mask"></div>
  <div id="markers-layer"></div>

  <div class="top-brand">
    <img id="brand-logo" alt="Logo" style="display:none" />
    <div>
      <h1 id="tour-title"></h1>
      <p id="scene-title"></p>
    </div>
  </div>

  <div id="floorplan-box" class="floorplan-box">
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600">
      <span>Sơ đồ mặt bằng</span>
      <button class="close-btn" id="close-fp" style="padding:2px 8px;font-size:11px">Ẩn</button>
    </div>
    <div class="fp-stage" id="fp-stage">
      <img id="fp-img" alt="Sơ đồ mặt bằng" />
      <svg id="fp-radar" class="fp-radar" viewBox="0 0 100 100"><path d="M50,50 L25,8 A48,48 0 0,1 75,8 Z" fill="rgba(245,158,11,0.45)" /></svg>
    </div>
  </div>

  <div class="dock-wrap">
    <div id="thumbs" class="thumbs"></div>
    <div class="controls">
      <button class="ctrl-btn on" id="btn-thumbs">Danh sách phòng</button>
      <button class="ctrl-btn" id="btn-rotate">Tự động xoay</button>
      <button class="ctrl-btn" id="btn-bgm" style="display:none">Nhạc nền</button>
      <button class="ctrl-btn" id="btn-fp" style="display:none">Sơ đồ</button>
      <button class="ctrl-btn" id="btn-fs">Toàn màn hình</button>
    </div>
  </div>

  <div id="poi-modal" class="modal-bg">
    <div class="modal-card">
      <div class="modal-head">
        <h2 id="poi-title" style="font-size:18px;font-weight:700"></h2>
        <button class="close-btn" id="poi-close">Đóng</button>
      </div>
      <img id="poi-img" alt="" style="display:none" />
      <p id="poi-desc" style="font-size:14px;line-height:1.65;color:#cbd5e1;margin-top:8px;white-space:pre-line"></p>
      <audio id="poi-audio" controls style="width:100%;margin-top:14px;display:none"></audio>
    </div>
  </div>

  <audio id="bgm-audio" loop></audio>

  <script src="https://unpkg.com/three@0.170.0/build/three.min.js"></script>
  <script>
    const PAYLOAD = ${safeJson};
    const { tour, mediaMap } = PAYLOAD;

    document.getElementById('tour-title').textContent = tour.title;
    if (tour.settings.logoMediaId && mediaMap[tour.settings.logoMediaId]) {
      const logo = document.getElementById('brand-logo');
      logo.src = mediaMap[tour.settings.logoMediaId];
      logo.style.display = 'block';
    }

    let currentScene = tour.scenes.find(s => s.id === tour.defaultSceneId) || tour.scenes[0];
    let yaw = currentScene ? currentScene.initialYaw : 0;
    let pitch = currentScene ? currentScene.initialPitch : 0;
    let hfov = currentScene ? (currentScene.initialHfov || tour.settings.defaultHfov || 78) : 78;
    let autoRotate = Boolean(tour.settings.autoRotate);
    let dragging = false, startX = 0, startY = 0, startYaw = 0, startPitch = 0;

    const container = document.getElementById('viewer');
    const markersLayer = document.getElementById('markers-layer');
    const fadeMask = document.getElementById('fade-mask');

    if (typeof THREE === 'undefined') {
      container.innerHTML = '<div style="display:flex;height:100%;align-items:center;justify-content:center;padding:24px;text-align:center"><div><h2>Cần kết nối Internet lần đầu để tải thư viện Three.js CDN</h2><p style="margin-top:8px;color:#94a3b8">Dữ liệu ảnh 360° đã được nhúng sẵn trong tệp HTML này.</p></div></div>';
    } else {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(hfov, window.innerWidth / window.innerHeight, 0.1, 1000);
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      const sphereGeo = new THREE.SphereGeometry(500, 64, 32);
      sphereGeo.scale(-1, 1, 1);
      const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const sphere = new THREE.Mesh(sphereGeo, sphereMat);
      scene.add(sphere);

      let nadirMesh = null;
      if (tour.settings.nadirMediaId && mediaMap[tour.settings.nadirMediaId]) {
        const nadirTex = new THREE.TextureLoader().load(mediaMap[tour.settings.nadirMediaId]);
        nadirTex.colorSpace = THREE.SRGBColorSpace;
        const radius = 500 * Math.tan((tour.settings.nadirScale || 0.24) * 0.6);
        nadirMesh = new THREE.Mesh(
          new THREE.CircleGeometry(radius, 48),
          new THREE.MeshBasicMaterial({ map: nadirTex, transparent: true })
        );
        nadirMesh.position.set(0, -490, 0);
        nadirMesh.rotation.x = -Math.PI / 2;
        scene.add(nadirMesh);
      }

      const loader = new THREE.TextureLoader();
      let markerNodes = [];

      function yawPitchToVec3(yDeg, pDeg, r = 460) {
        const phi = THREE.MathUtils.degToRad(90 - pDeg);
        const theta = THREE.MathUtils.degToRad(yDeg);
        return new THREE.Vector3(
          r * Math.sin(phi) * Math.sin(theta),
          r * Math.cos(phi),
          -r * Math.sin(phi) * Math.cos(theta)
        );
      }

      function renderMarkers() {
        markersLayer.innerHTML = '';
        markerNodes = [];
        if (!currentScene) return;

        currentScene.hotspots.forEach(hs => {
          const btn = document.createElement('button');
          btn.className = 'marker-btn hs-btn';
          btn.innerHTML = '<span>↑</span><span class="marker-tip">' + (hs.label || 'Chuyển phòng') + '</span>';
          btn.onclick = () => loadScene(hs.targetSceneId);
          markersLayer.appendChild(btn);
          markerNodes.push({ el: btn, pos: yawPitchToVec3(hs.yaw, hs.pitch) });
        });

        currentScene.pois.forEach(poi => {
          const btn = document.createElement('button');
          btn.className = 'marker-btn poi-btn';
          btn.innerHTML = '<span>i</span><span class="marker-tip">' + poi.title + '</span>';
          btn.onclick = () => openPoi(poi);
          markersLayer.appendChild(btn);
          markerNodes.push({ el: btn, pos: yawPitchToVec3(poi.yaw, poi.pitch) });
        });
      }

      function loadScene(sceneId) {
        const next = tour.scenes.find(s => s.id === sceneId);
        if (!next) return;
        fadeMask.style.opacity = '1';
        setTimeout(() => {
          currentScene = next;
          yaw = next.initialYaw || 0;
          pitch = next.initialPitch || 0;
          hfov = next.initialHfov || tour.settings.defaultHfov || 78;
          camera.fov = hfov;
          camera.updateProjectionMatrix();
          document.getElementById('scene-title').textContent = next.title;
          const imgUrl = mediaMap[next.panoramaMediaId];
          if (imgUrl) {
            loader.load(imgUrl, (tex) => {
              tex.colorSpace = THREE.SRGBColorSpace;
              if (sphereMat.map) sphereMat.map.dispose();
              sphereMat.map = tex;
              sphereMat.needsUpdate = true;
              fadeMask.style.opacity = '0';
            });
          } else {
            fadeMask.style.opacity = '0';
          }
          renderMarkers();
          renderThumbs();
          renderFloorplanPins();
        }, 260);
      }

      function renderThumbs() {
        const wrap = document.getElementById('thumbs');
        wrap.innerHTML = '';
        tour.scenes.forEach(s => {
          const btn = document.createElement('button');
          btn.className = 'thumb' + (currentScene && s.id === currentScene.id ? ' active' : '');
          btn.innerHTML = '<img src="' + (mediaMap[s.panoramaMediaId] || '') + '" alt="" /><span>' + s.title + '</span>';
          btn.onclick = () => loadScene(s.id);
          wrap.appendChild(btn);
        });
      }

      function openPoi(poi) {
        document.getElementById('poi-title').textContent = poi.title;
        document.getElementById('poi-desc').textContent = poi.description || '';
        const img = document.getElementById('poi-img');
        if (poi.imageMediaId && mediaMap[poi.imageMediaId]) {
          img.src = mediaMap[poi.imageMediaId];
          img.style.display = 'block';
        } else {
          img.style.display = 'none';
        }
        const audio = document.getElementById('poi-audio');
        if (poi.audioMediaId && mediaMap[poi.audioMediaId]) {
          audio.src = mediaMap[poi.audioMediaId];
          audio.style.display = 'block';
        } else {
          audio.pause();
          audio.style.display = 'none';
        }
        document.getElementById('poi-modal').classList.add('open');
      }

      document.getElementById('poi-close').onclick = () => {
        document.getElementById('poi-audio').pause();
        document.getElementById('poi-modal').classList.remove('open');
      };

      // Floorplan
      const fpBox = document.getElementById('floorplan-box');
      const fpBtn = document.getElementById('btn-fp');
      const fpRadar = document.getElementById('fp-radar');
      if (tour.floorplan && tour.floorplan.enabled && tour.floorplan.mediaId && mediaMap[tour.floorplan.mediaId]) {
        document.getElementById('fp-img').src = mediaMap[tour.floorplan.mediaId];
        fpBtn.style.display = 'inline-block';
        fpBtn.onclick = () => {
          fpBox.classList.toggle('open');
          fpBtn.classList.toggle('on', fpBox.classList.contains('open'));
        };
        document.getElementById('close-fp').onclick = () => {
          fpBox.classList.remove('open');
          fpBtn.classList.remove('on');
        };
      }

      function renderFloorplanPins() {
        const stage = document.getElementById('fp-stage');
        stage.querySelectorAll('.fp-pin').forEach(el => el.remove());
        tour.scenes.forEach(s => {
          if (!s.floorplanPin) return;
          const pin = document.createElement('button');
          pin.className = 'fp-pin' + (currentScene && s.id === currentScene.id ? ' active' : '');
          pin.style.left = s.floorplanPin.x + '%';
          pin.style.top = s.floorplanPin.y + '%';
          pin.title = s.title;
          pin.onclick = () => loadScene(s.id);
          stage.appendChild(pin);
        });
      }

      // Controls
      const btnRotate = document.getElementById('btn-rotate');
      btnRotate.classList.toggle('on', autoRotate);
      btnRotate.onclick = () => { autoRotate = !autoRotate; btnRotate.classList.toggle('on', autoRotate); };

      const btnThumbs = document.getElementById('btn-thumbs');
      btnThumbs.onclick = () => {
        const el = document.getElementById('thumbs');
        const hidden = el.style.display === 'none';
        el.style.display = hidden ? 'flex' : 'none';
        btnThumbs.classList.toggle('on', hidden);
      };

      const bgmAudio = document.getElementById('bgm-audio');
      const btnBgm = document.getElementById('btn-bgm');
      if (tour.settings.bgmMediaId && mediaMap[tour.settings.bgmMediaId]) {
        bgmAudio.src = mediaMap[tour.settings.bgmMediaId];
        bgmAudio.volume = tour.settings.bgmVolume ?? 0.5;
        btnBgm.style.display = 'inline-block';
        btnBgm.onclick = () => {
          if (bgmAudio.paused) { bgmAudio.play(); btnBgm.classList.add('on'); }
          else { bgmAudio.pause(); btnBgm.classList.remove('on'); }
        };
      }

      document.getElementById('btn-fs').onclick = () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
      };

      // Pointer & Wheel
      container.addEventListener('pointerdown', (e) => {
        dragging = true; startX = e.clientX; startY = e.clientY; startYaw = yaw; startPitch = pitch;
      });
      window.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        yaw = startYaw - (e.clientX - startX) * 0.22;
        pitch = Math.max(-85, Math.min(85, startPitch + (e.clientY - startY) * 0.22));
      });
      window.addEventListener('pointerup', () => { dragging = false; });
      container.addEventListener('wheel', (e) => {
        hfov = Math.max(tour.settings.minHfov || 40, Math.min(tour.settings.maxHfov || 105, hfov + e.deltaY * 0.04));
        camera.fov = hfov;
        camera.updateProjectionMatrix();
      }, { passive: true });
      window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      });

      const tmpVec = new THREE.Vector3();
      const camDir = new THREE.Vector3();
      let lastTime = performance.now();

      function animate(now) {
        const dt = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;
        if (autoRotate && !dragging) yaw += (tour.settings.autoRotateSpeed || 1.6) * dt * 4;

        const target = yawPitchToVec3(yaw, pitch, 100);
        camera.lookAt(target);
        renderer.render(scene, camera);

        camera.getWorldDirection(camDir);
        markerNodes.forEach(({ el, pos }) => {
          const dir = tmpVec.copy(pos).normalize();
          if (dir.dot(camDir) <= 0.05) { el.style.display = 'none'; return; }
          tmpVec.copy(pos).project(camera);
          const x = ((tmpVec.x + 1) / 2) * window.innerWidth;
          const y = (-(tmpVec.y - 1) / 2) * window.innerHeight;
          el.style.display = 'flex';
          el.style.left = x + 'px';
          el.style.top = y + 'px';
        });

        if (currentScene && currentScene.floorplanPin) {
          fpRadar.style.display = 'block';
          fpRadar.style.left = currentScene.floorplanPin.x + '%';
          fpRadar.style.top = currentScene.floorplanPin.y + '%';
          fpRadar.style.transform = 'translate(-50%,-50%) rotate(' + (yaw + (currentScene.floorplanPin.radarOffset || 0)) + 'deg)';
        } else {
          fpRadar.style.display = 'none';
        }
        requestAnimationFrame(animate);
      }

      if (currentScene) loadScene(currentScene.id);
      requestAnimationFrame(animate);
    }
  </script>
</body>
</html>`;

  const htmlBlob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerFileDownload(htmlBlob, `${tour.slug || tour.id}-vr360-standalone.html`);
}
