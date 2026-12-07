import React, { useEffect, useState } from 'react';
import {
  ExternalLink,
  Check,
  AlertCircle,
  PlusCircle,
  Upload,
  ShieldCheck,
  Layers,
  Radio,
  FileSpreadsheet,
  Sparkles,
  CalendarRange,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { GoogleSheetsConfig, SystemSettings } from '../types/appointment';
import {
  createCompleteDatabaseSpreadsheet,
  exportAllToGoogleSheets,
} from '../services/googleSheets';
import {
  BackupScopePreset,
  BACKUP_SCOPE_LABELS,
  fetchBackupSnapshotFromFirestore,
} from '../services/firestoreService';
import { googleSignIn } from '../services/firebaseAuth';
import { ConfirmDialog } from './ConfirmDialog';

interface GoogleSheetsPanelProps {
  user: User | null;
  config: GoogleSheetsConfig;
  systemSettings: SystemSettings;
  hasExistingWorkshopData: boolean;
  userAccountsCount: number;
  isAdmin: boolean;
  canSyncSheets: boolean;
  onUpdateConfig: (config: GoogleSheetsConfig) => void;
  onSeedSampleData?: () => Promise<void>;
}

const BACKUP_INTERVAL_OPTIONS = [
  { sec: 300, label: '5 phút' },
  { sec: 900, label: '15 phút' },
  { sec: 1800, label: '30 phút' },
  { sec: 3600, label: '60 phút' },
] as const;

const BACKUP_SCOPE_OPTIONS: BackupScopePreset[] = ['30d', '90d', 'month', 'all'];

export const GoogleSheetsPanel: React.FC<GoogleSheetsPanelProps> = ({
  user,
  config,
  systemSettings,
  hasExistingWorkshopData,
  userAccountsCount,
  isAdmin,
  canSyncSheets,
  onUpdateConfig,
  onSeedSampleData,
}) => {
  const [spreadsheetInput, setSpreadsheetInput] = useState(config.spreadsheetId || '');
  const [backupScope, setBackupScope] = useState<BackupScopePreset>('90d');
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastBackupCounts, setLastBackupCounts] = useState<{
    appointments: number;
    reception: number;
    users: number;
    scopeLabel: string;
  } | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    action: () => Promise<void>;
    isDestructive?: boolean;
  }>({
    isOpen: false,
    title: '',
    message: '',
    action: async () => {},
  });

  useEffect(() => {
    if (config.spreadsheetId && !spreadsheetInput) {
      setSpreadsheetInput(config.spreadsheetId);
    }
  }, [config.spreadsheetId, spreadsheetInput]);

  const parseSpreadsheetId = (input: string) => {
    const trimmed = input.trim();
    const match = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) return match[1];
    return trimmed;
  };

  const handleSignIn = async () => {
    setIsProcessing(true);
    setMessage(null);
    try {
      const result = await googleSignIn();
      if (!result) return;
      setMessage({ type: 'success', text: 'Đã cấp quyền truy cập Google Sheets thành công!' });
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        return;
      }
      setMessage({ type: 'error', text: err.message || 'Cấp quyền thất bại. Vui lòng thử lại.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const safeIntervalSeconds = Math.max(300, config.syncIntervalSeconds || 900);

  const handleCreateNewDatabase = async () => {
    if (!user) {
      setMessage({ type: 'error', text: 'Vui lòng đăng nhập Google trước khi tạo bảng tính.' });
      return;
    }

    setIsProcessing(true);
    setMessage(null);
    try {
      const today = new Date().toISOString().split('T')[0];
      const title = `Sao Lưu Xưởng Dịch Vụ Ô Tô - ${today}`;
      const result = await createCompleteDatabaseSpreadsheet(title);
      const snapshot = await fetchBackupSnapshotFromFirestore(backupScope, isAdmin);
      const stats = await exportAllToGoogleSheets(result.id, {
        appointments: snapshot.appointments,
        receptionEntries: snapshot.receptionEntries,
        userAccounts: snapshot.userAccounts,
        settings: systemSettings,
        scopeLabel: snapshot.scopeLabel,
        autoBackupMinutes: config.isAutoSyncEnabled
          ? Math.round(safeIntervalSeconds / 60)
          : undefined,
      });

      const nowStr =
        new Date().toLocaleTimeString('vi-VN') + ' ' + new Date().toLocaleDateString('vi-VN');

      setLastBackupCounts({
        appointments: stats.appointmentsCount,
        reception: stats.receptionCount,
        users: stats.usersCount,
        scopeLabel: snapshot.scopeLabel,
      });

      onUpdateConfig({
        ...config,
        spreadsheetId: result.id,
        spreadsheetUrl: result.url,
        sheetTitle: title,
        lastSyncedAt: nowStr,
        syncStatus: 'success',
      });
      setSpreadsheetInput(result.id);

      setMessage({
        type: 'success',
        text: `Đã khởi tạo file Google Sheets mới (4 sheet) và sao lưu ${stats.appointmentsCount} lịch hẹn, ${stats.receptionCount} lượt tiếp nhận (${snapshot.scopeLabel}).`,
      });
    } catch (err: any) {
      console.error(err);
      setMessage({ type: 'error', text: err.message || 'Không thể tạo bảng tính mới.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConnectExistingSheet = () => {
    const id = parseSpreadsheetId(spreadsheetInput);
    if (!id) {
      setMessage({ type: 'error', text: 'Vui lòng nhập ID hoặc đường dẫn Google Sheets hợp lệ.' });
      return;
    }
    onUpdateConfig({
      ...config,
      spreadsheetId: id,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    });
    setSpreadsheetInput(id);
    setMessage({ type: 'success', text: 'Đã lưu liên kết file Google Sheets thành công!' });
  };

  const toggleAutoSync = () => {
    const updated = !config.isAutoSyncEnabled;
    onUpdateConfig({
      ...config,
      isAutoSyncEnabled: updated,
      syncIntervalSeconds: safeIntervalSeconds,
    });
    setMessage({
      type: 'success',
      text: updated
        ? `Đã bật sao lưu tự động 1 chiều (90 ngày gần nhất) mỗi ${Math.round(safeIntervalSeconds / 60)} phút.`
        : 'Đã tắt sao lưu tự động lên Google Sheets.',
    });
  };

  const handleIntervalChange = (seconds: number) => {
    onUpdateConfig({
      ...config,
      syncIntervalSeconds: seconds,
    });
  };

  const triggerExportWithConfirm = () => {
    const targetId = parseSpreadsheetId(spreadsheetInput) || config.spreadsheetId;
    if (!targetId) {
      setMessage({ type: 'error', text: 'Vui lòng khởi tạo hoặc liên kết file Google Sheets trước.' });
      return;
    }

    const scopeText = BACKUP_SCOPE_LABELS[backupScope];
    setConfirmState({
      isOpen: true,
      title: 'Sao Lưu Dữ Liệu Lên Google Sheets',
      message: `Hệ thống sẽ đọc trực tiếp toàn bộ dữ liệu từ Firebase trong phạm vi "${scopeText}" (không giới hạn 1.000 dòng) và xuất 1 chiều ra Google Sheets. Dữ liệu vận hành trên Firebase hoàn toàn không bị thay đổi.`,
      isDestructive: false,
      action: async () => {
        setIsProcessing(true);
        setMessage(null);
        try {
          const snapshot = await fetchBackupSnapshotFromFirestore(backupScope, isAdmin);
          const stats = await exportAllToGoogleSheets(targetId, {
            appointments: snapshot.appointments,
            receptionEntries: snapshot.receptionEntries,
            userAccounts: snapshot.userAccounts,
            settings: systemSettings,
            scopeLabel: snapshot.scopeLabel,
            autoBackupMinutes: config.isAutoSyncEnabled
              ? Math.round(safeIntervalSeconds / 60)
              : undefined,
          });
          const nowStr =
            new Date().toLocaleTimeString('vi-VN') + ' ' + new Date().toLocaleDateString('vi-VN');

          setLastBackupCounts({
            appointments: stats.appointmentsCount,
            reception: stats.receptionCount,
            users: stats.usersCount,
            scopeLabel: snapshot.scopeLabel,
          });

          onUpdateConfig({
            ...config,
            spreadsheetId: targetId,
            spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${targetId}/edit`,
            lastSyncedAt: nowStr,
            syncStatus: 'success',
          });
          setMessage({
            type: 'success',
            text: `Đã sao lưu ${stats.appointmentsCount} lịch hẹn, ${stats.receptionCount} lượt tiếp nhận${
              stats.usersCount > 0 ? ` và ${stats.usersCount} tài khoản` : ''
            } (${snapshot.scopeLabel}) lúc ${nowStr}.`,
          });
        } catch (err: any) {
          console.error(err);
          setMessage({
            type: 'error',
            text: err.message || 'Lỗi khi sao lưu dữ liệu lên Google Sheets.',
          });
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  return (
    <>
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-xs">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Sao Lưu Google Sheets (1 Chiều)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Firestore là nguồn dữ liệu gốc duy nhất · Sheets chỉ dùng để lưu trữ &amp; báo cáo
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-[11px] font-bold">
            <Radio className="w-3 h-3" />
            Firestore Live
          </span>
        </div>

        {/* Inline Feedback */}
        {message && (
          <div
            className={`p-3 rounded-lg text-xs flex items-start gap-2 border ${
              message.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
                : 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-300'
            }`}
          >
            {message.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="font-medium">{message.text}</span>
          </div>
        )}

        {/* 4-Sheet Backup Structure Overview */}
        <div className="p-3.5 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
            <span className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Cấu Trúc 4 Sheet Sao Lưu (Đầy Đủ KPI)
            </span>
            {config.lastSyncedAt && (
              <span className="text-slate-500 dark:text-slate-400">
                Gần nhất:{' '}
                <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                  {config.lastSyncedAt}
                </strong>
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-white dark:bg-[#152033] border border-slate-200 dark:border-slate-800">
              <div className="font-bold text-purple-700 dark:text-purple-300 font-mono text-[11px]">
                1. LichDatHen
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {lastBackupCounts ? `${lastBackupCounts.appointments} dòng` : '18 cột · có Lý do hủy'}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#152033] border border-slate-200 dark:border-slate-800">
              <div className="font-bold text-blue-700 dark:text-blue-300 font-mono text-[11px]">
                2. TiepNhanLeTan
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {lastBackupCounts ? `${lastBackupCounts.reception} dòng` : '24 cột · đủ mốc KPI'}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#152033] border border-slate-200 dark:border-slate-800">
              <div className="font-bold text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
                3. TaiKhoan
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {isAdmin ? `${userAccountsCount} nhân sự` : 'Chỉ Quản Lý xuất'}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#152033] border border-slate-200 dark:border-slate-800">
              <div className="font-bold text-amber-700 dark:text-amber-300 font-mono text-[11px]">
                4. CauHinh
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {lastBackupCounts ? lastBackupCounts.scopeLabel : 'Thông số & mốc xuất'}
              </div>
            </div>
          </div>
        </div>

        {/* Google Drive / Sheets OAuth Permission */}
        {canSyncSheets && (
          <div className="p-3.5 bg-slate-50 dark:bg-[#1a2538]/70 border border-slate-200 dark:border-slate-700/80 rounded-xl flex items-center justify-between flex-wrap gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">
                  {user ? user.email : 'Chưa kết nối tài khoản Google'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Cấp hoặc làm mới quyền Google Drive trước khi tạo file hoặc sao lưu lên Sheets.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignIn}
              disabled={isProcessing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isProcessing ? 'Đang xử lý...' : 'Cấp / Làm mới quyền'}</span>
            </button>
          </div>
        )}

        {/* Connect or Create Spreadsheet */}
        {canSyncSheets && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Liên kết ID / Link Google Sheets:
              </label>
              <button
                type="button"
                onClick={handleCreateNewDatabase}
                disabled={!user || isProcessing}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Khởi tạo file Sheets mới</span>
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={spreadsheetInput}
                onChange={(e) => setSpreadsheetInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                className="flex-1 min-w-0 px-3 py-2 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white text-xs font-mono placeholder-slate-400 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={handleConnectExistingSheet}
                disabled={isProcessing}
                className="px-3.5 py-2 text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer shrink-0"
              >
                Lưu Link
              </button>
            </div>

            {config.spreadsheetUrl && config.spreadsheetUrl.startsWith('https://') && (
              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                <span className="truncate">
                  Trạng thái:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-300">Đã liên kết</strong>
                </span>
                <a
                  href={config.spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-semibold shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Mở file Google Sheets</span>
                </a>
              </div>
            )}
          </div>
        )}

        {/* Scoped Snapshot Selector */}
        {canSyncSheets && (
          <div className="p-3.5 bg-slate-50 dark:bg-[#141e30] border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              <CalendarRange className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Phạm vi dữ liệu khi sao lưu thủ công</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Đọc trực tiếp đầy đủ từ Firebase (không giới hạn 1.000 dòng, giữ nguyên số 0 đầu số điện thoại).
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
              {BACKUP_SCOPE_OPTIONS.map((scopeKey) => (
                <button
                  key={scopeKey}
                  type="button"
                  onClick={() => setBackupScope(scopeKey)}
                  disabled={isProcessing}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                    backupScope === scopeKey
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white dark:bg-[#1a2538] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {BACKUP_SCOPE_LABELS[scopeKey]}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Auto-Backup 1-Way Toggle + Interval */}
        {canSyncSheets && (
          <div className="p-3.5 bg-slate-50 dark:bg-[#141e30] border border-slate-200 dark:border-slate-800 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Sao lưu tự động 1 chiều (90 ngày gần nhất)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Tự đọc trực tiếp từ Firebase và đẩy dự phòng ra Sheets, tuyệt đối không ghi ngược vào hệ thống.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleAutoSync}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                  config.isAutoSyncEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700'
                }`}
              >
                {config.isAutoSyncEnabled ? 'ĐANG BẬT ✓' : 'ĐANG TẮT'}
              </button>
            </div>

            {config.isAutoSyncEnabled && (
              <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Chu kỳ:
                </span>
                {BACKUP_INTERVAL_OPTIONS.map((opt) => (
                  <button
                    key={opt.sec}
                    type="button"
                    onClick={() => handleIntervalChange(opt.sec)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                      safeIntervalSeconds === opt.sec
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white dark:bg-[#1a2538] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Manual Action: Pure 1-Way Push (no Pull button) */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {canSyncSheets && (
            <button
              type="button"
              onClick={triggerExportWithConfirm}
              disabled={!user || isProcessing || !config.spreadsheetId}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {isProcessing
                  ? 'Đang đọc & sao lưu...'
                  : `Sao Lưu Lên Sheets (${BACKUP_SCOPE_LABELS[backupScope]})`}
              </span>
            </button>
          )}

          {onSeedSampleData && !hasExistingWorkshopData && isAdmin && (
            <button
              type="button"
              onClick={onSeedSampleData}
              disabled={isProcessing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-50 dark:bg-indigo-600/20 hover:bg-indigo-100 dark:hover:bg-indigo-600/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40 text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Nạp Dữ Liệu Mẫu</span>
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        isDestructive={confirmState.isDestructive}
        onCancel={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={async () => {
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
          await confirmState.action();
        }}
      />
    </>
  );
};
