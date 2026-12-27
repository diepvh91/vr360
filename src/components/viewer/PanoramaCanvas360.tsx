import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowUp,
  ChevronUp,
  CircleDot,
  Info,
  Camera,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import type { SceneHotspot, ScenePoi, TransitionEffect } from '../../types/vr';

export interface CameraViewState {
  yaw: number;
  pitch: number;
  hfov: number;
}

export interface PanoramaCanvas360Props {
  panoramaUrl: string | null;
  /** Lightweight ~15-25KB preview texture shown immediately while full-res 4K/8K decodes (Layer 1) */
  previewUrl?: string | null;
  /** Optional list of adjacent hotspot scene URLs to prefetch into WebGL LRU cache */
  prefetchUrls?: string[];
  nadirUrl?: string | null;
  nadirScale?: number;
  initialYaw: number;
  initialPitch: number;
  initialHfov: number;
  minHfov?: number;
  maxHfov?: number;
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  gyroEnabled?: boolean;
  transitionEffect?: TransitionEffect;
  sceneKey: string;
  hotspots: SceneHotspot[];
  pois: ScenePoi[];
  sceneTitleMap?: Record<string, string>;
  selectedMarkerId?: string | null;
  placementMode?: 'none' | 'hotspot' | 'poi';
  editorMode?: boolean;
  focusRequest?: { yaw: number; pitch: number; nonce: number } | null;
  onHotspotClick?: (hotspot: SceneHotspot) => void;
  onPoiClick?: (poi: ScenePoi) => void;
  onPickCoordinates?: (yaw: number, pitch: number) => void;
  onCameraChange?: (view: CameraViewState) => void;
}

const _projVec = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _targetVec = new THREE.Vector3();

export function yawPitchToVector3(yawDeg: number, pitchDeg: number, radius = 460): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - pitchDeg);
  const theta = THREE.MathUtils.degToRad(yawDeg);
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.sin(theta),
    radius * Math.cos(phi),
    -radius * Math.sin(phi) * Math.cos(theta),
  );
}

export function vector3ToYawPitch(point: THREE.Vector3): { yaw: number; pitch: number } {
  const dir = point.clone().normalize();
  const pitch = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)));
  const yaw = THREE.MathUtils.radToDeg(Math.atan2(dir.x, -dir.z));
  return {
    yaw: Math.round(yaw * 10) / 10,
    pitch: Math.round(pitch * 10) / 10,
  };
}

function normalizeYaw(deg: number): number {
  let y = ((deg + 180) % 360 + 360) % 360 - 180;
  if (y === -180) y = 180;
  return y;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const PanoramaCanvas360: React.FC<PanoramaCanvas360Props> = ({
  panoramaUrl,
  previewUrl = null,
  prefetchUrls = [],
  nadirUrl,
  nadirScale = 0.24,
  initialYaw,
  initialPitch,
  initialHfov,
  minHfov = 40,
  maxHfov = 105,
  autoRotate = false,
  autoRotateSpeed = 1.5,
  gyroEnabled = false,
  transitionEffect = 'fade',
  sceneKey,
  hotspots,
  pois,
  sceneTitleMap = {},
  selectedMarkerId = null,
  placementMode = 'none',
  editorMode = false,
  focusRequest = null,
  onHotspotClick,
  onPoiClick,
  onPickCoordinates,
  onCameraChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const markerElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());

  const [webglError, setWebglError] = useState<string | null>(null);
  const [transitionOpacity, setTransitionOpacity] = useState(0);
  const [isLoadingTexture, setIsLoadingTexture] = useState(false);

  // Mutable refs so React prop changes never tear down the WebGL context
  const stateRef = useRef({
    yaw: initialYaw,
    pitch: initialPitch,
    hfov: initialHfov,
    targetYaw: initialYaw,
    targetPitch: initialPitch,
    targetHfov: initialHfov,
    minHfov,
    maxHfov,
    autoRotate,
    autoRotateSpeed,
    gyroEnabled,
    placementMode,
    hotspots,
    pois,
    isDragging: false,
    pointerMoved: false,
    startX: 0,
    startY: 0,
    startYaw: 0,
    startPitch: 0,
    pinchStartDist: 0,
    pinchStartHfov: initialHfov,
  });

  stateRef.current.minHfov = minHfov;
  stateRef.current.maxHfov = maxHfov;
  stateRef.current.autoRotate = autoRotate;
  stateRef.current.autoRotateSpeed = autoRotateSpeed;
  stateRef.current.gyroEnabled = gyroEnabled;
  stateRef.current.placementMode = placementMode;
  stateRef.current.hotspots = hotspots;
  stateRef.current.pois = pois;

  const callbacksRef = useRef({ onPickCoordinates, onCameraChange });
  callbacksRef.current.onPickCoordinates = onPickCoordinates;
  callbacksRef.current.onCameraChange = onCameraChange;

  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    sphereMesh: THREE.Mesh;
    sphereMat: THREE.MeshBasicMaterial;
    hiResSphereMesh: THREE.Mesh;
    hiResSphereMat: THREE.MeshBasicMaterial;
    nadirMesh: THREE.Mesh;
    nadirMat: THREE.MeshBasicMaterial;
    isSoftwareGl: boolean;
  } | null>(null);

  /** Tracks transient Layer-1 preview texture & active Layer-2 crossfade animation */
  const progressiveRef = useRef<{
    activePreviewTex: THREE.Texture | null;
    fadeProgress: number;
    isFading: boolean;
    pendingPromoteTex: THREE.Texture | null;
    appliedSceneKey: string | null;
  }>({
    activePreviewTex: null,
    fadeProgress: 1,
    isFading: false,
    pendingPromoteTex: null,
    appliedSceneKey: null,
  });

  /** LRU cache holding at most 6 decoded WebGL textures to prevent VRAM leaks */
  const textureCacheRef = useRef<Map<string, THREE.Texture>>(new Map());
  const MAX_TEXTURE_CACHE = 6;

  // Handle focus jump requests (e.g. from Hotspots / POIs list or "Reset view")
  useEffect(() => {
    if (!focusRequest) return;
    stateRef.current.targetYaw = focusRequest.yaw;
    stateRef.current.targetPitch = focusRequest.pitch;
  }, [focusRequest]);

  // Initialize Three.js renderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('Trình duyệt không hỗ trợ WebGL để hiển thị ảnh 360°.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 500);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1120);

    const camera = new THREE.PerspectiveCamera(
      stateRef.current.hfov,
      (container.clientWidth || 800) / (container.clientHeight || 500),
      0.1,
      1100,
    );

    // Layer 1 base equirectangular sphere (renders instant preview or settled full-res texture)
    const sphereGeo = new THREE.SphereGeometry(500, 64, 36);
    sphereGeo.scale(-1, 1, 1);
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
    scene.add(sphereMesh);

    // Layer 2 progressive crossfade sphere (sits slightly inside base sphere and fades 0 -> 1 when 4K/8K finishes)
    const hiResSphereGeo = new THREE.SphereGeometry(496, 64, 36);
    hiResSphereGeo.scale(-1, 1, 1);
    const hiResSphereMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      visible: false,
    });
    const hiResSphereMesh = new THREE.Mesh(hiResSphereGeo, hiResSphereMat);
    hiResSphereMesh.renderOrder = 1;
    scene.add(hiResSphereMesh);

    // Circular Nadir tripod cover at -90 deg
    const nadirGeo = new THREE.CircleGeometry(1, 48);
    const nadirMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      visible: false,
      depthWrite: false,
    });
    const nadirMesh = new THREE.Mesh(nadirGeo, nadirMat);
    nadirMesh.position.set(0, -488, 0);
    nadirMesh.rotation.x = -Math.PI / 2;
    nadirMesh.renderOrder = 2;
    scene.add(nadirMesh);

    threeRef.current = {
      renderer,
      scene,
      camera,
      sphereMesh,
      sphereMat,
      hiResSphereMesh,
      hiResSphereMat,
      nadirMesh,
      nadirMat,
      isSoftwareGl,
    };

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Ngữ cảnh WebGL tạm thời bị gián đoạn. Đang khôi phục...');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    const pickSphereAtClient = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(sphereMesh, false);
      if (hits.length > 0) {
        const coords = vector3ToYawPitch(hits[0].point);
        callbacksRef.current.onPickCoordinates?.(coords.yaw, coords.pitch);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      stateRef.current.isDragging = true;
      stateRef.current.pointerMoved = false;
      stateRef.current.startX = e.clientX;
      stateRef.current.startY = e.clientY;
      stateRef.current.startYaw = stateRef.current.targetYaw;
      stateRef.current.startPitch = stateRef.current.targetPitch;
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!stateRef.current.isDragging) return;
      const dx = e.clientX - stateRef.current.startX;
      const dy = e.clientY - stateRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        stateRef.current.pointerMoved = true;
      }
      const sensitivity = (stateRef.current.hfov / 78) * 0.2;
      stateRef.current.targetYaw = stateRef.current.startYaw - dx * sensitivity;
      stateRef.current.targetPitch = THREE.MathUtils.clamp(
        stateRef.current.startPitch + dy * sensitivity,
        -86,
        86,
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasDragging = stateRef.current.isDragging;
      const moved = stateRef.current.pointerMoved;
      stateRef.current.isDragging = false;
      canvas.releasePointerCapture?.(e.pointerId);

      if (wasDragging && !moved && stateRef.current.placementMode !== 'none') {
        pickSphereAtClient(e.clientX, e.clientY);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (callbacksRef.current.onPickCoordinates) {
        pickSphereAtClient(e.clientX, e.clientY);
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stateRef.current.targetHfov = THREE.MathUtils.clamp(
        stateRef.current.targetHfov + e.deltaY * 0.045,
        stateRef.current.minHfov,
        stateRef.current.maxHfov,
      );
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        stateRef.current.pinchStartDist = Math.hypot(dx, dy);
        stateRef.current.pinchStartHfov = stateRef.current.targetHfov;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && stateRef.current.pinchStartDist > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const ratio = stateRef.current.pinchStartDist / Math.max(dist, 1);
        stateRef.current.targetHfov = THREE.MathUtils.clamp(
          stateRef.current.pinchStartHfov * ratio,
          stateRef.current.minHfov,
          stateRef.current.maxHfov,
        );
      }
    };

    const onDeviceOrientation = (e: DeviceOrientationEvent) => {
      if (!stateRef.current.gyroEnabled || stateRef.current.isDragging) return;
      if (typeof e.alpha === 'number' && typeof e.beta === 'number') {
        stateRef.current.targetYaw = -e.alpha;
        stateRef.current.targetPitch = THREE.MathUtils.clamp(e.beta - 90, -82, 82);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('deviceorientation', onDeviceOrientation);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let lastEmitTime = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function updateProjectedMarkers(width: number, height: number) {
      camera.getWorldDirection(_camDir);
      const allMarkers: Array<{ id: string; yaw: number; pitch: number }> = [
        ...stateRef.current.hotspots.map((h) => ({ id: h.id, yaw: h.yaw, pitch: h.pitch })),
        ...stateRef.current.pois.map((p) => ({ id: p.id, yaw: p.yaw, pitch: p.pitch })),
      ];

      for (const m of allMarkers) {
        const el = markerElsRef.current.get(m.id);
        if (!el) continue;

        const phi = THREE.MathUtils.degToRad(90 - m.pitch);
        const theta = THREE.MathUtils.degToRad(m.yaw);
        const r = 460;
        _projVec.set(
          r * Math.sin(phi) * Math.sin(theta),
          r * Math.cos(phi),
          -r * Math.sin(phi) * Math.cos(theta),
        );

        _targetVec.copy(_projVec).normalize();
        const dot = _targetVec.dot(_camDir);
        if (dot <= 0.08) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }

        _projVec.project(camera);
        const x = ((_projVec.x + 1) / 2) * width;
        const y = (-(_projVec.y - 1) / 2) * height;
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
        el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      }
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      const s = stateRef.current;
      if (s.autoRotate && !s.isDragging && !isSoftwareGl) {
        s.targetYaw += s.autoRotateSpeed * dt * 4.5;
      }

      if (isSoftwareGl) {
        s.yaw = s.targetYaw;
        s.pitch = s.targetPitch;
        s.hfov = s.targetHfov;
      } else {
        s.yaw = THREE.MathUtils.damp(s.yaw, s.targetYaw, 10, dt);
        s.pitch = THREE.MathUtils.damp(s.pitch, s.targetPitch, 10, dt);
        s.hfov = THREE.MathUtils.damp(s.hfov, s.targetHfov, 10, dt);
      }

      if (Math.abs(camera.fov - s.hfov) > 0.02) {
        camera.fov = s.hfov;
        camera.updateProjectionMatrix();
      }

      const phi = THREE.MathUtils.degToRad(90 - s.pitch);
      const theta = THREE.MathUtils.degToRad(s.yaw);
      _targetVec.set(
        100 * Math.sin(phi) * Math.sin(theta),
        100 * Math.cos(phi),
        -100 * Math.sin(phi) * Math.cos(theta),
      );
      camera.lookAt(_targetVec);

      // Smooth 2-layer progressive WebGL crossfade (Layer 1 preview -> Layer 2 full-res HD)
      const prog = progressiveRef.current;
      if (prog.isFading && prog.pendingPromoteTex) {
        prog.fadeProgress = isSoftwareGl ? 1 : Math.min(1, prog.fadeProgress + dt * 3.8);
        // Smoothstep easing for natural optical sharpening
        const eased = prog.fadeProgress * prog.fadeProgress * (3 - 2 * prog.fadeProgress);
        hiResSphereMat.opacity = eased;

        if (prog.fadeProgress >= 1) {
          sphereMat.map = prog.pendingPromoteTex;
          sphereMat.color.setHex(0xffffff);
          sphereMat.needsUpdate = true;

          hiResSphereMat.visible = false;
          hiResSphereMat.opacity = 0;
          hiResSphereMat.map = null;
          hiResSphereMat.needsUpdate = true;

          if (prog.activePreviewTex && prog.activePreviewTex !== prog.pendingPromoteTex) {
            prog.activePreviewTex.dispose();
          }
          prog.activePreviewTex = null;
          prog.pendingPromoteTex = null;
          prog.isFading = false;
        }
      }

      renderer.render(scene, camera);

      const width = container?.clientWidth || window.innerWidth;
      const height = container?.clientHeight || window.innerHeight;
      updateProjectedMarkers(width, height);

      if (now - lastEmitTime > 120) {
        lastEmitTime = now;
        callbacksRef.current.onCameraChange?.({
          yaw: Math.round(normalizeYaw(s.yaw) * 10) / 10,
          pitch: Math.round(s.pitch * 10) / 10,
          hfov: Math.round(s.hfov),
        });
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('deviceorientation', onDeviceOrientation);

      sphereGeo.dispose();
      hiResSphereGeo.dispose();
      // Dispose any transient Layer-1 preview texture
      if (progressiveRef.current.activePreviewTex) {
        progressiveRef.current.activePreviewTex.dispose();
        progressiveRef.current.activePreviewTex = null;
      }
      progressiveRef.current.pendingPromoteTex = null;
      progressiveRef.current.isFading = false;
      // Dispose all LRU cached textures cleanly to free VRAM
      textureCacheRef.current.forEach((tex) => tex.dispose());
      textureCacheRef.current.clear();
      sphereMat.map = null;
      sphereMat.dispose();
      hiResSphereMat.map = null;
      hiResSphereMat.dispose();
      nadirGeo.dispose();
      if (nadirMat.map) nadirMat.map.dispose();
      nadirMat.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  // Helper to insert/touch texture in LRU cache and dispose oldest unused texture beyond cap
  const cachePutTexture = (
    url: string,
    tex: THREE.Texture,
    protectedTex?: THREE.Texture | null,
  ) => {
    const cache = textureCacheRef.current;
    if (cache.has(url)) {
      cache.delete(url);
    }
    cache.set(url, tex);
    while (cache.size > MAX_TEXTURE_CACHE) {
      let evicted = false;
      for (const [key, candidate] of cache.entries()) {
        if (
          key === url ||
          candidate === protectedTex ||
          candidate === progressiveRef.current.pendingPromoteTex
        ) {
          continue;
        }
        candidate.dispose();
        cache.delete(key);
        evicted = true;
        break;
      }
      if (!evicted) break;
    }
  };

  // 2-Layer Progressive Loading: instant Layer-1 preview -> smooth WebGL Layer-2 full-res crossfade
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    const prog = progressiveRef.current;

    if (!panoramaUrl && !previewUrl) {
      ctx.sphereMat.map = null;
      ctx.sphereMat.color.setHex(0x1e293b);
      ctx.sphereMat.needsUpdate = true;
      ctx.hiResSphereMat.visible = false;
      ctx.hiResSphereMat.map = null;
      prog.isFading = false;
      prog.pendingPromoteTex = null;
      return;
    }

    let cancelled = false;
    const isNewScene = prog.appliedSceneKey !== sceneKey;
    const cache = textureCacheRef.current;
    const cachedFullTex = panoramaUrl ? cache.get(panoramaUrl) ?? null : null;

    const resetCameraForNewScene = () => {
      if (!isNewScene) return;
      prog.appliedSceneKey = sceneKey;
      stateRef.current.yaw = initialYaw;
      stateRef.current.pitch = initialPitch;
      stateRef.current.targetYaw = initialYaw;
      stateRef.current.targetPitch = initialPitch;
      stateRef.current.hfov =
        transitionEffect === 'zoom' ? Math.min(maxHfov, initialHfov + 10) : initialHfov;
      stateRef.current.targetHfov = initialHfov;
    };

    const disposePreviewTex = () => {
      if (prog.activePreviewTex) {
        prog.activePreviewTex.dispose();
        prog.activePreviewTex = null;
      }
    };

    const applyFullTextureDirect = (url: string, texture: THREE.Texture) => {
      cachePutTexture(url, texture, texture);
      ctx.hiResSphereMat.visible = false;
      ctx.hiResSphereMat.opacity = 0;
      ctx.hiResSphereMat.map = null;
      prog.isFading = false;
      prog.pendingPromoteTex = null;

      const prevPreview = prog.activePreviewTex;
      ctx.sphereMat.map = texture;
      ctx.sphereMat.color.setHex(0xffffff);
      ctx.sphereMat.needsUpdate = true;
      if (prevPreview && prevPreview !== texture) {
        prevPreview.dispose();
      }
      prog.activePreviewTex = null;

      resetCameraForNewScene();
      setIsLoadingTexture(false);
      setTransitionOpacity(0);
    };

    const crossfadeToFullTexture = (url: string, texture: THREE.Texture) => {
      cachePutTexture(url, texture, texture);
      // If a Layer-1 preview is currently visible on the base sphere, smoothly crossfade Layer 2 over it
      if (prog.activePreviewTex && ctx.sphereMat.map === prog.activePreviewTex) {
        ctx.hiResSphereMat.map = texture;
        ctx.hiResSphereMat.opacity = 0;
        ctx.hiResSphereMat.visible = true;
        ctx.hiResSphereMat.needsUpdate = true;
        prog.fadeProgress = 0;
        prog.pendingPromoteTex = texture;
        prog.isFading = true;
        resetCameraForNewScene();
        setIsLoadingTexture(false);
        setTransitionOpacity(0);
      } else {
        applyFullTextureDirect(url, texture);
      }
    };

    const applyLayer1Preview = (previewTex: THREE.Texture) => {
      // Do not downgrade if full-res already arrived
      if (cancelled || (panoramaUrl && ctx.sphereMat.map === cache.get(panoramaUrl))) {
        previewTex.dispose();
        return;
      }
      ctx.hiResSphereMat.visible = false;
      ctx.hiResSphereMat.opacity = 0;
      ctx.hiResSphereMat.map = null;
      prog.isFading = false;
      prog.pendingPromoteTex = null;

      disposePreviewTex();
      prog.activePreviewTex = previewTex;
      ctx.sphereMat.map = previewTex;
      ctx.sphereMat.color.setHex(0xffffff);
      ctx.sphereMat.needsUpdate = true;

      resetCameraForNewScene();
      setIsLoadingTexture(false);
      setTransitionOpacity(0);
    };

    if (isNewScene) {
      if (transitionEffect === 'zoom') {
        stateRef.current.targetHfov = Math.max(
          stateRef.current.minHfov,
          stateRef.current.hfov - 16,
        );
      }
      setTransitionOpacity(1);
      if (!cachedFullTex && !previewUrl) {
        setIsLoadingTexture(true);
      }
    }

    const loader = new THREE.TextureLoader();
    const delayMs = isNewScene ? (cachedFullTex ? 100 : previewUrl ? 110 : 170) : 0;

    const timer = window.setTimeout(() => {
      if (cancelled) return;

      // Fast path: full-res texture already cached in WebGL LRU
      if (cachedFullTex && panoramaUrl) {
        applyFullTextureDirect(panoramaUrl, cachedFullTex);
        return;
      }

      // Layer 1: Immediately load lightweight preview (~15-25KB) for instant visual reveal
      if (previewUrl && isNewScene) {
        loader.load(
          previewUrl,
          (previewTex) => {
            if (cancelled) {
              previewTex.dispose();
              return;
            }
            previewTex.colorSpace = THREE.SRGBColorSpace;
            previewTex.minFilter = THREE.LinearFilter;
            previewTex.magFilter = THREE.LinearFilter;
            applyLayer1Preview(previewTex);
          },
          undefined,
          () => {
            // If preview fails, fallback to loading indicator while full-res loads
            if (!cancelled && !panoramaUrl) setTransitionOpacity(0);
          },
        );
      }

      // Layer 2: Decode full-resolution 4K/8K panorama in background and crossfade seamlessly
      if (panoramaUrl) {
        loader.load(
          panoramaUrl,
          (texture) => {
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.minFilter = THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter;
            texture.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy());
            if (cancelled) {
              // Keep decoded HD texture warm in LRU cache instead of wasting GPU work
              cachePutTexture(panoramaUrl, texture, ctx.sphereMat.map);
              return;
            }
            crossfadeToFullTexture(panoramaUrl, texture);
          },
          undefined,
          () => {
            if (!cancelled) {
              setIsLoadingTexture(false);
              setTransitionOpacity(0);
            }
          },
        );
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [panoramaUrl, previewUrl, sceneKey]);

  // Background prefetch adjacent hotspot scenes into WebGL LRU cache
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx || prefetchUrls.length === 0) return;

    let cancelled = false;
    const loader = new THREE.TextureLoader();
    const targets = prefetchUrls.slice(0, 3);

    const timer = window.setTimeout(() => {
      targets.forEach((url) => {
        if (cancelled || !url || textureCacheRef.current.has(url)) return;
        loader.load(url, (tex) => {
          if (cancelled || !threeRef.current) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy());
          cachePutTexture(url, tex, ctx.sphereMat.map);
        });
      });
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [prefetchUrls.join('|')]);

  // Update Nadir cap image and scale
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    if (!nadirUrl) {
      ctx.nadirMat.visible = false;
      ctx.nadirMat.needsUpdate = true;
      return;
    }

    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.load(nadirUrl, (tex) => {
      if (cancelled) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      if (ctx.nadirMat.map) ctx.nadirMat.map.dispose();
      ctx.nadirMat.map = tex;
      ctx.nadirMat.visible = true;
      ctx.nadirMat.needsUpdate = true;

      const radius = 500 * Math.tan(THREE.MathUtils.clamp(nadirScale, 0.08, 0.55) * 0.65);
      ctx.nadirMesh.scale.set(radius, radius, 1);
    });

    return () => {
      cancelled = true;
    };
  }, [nadirUrl, nadirScale]);

  const registerMarkerEl = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) markerElsRef.current.set(id, el);
    else markerElsRef.current.delete(id);
  };

  const renderHotspotIcon = (type: SceneHotspot['iconType']) => {
    if (type === 'circle') return <CircleDot className="w-5 h-5" />;
    if (type === 'chevron') return <ChevronUp className="w-5 h-5" />;
    return <ArrowUp className="w-5 h-5" />;
  };

  const renderPoiIcon = (type: ScenePoi['iconType']) => {
    if (type === 'photo') return <Camera className="w-4 h-4" />;
    if (type === 'audio') return <Volume2 className="w-4 h-4" />;
    return <Info className="w-4 h-4" />;
  };

  return (
    <div
      className={`relative w-full h-full overflow-hidden select-none bg-[#0B1120] ${
        placementMode !== 'none' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Smooth scene fade veil */}
      <div
        className="pointer-events-none absolute inset-0 bg-[#070B16] transition-opacity duration-300 z-10"
        style={{ opacity: transitionOpacity }}
      />

      {/* Loading overlay when decoding large panorama */}
      {isLoadingTexture && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="rounded-lg bg-slate-900/90 border border-white/15 px-4 py-2 text-xs font-medium text-white shadow-lg">
            Đang tải khung cảnh 360°...
          </div>
        </div>
      )}

      {/* WebGL fallback notice */}
      {webglError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/95 p-6 text-center text-white">
          <div className="max-w-md space-y-2">
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
            <p className="text-sm font-semibold">{webglError}</p>
            <p className="text-xs text-slate-400">
              Vui lòng bật tăng tốc phần cứng trên trình duyệt để trải nghiệm không gian 360° mượt mà nhất.
            </p>
          </div>
        </div>
      )}

      {/* Projected 3D->2D DOM Hotspots & POIs layer */}
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {hotspots.map((hs) => {
          const isSelected = selectedMarkerId === hs.id;
          const label = hs.label || sceneTitleMap[hs.targetSceneId] || 'Chuyển phòng';
          return (
            <button
              key={hs.id}
              ref={registerMarkerEl(hs.id)}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onHotspotClick?.(hs);
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className={`group absolute flex items-center justify-center w-11 h-11 rounded-full border-2 text-white shadow-lg transition-colors vr-hotspot-pulse ${
                isSelected
                  ? 'bg-emerald-500 border-white ring-4 ring-emerald-400/40'
                  : 'bg-[#6C5CE7]/92 hover:bg-[#5646D1] border-white'
              }`}
              title={label}
            >
              {renderHotspotIcon(hs.iconType)}
              <span
                className={`pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-950/92 border border-white/15 px-2.5 py-1 text-xs font-medium text-white shadow-md transition-opacity ${
                  editorMode || isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}

        {pois.map((poi) => {
          const isSelected = selectedMarkerId === poi.id;
          return (
            <button
              key={poi.id}
              ref={registerMarkerEl(poi.id)}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPoiClick?.(poi);
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className={`group absolute flex items-center justify-center w-9 h-9 rounded-full border-2 text-white shadow-lg transition-colors ${
                isSelected
                  ? 'bg-emerald-500 border-white ring-4 ring-emerald-400/40'
                  : 'bg-amber-500/95 hover:bg-amber-600 border-white'
              }`}
              title={poi.title}
            >
              {renderPoiIcon(poi.iconType)}
              <span
                className={`pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-950/92 border border-white/15 px-2.5 py-1 text-xs font-medium text-white shadow-md transition-opacity ${
                  editorMode || isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {poi.title}
              </span>
            </button>
          );
        })}
      </div>

      {/* Editor placement indicator */}
      {editorMode && placementMode !== 'none' && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-lg bg-[#6C5CE7] text-white px-4 py-2 text-xs font-semibold shadow-lg">
          {placementMode === 'hotspot'
            ? 'Nhấp vào vị trí bất kỳ trên không gian 360° để đặt Hotspot chuyển cảnh'
            : 'Nhấp vào vị trí bất kỳ trên không gian 360° để đặt Điểm thông tin (POI)'}
        </div>
      )}
    </div>
  );
};
