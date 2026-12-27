import JSZip from 'jszip';
import {
  blobToDataUrl,
  collectTourMediaIds,
  dataUrlToBlob,
  getMediaRecord,
  saveMediaAsset,
  saveTour,
} from '../db/indexedDb';
import type { TourBackupPayload, TourProject } from '../types/vr';
import { generateThumbnailBlob } from './imageOptimizer';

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
 * Builds a 100% offline, zero-dependency HTML viewer powered by a custom Vanilla WebGL
 * ray-direction equirectangular shader (~4 KB). Requires NO Internet connection or Three.js CDN.
 */
function buildOfflineTourHtml(params: {
  title: string;
  bootMode: 'inline' | 'fetch';
  inlineDataJson?: string;
}): string {
  const { title, bootMode, inlineDataJson } = params;
  const dataLoaderBlock =
    bootMode === 'inline'
      ? `const DATA = ${inlineDataJson || '{}'};`
      : `let DATA;
      try {
        const res = await fetch('./tour.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        DATA = await res.json();
      } catch (err) {
        bootEl.innerHTML = '<div style="max-width:520px;line-height:1.6"><h2 style="font-size:17px;color:#f8fafc">Hãy chạy gói Web qua máy chủ tĩnh</h2><p style="margin-top:10px;font-size:13px;color:#cbd5e1">Trình duyệt chặn đọc tệp <code>tour.json</code> khi mở trực tiếp bằng giao thức <code>file://</code>. Vui lòng tải thư mục đã giải nén lên GitHub Pages / Vercel / Netlify, hoặc chạy lệnh <code>npx serve .</code> tại thư mục này.<br/><br/>Nếu muốn nhấp đúp mở ngay Offline không cần máy chủ, hãy dùng nút <strong>Xuất tệp đơn (.HTML)</strong> trong VR360 Studio.</p></div>';
        return;
      }`;

  const bootOverlayHtml =
    bootMode === 'fetch'
      ? `<div id="boot-screen"><div><p style="font-size:15px;font-weight:700">Đang khởi tạo không gian thực tế ảo 360°...</p><p style="font-size:12px;color:#94a3b8;margin-top:6px">${escapeHtml(title)}</p></div></div>`
      : `<div id="boot-screen" style="display:none"></div>`;

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${escapeHtml(title)} — Tour Thực tế ảo 360°</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: #0b1120; color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    #viewer { position: fixed; inset: 0; cursor: grab; touch-action: none; }
    #viewer:active { cursor: grabbing; }
    #viewer canvas { display: block; width: 100%; height: 100%; touch-action: none; }
    #fade-mask { position: fixed; inset: 0; background: #070b16; opacity: 0; pointer-events: none; transition: opacity 280ms ease; z-index: 15; }
    #boot-screen { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: #0b1120; padding: 24px; text-align: center; }
    .top-brand { position: fixed; top: 18px; left: 18px; z-index: 25; display: flex; align-items: center; gap: 12px; background: rgba(15,23,42,0.84); border: 1px solid rgba(255,255,255,0.14); padding: 10px 16px; border-radius: 14px; max-width: min(420px, calc(100vw - 36px)); }
    .top-brand img { width: 42px; height: 42px; border-radius: 10px; object-fit: cover; flex-shrink: 0; }
    .top-brand h1 { font-size: 15px; font-weight: 700; line-height: 1.25; }
    .top-brand p { font-size: 12px; color: #cbd5e1; margin-top: 2px; }
    #markers-layer { position: fixed; inset: 0; pointer-events: none; z-index: 20; overflow: hidden; }
    .marker-btn { position: absolute; left: 0; top: 0; pointer-events: auto; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; will-change: transform; }
    .hs-btn { width: 46px; height: 46px; border-radius: 999px; background: rgba(108, 92, 231, 0.92); color: #fff; border: 2px solid #fff; box-shadow: 0 8px 24px rgba(0,0,0,0.45); font-size: 18px; font-weight: 700; }
    .hs-btn:hover { background: #5646d1; }
    .hs-btn::before { content: ""; position: absolute; inset: -2px; border-radius: 999px; border: 2px solid rgba(255,255,255,0.85); animation: pulse 2s infinite; }
    @keyframes pulse { 0% { transform: scale(1); opacity: 0.9; } 75% { transform: scale(1.85); opacity: 0; } 100% { transform: scale(1.85); opacity: 0; } }
    .poi-btn { width: 38px; height: 38px; border-radius: 999px; background: rgba(245, 158, 11, 0.95); color: #fff; border: 2px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,0.4); font-size: 15px; font-weight: 700; }
    .poi-btn:hover { background: #d97706; }
    .marker-tip { position: absolute; bottom: calc(100% + 9px); left: 50%; transform: translateX(-50%); background: rgba(15,23,42,0.92); color: #fff; padding: 4px 10px; border-radius: 6px; font-size: 12px; white-space: nowrap; pointer-events: none; border: 1px solid rgba(255,255,255,0.14); opacity: 0; transition: opacity 150ms ease; }
    .marker-btn:hover .marker-tip { opacity: 1; }
    .dock-wrap { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 30; display: flex; flex-direction: column; align-items: center; gap: 10px; max-width: min(920px, 94vw); }
    .thumbs { display: flex; gap: 8px; overflow-x: auto; padding: 8px; background: rgba(15,23,42,0.86); border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; max-width: 92vw; }
    .thumb { position: relative; width: 112px; height: 64px; border-radius: 8px; overflow: hidden; border: 2px solid transparent; cursor: pointer; flex-shrink: 0; background: #1e293b; color: #fff; }
    .thumb.active { border-color: #8b7cf8; }
    .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .thumb span { position: absolute; inset: auto 0 0 0; padding: 3px 6px; font-size: 11px; background: linear-gradient(transparent, rgba(0,0,0,0.86)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
    .controls { display: flex; align-items: center; gap: 6px; padding: 7px 12px; background: rgba(15,23,42,0.9); border: 1px solid rgba(255,255,255,0.14); border-radius: 999px; flex-wrap: wrap; justify-content: center; }
    .ctrl-btn { background: transparent; color: #e2e8f0; border: 1px solid rgba(255,255,255,0.14); border-radius: 999px; padding: 6px 12px; font-size: 12px; cursor: pointer; white-space: nowrap; }
    .ctrl-btn.on { background: #6c5ce7; color: #fff; border-color: #6c5ce7; }
    .modal-bg { position: fixed; inset: 0; background: rgba(2,6,23,0.78); z-index: 40; display: none; align-items: center; justify-content: center; padding: 20px; }
    .modal-bg.open { display: flex; }
    .modal-card { width: min(580px, 100%); max-height: 86vh; overflow-y: auto; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 16px; padding: 20px; }
    .modal-card img { width: 100%; max-height: 300px; object-fit: cover; border-radius: 10px; margin: 12px 0; }
    .modal-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .close-btn { background: rgba(255,255,255,0.12); color: #fff; border: none; border-radius: 8px; padding: 6px 12px; cursor: pointer; }
    .floorplan-box { position: fixed; top: 18px; right: 18px; width: 250px; background: rgba(15,23,42,0.9); border: 1px solid rgba(255,255,255,0.15); border-radius: 14px; padding: 10px; z-index: 26; display: none; }
    .floorplan-box.open { display: block; }
    .fp-stage { position: relative; width: 100%; border-radius: 8px; overflow: hidden; margin-top: 6px; }
    .fp-stage img { width: 100%; display: block; }
    .fp-pin { position: absolute; width: 14px; height: 14px; border-radius: 999px; background: #6c5ce7; border: 2px solid #fff; transform: translate(-50%, -50%); cursor: pointer; }
    .fp-pin.active { background: #f59e0b; transform: translate(-50%, -50%) scale(1.25); }
    .fp-radar { position: absolute; width: 54px; height: 54px; transform: translate(-50%, -50%); pointer-events: none; }
  </style>
</head>
<body>
  ${bootOverlayHtml}
  <div id="viewer"></div>
  <div id="fade-mask"></div>
  <div id="markers-layer"></div>

  <div class="top-brand">
    <img id="brand-logo" alt="Logo" style="display:none" />
    <div>
      <h1 id="tour-title">${escapeHtml(title)}</h1>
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
      <button class="ctrl-btn" id="btn-gallery" style="display:none">Thư viện</button>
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

  <div id="gallery-modal" class="modal-bg">
    <div class="modal-card" style="width:min(760px,100%)">
      <div class="modal-head">
        <h2 style="font-size:16px;font-weight:700">Bộ sưu tập hình ảnh</h2>
        <button class="close-btn" id="gallery-close">Đóng</button>
      </div>
      <img id="gallery-img" alt="" style="max-height:62vh;object-fit:contain;background:#020617" />
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
        <button class="ctrl-btn" id="gallery-prev">← Ảnh trước</button>
        <span id="gallery-counter" style="font-size:12px;color:#94a3b8"></span>
        <button class="ctrl-btn" id="gallery-next">Ảnh sau →</button>
      </div>
    </div>
  </div>

  <audio id="bgm-audio" loop></audio>

  <script>
    (async function boot() {
      const bootEl = document.getElementById('boot-screen');
      ${dataLoaderBlock}
      bootEl.style.display = 'none';

      const tour = DATA.tour;
      const mediaMap = DATA.mediaMap || DATA.mediaPaths || {};
      const thumbMap = DATA.thumbPaths || {};

      document.getElementById('tour-title').textContent = tour.title || '';
      if (tour.settings && tour.settings.logoMediaId && mediaMap[tour.settings.logoMediaId]) {
        const logo = document.getElementById('brand-logo');
        logo.src = mediaMap[tour.settings.logoMediaId];
        logo.style.display = 'block';
      }

      const container = document.getElementById('viewer');
      const markersLayer = document.getElementById('markers-layer');
      const fadeMask = document.getElementById('fade-mask');

      // Zero-dependency Vanilla WebGL 360° Renderer (supports WebGL1 & WebGL2, 100% offline)
      const canvas = document.createElement('canvas');
      container.appendChild(canvas);
      const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' })
              || canvas.getContext('experimental-webgl');

      if (!gl) {
        container.innerHTML = '<div style="display:flex;height:100%;align-items:center;justify-content:center;padding:24px;text-align:center"><div><h2>Trình duyệt không hỗ trợ WebGL</h2><p style="margin-top:8px;color:#94a3b8">Vui lòng bật tăng tốc phần cứng hoặc dùng trình duyệt hiện đại hơn để xem không gian 360°.</p></div></div>';
        return;
      }

      const VS_SRC = [
        'attribute vec2 aPos;',
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = aPos * 0.5 + 0.5;',
        '  gl_Position = vec4(aPos, 0.0, 1.0);',
        '}'
      ].join('\\n');

      const FS_SRC = [
        'precision highp float;',
        'varying vec2 vUv;',
        'uniform sampler2D uTexBase;',
        'uniform sampler2D uTexHiRes;',
        'uniform sampler2D uNadirTex;',
        'uniform float uCrossfade;',
        'uniform float uHasNadir;',
        'uniform float uNadirRadius;',
        'uniform vec3 uForward;',
        'uniform vec3 uRight;',
        'uniform vec3 uUp;',
        'uniform float uTanHalfFov;',
        'uniform float uAspect;',
        'const float PI = 3.14159265359;',
        'const float TWO_PI = 6.28318530718;',
        'void main() {',
        '  vec2 ndc = vUv * 2.0 - 1.0;',
        '  vec3 d = normalize(uForward + uRight * (ndc.x * uTanHalfFov * uAspect) + uUp * (ndc.y * uTanHalfFov));',
        '  float u = fract(atan(d.z, d.x) / TWO_PI);',
        '  float v = clamp(acos(clamp(d.y, -1.0, 1.0)) / PI, 0.0005, 0.9995);',
        '  vec2 pUv = vec2(u, v);',
        '  vec3 col = texture2D(uTexBase, pUv).rgb;',
        '  if (uCrossfade > 0.001) {',
        '    vec3 hi = texture2D(uTexHiRes, pUv).rgb;',
        '    col = mix(col, hi, clamp(uCrossfade, 0.0, 1.0));',
        '  }',
        '  if (uHasNadir > 0.5 && d.y < -0.05) {',
        '    float t = -488.0 / d.y;',
        '    vec2 pt = d.xz * t;',
        '    float r = length(pt) / max(uNadirRadius, 1.0);',
        '    if (r <= 1.0) {',
        '      vec2 nUv = vec2(0.5 + pt.x / (2.0 * uNadirRadius), 0.5 + pt.y / (2.0 * uNadirRadius));',
        '      vec4 nCol = texture2D(uNadirTex, nUv);',
        '      float edge = smoothstep(1.0, 0.98, r);',
        '      col = mix(col, nCol.rgb, nCol.a * edge);',
        '    }',
        '  }',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\\n');

      function compileShader(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          throw new Error('Shader error: ' + gl.getShaderInfoLog(s));
        }
        return s;
      }

      const prog = gl.createProgram();
      gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VS_SRC));
      gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FS_SRC));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        container.innerHTML = '<div style="display:flex;height:100%;align-items:center;justify-content:center;padding:24px">Không thể khởi tạo bộ kết xuất WebGL 360°.</div>';
        return;
      }
      gl.useProgram(prog);

      const quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      const U = {
        texBase: gl.getUniformLocation(prog, 'uTexBase'),
        texHiRes: gl.getUniformLocation(prog, 'uTexHiRes'),
        nadirTex: gl.getUniformLocation(prog, 'uNadirTex'),
        crossfade: gl.getUniformLocation(prog, 'uCrossfade'),
        hasNadir: gl.getUniformLocation(prog, 'uHasNadir'),
        nadirRadius: gl.getUniformLocation(prog, 'uNadirRadius'),
        forward: gl.getUniformLocation(prog, 'uForward'),
        right: gl.getUniformLocation(prog, 'uRight'),
        up: gl.getUniformLocation(prog, 'uUp'),
        tanHalfFov: gl.getUniformLocation(prog, 'uTanHalfFov'),
        aspect: gl.getUniformLocation(prog, 'uAspect')
      };

      function createFallbackTex() {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([15, 23, 42, 255]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return tex;
      }

      const fallbackTex = createFallbackTex();
      let baseTex = fallbackTex;
      let hiResTex = fallbackTex;
      let nadirTex = fallbackTex;
      let hasNadir = 0;
      const nadirScale = Math.max(0.08, Math.min(0.55, (tour.settings && tour.settings.nadirScale) || 0.24));
      const nadirRadius = 500 * Math.tan(nadirScale * 0.65);

      gl.uniform1i(U.texBase, 0);
      gl.uniform1i(U.texHiRes, 1);
      gl.uniform1i(U.nadirTex, 2);
      gl.uniform1f(U.hasNadir, 0);
      gl.uniform1f(U.nadirRadius, nadirRadius);

      function isPot(n) { return n > 0 && (n & (n - 1)) === 0; }

      function loadGlTexture(url, wrapHorizontal, onLoad, onError) {
        const img = new Image();
        img.onload = () => {
          const tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const canRepeat = wrapHorizontal && isPot(w) && isPot(h);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, canRepeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          onLoad(tex);
        };
        img.onerror = () => { if (onError) onError(); };
        img.src = url;
      }

      if (tour.settings && tour.settings.nadirMediaId && mediaMap[tour.settings.nadirMediaId]) {
        loadGlTexture(mediaMap[tour.settings.nadirMediaId], false, (tex) => {
          nadirTex = tex;
          hasNadir = 1;
        });
      }

      // Math helpers (matches PanoramaCanvas360.tsx coordinate convention 100%)
      const DEG = Math.PI / 180;
      function yawPitchToDir(yDeg, pDeg) {
        const phi = (90 - pDeg) * DEG;
        const theta = yDeg * DEG;
        const sp = Math.sin(phi);
        return [sp * Math.sin(theta), Math.cos(phi), -sp * Math.cos(theta)];
      }
      function cross(a, b) {
        return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      }
      function normalize(v) {
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
      }
      function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

      function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = window.innerWidth;
        const h = window.innerHeight;
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      resize();
      window.addEventListener('resize', resize);

      // LRU GPU Texture Cache (max 6 textures) + 2-layer Progressive Crossfade + Hotspot Prefetch
      const MAX_TEX_CACHE = 6;
      const texCache = new Map();
      const pendingPrefetch = new Set();
      let activePreviewTex = null;
      let pendingPromoteTex = null;
      let fadeProgress = 1;
      let isCrossfading = false;
      let loadToken = 0;

      function cachePut(url, tex, activeUrl) {
        if (texCache.has(url)) texCache.delete(url);
        texCache.set(url, tex);
        while (texCache.size > MAX_TEX_CACHE) {
          let evicted = false;
          for (const [k, oldTex] of texCache.entries()) {
            if (k === url || k === activeUrl || oldTex === baseTex || oldTex === hiResTex || oldTex === pendingPromoteTex) continue;
            gl.deleteTexture(oldTex);
            texCache.delete(k);
            evicted = true;
            break;
          }
          if (!evicted) break;
        }
      }

      const sortedScenes = [...(tour.scenes || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
      let currentScene = sortedScenes.find(s => s.id === tour.defaultSceneId) || sortedScenes[0] || null;
      let yaw = currentScene ? (currentScene.initialYaw || 0) : 0;
      let pitch = currentScene ? (currentScene.initialPitch || 0) : 0;
      let hfov = currentScene ? (currentScene.initialHfov || (tour.settings && tour.settings.defaultHfov) || 78) : 78;
      let targetYaw = yaw, targetPitch = pitch, targetHfov = hfov;
      let autoRotate = Boolean(tour.settings && tour.settings.autoRotate);
      let dragging = false, startX = 0, startY = 0, startYaw = 0, startPitch = 0;
      let pinchDist = 0, pinchHfov = hfov;

      const minHfov = (tour.settings && tour.settings.minHfov) || 40;
      const maxHfov = (tour.settings && tour.settings.maxHfov) || 105;

      function prefetchNeighbors(sc) {
        if (!sc || !sc.hotspots) return;
        const activeUrl = mediaMap[sc.panoramaMediaId];
        const urls = [...new Set(
          sc.hotspots
            .map(h => sortedScenes.find(s => s.id === h.targetSceneId))
            .filter(Boolean)
            .map(s => mediaMap[s.panoramaMediaId])
            .filter(u => u && u !== activeUrl)
        )].slice(0, 3);

        setTimeout(() => {
          urls.forEach(url => {
            if (texCache.has(url) || pendingPrefetch.has(url)) return;
            pendingPrefetch.add(url);
            loadGlTexture(url, true, (tex) => {
              pendingPrefetch.delete(url);
              cachePut(url, tex, mediaMap[currentScene && currentScene.panoramaMediaId]);
            }, () => pendingPrefetch.delete(url));
          });
        }, 400);
      }

      function disposePreviewTex() {
        if (activePreviewTex) {
          gl.deleteTexture(activePreviewTex);
          activePreviewTex = null;
        }
      }

      function applyFullDirect(url, tex) {
        cachePut(url, tex, url);
        hiResTex = fallbackTex;
        isCrossfading = false;
        pendingPromoteTex = null;
        const prev = activePreviewTex;
        baseTex = tex;
        if (prev && prev !== tex) gl.deleteTexture(prev);
        activePreviewTex = null;
        fadeMask.style.opacity = '0';
        prefetchNeighbors(currentScene);
      }

      function crossfadeToFull(url, tex) {
        cachePut(url, tex, url);
        if (activePreviewTex && baseTex === activePreviewTex) {
          hiResTex = tex;
          pendingPromoteTex = tex;
          fadeProgress = 0;
          isCrossfading = true;
          fadeMask.style.opacity = '0';
          prefetchNeighbors(currentScene);
        } else {
          applyFullDirect(url, tex);
        }
      }

      let markerNodes = [];
      function renderMarkers() {
        markersLayer.innerHTML = '';
        markerNodes = [];
        if (!currentScene) return;

        (currentScene.hotspots || []).forEach(hs => {
          const btn = document.createElement('button');
          btn.className = 'marker-btn hs-btn';
          btn.type = 'button';
          const icon = document.createElement('span');
          icon.textContent = hs.iconType === 'circle' ? '◉' : hs.iconType === 'chevron' ? '⌃' : '↑';
          const tip = document.createElement('span');
          tip.className = 'marker-tip';
          tip.textContent = hs.label || 'Chuyển phòng';
          btn.appendChild(icon);
          btn.appendChild(tip);
          btn.onclick = () => loadScene(hs.targetSceneId);
          markersLayer.appendChild(btn);
          markerNodes.push({ el: btn, dir: yawPitchToDir(hs.yaw, hs.pitch) });
        });

        (currentScene.pois || []).forEach(poi => {
          const btn = document.createElement('button');
          btn.className = 'marker-btn poi-btn';
          btn.type = 'button';
          const icon = document.createElement('span');
          icon.textContent = poi.iconType === 'photo' ? '◎' : poi.iconType === 'audio' ? '♪' : 'i';
          const tip = document.createElement('span');
          tip.className = 'marker-tip';
          tip.textContent = poi.title || 'Thông tin';
          btn.appendChild(icon);
          btn.appendChild(tip);
          btn.onclick = () => openPoi(poi);
          markersLayer.appendChild(btn);
          markerNodes.push({ el: btn, dir: yawPitchToDir(poi.yaw, poi.pitch) });
        });
      }

      function renderThumbs() {
        const wrap = document.getElementById('thumbs');
        wrap.innerHTML = '';
        sortedScenes.forEach(s => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'thumb' + (currentScene && s.id === currentScene.id ? ' active' : '');
          const img = document.createElement('img');
          img.loading = 'lazy';
          img.alt = s.title || '';
          img.src = thumbMap[s.panoramaMediaId] || mediaMap[s.panoramaMediaId] || '';
          const lbl = document.createElement('span');
          lbl.textContent = s.title || '';
          btn.appendChild(img);
          btn.appendChild(lbl);
          btn.onclick = () => loadScene(s.id);
          wrap.appendChild(btn);
        });
      }

      function loadScene(sceneId) {
        const next = sortedScenes.find(s => s.id === sceneId);
        if (!next) return;
        const myToken = ++loadToken;
        const imgUrl = mediaMap[next.panoramaMediaId];
        const previewUrl = thumbMap[next.panoramaMediaId] || null;
        const cached = imgUrl ? texCache.get(imgUrl) : null;
        fadeMask.style.opacity = '1';

        setTimeout(() => {
          if (myToken !== loadToken) return;
          currentScene = next;
          yaw = targetYaw = next.initialYaw || 0;
          pitch = targetPitch = next.initialPitch || 0;
          hfov = targetHfov = next.initialHfov || (tour.settings && tour.settings.defaultHfov) || 78;
          document.getElementById('scene-title').textContent = next.title || '';

          if (cached) {
            applyFullDirect(imgUrl, cached);
          } else {
            if (previewUrl && previewUrl !== imgUrl) {
              loadGlTexture(previewUrl, true, (pTex) => {
                if (myToken !== loadToken || (imgUrl && baseTex === texCache.get(imgUrl))) {
                  gl.deleteTexture(pTex);
                  return;
                }
                hiResTex = fallbackTex;
                isCrossfading = false;
                pendingPromoteTex = null;
                disposePreviewTex();
                activePreviewTex = pTex;
                baseTex = pTex;
                fadeMask.style.opacity = '0';
              });
            }

            if (imgUrl) {
              loadGlTexture(imgUrl, true, (tex) => {
                if (myToken !== loadToken) {
                  cachePut(imgUrl, tex, mediaMap[currentScene && currentScene.panoramaMediaId]);
                  return;
                }
                crossfadeToFull(imgUrl, tex);
              }, () => {
                if (myToken === loadToken) fadeMask.style.opacity = '0';
              });
            } else {
              fadeMask.style.opacity = '0';
            }
          }
          renderMarkers();
          renderThumbs();
          renderFloorplanPins();
        }, cached ? 90 : 120);
      }

      // POI Modal
      function openPoi(poi) {
        document.getElementById('poi-title').textContent = poi.title || '';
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

      // Gallery Modal
      const galleryUrls = (tour.galleryMediaIds || []).map(id => mediaMap[id]).filter(Boolean);
      let gIdx = 0;
      const btnGallery = document.getElementById('btn-gallery');
      const galleryModal = document.getElementById('gallery-modal');
      function updateGalleryView() {
        if (!galleryUrls.length) return;
        document.getElementById('gallery-img').src = galleryUrls[gIdx];
        document.getElementById('gallery-counter').textContent = (gIdx + 1) + ' / ' + galleryUrls.length;
      }
      if (galleryUrls.length > 0) {
        btnGallery.style.display = 'inline-block';
        btnGallery.textContent = 'Thư viện (' + galleryUrls.length + ')';
        btnGallery.onclick = () => { updateGalleryView(); galleryModal.classList.add('open'); };
        document.getElementById('gallery-close').onclick = () => galleryModal.classList.remove('open');
        document.getElementById('gallery-prev').onclick = () => { gIdx = (gIdx - 1 + galleryUrls.length) % galleryUrls.length; updateGalleryView(); };
        document.getElementById('gallery-next').onclick = () => { gIdx = (gIdx + 1) % galleryUrls.length; updateGalleryView(); };
      }

      // Floorplan Mini-map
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
        sortedScenes.forEach(s => {
          if (!s.floorplanPin) return;
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'fp-pin' + (currentScene && s.id === currentScene.id ? ' active' : '');
          pin.style.left = s.floorplanPin.x + '%';
          pin.style.top = s.floorplanPin.y + '%';
          pin.title = s.title || '';
          pin.onclick = () => loadScene(s.id);
          stage.appendChild(pin);
        });
      }

      // Toolbar Controls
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
      if (tour.settings && tour.settings.bgmMediaId && mediaMap[tour.settings.bgmMediaId]) {
        bgmAudio.src = mediaMap[tour.settings.bgmMediaId];
        bgmAudio.volume = tour.settings.bgmVolume != null ? tour.settings.bgmVolume : 0.5;
        btnBgm.style.display = 'inline-block';
        btnBgm.onclick = () => {
          if (bgmAudio.paused) { bgmAudio.play().catch(() => {}); btnBgm.classList.add('on'); }
          else { bgmAudio.pause(); btnBgm.classList.remove('on'); }
        };
      }

      document.getElementById('btn-fs').onclick = () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        else document.exitFullscreen && document.exitFullscreen();
      };

      // Smooth pointer / touch / pinch-zoom controls
      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        dragging = true; startX = e.clientX; startY = e.clientY;
        startYaw = targetYaw; startPitch = targetPitch;
      });
      window.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const sens = (hfov / 78) * 0.2;
        targetYaw = startYaw - (e.clientX - startX) * sens;
        targetPitch = Math.max(-86, Math.min(86, startPitch + (e.clientY - startY) * sens));
      });
      window.addEventListener('pointerup', () => { dragging = false; });
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        targetHfov = Math.max(minHfov, Math.min(maxHfov, targetHfov + e.deltaY * 0.045));
      }, { passive: false });
      canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
          pinchHfov = targetHfov;
        }
      }, { passive: true });
      canvas.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2 && pinchDist > 0) {
          const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
          targetHfov = Math.max(minHfov, Math.min(maxHfov, pinchHfov * (pinchDist / Math.max(d, 1))));
        }
      }, { passive: true });

      let lastTime = performance.now();
      function animate(now) {
        const dt = Math.min(0.08, (now - lastTime) / 1000);
        lastTime = now;

        if (autoRotate && !dragging) {
          targetYaw += ((tour.settings && tour.settings.autoRotateSpeed) || 1.6) * dt * 4.5;
        }

        const damp = 1 - Math.exp(-10 * dt);
        yaw += (targetYaw - yaw) * damp;
        pitch += (targetPitch - pitch) * damp;
        hfov += (targetHfov - hfov) * damp;

        let mixVal = 0;
        if (isCrossfading && pendingPromoteTex) {
          fadeProgress = Math.min(1, fadeProgress + dt * 3.8);
          mixVal = fadeProgress * fadeProgress * (3 - 2 * fadeProgress);
          if (fadeProgress >= 1) {
            baseTex = pendingPromoteTex;
            hiResTex = fallbackTex;
            if (activePreviewTex && activePreviewTex !== pendingPromoteTex) gl.deleteTexture(activePreviewTex);
            activePreviewTex = null;
            pendingPromoteTex = null;
            isCrossfading = false;
            mixVal = 0;
          }
        }

        const forward = yawPitchToDir(yaw, pitch);
        const right = normalize(cross(forward, [0, 1, 0]));
        const up = cross(right, forward);
        const w = window.innerWidth || 1;
        const h = window.innerHeight || 1;
        const aspect = w / h;
        const tanHalfFov = Math.tan(hfov * DEG * 0.5);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, baseTex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, hiResTex);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, nadirTex);

        gl.uniform1f(U.crossfade, mixVal);
        gl.uniform1f(U.hasNadir, hasNadir);
        gl.uniform3f(U.forward, forward[0], forward[1], forward[2]);
        gl.uniform3f(U.right, right[0], right[1], right[2]);
        gl.uniform3f(U.up, up[0], up[1], up[2]);
        gl.uniform1f(U.tanHalfFov, tanHalfFov);
        gl.uniform1f(U.aspect, aspect);

        gl.drawArrays(gl.TRIANGLES, 0, 6);

        // Project 3D Hotspot/POI directions onto 2D viewport
        for (let i = 0; i < markerNodes.length; i++) {
          const m = markerNodes[i];
          const zCam = dot(m.dir, forward);
          if (zCam <= 0.08) {
            m.el.style.opacity = '0';
            m.el.style.pointerEvents = 'none';
            continue;
          }
          const xCam = dot(m.dir, right);
          const yCam = dot(m.dir, up);
          const ndcX = xCam / (zCam * tanHalfFov * aspect);
          const ndcY = yCam / (zCam * tanHalfFov);
          const sx = (ndcX * 0.5 + 0.5) * w;
          const sy = (-ndcY * 0.5 + 0.5) * h;
          m.el.style.opacity = '1';
          m.el.style.pointerEvents = 'auto';
          m.el.style.transform = 'translate3d(' + sx + 'px, ' + sy + 'px, 0) translate(-50%, -50%)';
        }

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
    })();
  </script>
</body>
</html>`;
}

/**
 * Packages the entire active tour (scenes, panoramas, hotspots, POIs, floorplan,
 * logo, nadir, gallery, BGM and POI narration audio as embedded base64)
 * into a single 100% offline standalone .html file powered by Vanilla WebGL.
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
  const html = buildOfflineTourHtml({
    title: tour.title,
    bootMode: 'inline',
    inlineDataJson: safeJson,
  });

  const htmlBlob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerFileDownload(htmlBlob, `${tour.slug || tour.id}-vr360-standalone.html`);
}

function extensionFromMime(mimeType: string, fallbackName?: string): string {
  const map: Record<string, string> = {
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'audio/mp4': 'm4a',
  };
  if (mimeType && map[mimeType.toLowerCase()]) {
    return map[mimeType.toLowerCase()];
  }
  const match = fallbackName?.match(/\.([a-zA-Z0-9]{2,5})$/);
  return match ? match[1].toLowerCase() : 'bin';
}

function sanitizeSlug(raw: string, fallback: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return cleaned || fallback;
}

/**
 * Exports a production-grade standalone .ZIP Web Package with separated binary assets/
 * and assets/thumbs/ (zero Base64 bloat), tour.json manifest, zero-dependency offline WebGL
 * viewer (~4 KB), 2-layer progressive loading, LRU cache (max 6), and hotspot prefetching.
 */
export async function exportTourToZipPackage(
  tour: TourProject,
  onProgress?: (percent: number, label: string) => void,
): Promise<void> {
  const zip = new JSZip();
  const assetsFolder = zip.folder('assets');
  const thumbsFolder = assetsFolder?.folder('thumbs');
  if (!assetsFolder || !thumbsFolder) {
    throw new Error('Không thể khởi tạo cấu trúc thư mục nén ZIP.');
  }

  const mediaIds = collectTourMediaIds(tour);
  const scenePanoramaIds = new Set(tour.scenes.map((s) => s.panoramaMediaId));
  const mediaPaths: Record<string, string> = {};
  const thumbPaths: Record<string, string> = {};

  onProgress?.(5, 'Đang thu thập tài nguyên ảnh và âm thanh...');

  const totalAssets = Math.max(1, mediaIds.length);
  for (let i = 0; i < mediaIds.length; i++) {
    const id = mediaIds[i];
    const rec = await getMediaRecord(id);
    if (!rec?.blob) continue;

    const ext = extensionFromMime(rec.mimeType, rec.name);
    const baseName = sanitizeSlug(rec.name.replace(/\.[^/.]+$/, ''), rec.kind).slice(0, 36);
    const filename = `${String(i + 1).padStart(2, '0')}-${baseName}-${id.slice(-5)}.${ext}`;
    assetsFolder.file(filename, rec.blob);
    mediaPaths[id] = `./assets/${filename}`;

    // Store lightweight thumbnail for every panorama scene so bottom strip & Layer-1 preview load instantly
    if (scenePanoramaIds.has(id)) {
      let thumbBlob = rec.thumbBlob;
      if (!thumbBlob) {
        try {
          const generated = await generateThumbnailBlob(rec.blob, 360);
          thumbBlob = generated.thumbBlob;
        } catch {
          thumbBlob = undefined;
        }
      }
      if (thumbBlob) {
        const tExt = extensionFromMime(thumbBlob.type, 'thumb.webp');
        const thumbName = `${String(i + 1).padStart(2, '0')}-thumb-${id.slice(-5)}.${tExt}`;
        thumbsFolder.file(thumbName, thumbBlob);
        thumbPaths[id] = `./assets/thumbs/${thumbName}`;
      } else {
        thumbPaths[id] = mediaPaths[id];
      }
    }

    const pct = 8 + Math.round(((i + 1) / totalAssets) * 52);
    onProgress?.(pct, `Đang đóng gói tệp ${i + 1}/${mediaIds.length}: ${rec.name}`);
  }

  const manifest = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'VR360 Studio',
    tour,
    mediaPaths,
    thumbPaths,
  };

  zip.file('tour.json', JSON.stringify(manifest, null, 2));

  const readme = `VR360 STUDIO — GÓI WEB TOUR 360° TỐI ƯU (.ZIP)
================================================
Dự án: ${tour.title}
Số phòng 360°: ${tour.scenes.length}
Ngày xuất: ${new Date().toLocaleString('vi-VN')}

CẤU TRÚC THƯ MỤC:
- index.html      : Trình xem WebGL thuần 100% Offline (không cần Internet/CDN, nạp ảnh 2 lớp Progressive, LRU Cache 6 ảnh & tải trước phòng liền kề)
- tour.json       : Cấu hình kịch bản phòng, hotspot, POI và sơ đồ mặt bằng
- assets/         : Ảnh toàn cảnh 360° và âm thanh gốc (dạng nhị phân, không phình Base64)
- assets/thumbs/  : Ảnh thu nhỏ siêu nhẹ (~15–25KB) dùng cho thanh chuyển cảnh & lớp hiển thị tức thì (Layer 1)

HƯỚNG DẪN TRIỂN KHAI:
1. Đẩy lên Hosting tĩnh (Khuyên dùng):
   - Giải nén và tải toàn bộ thư mục này lên GitHub Pages, Vercel, Netlify, Cloudflare Pages hoặc cPanel.
2. Chạy thử ngay trên máy tính cá nhân:
   - Mở Terminal / Command Prompt tại thư mục đã giải nén và chạy:
     npx serve .
   - Sau đó mở địa chỉ http://localhost:3000 trên trình duyệt.
   (Lưu ý: Trình duyệt chặn fetch('./tour.json') khi mở trực tiếp file://; nếu muốn mở bằng nhấp đúp không cần máy chủ, hãy dùng tùy chọn "Xuất tệp đơn (.HTML)" trong VR360 Studio.)
`;
  zip.file('README.txt', readme);

  const indexHtml = buildOfflineTourHtml({
    title: tour.title,
    bootMode: 'fetch',
  });
  zip.file('index.html', indexHtml);

  onProgress?.(65, 'Đang nén gói Web (.ZIP)...');

  const zipBlob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (metadata) => {
      const pct = 65 + Math.round(metadata.percent * 0.35);
      onProgress?.(Math.min(99, pct), 'Đang nén gói Web (.ZIP)...');
    },
  );

  onProgress?.(100, 'Hoàn tất đóng gói!');
  triggerFileDownload(zipBlob, `${tour.slug || tour.id}-vr360-web.zip`);
}
