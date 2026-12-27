import React, { useState } from 'react';
import {
  Compass,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  ShieldCheck,
  User,
} from 'lucide-react';

export interface AuthUser {
  username: string;
  role: 'super_admin';
}

interface LoginViewProps {
  needsSetup: boolean;
  envConfigured: boolean;
  missingEnvConfig?: boolean;
  suggestedUsername: string;
  onAuthenticated: (token: string, user: AuthUser, envConfigured: boolean) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  needsSetup,
  envConfigured,
  missingEnvConfig = false,
  suggestedUsername,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState<string>(suggestedUsername || 'admin');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setErrorMsg('Vui lòng nhập tên đăng nhập.');
      return;
    }
    if (!password) {
      setErrorMsg('Vui lòng nhập mật khẩu.');
      return;
    }

    if (needsSetup) {
      if (password.length < 6) {
        setErrorMsg('Mật khẩu cần tối thiểu 6 ký tự.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Mật khẩu xác nhận không khớp.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUser, password }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        token?: string;
        user?: AuthUser;
        error?: string;
        envConfigured?: boolean;
      };

      if (!response.ok || !data.token || !data.user) {
        setErrorMsg(data.error || 'Không thể xác thực tài khoản. Vui lòng thử lại.');
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token, data.user, Boolean(data.envConfigured ?? envConfigured));
    } catch {
      setErrorMsg('Không thể kết nối tới máy chủ xác thực. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xl">
        {/* Left Brand Panel */}
        <div className="md:col-span-5 bg-gradient-to-br from-[#6C5CE7] via-[#5E4ED8] to-[#4636B8] text-white p-8 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/18 border border-white/25 flex items-center justify-center font-extrabold text-sm tracking-tight shrink-0">
                VR
              </div>
              <div>
                <p className="font-extrabold tracking-wide text-base leading-tight">
                  VR360 STUDIO
                </p>
                <p className="text-[11px] text-white/75">
                  Hệ thống Quản trị Tour Thực tế ảo
                </p>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <h1 className="text-2xl font-bold leading-snug">
                {needsSetup
                  ? 'Khởi tạo tài khoản quản trị tối cao'
                  : 'Đăng nhập khu vực quản trị'}
              </h1>
              <p className="text-sm text-white/80 leading-relaxed">
                {needsSetup
                  ? 'Thiết lập mật khẩu một lần để khóa bảo vệ trang quản trị VR360 Studio trước khi quản lý phòng, hotspot và xuất bản tour.'
                  : 'Vui lòng xác thực tài khoản quản trị tối cao để truy cập bảng điều khiển, chỉnh sửa không gian 360° và xuất bản dự án.'}
              </p>
            </div>
          </div>

          <div className="space-y-3 border-t border-white/15 pt-5 text-xs text-white/85">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-white" />
              <span>
                Mật khẩu được kiểm tra trực tiếp trên máy chủ và lưu dưới dạng mã băm bảo mật.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Compass className="w-4 h-4 shrink-0 mt-0.5 text-white" />
              <span>
                Các liên kết xem tour độc lập và mã QR vẫn mở trực tiếp cho khách tham quan không cần đăng nhập.
              </span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-slate-900">
              {needsSetup ? 'Thiết lập lần đầu' : 'Chào mừng trở lại'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {needsSetup
                ? 'Nhập tên tài khoản và mật khẩu bạn muốn dùng làm tài khoản quản trị tối cao.'
                : 'Nhập thông tin tài khoản quản trị để tiếp tục.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {/* Username */}
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-slate-700"
              >
                Tên đăng nhập
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  disabled={submitting}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-[#6C5CE7] focus:bg-white focus:outline-none transition-colors disabled:opacity-60"
                />
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700"
              >
                {needsSetup ? 'Mật khẩu quản trị mới' : 'Mật khẩu'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? 'Tối thiểu 6 ký tự' : 'Nhập mật khẩu'}
                  disabled={submitting}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-10 py-2.5 text-sm text-slate-900 focus:border-[#6C5CE7] focus:bg-white focus:outline-none transition-colors disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Confirm Password on first-run setup */}
            {needsSetup && (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-confirm-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Xác nhận mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-confirm-password"
                    type={showConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu"
                    disabled={submitting}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-10 py-2.5 text-sm text-slate-900 focus:border-[#6C5CE7] focus:bg-white focus:outline-none transition-colors disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={showConfirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#6C5CE7] hover:bg-[#5646D1] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 mt-1"
            >
              <LogIn className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Đang xác thực...'
                  : needsSetup
                    ? 'Thiết lập & Vào quản trị'
                    : 'Đăng nhập quản trị'}
              </span>
            </button>
          </form>

          {missingEnvConfig && (
            <div className="mt-5 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-900 leading-relaxed space-y-1">
              <p className="font-semibold">Chưa cấu hình tài khoản quản trị trên máy chủ Vercel</p>
              <p>
                Vào <strong>Vercel → Project → Settings → Environment Variables</strong>, thêm{' '}
                <span className="font-mono font-semibold">ADMIN_USERNAME</span> và{' '}
                <span className="font-mono font-semibold">ADMIN_PASSWORD</span> rồi nhấn{' '}
                <strong>Redeploy</strong> để kích hoạt đăng nhập.
              </p>
            </div>
          )}

          {needsSetup && (
            <p className="mt-5 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 leading-relaxed">
              Để tài khoản được giữ cố định sau mỗi lần khởi động lại hoặc triển khai công khai, bạn có thể đặt thêm <span className="font-mono font-semibold">ADMIN_USERNAME</span> và <span className="font-mono font-semibold">ADMIN_PASSWORD</span> trong mục <strong>Settings → Secrets</strong>.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
