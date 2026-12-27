import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Layers,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Music,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
  Settings,
  Share2,
  X,
} from 'lucide-react';
import {
  cleanupUnusedMedia,
  cloneTourWithMedia,
  collectTourMediaIds,
  deleteTourById,
  getAllMediaMeta,
  getAllTours,
  getTotalStorageBytes,
  saveTour,
} from './db/indexedDb';
import { seedSampleHeritageTour } from './db/seedData';
import type { CmsPageId, MediaAssetMeta, ToastMessage, TourProject } from './types/vr';
import { exportTourToJson } from './utils/exportUtils';
import { DashboardView } from './components/cms/DashboardView';
import { FloorplanEditorView } from './components/cms/FloorplanEditorView';
import { MarkersOverviewView } from './components/cms/MarkersOverviewView';
import { MediaLibraryView } from './components/cms/MediaLibraryView';
import { PublishExportView } from './components/cms/PublishExportView';
import { ScenesEditorView } from './components/cms/ScenesEditorView';
import { TourListView } from './components/cms/TourListView';
import { TourSettingsView } from './components/cms/TourSettingsView';
import { VrViewerModal } from './components/viewer/VrViewerModal';
import { LoginView } from './components/auth/LoginView';
import type { AuthUser } from './components/auth/LoginView';

const PAGE_TITLES: Record<CmsPageId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Bảng điều khiển',
    subtitle: 'Tổng quan hệ thống quản trị Tour thực tế ảo 360°',
  },
  statistics: {
    title: 'Thống kê & Hiệu suất',
    subtitle: 'Phân tích lượt xem, thời lượng tham quan và dung lượng IndexedDB',
  },
  tours: {
    title: 'Danh sách Tour du lịch ảo',
    subtitle: 'Quản lý, nhân bản, xuất sao lưu và khởi tạo dự án 360° mới',
  },
  scenes: {
    title: 'Phòng (Scenes) & Trình biên tập 360°',
    subtitle: 'Tải ảnh toàn cảnh, đặt góc nhìn mặc định và gắn trực tiếp Hotspot / POI',
  },
  hotspots: {
    title: 'Quản lý Điểm đánh dấu (Hotspots)',
    subtitle: 'Danh sách toàn bộ điểm liên kết chuyển cảnh trong dự án đang chọn',
  },
  pois: {
    title: 'Quản lý Điểm thông tin (POIs)',
    subtitle: 'Quản lý tiêu đề, mô tả, ảnh minh họa và âm thanh thuyết minh',
  },
  floorplan: {
    title: 'Bản đồ & Sơ đồ mặt bằng',
    subtitle: 'Ghim vị trí các phòng và hiệu chuẩn nón radar hướng nhìn trực tiếp',
  },
  settings: {
    title: 'Cài đặt trình chỉnh sửa & Tour',
    subtitle: 'Cấu hình tự động xoay, góc nhìn HFOV, Logo, Nadir -90° và đa phương tiện',
  },
  'media-images': {
    title: 'Thư viện Đa phương tiện — Bộ sưu tập ảnh',
    subtitle: 'Quản lý ảnh toàn cảnh 360°, ảnh hiện vật, logo và sơ đồ lưu trong IndexedDB',
  },
  'media-audio': {
    title: 'Thư viện Đa phương tiện — Âm thanh & Nhạc nền',
    subtitle: 'Quản lý nhạc nền và tệp âm thanh thuyết minh cho các điểm POI',
  },
  publish: {
    title: 'Xuất bản & Sao lưu dự án',
    subtitle: 'Xuất link xem độc lập rút gọn, tạo mã QR, mã nhúng iFrame và đóng gói Web HTML/ZIP offline',
  },
};

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [tours, setTours] = useState<TourProject[]>([]);
  const [mediaList, setMediaList] = useState<MediaAssetMeta[]>([]);
  const [totalStorageBytes, setTotalStorageBytes] = useState(0);

  const [activeTourId, setActiveTourId] = useState<string>('');
  const [activePage, setActivePage] = useState<CmsPageId>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toursMenuOpen, setToursMenuOpen] = useState(true);
  const [mediaMenuOpen, setMediaMenuOpen] = useState(true);

  // Fullscreen VR Viewer state
  const [vrPreviewTourId, setVrPreviewTourId] = useState<string | null>(null);
  const [launchedDirectVr, setLaunchedDirectVr] = useState(false);

  // Server-verified authentication state (token held strictly in React memory)
  const [authChecking, setAuthChecking] = useState(true);
  const [authNeedsSetup, setAuthNeedsSetup] = useState(false);
  const [authEnvConfigured, setAuthEnvConfigured] = useState(false);
  const [authMissingEnv, setAuthMissingEnv] = useState(false);
  const [authSuggestedUsername, setAuthSuggestedUsername] = useState('admin');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  // Deep-link into Visual 360 Editor scene/marker
  const [editorTargetSceneId, setEditorTargetSceneId] = useState<string | null>(null);
  const [editorFocus, setEditorFocus] = useState<{
    yaw: number;
    pitch: number;
    markerId?: string;
    nonce: number;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status', { cache: 'no-store' });
      if (!res.ok) throw new Error('status-error');
      const data = (await res.json()) as {
        needsSetup?: boolean;
        envConfigured?: boolean;
        missingEnvOnServerless?: boolean;
        suggestedUsername?: string;
      };
      setAuthNeedsSetup(Boolean(data.needsSetup));
      setAuthEnvConfigured(Boolean(data.envConfigured));
      setAuthMissingEnv(Boolean(data.missingEnvOnServerless));
      if (data.suggestedUsername) setAuthSuggestedUsername(data.suggestedUsername);
    } catch {
      // Keep default state; login form will show connection error if submitted
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  const handleLogout = useCallback(async () => {
    const tokenToRevoke = authToken;
    setAuthToken(null);
    setAuthUser(null);
    setVrPreviewTourId(null);
    setLaunchedDirectVr(false);
    setMobileNavOpen(false);
    if (tokenToRevoke) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenToRevoke}` },
        });
      } catch {
        // Ignore network errors during logout cleanup
      }
    }
    await fetchAuthStatus();
    notify('info', 'Đã đăng xuất khỏi khu vực quản trị.');
  }, [authToken, fetchAuthStatus, notify]);

  const refreshMediaAndQuota = useCallback(async () => {
    const [media, bytes] = await Promise.all([getAllMediaMeta(), getTotalStorageBytes()]);
    setMediaList(media);
    setTotalStorageBytes(bytes);
  }, []);

  // Bootstrap IndexedDB + Seed Đình Cao Dương sample tour on first visit
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      try {
        let existingTours = await getAllTours();
        if (existingTours.length === 0) {
          const seeded = await seedSampleHeritageTour();
          existingTours = [seeded];
        }
        const [media, bytes] = await Promise.all([getAllMediaMeta(), getTotalStorageBytes()]);
        if (!mounted) return;

        setTours(existingTours);
        setMediaList(media);
        setTotalStorageBytes(bytes);

        // Handle friendly direct links (?xem=<slug>, #/<slug>, or legacy ?tour=<id>&view=vr)
        const extractDirectKey = (): { key: string | null; isDirectVr: boolean } => {
          const params = new URLSearchParams(window.location.search);
          const xemParam = params.get('xem')?.trim();
          if (xemParam) return { key: xemParam, isDirectVr: true };

          const rawHash = window.location.hash || '';
          if (rawHash.startsWith('#/')) {
            let hashPath = rawHash.slice(2).split('?')[0].trim();
            if (hashPath.startsWith('xem/')) hashPath = hashPath.slice(4);
            hashPath = hashPath.replace(/^\/+|\/+$/g, '');
            if (hashPath) {
              try {
                return { key: decodeURIComponent(hashPath), isDirectVr: true };
              } catch {
                return { key: hashPath, isDirectVr: true };
              }
            }
          }

          const paramTourId = params.get('tour')?.trim();
          const paramView = params.get('view')?.trim();
          if (paramTourId) {
            return { key: paramTourId, isDirectVr: paramView === 'vr' };
          }
          return { key: null, isDirectVr: false };
        };

        const { key: directKey, isDirectVr } = extractDirectKey();
        const normalizedKey = directKey?.toLowerCase() ?? '';
        const matchedTour = directKey
          ? existingTours.find(
              (t) =>
                t.slug?.toLowerCase() === normalizedKey ||
                t.id.toLowerCase() === normalizedKey,
            )
          : undefined;

        const initialTour = matchedTour ?? existingTours[0];
        if (initialTour) {
          setActiveTourId(initialTour.id);
          if (isDirectVr && matchedTour) {
            setVrPreviewTourId(matchedTour.id);
            setLaunchedDirectVr(true);
          } else if (isDirectVr && directKey && !matchedTour) {
            notify('info', `Không tìm thấy tour với đường dẫn "${directKey}".`);
          }
        }
      } catch {
        notify('error', 'Không thể khởi tạo cơ sở dữ liệu IndexedDB trên trình duyệt.');
      } finally {
        if (mounted) setInitializing(false);
      }
    }

    bootstrap();
    return () => {
      mounted = false;
    };
  }, [notify]);

  // Listen to hash changes so navigating to #/<slug> opens standalone view immediately
  useEffect(() => {
    const handleHashChange = () => {
      const rawHash = window.location.hash || '';
      if (!rawHash.startsWith('#/')) return;
      let hashPath = rawHash.slice(2).split('?')[0].trim();
      if (hashPath.startsWith('xem/')) hashPath = hashPath.slice(4);
      hashPath = hashPath.replace(/^\/+|\/+$/g, '');
      if (!hashPath) return;

      let decoded = hashPath;
      try {
        decoded = decodeURIComponent(hashPath);
      } catch {
        // Keep raw hashPath
      }
      const lower = decoded.toLowerCase();
      const matched = tours.find(
        (t) => t.slug?.toLowerCase() === lower || t.id.toLowerCase() === lower,
      );
      if (matched) {
        setActiveTourId(matched.id);
        setVrPreviewTourId(matched.id);
        setLaunchedDirectVr(true);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [tours]);

  const activeTour = useMemo(
    () => tours.find((t) => t.id === activeTourId) ?? tours[0] ?? null,
    [tours, activeTourId],
  );

  const previewTour = useMemo(
    () => (vrPreviewTourId ? tours.find((t) => t.id === vrPreviewTourId) ?? null : null),
    [tours, vrPreviewTourId],
  );

  const audioAssets = useMemo(
    () => mediaList.filter((m) => m.kind === 'audio'),
    [mediaList],
  );

  const handleUpdateTour = useCallback(
    async (updated: TourProject, toastMessage?: string) => {
      const saved = await saveTour(updated);
      setTours((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
      if (toastMessage) notify('success', toastMessage);
    },
    [notify],
  );

  const handleManualSave = async () => {
    if (!activeTour) return;
    await handleUpdateTour(activeTour, `Đã lưu dự án "${activeTour.title}" vào IndexedDB.`);
    await refreshMediaAndQuota();
  };

  const handleCreateTour = async (created: TourProject) => {
    const saved = await saveTour(created);
    setTours((prev) => [saved, ...prev]);
    setActiveTourId(saved.id);
    setActivePage('scenes');
    await refreshMediaAndQuota();
    notify('success', `Đã tạo dự án "${saved.title}". Hãy tải ảnh 360° để bắt đầu.`);
  };

  const handleCloneTour = async (source: TourProject) => {
    const cloned = await cloneTourWithMedia(source);
    setTours((prev) => [cloned, ...prev]);
    setActiveTourId(cloned.id);
    await refreshMediaAndQuota();
    notify('success', `Đã nhân bản thành công "${cloned.title}".`);
  };

  const handleDeleteTour = async (tourId: string) => {
    const target = tours.find((t) => t.id === tourId);
    const remaining = tours.filter((t) => t.id !== tourId);
    await deleteTourById(tourId);
    if (target) {
      await cleanupUnusedMedia(remaining, collectTourMediaIds(target));
    }
    setTours(remaining);
    if (activeTourId === tourId) {
      setActiveTourId(remaining[0]?.id || '');
    }
    await refreshMediaAndQuota();
    notify('info', 'Đã xóa tour và dọn dẹp dữ liệu liên quan.');
  };

  const handleRestoreSampleTour = async () => {
    const seeded = await seedSampleHeritageTour();
    setTours((prev) => [seeded, ...prev.filter((t) => t.id !== seeded.id)]);
    setActiveTourId(seeded.id);
    await refreshMediaAndQuota();
    notify('success', 'Đã khôi phục tour mẫu Đình Cao Dương.');
  };

  const handleOpenPreview = async (tourId?: string) => {
    const targetId = tourId || activeTour?.id;
    if (!targetId) return;
    const target = tours.find((t) => t.id === targetId);
    if (target) {
      const incremented = { ...target, views: (target.views || 0) + 1 };
      const saved = await saveTour(incremented);
      setTours((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
    }
    setVrPreviewTourId(targetId);
  };

  const handleJumpToMarker = (
    sceneId: string,
    yaw: number,
    pitch: number,
    markerId: string,
  ) => {
    setEditorTargetSceneId(sceneId);
    setEditorFocus({ yaw, pitch, markerId, nonce: Date.now() });
    setActivePage('scenes');
  };

  const handleNavigate = (page: CmsPageId) => {
    setActivePage(page);
    setMobileNavOpen(false);
  };

  const pageMeta = PAGE_TITLES[activePage];

  if (initializing || (!launchedDirectVr && authChecking)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8F9FC] p-6 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#6C5CE7] text-white flex items-center justify-center font-bold text-lg shadow-lg">
          360°
        </div>
        <h1 className="mt-4 text-lg font-bold text-slate-900">Đang khởi tạo VR360 Studio</h1>
        <p className="mt-1 text-sm text-slate-500">
          Đang nạp cơ sở dữ liệu IndexedDB và không gian di tích Đình Cao Dương...
        </p>
      </div>
    );
  }

  // Standalone direct-view links (?xem=, #/, ?tour=&view=vr) bypass login for public visitors
  if (launchedDirectVr && previewTour) {
    return (
      <VrViewerModal
        tour={previewTour}
        showExitToCms={false}
        onExit={() => {
          setVrPreviewTourId(null);
          setLaunchedDirectVr(false);
        }}
      />
    );
  }

  // Gate CMS management area behind server-verified login
  if (!authToken || !authUser) {
    return (
      <>
        <LoginView
          needsSetup={authNeedsSetup}
          envConfigured={authEnvConfigured}
          missingEnvConfig={authMissingEnv}
          suggestedUsername={authSuggestedUsername}
          onAuthenticated={(token, user, envCfg) => {
            setAuthToken(token);
            setAuthUser(user);
            setAuthNeedsSetup(false);
            setAuthEnvConfigured(envCfg);
            setAuthMissingEnv(false);
            notify('success', `Xin chào ${user.username}! Đã đăng nhập vào VR360 Studio.`);
          }}
        />
        {toasts.length > 0 && (
          <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm">
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className={`rounded-xl px-4 py-3 text-xs font-semibold shadow-lg border flex items-center justify-between gap-3 ${
                  toast.type === 'success'
                    ? 'bg-emerald-950 text-emerald-50 border-emerald-700'
                    : toast.type === 'error'
                      ? 'bg-red-950 text-red-50 border-red-700'
                      : 'bg-slate-900 text-slate-100 border-slate-700'
                }`}
              >
                <span>{toast.message}</span>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="opacity-70 hover:opacity-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F8F9FC] text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Deep Purple Sidebar (View360 CMS Style) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen shrink-0 bg-gradient-to-b from-[#6C5CE7] via-[#6555DE] to-[#5747CE] text-white flex flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-68'
        } ${mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 border-b border-white/15 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/18 border border-white/25 flex items-center justify-center font-extrabold text-sm tracking-tight shrink-0">
              VR
            </div>
            {!sidebarCollapsed && (
              <span className="font-extrabold tracking-wide text-base whitespace-nowrap truncate">
                VR360 STUDIO
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="hidden lg:inline-flex p-1.5 rounded-lg hover:bg-white/15 text-white/85 hover:text-white transition-colors"
            title={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 rounded-lg hover:bg-white/15 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1 text-sm">
          {/* 1. Dashboard */}
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 font-medium transition-colors whitespace-nowrap ${
              activePage === 'dashboard'
                ? 'bg-white text-[#4E3ED4] font-semibold shadow-sm'
                : 'text-white/90 hover:bg-white/12'
            }`}
            title="Bảng điều khiển"
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Bảng điều khiển</span>}
          </button>

          {/* 2. Statistics */}
          <button
            type="button"
            onClick={() => handleNavigate('statistics')}
            className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 font-medium transition-colors whitespace-nowrap ${
              activePage === 'statistics'
                ? 'bg-white text-[#4E3ED4] font-semibold shadow-sm'
                : 'text-white/90 hover:bg-white/12'
            }`}
            title="Thống kê"
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Thống kê</span>}
          </button>

          {/* 3. Virtual Tours Group */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) {
                  setSidebarCollapsed(false);
                  setToursMenuOpen(true);
                } else {
                  setToursMenuOpen((v) => !v);
                }
              }}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 font-semibold text-white/95 hover:bg-white/12 transition-colors whitespace-nowrap"
              title="Tour du lịch ảo"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Compass className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">Tour du lịch ảo</span>}
              </span>
              {!sidebarCollapsed &&
                (toursMenuOpen ? (
                  <ChevronDown className="w-4 h-4 opacity-80 shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 opacity-80 shrink-0" />
                ))}
            </button>

            {!sidebarCollapsed && toursMenuOpen && (
              <div className="mt-1 ml-3 pl-3 border-l border-white/20 space-y-0.5">
                {(
                  [
                    { id: 'tours', label: 'Danh sách tour du lịch', icon: FolderOpen },
                    { id: 'scenes', label: 'Phòng (Scenes)', icon: Layers },
                    { id: 'hotspots', label: 'Đánh dấu (Hotspots)', icon: Navigation },
                    { id: 'pois', label: 'POIs (Điểm thông tin)', icon: Info },
                    { id: 'floorplan', label: 'Bản đồ / Sơ đồ mặt bằng', icon: MapIcon },
                    { id: 'settings', label: 'Cài đặt trình chỉnh sửa', icon: Settings },
                  ] as Array<{
                    id: CmsPageId;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-white text-[#4E3ED4] font-semibold shadow-sm'
                          : 'text-white/85 hover:bg-white/12 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Media Library Group */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                if (sidebarCollapsed) {
                  setSidebarCollapsed(false);
                  setMediaMenuOpen(true);
                } else {
                  setMediaMenuOpen((v) => !v);
                }
              }}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 font-semibold text-white/95 hover:bg-white/12 transition-colors whitespace-nowrap"
              title="Đa phương tiện"
            >
              <span className="flex items-center gap-3 min-w-0">
                <ImageIcon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">Đa phương tiện</span>}
              </span>
              {!sidebarCollapsed &&
                (mediaMenuOpen ? (
                  <ChevronDown className="w-4 h-4 opacity-80 shrink-0" />
                ) : (
                  <ChevronRight className="w-4 h-4 opacity-80 shrink-0" />
                ))}
            </button>

            {!sidebarCollapsed && mediaMenuOpen && (
              <div className="mt-1 ml-3 pl-3 border-l border-white/20 space-y-0.5">
                <button
                  type="button"
                  onClick={() => handleNavigate('media-images')}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors whitespace-nowrap ${
                    activePage === 'media-images'
                      ? 'bg-white text-[#4E3ED4] font-semibold shadow-sm'
                      : 'text-white/85 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Bộ sưu tập ảnh</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('media-audio')}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors whitespace-nowrap ${
                    activePage === 'media-audio'
                      ? 'bg-white text-[#4E3ED4] font-semibold shadow-sm'
                      : 'text-white/85 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <Music className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Thư viện âm thanh / Nhạc nền</span>
                </button>
              </div>
            )}
          </div>

          {/* 5. Publish & Export */}
          <button
            type="button"
            onClick={() => handleNavigate('publish')}
            className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 font-medium transition-colors whitespace-nowrap ${
              activePage === 'publish'
                ? 'bg-white text-[#4E3ED4] font-semibold shadow-sm'
                : 'text-white/90 hover:bg-white/12'
            }`}
            title="Xuất bản & Sao lưu"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Xuất bản & Sao lưu</span>}
          </button>
        </nav>

        {/* Admin Account & Storage Footer */}
        <div className="p-3.5 border-t border-white/15 space-y-3 shrink-0">
          {!sidebarCollapsed && (
            <div className="text-[11px] text-white/75 space-y-0.5 px-1">
              <p className="font-semibold text-white/95 truncate">
                Quản trị: {authUser.username}
              </p>
              <p className="font-mono tabular-nums">
                {(totalStorageBytes / (1024 * 1024)).toFixed(2)} MB · {tours.length} dự án
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Đăng xuất"
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Đăng xuất</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Mở menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {pageMeta.title}
              </h1>
              <p className="hidden md:block text-xs text-slate-500 truncate">
                {pageMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Active Project Selector Dropdown */}
            <div className="hidden sm:flex items-center gap-2">
              <label htmlFor="active-tour-select" className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Dự án:
              </label>
              <select
                id="active-tour-select"
                value={activeTour?.id || ''}
                onChange={(e) => {
                  setActiveTourId(e.target.value);
                  setEditorTargetSceneId(null);
                }}
                className="max-w-[240px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#6C5CE7] focus:bg-white focus:outline-none truncate"
              >
                {tours.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Preview Tour Button */}
            <button
              type="button"
              disabled={!activeTour}
              onClick={() => handleOpenPreview()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#6C5CE7]/30 bg-[#F4F2FF] hover:bg-[#EAE6FF] px-3.5 py-2 text-xs font-semibold text-[#4E3ED4] transition-colors whitespace-nowrap disabled:opacity-40"
            >
              <Eye className="w-4 h-4" />
              <span>Xem trước Tour</span>
            </button>

            {/* Save Project Button */}
            <button
              type="button"
              disabled={!activeTour}
              onClick={handleManualSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-40"
            >
              <Save className="w-4 h-4" />
              <span className="hidden sm:inline">Lưu dự án</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardView
              mode="dashboard"
              tours={tours}
              mediaList={mediaList}
              totalStorageBytes={totalStorageBytes}
              onSelectTour={(id) => {
                setActiveTourId(id);
                setActivePage('tours');
              }}
              onPreviewTour={(id) => handleOpenPreview(id)}
              onManageScenes={(id) => {
                setActiveTourId(id);
                setActivePage('scenes');
              }}
            />
          )}

          {activePage === 'statistics' && (
            <DashboardView
              mode="statistics"
              tours={tours}
              mediaList={mediaList}
              totalStorageBytes={totalStorageBytes}
              onSelectTour={(id) => {
                setActiveTourId(id);
                setActivePage('tours');
              }}
              onPreviewTour={(id) => handleOpenPreview(id)}
              onManageScenes={(id) => {
                setActiveTourId(id);
                setActivePage('scenes');
              }}
            />
          )}

          {activePage === 'tours' && (
            <TourListView
              tours={tours}
              activeTourId={activeTour?.id || ''}
              onCreateTour={handleCreateTour}
              onUpdateTourMeta={(t) =>
                handleUpdateTour(t, `Đã cập nhật thông tin "${t.title}".`)
              }
              onManageScenes={(id) => {
                setActiveTourId(id);
                setEditorTargetSceneId(null);
                setActivePage('scenes');
              }}
              onPreviewTour={(id) => handleOpenPreview(id)}
              onCloneTour={handleCloneTour}
              onExportTourJson={async (t) => {
                await exportTourToJson(t);
                notify('success', `Đã xuất tệp sao lưu JSON cho "${t.title}".`);
              }}
              onDeleteTour={handleDeleteTour}
              onRestoreSampleTour={handleRestoreSampleTour}
            />
          )}

          {activePage === 'scenes' && activeTour && (
            <ScenesEditorView
              tour={activeTour}
              initialSceneId={editorTargetSceneId}
              initialFocus={editorFocus}
              onUpdateTour={handleUpdateTour}
              onMediaChanged={refreshMediaAndQuota}
              onNotify={notify}
            />
          )}

          {activePage === 'hotspots' && activeTour && (
            <MarkersOverviewView
              mode="hotspots"
              tour={activeTour}
              onJumpToMarker={handleJumpToMarker}
              onUpdateTour={handleUpdateTour}
            />
          )}

          {activePage === 'pois' && activeTour && (
            <MarkersOverviewView
              mode="pois"
              tour={activeTour}
              onJumpToMarker={handleJumpToMarker}
              onUpdateTour={handleUpdateTour}
            />
          )}

          {activePage === 'floorplan' && activeTour && (
            <FloorplanEditorView
              tour={activeTour}
              onUpdateTour={handleUpdateTour}
              onMediaChanged={refreshMediaAndQuota}
            />
          )}

          {activePage === 'settings' && activeTour && (
            <TourSettingsView
              tour={activeTour}
              audioAssets={audioAssets}
              onUpdateTour={handleUpdateTour}
              onMediaChanged={refreshMediaAndQuota}
              onNotify={notify}
            />
          )}

          {activePage === 'media-images' && (
            <MediaLibraryView
              mode="images"
              mediaList={mediaList}
              activeTour={activeTour}
              onUpdateTour={handleUpdateTour}
              onMediaChanged={refreshMediaAndQuota}
              onNotify={notify}
            />
          )}

          {activePage === 'media-audio' && (
            <MediaLibraryView
              mode="audio"
              mediaList={mediaList}
              activeTour={activeTour}
              onUpdateTour={handleUpdateTour}
              onMediaChanged={refreshMediaAndQuota}
              onNotify={notify}
            />
          )}

          {activePage === 'publish' && activeTour && (
            <PublishExportView
              tour={activeTour}
              existingSlugs={tours
                .filter((t) => t.id !== activeTour.id)
                .map((t) => (t.slug || '').toLowerCase())
                .filter(Boolean)}
              onPreviewTour={() => handleOpenPreview()}
              onUpdateTour={handleUpdateTour}
              onImportedTour={async (imported) => {
                setTours((prev) => [imported, ...prev]);
                setActiveTourId(imported.id);
                await refreshMediaAndQuota();
              }}
              onNotify={notify}
            />
          )}

          {/* Guard empty state if all tours were deleted */}
          {!activeTour &&
            ['scenes', 'hotspots', 'pois', 'floorplan', 'settings', 'publish'].includes(
              activePage,
            ) && (
              <div className="rounded-xl bg-white border border-slate-200 p-12 text-center">
                <p className="text-base font-semibold text-slate-900">
                  Hiện chưa có dự án Tour nào được chọn
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Vui lòng tạo tour mới hoặc nạp lại tour mẫu Đình Cao Dương trong mục Danh sách Tour.
                </p>
                <button
                  type="button"
                  onClick={() => setActivePage('tours')}
                  className="mt-4 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2 text-sm font-semibold text-white"
                >
                  Đi tới Danh sách Tour
                </button>
              </div>
            )}
        </main>
      </div>

      {/* Full-Screen 100vw x 100vh Frontend VR Viewer */}
      {previewTour && (
        <VrViewerModal
          tour={previewTour}
          showExitToCms={!launchedDirectVr}
          onExit={() => {
            setVrPreviewTourId(null);
            setLaunchedDirectVr(false);
          }}
        />
      )}

      {/* Toast Notification Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-xl px-4 py-3 text-xs font-semibold shadow-lg border flex items-center justify-between gap-3 ${
                toast.type === 'success'
                  ? 'bg-emerald-950 text-emerald-50 border-emerald-700'
                  : toast.type === 'error'
                    ? 'bg-red-950 text-red-50 border-red-700'
                    : 'bg-slate-900 text-slate-100 border-slate-700'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
