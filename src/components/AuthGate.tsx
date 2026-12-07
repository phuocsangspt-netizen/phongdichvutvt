import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Lock,
  LogOut,
  Clock,
  CheckCircle2,
  Send,
  AlertCircle,
  RefreshCw,
  Sun,
  Moon,
} from 'lucide-react';
import { AccessRequest, UserAccount } from '../types/appointment';
import { ThemeMode } from '../hooks/useTheme';

interface AuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  profileLoading: boolean;
  staffProfile: UserAccount | null;
  myAccessRequest: AccessRequest | null;
  authError: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSubmitAccessRequest: (
    requestedRole: 'le_tan' | 'co_van' | 'dat_hen',
    fullName: string,
    note: string
  ) => Promise<void>;
}

const HERO_IMAGE_SRC = '/assets/service-bay-hero.jpg';
const TVT_LOGO_SRC = '/assets/aistudio/LOGO_TVT-01_5546f4c2.png';

export const AuthGate: React.FC<AuthGateProps> = ({
  firebaseUser,
  authLoading,
  profileLoading,
  staffProfile,
  myAccessRequest,
  authError,
  theme,
  onToggleTheme,
  onGoogleSignIn,
  onSignOut,
  onSubmitAccessRequest,
}) => {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [requestedRole, setRequestedRole] = useState<'le_tan' | 'co_van' | 'dat_hen'>('le_tan');
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [note, setNote] = useState('');
  const [isSubmittingReq, setIsSubmittingReq] = useState(false);
  const [reqFeedback, setReqFeedback] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  useEffect(() => {
    if (firebaseUser?.displayName && !fullName) {
      setFullName(firebaseUser.displayName);
    }
  }, [firebaseUser?.displayName, fullName]);

  const handleSignInClick = async () => {
    setLocalError(null);
    setIsSigningIn(true);
    try {
      await onGoogleSignIn();
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setLocalError(err?.message || 'Đăng nhập Google không thành công. Vui lòng thử lại.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setReqFeedback(null);
    setIsSubmittingReq(true);
    try {
      await onSubmitAccessRequest(
        requestedRole,
        fullName.trim() || firebaseUser?.displayName || 'Nhân viên mới',
        note.trim()
      );
      setReqFeedback('Đã gửi yêu cầu cấp quyền tới Quản lý.');
    } catch (err: any) {
      setLocalError(err?.message || 'Không thể gửi yêu cầu cấp quyền.');
    } finally {
      setIsSubmittingReq(false);
    }
  };

  const renderSplitShell = (rightContent: React.ReactNode) => (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-white dark:bg-[#0B0D11] text-zinc-950 dark:text-zinc-100 transition-colors duration-200">
      {/* Left Welcome Panel */}
      <section className="relative lg:col-span-7 min-h-[240px] sm:min-h-[280px] lg:min-h-screen bg-[#0B0D11] overflow-hidden flex flex-col justify-between p-6 sm:p-10 xl:p-14">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(39,46,63,0.65),rgba(11,13,17,1)_72%)]" />
        {!heroImageFailed && (
          <img
            src={HERO_IMAGE_SRC}
            alt="Không gian xưởng dịch vụ Toyota Vũng Tàu"
            referrerPolicy="no-referrer"
            onError={() => setHeroImageFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center select-none"
          />
        )}

        {/* Clean dark gradient overlay for contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#090B0F]/75 via-[#090B0F]/20 to-[#090B0F]/90"
        />

        {/* Top Brand Name */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="w-9 h-[2px] bg-[#EB0A1E]" />
            <div className="flex flex-wrap items-baseline gap-x-2 text-white">
              <span className="font-display text-base sm:text-lg font-extrabold tracking-tight">
                TOYOTA VŨNG TÀU
              </span>
              <span aria-hidden="true" className="text-white/40 text-sm">
                ·
              </span>
              <span className="text-xs sm:text-sm font-medium text-zinc-200">
                Phòng dịch vụ
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 backdrop-blur-sm border border-white/15 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-300" />
                <span>Sáng</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-zinc-200" />
                <span>Tối</span>
              </>
            )}
          </button>
        </div>

        {/* Bottom Welcome Message */}
        <div className="relative z-10 mt-10 lg:mt-auto max-w-lg space-y-2.5">
          <h1 className="font-display text-2xl sm:text-3xl xl:text-4xl font-bold tracking-tight text-white leading-[1.2] [text-wrap:balance]">
            Chào mừng đến với Phòng Dịch Vụ
          </h1>
          <p className="text-sm text-zinc-200/90 leading-relaxed">
            Chúc bạn một ngày làm việc hiệu quả cùng hệ thống đặt hẹn và tiếp nhận xe Toyota Vũng Tàu.
          </p>
        </div>
      </section>

      {/* Right Clean Login Panel */}
      <section className="lg:col-span-5 flex flex-col justify-between bg-white dark:bg-[#0D0F14] lg:border-l border-zinc-200 dark:border-zinc-800/80 min-h-[calc(100vh-240px)] lg:min-h-screen">
        {/* Desktop Theme Switch */}
        <div className="hidden lg:flex items-center justify-end px-10 pt-7">
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Sáng</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-zinc-600" />
                <span>Tối</span>
              </>
            )}
          </button>
        </div>

        {/* Centered Login Area */}
        <div className="flex-1 flex flex-col justify-center px-6 sm:px-10 xl:px-14 py-10 w-full max-w-[400px] mx-auto">
          <div className="mb-8 flex justify-center lg:justify-start">
            <div className="inline-flex items-center dark:bg-white dark:px-4 dark:py-3 dark:rounded-xl">
              <img
                src={TVT_LOGO_SRC}
                alt="Logo Toyota Vũng Tàu"
                referrerPolicy="no-referrer"
                className="h-20 sm:h-24 w-auto object-contain select-none"
              />
            </div>
          </div>
          {rightContent}
        </div>

        {/* Minimal Footer */}
        <div className="px-6 sm:px-10 pb-6 text-center lg:text-left text-[11px] text-zinc-400 dark:text-zinc-500">
          Toyota Vũng Tàu · Phòng dịch vụ
        </div>
      </section>
    </div>
  );

  // Loading state
  if (authLoading || (firebaseUser && profileLoading)) {
    return renderSplitShell(
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <RefreshCw className="w-5 h-5 text-[#EB0A1E] animate-spin shrink-0" />
          <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white tracking-tight">
            Đang đăng nhập...
          </h2>
        </div>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Vui lòng chờ trong giây lát.
        </p>
      </div>
    );
  }

  // Case 1: Not signed in
  if (!firebaseUser) {
    return renderSplitShell(
      <div className="space-y-6">
        <div className="space-y-2">
          <h2 className="font-display text-2xl sm:text-[1.75rem] font-bold tracking-tight text-zinc-950 dark:text-white">
            Đăng nhập
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Sử dụng tài khoản Google đã được cấp quyền để vào hệ thống.
          </p>
        </div>

        {(authError || localError) && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs leading-relaxed flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{localError || authError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleSignInClick}
          disabled={isSigningIn}
          className="w-full min-h-[48px] py-3.5 px-5 bg-zinc-950 hover:bg-zinc-800 active:scale-[0.99] dark:bg-white dark:hover:bg-zinc-100 disabled:opacity-60 text-white dark:text-zinc-950 font-semibold text-sm rounded-xl transition-all duration-150 flex items-center justify-center gap-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EB0A1E] whitespace-nowrap"
        >
          {isSigningIn ? (
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
          ) : (
            <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            </span>
          )}
          <span>{isSigningIn ? 'Đang kết nối Google...' : 'Đăng nhập với Google'}</span>
        </button>
      </div>
    );
  }

  // Case 2: Locked account
  if (staffProfile && !staffProfile.isActive) {
    return renderSplitShell(
      <div className="space-y-6">
        <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 flex items-center justify-center text-[#EB0A1E] dark:text-red-400">
          <Lock className="w-5 h-5" />
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Tài khoản đang tạm khóa
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Tài khoản <strong className="text-zinc-900 dark:text-zinc-100">{staffProfile.fullName}</strong> ({staffProfile.email}) hiện đang tạm ngưng quyền truy cập.
          </p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[44px] py-2.5 px-4 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Đăng xuất / Đổi tài khoản</span>
        </button>
      </div>
    );
  }

  // Case 3: Pending Approval / Access Request
  return renderSplitShell(
    <div className="space-y-6">
      <div className="pb-4 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {firebaseUser.photoURL ? (
            <img
              src={firebaseUser.photoURL}
              alt={firebaseUser.displayName || 'Người dùng'}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full border border-zinc-200 dark:border-zinc-800 shrink-0 object-cover"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-800 dark:text-zinc-100 font-bold text-sm shrink-0">
              {(firebaseUser.email || 'U')[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
              {firebaseUser.displayName || 'Tài khoản Google'}
            </div>
            <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate">
              {firebaseUser.email}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Đăng xuất</span>
        </button>
      </div>

      {myAccessRequest && myAccessRequest.status === 'pending' ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Clock className="w-5 h-5" />
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Đang chờ Quản lý phê duyệt
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Hệ thống sẽ tự động mở ngay khi Quản lý duyệt email{' '}
              <strong className="font-mono text-zinc-900 dark:text-zinc-100">{firebaseUser.email}</strong>.
            </p>
          </div>

          <dl className="divide-y divide-zinc-200 dark:divide-zinc-800/80 border-t border-b border-zinc-200 dark:border-zinc-800/80 text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Họ tên</dt>
              <dd className="font-semibold text-zinc-950 dark:text-white text-right">
                {myAccessRequest.fullName}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-zinc-500 dark:text-zinc-400">Vị trí</dt>
              <dd className="font-semibold text-[#EB0A1E] dark:text-red-400 text-right">
                {myAccessRequest.requestedRole === 'le_tan'
                  ? 'Lễ Tân'
                  : myAccessRequest.requestedRole === 'co_van'
                  ? 'Cố Vấn Dịch Vụ'
                  : 'Đặt Hẹn'}
              </dd>
            </div>
            {myAccessRequest.note && (
              <div className="py-3 flex items-start justify-between gap-4">
                <dt className="text-zinc-500 dark:text-zinc-400 shrink-0">Ghi chú</dt>
                <dd className="text-zinc-800 dark:text-zinc-200 text-right">{myAccessRequest.note}</dd>
              </div>
            )}
          </dl>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <div className="w-8 h-[2px] bg-[#EB0A1E]" />
            <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Yêu cầu cấp quyền
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Chọn vị trí công tác để Quản lý kích hoạt tài khoản.
            </p>
          </div>

          {(localError || authError) && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{localError || authError}</span>
            </div>
          )}

          {reqFeedback && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{reqFeedback}</span>
            </div>
          )}

          <form onSubmit={handleRequestSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Họ và tên
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="VD: Nguyễn Thị Mai"
                className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl text-zinc-950 dark:text-white text-sm placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 dark:focus:border-white transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Vị trí công tác
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'le_tan', label: 'Lễ Tân' },
                  { id: 'co_van', label: 'Cố Vấn DV' },
                  { id: 'dat_hen', label: 'Đặt Hẹn' },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRequestedRole(r.id as 'le_tan' | 'co_van' | 'dat_hen')}
                    className={`min-h-[40px] py-2 px-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      requestedRole === r.id
                        ? 'bg-zinc-950 dark:bg-white border-zinc-950 dark:border-white text-white dark:text-zinc-950'
                        : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Ghi chú (tùy chọn)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: Tổ lễ tân ca sáng..."
                maxLength={250}
                className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl text-zinc-950 dark:text-white text-sm placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 dark:focus:border-white transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingReq}
              className="w-full min-h-[44px] py-3 px-4 bg-[#EB0A1E] hover:bg-[#D1091B] disabled:opacity-60 text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>{isSubmittingReq ? 'Đang gửi...' : 'Gửi yêu cầu cấp quyền'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
