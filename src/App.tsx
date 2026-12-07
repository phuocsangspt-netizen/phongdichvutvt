import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, AlertCircle, X, WifiOff, Wifi, RefreshCw } from 'lucide-react';
import {
  AccessRequest,
  AdvisorPickupRequest,
  Appointment,
  AuditLogEntry,
  GoogleSheetsConfig,
  ReceptionEntry,
  ServiceAdvisor,
  SystemSettings,
  UserAccount,
} from './types/appointment';
import {
  ALL_TIME_SLOTS,
  INITIAL_APPOINTMENTS,
  INITIAL_RECEPTION_ENTRIES,
  SERVICE_ADVISORS,
} from './data/mockData';
import {
  subscribeAuthState,
  signInWithGoogleApp,
  getAccessToken,
  logout,
} from './services/firebaseAuth';
import {
  bootstrapAdminIfNeeded,
  subscribeMyStaffProfile,
  subscribeMyAccessRequest,
  subscribeAllStaff,
  subscribeAllAccessRequests,
  subscribeAdvisors,
  subscribeAdvisorRequests,
  subscribeAppointments,
  subscribeReceptionEntries,
  subscribeWorkshopSettings,
  subscribeAuditLogs,
  submitAccessRequest,
  deleteAccessRequest,
  upsertStaffAccount,
  deleteStaffAccount,
  saveAppointmentToFirestore,
  AppointmentConflictError,
  normalizePlateKey,
  syncAppointmentStatusFromWorkflow,
  syncAppointmentByIdFromWorkflow,
  deleteAppointmentFromFirestore,
  saveReceptionToFirestore,
  transferReceptionToAdvisorAtomic,
  recallReceptionToWaitingAtomic,
  ReceptionConflictError,
  returnVehicleToWaitingQueue,
  deleteReceptionFromFirestore,
  requestVehiclePickup,
  cancelVehiclePickupRequest,
  saveWorkshopSettingsToFirestore,
  fetchBackupSnapshotFromFirestore,
  seedSampleWorkshopDataIfEmpty,
} from './services/firestoreService';
import { exportAllToGoogleSheets } from './services/googleSheets';
import {
  addDaysToDateString,
  addMonthsToDateString,
  getLocalDateString,
  getNextAvailableSlot,
  isSlotInPast,
} from './utils/timeSlots';
import { AuthGate } from './components/AuthGate';
import { Header, AppointmentViewMode } from './components/Header';
import { TimelineGrid } from './components/TimelineGrid';
import { WeekCalendarView } from './components/WeekCalendarView';
import { MonthCalendarView } from './components/MonthCalendarView';
import { TableView } from './components/TableView';
import { ReceptionTab } from './components/ReceptionTab';
import { AdvisorTab } from './components/AdvisorTab';
import { AppointmentModal } from './components/AppointmentModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useTheme } from './hooks/useTheme';
import { useMidnightRollover, useNetworkStatus } from './hooks/useWorkshopRuntime';

// Lazy-load secondary & chart-heavy modules to keep initial load fast on workshop tablets/TVs
const ReceptionTvBoard = React.lazy(() =>
  import('./components/ReceptionTvBoard').then((m) => ({ default: m.ReceptionTvBoard }))
);
const ReportsTab = React.lazy(() =>
  import('./components/ReportsTab').then((m) => ({ default: m.ReportsTab }))
);
const SettingsTab = React.lazy(() =>
  import('./components/SettingsTab').then((m) => ({ default: m.SettingsTab }))
);

type MainTab = 'dat_hen' | 'le_tan' | 'co_van' | 'bao_cao' | 'cai_dat';

const TAB_LABELS: Record<MainTab, string> = {
  dat_hen: 'Đặt Hẹn',
  le_tan: 'Lễ Tân Tiếp Nhận',
  co_van: 'Cố Vấn Dịch Vụ',
  bao_cao: 'Báo Cáo KPI',
  cai_dat: 'Cài Đặt Hệ Thống',
};

const TabLoadingFallback: React.FC = () => (
  <div className="w-full py-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
    <div className="w-7 h-7 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
    <span className="text-xs font-medium">Đang tải phân hệ...</span>
  </div>
);

const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  workshopName: 'Toyota Vũng Tàu',
  branchName: 'Phòng dịch vụ',
  phoneNumber: '0903123456',
  address: 'Vũng Tàu',
  autoSyncInterval: 15,
  allowReceptionCheckInWithoutAppointment: true,
  defaultDurationMinutes: 30,
};

const DEFAULT_SHEETS_CONFIG: GoogleSheetsConfig = {
  spreadsheetId: null,
  spreadsheetUrl: null,
  sheetTitle: 'CSDL Xưởng Dịch Vụ Ô Tô',
  lastSyncedAt: null,
  isAutoSyncEnabled: false,
  syncIntervalSeconds: 900,
  syncStatus: 'idle',
};

const SHEETS_AUTO_BACKUP_LOCK_KEY = 'tvt_sheets_auto_backup_ts';

function getDefaultTabForUser(user: UserAccount): MainTab {
  if (user.role === 'le_tan' && user.permissions.canAccessLeTan) return 'le_tan';
  if (user.role === 'co_van' && user.permissions.canAccessCoVan) return 'co_van';
  if (user.role === 'dat_hen' && user.permissions.canAccessDatHen) return 'dat_hen';
  if (user.permissions.canAccessDatHen) return 'dat_hen';
  if (user.permissions.canAccessLeTan) return 'le_tan';
  if (user.permissions.canAccessCoVan) return 'co_van';
  if (user.role === 'quan_ly' || user.permissions.canAccessReports) return 'bao_cao';
  if (user.permissions.canAccessSettings) return 'cai_dat';
  return 'dat_hen';
}

function isTabAllowed(tab: MainTab, user: UserAccount): boolean {
  if (tab === 'dat_hen') return user.permissions.canAccessDatHen;
  if (tab === 'le_tan') return user.permissions.canAccessLeTan;
  if (tab === 'co_van') return user.permissions.canAccessCoVan;
  if (tab === 'bao_cao') return user.role === 'quan_ly' || user.permissions.canAccessReports;
  if (tab === 'cai_dat') return user.permissions.canAccessSettings;
  return false;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const { isOnline, justReconnected } = useNetworkStatus();

  // Snapshot clock for AppointmentModal only (avoids re-rendering App & open forms every 30s)
  const [modalNow, setModalNow] = useState<Date>(() => new Date());

  // Auth & Staff RBAC state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [staffProfile, setStaffProfile] = useState<UserAccount | null>(null);
  const [myAccessRequest, setMyAccessRequest] = useState<AccessRequest | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Operational Firestore data (real-time)
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [receptionEntries, setReceptionEntries] = useState<ReceptionEntry[]>([]);
  const [firestoreAdvisors, setFirestoreAdvisors] = useState<ServiceAdvisor[]>([]);
  const [advisorRequests, setAdvisorRequests] = useState<AdvisorPickupRequest[]>([]);
  const [userAccounts, setUserAccounts] = useState<UserAccount[]>([]);
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [sheetsConfig, setSheetsConfig] = useState<GoogleSheetsConfig>(DEFAULT_SHEETS_CONFIG);

  // Navigation & UI filters
  const [isStandaloneTvTab] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('view') === 'tv_tiep_nhan';
    } catch {
      return false;
    }
  });
  const [isTvMode, setIsTvMode] = useState<boolean>(isStandaloneTvTab);
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString(new Date()));
  const [modalDefaultDate, setModalDefaultDate] = useState<string>(() => getLocalDateString(new Date()));

  // Auto-advance selectedDate across midnight (00:00) if user is currently viewing "today"
  const handleMidnightRollover = useCallback((newToday: string, previousToday: string) => {
    setSelectedDate((prev) => (prev === previousToday ? newToday : prev));
    setModalDefaultDate((prev) => (prev === previousToday ? newToday : prev));
  }, []);
  useMidnightRollover(handleMidnightRollover);

  const [activeMainTab, setActiveMainTab] = useState<MainTab>('dat_hen');
  const [hasInitializedTab, setHasInitializedTab] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<AppointmentViewMode>('day');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAdvisorFilter, setSelectedAdvisorFilter] = useState('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('');
  const [selectedServiceTypeFilter, setSelectedServiceTypeFilter] = useState('');

  // Modals & Reports scoped date range (prevents unbounded all-time Firestore reads)
  const [isAppointmentModalOpen, setIsAppointmentModalOpen] = useState(false);
  const [reportsDateRange, setReportsDateRange] = useState<{ startDate: string; endDate: string }>(
    () => {
      const now = new Date();
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return {
        startDate: getLocalDateString(first),
        endDate: getLocalDateString(last),
      };
    }
  );
  const handleReportsDateRangeChange = useCallback(
    (next: { startDate: string; endDate: string }) => {
      setReportsDateRange((prev) =>
        prev.startDate === next.startDate && prev.endDate === next.endDate ? prev : next
      );
    },
    []
  );
  const [editingAppointment, setEditingAppointment] = useState<Partial<Appointment> | null>(null);
  const [defaultSlot, setDefaultSlot] = useState<string>('14:00');
  const [defaultBayId, setDefaultBayId] = useState<string>('bay_bd_1');

  // Inline toast notifications (never use window.alert)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Real-time listener error recovery & anti-double-submit guard
  const [syncError, setSyncError] = useState<string | null>(null);
  const [subscriptionEpoch, setSubscriptionEpoch] = useState<number>(0);
  const inFlightActionsRef = useRef<Set<string>>(new Set());

  const runExclusiveAction = useCallback(async <T,>(
    key: string,
    fn: () => Promise<T>
  ): Promise<T | undefined> => {
    if (inFlightActionsRef.current.has(key)) return undefined;
    inFlightActionsRef.current.add(key);
    try {
      return await fn();
    } finally {
      inFlightActionsRef.current.delete(key);
    }
  }, []);

  const handleReconnectListeners = useCallback(() => {
    setSyncError(null);
    setSubscriptionEpoch((n) => n + 1);
  }, []);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  // =========================================================================
  // 1. Firebase Auth Listener + Admin Bootstrap + Own Staff Profile Watcher
  // =========================================================================
  useEffect(() => {
    const unsubscribe = subscribeAuthState((user) => {
      setFirebaseUser(user);
      setAuthLoading(false);
      if (!user) {
        setStaffProfile(null);
        setMyAccessRequest(null);
        setProfileLoading(false);
        setHasInitializedTab(false);
        setAppointments([]);
        setReceptionEntries([]);
        setFirestoreAdvisors([]);
        setAdvisorRequests([]);
        setUserAccounts([]);
        setAccessRequests([]);
        setAuditLogs([]);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!firebaseUser?.email) {
      setStaffProfile(null);
      setMyAccessRequest(null);
      setProfileLoading(false);
      return;
    }

    let isMounted = true;
    let unsubProfile: (() => void) | null = null;
    let unsubRequest: (() => void) | null = null;

    setProfileLoading(true);
    setAuthError(null);

    (async () => {
      try {
        await bootstrapAdminIfNeeded(firebaseUser);
      } catch (err: any) {
        if (isMounted) {
          setAuthError(err?.message || 'Không thể xác thực hồ sơ nhân viên.');
        }
      }

      if (!isMounted || !firebaseUser.email) return;

      unsubProfile = subscribeMyStaffProfile(
        firebaseUser.email,
        (profile) => {
          if (!isMounted) return;
          setStaffProfile(profile);
          setProfileLoading(false);
        },
        (err) => {
          if (!isMounted) return;
          setAuthError(err?.message || 'Lỗi khi tải hồ sơ phân quyền.');
          setProfileLoading(false);
        }
      );

      unsubRequest = subscribeMyAccessRequest(firebaseUser.email, (req) => {
        if (!isMounted) return;
        setMyAccessRequest(req);
      });
    })();

    return () => {
      isMounted = false;
      if (unsubProfile) unsubProfile();
      if (unsubRequest) unsubRequest();
    };
  }, [firebaseUser]);

  // Keep active tab synced with user's permitted tabs
  useEffect(() => {
    if (!staffProfile || !staffProfile.isActive) return;

    if (!hasInitializedTab) {
      setActiveMainTab(getDefaultTabForUser(staffProfile));
      setHasInitializedTab(true);
      return;
    }

    if (!isTabAllowed(activeMainTab, staffProfile)) {
      setActiveMainTab(getDefaultTabForUser(staffProfile));
    }
  }, [staffProfile, activeMainTab, hasInitializedTab]);

  // =========================================================================
  // 2. Operational Real-time Firestore Subscriptions (ONLY for active staff)
  // =========================================================================
  const isApprovedActiveStaff = Boolean(firebaseUser && staffProfile && staffProfile.isActive);
  const isAdmin = isApprovedActiveStaff && staffProfile?.role === 'quan_ly';
  const canReadOperational =
    isApprovedActiveStaff &&
    Boolean(
      isAdmin ||
        staffProfile?.permissions.canAccessDatHen ||
        staffProfile?.permissions.canAccessLeTan ||
        staffProfile?.permissions.canAccessCoVan ||
        staffProfile?.permissions.canAccessReports
    );
  const isEffectiveTvMode =
    isTvMode &&
    Boolean(
      staffProfile && (staffProfile.role === 'quan_ly' || staffProfile.permissions.canAccessLeTan)
    );

  // Scoped date windows for 100 vehicles/day scale (zero unbounded all-time subscriptions)
  const selectedMonthKey = selectedDate.slice(0, 7);
  const isReportsView = activeMainTab === 'bao_cao';
  const appointmentDateWindow = useMemo(() => {
    const todayStr = getLocalDateString(new Date());
    if (isReportsView) {
      return {
        startDate: reportsDateRange.startDate,
        endDate: reportsDateRange.endDate,
      };
    }
    // Lean month-anchored operational window (~2.2 months instead of 5 months -> >55% fewer reads & RAM)
    const todayMonthStart = `${todayStr.slice(0, 7)}-01`;
    const selectedMonthStart = `${selectedMonthKey}-01`;
    const minAnchor = selectedMonthStart < todayMonthStart ? selectedMonthStart : todayMonthStart;
    const maxAnchor = selectedMonthStart > todayMonthStart ? selectedMonthStart : todayMonthStart;
    return {
      startDate: addDaysToDateString(minAnchor, -7),
      endDate: addMonthsToDateString(maxAnchor, 2),
    };
  }, [isReportsView, reportsDateRange.startDate, reportsDateRange.endDate, selectedMonthKey]);

  const receptionSubscriptionOptions = useMemo(() => {
    if (isEffectiveTvMode) {
      return { onlyWaiting: true } as const;
    }
    if (isReportsView) {
      return {
        startDate: reportsDateRange.startDate,
        endDate: reportsDateRange.endDate,
      };
    }
    // Operational live mode: all active in-shop cars (even multi-day Đồng Sơn) + 250 most recent records
    return {
      includeAllActive: true,
      recentLimit: 250,
    };
  }, [isEffectiveTvMode, isReportsView, reportsDateRange.startDate, reportsDateRange.endDate]);

  // 2A. Core reference & admin subscriptions (skipped in lightweight TV Display Mode)
  useEffect(() => {
    if (!isApprovedActiveStaff) return;

    const unsubscribers: Array<() => void> = [];
    const onCoreError = () => {
      setSyncError('Kết nối đồng bộ cấu hình tạm gián đoạn. Vui lòng thử kết nối lại.');
    };

    unsubscribers.push(
      subscribeWorkshopSettings((remote) => {
        if (!remote) return;
        setSystemSettings((prev) => ({
          ...prev,
          ...Object.fromEntries(
            Object.entries(remote.systemSettings).filter(([, v]) => v !== undefined)
          ),
        }));
        setSheetsConfig((prev) => ({
          ...prev,
          ...Object.fromEntries(
            Object.entries(remote.sheetsConfig).filter(([, v]) => v !== undefined)
          ),
        }));
      }, onCoreError)
    );

    if (!isEffectiveTvMode) {
      unsubscribers.push(subscribeAdvisors(setFirestoreAdvisors));
      unsubscribers.push(subscribeAdvisorRequests(setAdvisorRequests, onCoreError));

      if (isAdmin) {
        unsubscribers.push(subscribeAllStaff(setUserAccounts));
        unsubscribers.push(subscribeAllAccessRequests(setAccessRequests));
      }
    }

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [isApprovedActiveStaff, isAdmin, isEffectiveTvMode, subscriptionEpoch]);

  // 2A-2. Lazy-subscribe Audit Logs ONLY when Manager opens Settings tab (avoids 600+ live pushes/day)
  useEffect(() => {
    if (!isAdmin || isEffectiveTvMode || activeMainTab !== 'cai_dat') return;
    return subscribeAuditLogs(setAuditLogs);
  }, [isAdmin, isEffectiveTvMode, activeMainTab, subscriptionEpoch]);

  // 2B. Operational appointments & reception subscriptions (optimized by TV mode & date window)
  useEffect(() => {
    if (!isApprovedActiveStaff || !canReadOperational) return;

    const unsubscribers: Array<() => void> = [];
    const onOperationalError = () => {
      setSyncError('Không thể đồng bộ dữ liệu thời gian thực từ máy chủ. Bấm "Thử kết nối lại" để khôi phục.');
    };

    if (isEffectiveTvMode) {
      // Lightweight TV Display Mode: only subscribe to vehicles currently waiting for reception
      unsubscribers.push(
        subscribeReceptionEntries(
          (entries) => {
            setSyncError(null);
            setReceptionEntries(entries);
          },
          onOperationalError,
          { onlyWaiting: true }
        )
      );
    } else {
      unsubscribers.push(
        subscribeAppointments(
          (list) => {
            setSyncError(null);
            setAppointments(list);
          },
          onOperationalError,
          appointmentDateWindow
        )
      );
      unsubscribers.push(
        subscribeReceptionEntries(
          (entries) => {
            setSyncError(null);
            setReceptionEntries(entries);
          },
          onOperationalError,
          receptionSubscriptionOptions
        )
      );
    }

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [
    isApprovedActiveStaff,
    canReadOperational,
    isEffectiveTvMode,
    appointmentDateWindow,
    receptionSubscriptionOptions,
    subscriptionEpoch,
  ]);

  // =========================================================================
  // 3. Google Sheets 1-Way Auto-Backup Engine (Never overwrites live Firestore)
  // =========================================================================
  const isSyncingRef = useRef(false);
  const latestSystemSettingsRef = useRef(systemSettings);
  latestSystemSettingsRef.current = systemSettings;

  const performAutoBackupPush = useCallback(async () => {
    if (
      !staffProfile ||
      !staffProfile.isActive ||
      (staffProfile.role !== 'quan_ly' && !staffProfile.permissions.canSyncSheets) ||
      !sheetsConfig.spreadsheetId ||
      !sheetsConfig.isAutoSyncEnabled ||
      isSyncingRef.current ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    ) {
      return;
    }

    // Only auto-backup when user already granted an active in-memory Sheets token
    const token = await getAccessToken();
    if (!token) return;

    // Cross-tab cooldown guard so multiple open tabs on the same workstation never duplicate pushes
    const safeIntervalSec = Math.max(300, sheetsConfig.syncIntervalSeconds || 900);
    const minIntervalMs = safeIntervalSec * 1000;
    const nowMs = Date.now();
    try {
      const lastLock = Number(window.localStorage.getItem(SHEETS_AUTO_BACKUP_LOCK_KEY) || '0');
      if (nowMs - lastLock < minIntervalMs * 0.85) return;
      window.localStorage.setItem(SHEETS_AUTO_BACKUP_LOCK_KEY, String(nowMs));
    } catch {
      // Ignore storage errors in restricted iframes
    }

    try {
      isSyncingRef.current = true;
      setSheetsConfig((prev) => ({ ...prev, syncStatus: 'syncing' }));

      // Fetch a complete 90-day snapshot directly from Firestore so auto-backup never truncates to the 250-row UI slice
      const snapshot = await fetchBackupSnapshotFromFirestore(
        '90d',
        staffProfile.role === 'quan_ly'
      );
      await exportAllToGoogleSheets(sheetsConfig.spreadsheetId, {
        appointments: snapshot.appointments,
        receptionEntries: snapshot.receptionEntries,
        userAccounts: snapshot.userAccounts,
        settings: latestSystemSettingsRef.current,
        scopeLabel: snapshot.scopeLabel,
        autoBackupMinutes: Math.round(safeIntervalSec / 60),
      });

      const nowTime = new Date().toLocaleTimeString('vi-VN');
      setSheetsConfig((prev) => ({
        ...prev,
        syncStatus: 'success',
        lastSyncedAt: `${nowTime} (Sao lưu tự động)`,
        syncErrorMessage: null,
      }));
    } catch (err: any) {
      console.warn('Auto Sheets backup notice:', err?.message || err);
      setSheetsConfig((prev) => ({ ...prev, syncStatus: 'idle' }));
    } finally {
      isSyncingRef.current = false;
    }
  }, [
    staffProfile,
    sheetsConfig.spreadsheetId,
    sheetsConfig.isAutoSyncEnabled,
    sheetsConfig.syncIntervalSeconds,
  ]);

  useEffect(() => {
    if (
      !staffProfile ||
      (staffProfile.role !== 'quan_ly' && !staffProfile.permissions.canSyncSheets) ||
      !sheetsConfig.spreadsheetId ||
      !sheetsConfig.isAutoSyncEnabled
    ) {
      return;
    }

    const intervalMs = Math.max(300, sheetsConfig.syncIntervalSeconds || 900) * 1000;
    const timer = window.setInterval(() => {
      void performAutoBackupPush();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    staffProfile,
    sheetsConfig.spreadsheetId,
    sheetsConfig.isAutoSyncEnabled,
    sheetsConfig.syncIntervalSeconds,
    performAutoBackupPush,
  ]);

  const handleUpdateSheetsConfig = useCallback(
    (nextConfig: GoogleSheetsConfig) => {
      setSheetsConfig(nextConfig);
      if (staffProfile && (staffProfile.role === 'quan_ly' || staffProfile.permissions.canSyncSheets)) {
        saveWorkshopSettingsToFirestore(systemSettings, nextConfig, staffProfile).catch((err) => {
          console.warn('Save sheets config notice:', err);
        });
      }
    },
    [staffProfile, systemSettings]
  );

  // =========================================================================
  // 4. Auth Gate Handlers
  // =========================================================================
  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogleApp();
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') return;
      setAuthError(err?.message || 'Đăng nhập Google thất bại. Vui lòng thử lại.');
    }
  };

  const handleSignOut = async () => {
    await logout();
  };

  const handleSubmitAccessRequest = async (
    requestedRole: 'le_tan' | 'co_van' | 'dat_hen',
    fullName: string,
    note: string
  ) => {
    if (!firebaseUser) return;
    await submitAccessRequest(firebaseUser, requestedRole, fullName, note);
  };

  // Dynamic Cố Vấn Dịch Vụ list (memoized so 30s clock ticks never create a new array reference)
  const activeAdvisors = useMemo<ServiceAdvisor[]>(() => {
    const base = firestoreAdvisors.length > 0 ? [...firestoreAdvisors] : [...SERVICE_ADVISORS];
    if (
      staffProfile &&
      staffProfile.role === 'co_van' &&
      !base.some((a) => a.name === staffProfile.fullName)
    ) {
      base.unshift({
        id: staffProfile.id,
        name: staffProfile.fullName,
        role: staffProfile.roleTitle || 'Cố Vấn Dịch Vụ',
        avatar: staffProfile.avatar,
      });
    }
    return base;
  }, [firestoreAdvisors, staffProfile]);

  // Memoized derived lists & header badge counters (placed before early AuthGate return to obey Rules of Hooks)
  const filteredAppointments = useMemo(() => {
    const trimmedQuery = searchQuery.trim();
    const q = trimmedQuery.toLowerCase();
    const qPlate = trimmedQuery ? normalizePlateKey(trimmedQuery) : '';
    const serviceFilterLower = selectedServiceTypeFilter.toLowerCase();

    return appointments.filter((apt) => {
      if (trimmedQuery) {
        const matchPlate =
          apt.licensePlate.toLowerCase().includes(q) ||
          (qPlate.length >= 2 && normalizePlateKey(apt.licensePlate).includes(qPlate));
        const matchCustomer = apt.customerName.toLowerCase().includes(q);
        const matchPhone = apt.phoneNumber.includes(q);
        const matchContent = apt.content.toLowerCase().includes(q);
        if (!matchPlate && !matchCustomer && !matchPhone && !matchContent) return false;
      }
      if (selectedAdvisorFilter && apt.advisorName !== selectedAdvisorFilter) return false;
      if (selectedStatusFilter && apt.status !== selectedStatusFilter) return false;
      if (
        serviceFilterLower &&
        !apt.serviceTypes.some((t) => t.toLowerCase().includes(serviceFilterLower))
      ) {
        return false;
      }
      return true;
    });
  }, [
    appointments,
    searchQuery,
    selectedAdvisorFilter,
    selectedStatusFilter,
    selectedServiceTypeFilter,
  ]);

  const waitingCount = useMemo(
    () => receptionEntries.filter((e) => e.status === 'Chờ Tiếp Nhận').length,
    [receptionEntries]
  );

  const advisorReceivingCount = useMemo(() => {
    if (!staffProfile) return 0;
    return receptionEntries.filter((e) => {
      const isReceiving =
        e.status === 'Đang Tiếp Nhận' || e.status === 'Cố Vấn Đang Tiếp Nhận';
      if (!isReceiving || !e.advisorName) return false;
      if (staffProfile.role === 'co_van') return e.advisorName === staffProfile.fullName;
      return true;
    }).length;
  }, [receptionEntries, staffProfile]);

  const pendingRequestsCount = useMemo(
    () => accessRequests.filter((r) => r.status === 'pending').length,
    [accessRequests]
  );

  // Show AuthGate until authenticated AND verified active in Firestore `/staff`
  if (!isApprovedActiveStaff || !staffProfile) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        authLoading={authLoading}
        profileLoading={profileLoading}
        staffProfile={staffProfile}
        myAccessRequest={myAccessRequest}
        authError={authError}
        theme={theme}
        onToggleTheme={toggleTheme}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onSubmitAccessRequest={handleSubmitAccessRequest}
      />
    );
  }

  // =========================================================================
  // 5. Authenticated Operational Handlers
  // =========================================================================
  const currentUser = staffProfile;

  const handleTabChange = (targetTab: MainTab) => {
    if (!isTabAllowed(targetTab, currentUser)) {
      showToast('error', 'Tài khoản của bạn chưa được cấp quyền truy cập phân hệ này.');
      return;
    }
    setActiveMainTab(targetTab);
  };

  const handleOpenNewModal = (bayId?: string, timeSlot?: string, explicitDate?: string) => {
    if (
      !currentUser.permissions.canCreateAppointments &&
      currentUser.role !== 'quan_ly' &&
      currentUser.role !== 'co_van'
    ) {
      showToast('error', 'Tài khoản của bạn không có quyền tạo mới lịch hẹn.');
      return;
    }

    const currentNow = new Date();
    setModalNow(currentNow);
    const targetDate = explicitDate || selectedDate;

    if (timeSlot && isSlotInPast(targetDate, timeSlot, currentNow)) {
      return;
    }

    setDefaultBayId(bayId || 'bay_bd_1');

    if (timeSlot) {
      setModalDefaultDate(targetDate);
      setDefaultSlot(timeSlot);
    } else {
      const nextOpen = getNextAvailableSlot(targetDate, ALL_TIME_SLOTS, currentNow);
      setModalDefaultDate(nextOpen.date);
      setDefaultSlot(nextOpen.timeSlot);
    }

    setEditingAppointment(null);
    setIsAppointmentModalOpen(true);
  };

  const handleEditAppointment = (appointment: Appointment) => {
    setModalNow(new Date());
    setEditingAppointment(appointment);
    setIsAppointmentModalOpen(true);
  };

  // Live appointment mirror so an open edit modal always reflects real-time status locks & external updates
  const liveEditingAppointment = editingAppointment?.id
    ? appointments.find((a) => a.id === editingAppointment.id) ?? editingAppointment
    : editingAppointment;
  const isEditingAppointmentDeleted = Boolean(
    isAppointmentModalOpen &&
      editingAppointment?.id &&
      !appointments.some((a) => a.id === editingAppointment.id)
  );

  // Determine modal edit mode matching firestore.rules Tier 1/2/3 & Pre-Check-In Lock
  const getModalEditMode = (): 'full' | 'status_only' | 'read_only' => {
    if (!liveEditingAppointment?.id) return 'full';
    if (isEditingAppointmentDeleted) return 'read_only';
    if (currentUser.role === 'quan_ly') return 'full';

    const isTerminal =
      liveEditingAppointment.status === 'Hoàn Thành' || liveEditingAppointment.status === 'Đã Hủy';
    if (isTerminal) return 'read_only';

    if (currentUser.permissions.canEditAppointments) {
      // Non-admin booking staff can only edit/reschedule/confirm/cancel pre-check-in appointments
      if (
        liveEditingAppointment.status === 'Chờ Xác Nhận' ||
        liveEditingAppointment.status === 'Đã Xác Nhận'
      ) {
        return 'full';
      }
      return 'read_only';
    }

    return 'read_only';
  };

  const handleSaveAppointment = async (savedApt: Appointment) => {
    await runExclusiveAction(`save_apt_${savedApt.id}`, async () => {
      const existingApt = appointments.find((a) => a.id === savedApt.id);
      const isNew = !existingApt;
      const wasCancelled = existingApt?.status === 'Đã Hủy';
      const plateUnchanged =
        !isNew &&
        !wasCancelled &&
        normalizePlateKey(existingApt.licensePlate) === normalizePlateKey(savedApt.licensePlate);
      const scheduleUnchanged =
        plateUnchanged &&
        existingApt.appointmentDate === savedApt.appointmentDate &&
        existingApt.appointmentTime === savedApt.appointmentTime &&
        (existingApt.durationMinutes || 30) === (savedApt.durationMinutes || 30) &&
        existingApt.bayId === savedApt.bayId;

      try {
        await saveAppointmentToFirestore(savedApt, isNew, currentUser, {
          skipConflictCheck: scheduleUnchanged,
          skipDuplicatePlateCheck: plateUnchanged,
        });
        showToast(
          'success',
          isNew
            ? `Đã lưu lịch hẹn xe ${savedApt.licensePlate} lên hệ thống.`
            : savedApt.status === 'Đã Hủy'
            ? `Đã hủy lịch hẹn xe ${savedApt.licensePlate}.`
            : `Đã cập nhật lịch hẹn xe ${savedApt.licensePlate}.`
        );
      } catch (err: any) {
        if (err instanceof AppointmentConflictError) {
          showToast('error', err.message);
          throw err;
        }
        showToast('error', 'Không có quyền hoặc dữ liệu lịch hẹn không hợp lệ.');
        console.error(err);
        throw err;
      }
    });
  };

  const canConfirmAppointments =
    currentUser.role === 'quan_ly' ||
    currentUser.role === 'co_van' ||
    currentUser.permissions.canEditAppointments ||
    currentUser.permissions.canCreateAppointments;

  const handleQuickConfirmAppointment = async (apt: Appointment) => {
    if (!canConfirmAppointments) {
      showToast('error', 'Tài khoản của bạn không có quyền xác nhận lịch hẹn.');
      return;
    }
    await runExclusiveAction(`confirm_apt_${apt.id}`, async () => {
      try {
        await saveAppointmentToFirestore(
          {
            ...apt,
            status: 'Đã Xác Nhận',
            cardColor: 'purple',
          },
          false,
          currentUser,
          { skipConflictCheck: true }
        );
        showToast('success', `Đã xác nhận lịch hẹn xe ${apt.licensePlate}.`);
      } catch (err: any) {
        if (err instanceof AppointmentConflictError) {
          showToast('error', err.message);
        } else {
          showToast('error', 'Không thể xác nhận lịch hẹn này.');
        }
        console.error(err);
      }
    });
  };

  const handleDeleteAppointment = async (id: string) => {
    if (!currentUser.permissions.canDeleteAppointments && currentUser.role !== 'quan_ly') {
      showToast('error', 'Tài khoản của bạn không có quyền xóa lịch hẹn.');
      return;
    }
    await runExclusiveAction(`delete_apt_${id}`, async () => {
      const target = appointments.find((a) => a.id === id);
      try {
        await deleteAppointmentFromFirestore(id, target?.licensePlate || id, currentUser);
        setIsAppointmentModalOpen(false);
        showToast('success', `Đã xóa lịch hẹn xe ${target?.licensePlate || ''}.`);
      } catch (err: any) {
        showToast('error', 'Không thể xóa lịch hẹn này.');
        console.error(err);
      }
    });
  };

  const syncLinkedAppointments = async (
    entry: ReceptionEntry,
    nextStatus: 'Chờ Tiếp Nhận' | 'Đang Làm' | 'Hoàn Thành'
  ) => {
    if (!entry.hasAppointment) return;
    const normalizedPlate = normalizePlateKey(entry.licensePlate);
    const matchingApts = appointments.filter((a) => {
      if (a.status === 'Hoàn Thành' || a.status === 'Đã Hủy') return false;
      if (entry.appointmentId && a.id === entry.appointmentId) return true;
      return (
        a.appointmentDate === entry.checkInDate &&
        normalizePlateKey(a.licensePlate) === normalizedPlate
      );
    });

    const syncedIds = new Set<string>();
    const tasks: Array<Promise<unknown>> = [];

    for (const apt of matchingApts) {
      syncedIds.add(apt.id);
      if (apt.status !== nextStatus) {
        tasks.push(syncAppointmentStatusFromWorkflow(apt, nextStatus, currentUser));
      }
    }

    // Fallback when linked appointment lies outside the currently subscribed UI date window
    if (entry.appointmentId && !syncedIds.has(entry.appointmentId)) {
      tasks.push(syncAppointmentByIdFromWorkflow(entry.appointmentId, nextStatus, currentUser));
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  };

  const handleAddReceptionEntry = async (entry: ReceptionEntry) => {
    if (!currentUser.permissions.canCheckInCars && currentUser.role !== 'quan_ly') {
      showToast('error', 'Tài khoản của bạn không có quyền tiếp nhận xe vào xưởng.');
      throw new Error('PERMISSION_DENIED');
    }
    await runExclusiveAction(`add_rec_${normalizePlateKey(entry.licensePlate) || entry.id}`, async () => {
      try {
        await saveReceptionToFirestore(entry, true, currentUser);

        const isDirectTransfer =
          entry.status === 'Đang Tiếp Nhận' && Boolean(entry.advisorName?.trim());

        if (isDirectTransfer) {
          // Direct handoff -> Appointment becomes 'Đang Làm' (Amber) and clear matching pickup request in parallel
          const matchingReq = advisorRequests.find((r) => r.advisorName === entry.advisorName);
          await Promise.allSettled([
            syncLinkedAppointments(entry, 'Đang Làm'),
            matchingReq ? cancelVehiclePickupRequest(matchingReq.id) : Promise.resolve(),
          ]);
          showToast(
            'success',
            `Đã nhập và chuyển thẳng xe ${entry.licensePlate} sang Cố Vấn ${entry.advisorName}!`
          );
        } else {
          // Queue check-in -> Appointment becomes 'Chờ Tiếp Nhận' (Blue)
          await syncLinkedAppointments(entry, 'Chờ Tiếp Nhận');
          showToast(
            'success',
            `Đã đưa xe ${entry.licensePlate} vào danh sách Chờ Tiếp Nhận.`
          );
        }
      } catch (err: any) {
        if (err instanceof ReceptionConflictError) {
          showToast('error', err.message);
        } else {
          showToast('error', 'Lỗi khi lưu lượt tiếp nhận xe.');
        }
        console.error(err);
        throw err;
      }
    });
  };

  const handleUpdateReceptionEntry = async (updated: ReceptionEntry) => {
    await runExclusiveAction(`update_rec_${updated.id}`, async () => {
      const existingEntry = receptionEntries.find((e) => e.id === updated.id);
      const plateUnchanged =
        Boolean(existingEntry) &&
        normalizePlateKey(existingEntry!.licensePlate) === normalizePlateKey(updated.licensePlate);
      try {
        await saveReceptionToFirestore(updated, false, currentUser, {
          skipDuplicateCheck: plateUnchanged,
        });

        // Stage 4 Reverse Sync: Advisor clicked 'Giao Xe' / 'Hoàn Thành' -> Appointment becomes 'Hoàn Thành' (Green)
        if (updated.status === 'Đã Giao Xe' || updated.status === 'Hoàn Thành') {
          await syncLinkedAppointments(updated, 'Hoàn Thành');
        }

        showToast('success', `Đã cập nhật thông tin xe ${updated.licensePlate} (${updated.status}).`);
      } catch (err: any) {
        if (err instanceof ReceptionConflictError) {
          showToast('error', err.message);
        } else {
          showToast('error', 'Bạn không có quyền cập nhật lượt tiếp nhận của xe này.');
        }
        console.error(err);
        throw err;
      }
    });
  };

  const handleTransferToAdvisor = async (
    entry: ReceptionEntry,
    targetAdvisorName: string,
    requestIdToClear?: string
  ) => {
    if (!currentUser.permissions.canCheckInCars && currentUser.role !== 'quan_ly') {
      showToast('error', 'Tài khoản của bạn không có quyền chuyển xe sang Cố Vấn.');
      return;
    }
    await runExclusiveAction(`transfer_rec_${entry.id}`, async () => {
      try {
        const updatedEntry = await transferReceptionToAdvisorAtomic(
          entry,
          targetAdvisorName,
          currentUser
        );

        // Run pickup-request cleanup & Stage 3 linked appointment sync in parallel
        await Promise.allSettled([
          requestIdToClear ? cancelVehiclePickupRequest(requestIdToClear) : Promise.resolve(),
          syncLinkedAppointments(updatedEntry, 'Đang Làm'),
        ]);

        showToast(
          'success',
          `Đã chuyển xe ${entry.licensePlate} sang Cố Vấn ${targetAdvisorName}!`
        );
      } catch (err: any) {
        if (err instanceof ReceptionConflictError) {
          showToast('error', err.message);
        } else {
          showToast('error', 'Không thể chuyển xe sang Cố Vấn. Vui lòng thử lại.');
        }
        console.error(err);
      }
    });
  };

  const handleReturnToWaitingQueue = async (entry: ReceptionEntry) => {
    await runExclusiveAction(`return_rec_${entry.id}`, async () => {
      try {
        await returnVehicleToWaitingQueue(entry, currentUser);
        await syncLinkedAppointments(entry, 'Chờ Tiếp Nhận');
        showToast(
          'success',
          `Đã trả xe ${entry.licensePlate} về hàng chờ Lễ Tân.`
        );
      } catch (err: any) {
        if (err instanceof ReceptionConflictError) {
          showToast('error', err.message);
        } else {
          showToast('error', 'Không thể trả xe về hàng chờ. Vui lòng thử lại.');
        }
        console.error(err);
      }
    });
  };

  const handleRecallFromAdvisor = async (entry: ReceptionEntry) => {
    if (!currentUser.permissions.canCheckInCars && currentUser.role !== 'quan_ly') {
      showToast('error', 'Tài khoản của bạn không có quyền thu hồi xe.');
      return;
    }
    await runExclusiveAction(`recall_rec_${entry.id}`, async () => {
      try {
        await recallReceptionToWaitingAtomic(entry, currentUser);
        await syncLinkedAppointments(entry, 'Chờ Tiếp Nhận');
        showToast('success', `Đã thu hồi xe ${entry.licensePlate} về hàng chờ Lễ Tân.`);
      } catch (err: any) {
        if (err instanceof ReceptionConflictError) {
          showToast('error', err.message);
        } else {
          showToast('error', 'Không thể thu hồi xe về hàng chờ.');
        }
        console.error(err);
      }
    });
  };

  const handleRequestPickup = async (note?: string) => {
    await runExclusiveAction(`pickup_req_${currentUser.id}`, async () => {
      try {
        await requestVehiclePickup(currentUser, note);
        showToast('success', 'Đã gửi yêu cầu nhận xe tới Bộ phận Lễ Tân!');
      } catch (err: any) {
        showToast('error', 'Không thể gửi yêu cầu nhận xe.');
        console.error(err);
      }
    });
  };

  const handleCancelPickupRequest = async (requestId: string) => {
    await runExclusiveAction(`cancel_pickup_${requestId}`, async () => {
      try {
        await cancelVehiclePickupRequest(requestId);
        showToast('success', 'Đã hủy yêu cầu nhận xe.');
      } catch (err: any) {
        showToast('error', 'Không thể hủy yêu cầu nhận xe.');
        console.error(err);
      }
    });
  };

  const handleDeleteReceptionEntry = async (id: string) => {
    if (!currentUser.permissions.canDeleteReception && currentUser.role !== 'quan_ly') {
      showToast('error', 'Tài khoản của bạn không có quyền xóa lượt tiếp nhận.');
      return;
    }
    await runExclusiveAction(`delete_rec_${id}`, async () => {
      const target = receptionEntries.find((e) => e.id === id);
      try {
        await deleteReceptionFromFirestore(id, target?.licensePlate || id, currentUser);
        showToast('success', `Đã xóa lượt tiếp nhận xe ${target?.licensePlate || ''}.`);
      } catch (err: any) {
        showToast('error', 'Không thể xóa lượt tiếp nhận.');
        console.error(err);
      }
    });
  };

  // Manager Staff & Settings handlers
  const handleSaveStaffAccount = async (account: UserAccount, approvingRequestId?: string) => {
    await upsertStaffAccount(account, currentUser);
    if (approvingRequestId) {
      await deleteAccessRequest(approvingRequestId);
    }
  };

  const handleDeleteStaffAccount = async (staffId: string, label: string) => {
    await deleteStaffAccount(staffId, label, currentUser);
  };

  const handleRejectAccessRequest = async (requestId: string) => {
    await deleteAccessRequest(requestId);
  };

  const handleUpdateSystemSettings = async (nextSettings: SystemSettings) => {
    setSystemSettings(nextSettings);
    await saveWorkshopSettingsToFirestore(nextSettings, sheetsConfig, currentUser);
  };

  const handleSeedSampleData = async () => {
    const seeded = await seedSampleWorkshopDataIfEmpty(
      INITIAL_APPOINTMENTS,
      INITIAL_RECEPTION_ENTRIES,
      currentUser
    );
    if (seeded) {
      showToast('success', 'Đã nạp dữ liệu mẫu ban đầu vào Firestore thành công!');
    } else {
      showToast('error', 'Cơ sở dữ liệu hiện đã có sẵn dữ liệu nên không nạp đè dữ liệu mẫu.');
    }
  };

  const handleExitTvMode = () => {
    setIsTvMode(false);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('view')) {
        url.searchParams.delete('view');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    } catch {
      // ignore
    }
  };

  const networkBanner = !isOnline ? (
    <div
      role="status"
      aria-live="assertive"
      className="w-full bg-red-600 text-white px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-sm z-50"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Mất kết nối mạng — Thay đổi sẽ tự động đồng bộ lại khi có kết nối Internet.</span>
    </div>
  ) : justReconnected ? (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-emerald-600 text-white px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-sm z-50"
    >
      <Wifi className="w-4 h-4 shrink-0" />
      <span>Đã khôi phục kết nối mạng — Hệ thống đang tự động đồng bộ dữ liệu mới nhất.</span>
    </div>
  ) : syncError ? (
    <div
      role="alert"
      className="w-full bg-amber-600 text-white px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-3 shadow-sm z-50 flex-wrap"
    >
      <div className="flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{syncError}</span>
      </div>
      <button
        type="button"
        onClick={handleReconnectListeners}
        className="px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>Thử kết nối lại</span>
      </button>
    </div>
  ) : null;

  if (isEffectiveTvMode) {
    return (
      <div className="min-h-screen flex flex-col">
        {networkBanner}
        <div className="flex-1">
          <ErrorBoundary sectionName="Màn Hình TV Tiếp Nhận" onReset={handleReconnectListeners}>
            <Suspense fallback={<TabLoadingFallback />}>
              <ReceptionTvBoard
                receptionEntries={receptionEntries}
                systemSettings={systemSettings}
                isStandaloneTab={isStandaloneTvTab}
                onExitTvMode={handleExitTvMode}
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#09090B] text-[#18181B] dark:text-[#F4F4F5] flex flex-col font-sans transition-colors duration-200">
      {networkBanner}
      {/* Top Header with Authenticated Employee Badge, Sign Out & Role-Gated Navigation */}
      <Header
        user={firebaseUser}
        currentUser={currentUser}
        systemSettings={systemSettings}
        appointments={appointments}
        advisors={activeAdvisors}
        selectedDate={selectedDate}
        viewMode={viewMode}
        activeMainTab={activeMainTab}
        waitingReceptionCount={waitingCount}
        advisorRequestsCount={advisorRequests.length}
        advisorReceivingCount={advisorReceivingCount}
        pendingRequestsCount={pendingRequestsCount}
        searchQuery={searchQuery}
        selectedAdvisorFilter={selectedAdvisorFilter}
        selectedStatusFilter={selectedStatusFilter}
        selectedServiceTypeFilter={selectedServiceTypeFilter}
        theme={theme}
        onToggleTheme={toggleTheme}
        onTabChange={handleTabChange}
        onSignOut={handleSignOut}
        onToggleViewMode={setViewMode}
        onDateChange={setSelectedDate}
        onSearchChange={setSearchQuery}
        onAdvisorFilterChange={setSelectedAdvisorFilter}
        onStatusFilterChange={setSelectedStatusFilter}
        onServiceTypeFilterChange={setSelectedServiceTypeFilter}
        onOpenNewAppointment={() => handleOpenNewModal()}
      />

      {/* Inline Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium backdrop-blur-md ${
              toast.type === 'success'
                ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50/95 dark:bg-red-950/95 border-red-200 dark:border-red-500/40 text-red-800 dark:text-red-200'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            )}
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-2 text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area based on Active Tab (isolated per tab with ErrorBoundary + Suspense) */}
      <main className="flex-1 w-full px-3 sm:px-4 py-4 space-y-5">
        <ErrorBoundary
          key={activeMainTab}
          sectionName={TAB_LABELS[activeMainTab]}
          onReset={handleReconnectListeners}
        >
          <Suspense fallback={<TabLoadingFallback />}>
            {activeMainTab === 'le_tan' && currentUser.permissions.canAccessLeTan && (
              <ReceptionTab
                currentDate={selectedDate}
                appointments={appointments}
                receptionEntries={receptionEntries}
                advisors={activeAdvisors}
                advisorRequests={advisorRequests}
                currentUser={currentUser}
                onAddReceptionEntry={handleAddReceptionEntry}
                onUpdateReceptionEntry={handleUpdateReceptionEntry}
                onTransferToAdvisor={handleTransferToAdvisor}
                onRecallFromAdvisor={handleRecallFromAdvisor}
                onDeleteReceptionEntry={handleDeleteReceptionEntry}
                onOpenTvMode={() => setIsTvMode(true)}
              />
            )}

            {activeMainTab === 'dat_hen' &&
              currentUser.permissions.canAccessDatHen &&
              (viewMode === 'day' ? (
                <TimelineGrid
                  currentDate={selectedDate}
                  appointments={filteredAppointments}
                  canCreate={
                    currentUser.role === 'quan_ly' ||
                    currentUser.role === 'co_van' ||
                    currentUser.permissions.canCreateAppointments
                  }
                  onDateChange={setSelectedDate}
                  onSelectSlot={(bayId, timeSlot) => handleOpenNewModal(bayId, timeSlot)}
                  onEditAppointment={handleEditAppointment}
                />
              ) : viewMode === 'week' ? (
                <WeekCalendarView
                  currentDate={selectedDate}
                  appointments={filteredAppointments}
                  canCreate={
                    currentUser.role === 'quan_ly' ||
                    currentUser.role === 'co_van' ||
                    currentUser.permissions.canCreateAppointments
                  }
                  canQuickConfirm={canConfirmAppointments}
                  onDateChange={setSelectedDate}
                  onSelectDayTimeline={(dateStr) => {
                    setSelectedDate(dateStr);
                    setViewMode('day');
                  }}
                  onCreateForDate={(dateStr) => handleOpenNewModal(undefined, undefined, dateStr)}
                  onEditAppointment={handleEditAppointment}
                  onQuickConfirm={handleQuickConfirmAppointment}
                />
              ) : viewMode === 'month' ? (
                <MonthCalendarView
                  currentDate={selectedDate}
                  appointments={filteredAppointments}
                  canCreate={
                    currentUser.role === 'quan_ly' ||
                    currentUser.role === 'co_van' ||
                    currentUser.permissions.canCreateAppointments
                  }
                  onDateChange={setSelectedDate}
                  onSelectDayTimeline={(dateStr) => {
                    setSelectedDate(dateStr);
                    setViewMode('day');
                  }}
                  onCreateForDate={(dateStr) => handleOpenNewModal(undefined, undefined, dateStr)}
                  onEditAppointment={handleEditAppointment}
                />
              ) : (
                <TableView
                  appointments={filteredAppointments}
                  selectedDate={selectedDate}
                  searchQuery={searchQuery}
                  canCreate={
                    currentUser.role === 'quan_ly' ||
                    currentUser.role === 'co_van' ||
                    currentUser.permissions.canCreateAppointments
                  }
                  canQuickConfirm={canConfirmAppointments}
                  onEditAppointment={handleEditAppointment}
                  onOpenNewModal={() => handleOpenNewModal()}
                  onQuickConfirm={handleQuickConfirmAppointment}
                />
              ))}

            {activeMainTab === 'co_van' && currentUser.permissions.canAccessCoVan && (
              <AdvisorTab
                currentDate={selectedDate}
                appointments={appointments}
                receptionEntries={receptionEntries}
                advisors={activeAdvisors}
                advisorRequests={advisorRequests}
                currentUser={currentUser}
                onSelectAppointment={handleEditAppointment}
                onOpenNewAppointment={() => handleOpenNewModal()}
                onUpdateReceptionStatus={handleUpdateReceptionEntry}
                onReturnToWaitingQueue={handleReturnToWaitingQueue}
                onRequestPickup={handleRequestPickup}
                onCancelPickupRequest={handleCancelPickupRequest}
              />
            )}

            {activeMainTab === 'bao_cao' &&
              (currentUser.role === 'quan_ly' || currentUser.permissions.canAccessReports) && (
                <ReportsTab
                  appointments={appointments}
                  receptionEntries={receptionEntries}
                  advisors={activeAdvisors}
                  theme={theme}
                  workshopName={systemSettings.workshopName}
                  onDateRangeChange={handleReportsDateRangeChange}
                />
              )}

            {activeMainTab === 'cai_dat' && currentUser.permissions.canAccessSettings && (
              <SettingsTab
                currentUser={currentUser}
                firebaseUser={firebaseUser}
                hasExistingWorkshopData={appointments.length > 0 || receptionEntries.length > 0}
                userAccounts={userAccounts}
                accessRequests={accessRequests}
                auditLogs={auditLogs}
                sheetsConfig={sheetsConfig}
                systemSettings={systemSettings}
                onSaveStaffAccount={handleSaveStaffAccount}
                onDeleteStaffAccount={handleDeleteStaffAccount}
                onRejectAccessRequest={handleRejectAccessRequest}
                onUpdateSheetsConfig={handleUpdateSheetsConfig}
                onUpdateSystemSettings={handleUpdateSystemSettings}
                onSeedSampleData={handleSeedSampleData}
              />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Appointment Modal (Create / Edit / Reschedule / Confirm / Cancel / Read-Only) */}
      <AppointmentModal
        isOpen={isAppointmentModalOpen}
        appointment={liveEditingAppointment}
        isDeletedExternally={isEditingAppointmentDeleted}
        existingAppointments={appointments}
        receptionEntries={receptionEntries}
        advisors={activeAdvisors}
        selectedDate={modalDefaultDate}
        defaultTimeSlot={defaultSlot}
        defaultBayId={defaultBayId}
        now={modalNow}
        editMode={getModalEditMode()}
        isAdmin={currentUser.role === 'quan_ly'}
        canDelete={
          currentUser.role === 'quan_ly' || currentUser.permissions.canDeleteAppointments
        }
        canQuickConfirm={canConfirmAppointments}
        forcePendingConfirmOnCreate={false}
        currentStaffName={currentUser.fullName}
        defaultAdvisorName={
          currentUser.role === 'co_van' ? currentUser.fullName : undefined
        }
        onClose={() => setIsAppointmentModalOpen(false)}
        onSave={handleSaveAppointment}
        onDelete={handleDeleteAppointment}
        onSwitchToAppointment={(existingApt) => setEditingAppointment(existingApt)}
      />
    </div>
  );
}
