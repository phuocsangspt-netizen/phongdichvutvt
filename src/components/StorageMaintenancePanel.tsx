import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { UserAccount } from '../types/appointment';
import {
  CleanupTarget,
  computeRetentionCutoff,
  exportOldRecordsBackupCsv,
  fetchStorageUsageSnapshot,
  FIREBASE_CONSOLE_USAGE_URL,
  FREE_TIER_STORAGE_MB,
  loadCachedStorageSnapshot,
  purgeOldRecords,
  PurgeProgress,
  RetentionMonths,
  STORAGE_CRITICAL_PERCENT,
  STORAGE_WARN_PERCENT,
  StorageUsageSnapshot,
} from '../services/storageMaintenanceService';

interface StorageMaintenancePanelProps {
  currentUser: UserAccount;
}

const RETENTION_OPTIONS: Array<{ months: RetentionMonths; label: string }> = [
  { months: 3, label: 'Giữ 3 tháng' },
  { months: 6, label: 'Giữ 6 tháng' },
  { months: 12, label: 'Giữ 1 năm' },
  { months: 24, label: 'Giữ 2 năm' },
];

const TARGET_ORDER: CleanupTarget[] = ['auditLogs', 'receptionEntries', 'appointments'];

function formatMb(mb: number): string {
  if (mb < 0.01) return '< 0,01 MB';
  if (mb < 10) return `${mb.toFixed(2).replace('.', ',')} MB`;
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

function formatCheckedTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const StorageMaintenancePanel: React.FC<StorageMaintenancePanelProps> = ({
  currentUser,
}) => {
  const [retentionMonths, setRetentionMonths] = useState<RetentionMonths>(12);
  const [selectedTarget, setSelectedTarget] = useState<CleanupTarget>('auditLogs');
  const [snapshot, setSnapshot] = useState<StorageUsageSnapshot | null>(() =>
    loadCachedStorageSnapshot(12)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isPurging, setIsPurging] = useState(false);
  const [purgeProgress, setPurgeProgress] = useState<PurgeProgress | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [backedUpKey, setBackedUpKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const isManager = currentUser.role === 'quan_ly';
  const currentSelectionKey = `${selectedTarget}:${retentionMonths}`;
  const hasBackedUpCurrent = backedUpKey === currentSelectionKey;

  const loadSnapshot = useCallback(
    async (months: RetentionMonths, forceRefresh: boolean) => {
      if (!forceRefresh) {
        const cached = loadCachedStorageSnapshot(months);
        if (cached) {
          setSnapshot(cached);
          return;
        }
      }
      setIsLoading(true);
      setStatusMessage(null);
      try {
        const fresh = await fetchStorageUsageSnapshot(months);
        setSnapshot(fresh);
      } catch (err: any) {
        setStatusMessage({
          type: 'error',
          text:
            err?.message?.includes('permission')
              ? 'Tài khoản không có quyền kiểm tra dung lượng cơ sở dữ liệu.'
              : 'Không thể kiểm tra dung lượng lúc này. Vui lòng thử lại.',
        });
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadSnapshot(retentionMonths, false);
  }, [retentionMonths, loadSnapshot]);

  const handleRetentionChange = (months: RetentionMonths) => {
    setRetentionMonths(months);
    setStatusMessage(null);
  };

  const handleExportBackup = async () => {
    setIsExporting(true);
    setStatusMessage(null);
    try {
      const result = await exportOldRecordsBackupCsv(selectedTarget, retentionMonths);
      if (result.exportedCount === 0) {
        setStatusMessage({
          type: 'success',
          text:
            result.skippedActive > 0
              ? `Không có bản ghi đủ điều kiện xóa (${result.skippedActive} hồ sơ đang xử lý được giữ an toàn).`
              : 'Không có dữ liệu cũ nào trong mốc thời gian đã chọn để sao lưu.',
        });
      } else {
        setBackedUpKey(currentSelectionKey);
        setStatusMessage({
          type: 'success',
          text: `Đã tải file sao lưu "${result.fileName}" (${result.exportedCount.toLocaleString('vi-VN')} bản ghi).`,
        });
      }
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Không thể xuất file sao lưu. Vui lòng thử lại.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleConfirmPurge = async () => {
    if (!isManager || !confirmChecked) return;
    setIsPurging(true);
    setPurgeProgress({ deleted: 0, skippedActive: 0, scanned: 0 });
    setStatusMessage(null);

    try {
      const res = await purgeOldRecords(
        selectedTarget,
        retentionMonths,
        currentUser,
        (progress) => setPurgeProgress(progress)
      );
      setConfirmOpen(false);
      setConfirmChecked(false);

      if (res.deletedCount === 0) {
        setStatusMessage({
          type: 'success',
          text:
            res.skippedActive > 0
              ? `Không xóa bản ghi nào vì ${res.skippedActive} hồ sơ đang hoạt động được bảo vệ.`
              : 'Không còn bản ghi cũ nào cần xóa trong mốc thời gian đã chọn.',
        });
      } else {
        const skippedText =
          res.skippedActive > 0
            ? ` (đã giữ an toàn ${res.skippedActive} hồ sơ đang xử lý)`
            : '';
        setStatusMessage({
          type: 'success',
          text: `Đã dọn sạch ${res.deletedCount.toLocaleString('vi-VN')} bản ghi cũ${skippedText}.`,
        });
      }

      await loadSnapshot(retentionMonths, true);
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Quá trình xóa gặp lỗi phân quyền hoặc gián đoạn mạng. Vui lòng kiểm tra lại và thử lại.',
      });
    } finally {
      setIsPurging(false);
      setPurgeProgress(null);
    }
  };

  const usagePercent = snapshot?.usagePercent ?? 0;
  const isCritical = usagePercent >= STORAGE_CRITICAL_PERCENT;
  const isWarning = !isCritical && usagePercent >= STORAGE_WARN_PERCENT;

  const barColorClass = isCritical
    ? 'bg-red-600 dark:bg-red-500'
    : isWarning
    ? 'bg-amber-500 dark:bg-amber-400'
    : 'bg-emerald-600 dark:bg-emerald-500';

  const statusTone = isCritical
    ? {
        label: 'Dung lượng cao — Nên dọn dữ liệu cũ ngay',
        textClass: 'text-red-700 dark:text-red-400',
        Icon: AlertTriangle,
      }
    : isWarning
    ? {
        label: 'Sắp chạm ngưỡng — Nên lên kế hoạch dọn dữ liệu cũ',
        textClass: 'text-amber-700 dark:text-amber-400',
        Icon: AlertTriangle,
      }
    : {
        label: 'Dung lượng an toàn',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        Icon: ShieldCheck,
      };

  const StatusIcon = statusTone.Icon;
  const cutoffInfo = computeRetentionCutoff(retentionMonths);
  const selectedStat = snapshot?.collections[selectedTarget] ?? null;

  return (
    <div className="space-y-4">
      {/* Feedback Banner */}
      {statusMessage && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Storage Overview Card */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-6">
        {/* Header Row */}
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                Dung lượng lưu trữ &amp; Dọn dữ liệu cũ
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ước tính từ số bản ghi thực tế trên Cloud Firestore (định mức miễn phí 1.024 MB / 1 GiB).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void loadSnapshot(retentionMonths, true)}
              disabled={isLoading || isPurging}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isLoading ? 'Đang đo...' : 'Cập nhật ngay'}</span>
            </button>

            <a
              href={FIREBASE_CONSOLE_USAGE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-slate-50 dark:bg-[#161f30] dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Xem trên Firebase Console</span>
            </a>
          </div>
        </div>

        {/* Storage Progress Meter */}
        <div className="space-y-3">
          <div className="flex items-end justify-between flex-wrap gap-3">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white font-mono tabular-nums">
                {snapshot ? formatMb(snapshot.estimatedTotalMb) : '—'}
              </span>
              <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                / {FREE_TIER_STORAGE_MB.toLocaleString('vi-VN')} MB ({usagePercent.toFixed(1)}%)
              </span>
            </div>

            <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusTone.textClass}`}>
              <StatusIcon className="w-4 h-4 shrink-0" />
              <span>{statusTone.label}</span>
            </div>
          </div>

          {/* Progress Bar with 70% & 85% markers */}
          <div className="relative h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
              style={{
                width: snapshot
                  ? `${Math.min(100, Math.max(snapshot.totalDocs > 0 ? 1.5 : 0, usagePercent))}%`
                  : '0%',
              }}
            />
            <div
              title={`Ngưỡng cảnh báo ${STORAGE_WARN_PERCENT}%`}
              className="absolute top-0 bottom-0 w-px bg-amber-500/60"
              style={{ left: `${STORAGE_WARN_PERCENT}%` }}
            />
            <div
              title={`Ngưỡng khẩn cấp ${STORAGE_CRITICAL_PERCENT}%`}
              className="absolute top-0 bottom-0 w-px bg-red-500/60"
              style={{ left: `${STORAGE_CRITICAL_PERCENT}%` }}
            />
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>
              {snapshot
                ? `Tổng ${snapshot.totalDocs.toLocaleString('vi-VN')} bản ghi · Kiểm tra lúc ${formatCheckedTime(
                    snapshot.checkedAtIso
                  )}`
                : 'Đang lấy số liệu tổng hợp từ máy chủ...'}
            </span>
            <span>Ngưỡng cảnh báo: 70% (vàng) · 85% (đỏ)</span>
          </div>
        </div>

        {/* Hairline Breakdown of 3 Main Collections */}
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-5">
          {TARGET_ORDER.map((key, idx) => {
            const stat = snapshot?.collections[key];
            return (
              <div
                key={key}
                className={`${idx > 0 ? 'pt-3.5 md:pt-0 md:pl-5' : ''} ${
                  idx < TARGET_ORDER.length - 1 ? 'pb-3.5 md:pb-0 md:pr-5' : ''
                }`}
              >
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {stat?.label ||
                    (key === 'auditLogs'
                      ? 'Nhật ký thao tác hệ thống'
                      : key === 'receptionEntries'
                      ? 'Lượt tiếp nhận xe'
                      : 'Lịch hẹn dịch vụ')}
                </div>
                <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {stat ? stat.totalCount.toLocaleString('vi-VN') : '—'}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    bản ghi · {stat ? formatMb(stat.estimatedMb) : '—'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Safe Pruning Panel */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Dọn bớt dữ liệu cũ
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Chọn mốc thời gian giữ lại và loại dữ liệu cần dọn. Khuyến nghị tải file sao lưu CSV trước khi xóa.
            </p>
          </div>

          {/* Retention Selector */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0b1120] p-1 rounded-lg border border-slate-200 dark:border-slate-800 flex-wrap">
            {RETENTION_OPTIONS.map((opt) => (
              <button
                key={opt.months}
                type="button"
                disabled={isPurging}
                onClick={() => handleRetentionChange(opt.months)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  retentionMonths === opt.months
                    ? 'bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Cutoff info line */}
        <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <span>
            Mốc quét dữ liệu cũ: các bản ghi phát sinh <strong className="text-slate-900 dark:text-white font-mono">trước ngày {cutoffInfo.cutoffDisplayVN}</strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            Xe đang xử lý &amp; lịch hẹn tương lai luôn được giữ an toàn
          </span>
        </div>

        {/* Target Collection Selection Table */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {TARGET_ORDER.map((key) => {
            const stat = snapshot?.collections[key];
            const isSelected = selectedTarget === key;
            const oldCount = stat?.oldCount ?? 0;
            const oldMb = stat?.oldEstimatedMb ?? 0;

            return (
              <label
                key={key}
                className={`flex items-center justify-between gap-4 p-4 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-blue-50/70 dark:bg-blue-600/15'
                    : 'bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800/30'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="radio"
                    name="cleanup-target"
                    checked={isSelected}
                    onChange={() => setSelectedTarget(key)}
                    disabled={isPurging}
                    className="mt-1 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <span>
                        {stat?.label ||
                          (key === 'auditLogs'
                            ? 'Nhật ký thao tác hệ thống'
                            : key === 'receptionEntries'
                            ? 'Lượt tiếp nhận xe'
                            : 'Lịch hẹn dịch vụ')}
                      </span>
                      {key === 'auditLogs' && (
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          · Nên dọn trước
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {stat?.description}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0 font-mono tabular-nums">
                  <div
                    className={`text-sm font-bold ${
                      oldCount > 0
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {snapshot ? `${oldCount.toLocaleString('vi-VN')} bản ghi` : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {snapshot ? `Giải phóng ~${formatMb(oldMb)}` : 'Đang tính...'}
                  </div>
                </div>
              </label>
            );
          })}
        </div>

        {/* Action Footer */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            {selectedStat ? (
              selectedStat.oldCount > 0 ? (
                <span>
                  Đã chọn <strong>{selectedStat.label}</strong>:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {selectedStat.oldCount.toLocaleString('vi-VN')}
                  </strong>{' '}
                  bản ghi trước {cutoffInfo.cutoffDisplayVN} (~{formatMb(selectedStat.oldEstimatedMb)}).
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  Không có bản ghi <strong>{selectedStat.label}</strong> nào cũ hơn ngày {cutoffInfo.cutoffDisplayVN}.
                </span>
              )
            ) : (
              <span className="text-slate-500 dark:text-slate-400">Đang kiểm tra dữ liệu...</span>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={!selectedStat || selectedStat.oldCount === 0 || isExporting || isPurging}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-white text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
            >
              {isExporting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : hasBackedUpCurrent ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              )}
              <span>
                {isExporting
                  ? 'Đang xuất file...'
                  : hasBackedUpCurrent
                  ? 'Đã tải sao lưu CSV'
                  : 'Tải sao lưu CSV'}
              </span>
            </button>

            {isManager && (
              <button
                type="button"
                onClick={() => {
                  setConfirmChecked(false);
                  setConfirmOpen(true);
                }}
                disabled={!selectedStat || selectedStat.oldCount === 0 || isPurging || isExporting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa dữ liệu cũ</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2-Step Confirmation Modal */}
      {confirmOpen && selectedStat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-[#111927] border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-red-50/70 dark:bg-red-500/10 border-b border-red-200/80 dark:border-red-500/25 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-red-700 dark:text-red-300">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold">Xác nhận xóa dữ liệu cũ</h3>
              </div>
              {!isPurging && (
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700 dark:text-slate-300">
              <div className="space-y-1.5">
                <p>
                  Bạn sắp xóa vĩnh viễn dữ liệu <strong className="text-slate-900 dark:text-white">{selectedStat.label}</strong> phát sinh{' '}
                  <strong className="text-slate-900 dark:text-white font-mono">trước ngày {cutoffInfo.cutoffDisplayVN}</strong>:
                </p>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0d1424] border border-slate-200 dark:border-slate-800 space-y-1 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Số bản ghi quét thấy:</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {selectedStat.oldCount.toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Giải phóng ước tính:</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      ~{formatMb(selectedStat.oldEstimatedMb)}
                    </span>
                  </div>
                </div>
              </div>

              {!hasBackedUpCurrent && !isPurging && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
                  <span>Bạn chưa tải file sao lưu CSV cho mục này.</span>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    disabled={isExporting}
                    className="font-bold underline hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isExporting ? 'Đang tải...' : 'Tải sao lưu ngay'}
                  </button>
                </div>
              )}

              {isPurging && purgeProgress ? (
                <div className="p-3.5 rounded-lg bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 text-blue-800 dark:text-blue-200 space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    <span>Đang xóa an toàn theo từng lô...</span>
                  </div>
                  <div className="font-mono tabular-nums text-[11px]">
                    Đã xóa: <strong>{purgeProgress.deleted.toLocaleString('vi-VN')}</strong> bản ghi
                    {purgeProgress.skippedActive > 0
                      ? ` · Giữ an toàn: ${purgeProgress.skippedActive}`
                      : ''}
                  </div>
                </div>
              ) : (
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={confirmChecked}
                    onChange={(e) => setConfirmChecked(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-red-600 focus:ring-red-500 shrink-0"
                  />
                  <span className="leading-relaxed">
                    Tôi đã kiểm tra kỹ mốc thời gian và xác nhận muốn xóa vĩnh viễn các bản ghi cũ này (không thể hoàn tác).
                  </span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isPurging}
                  onClick={() => setConfirmOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={!confirmChecked || isPurging}
                  onClick={handleConfirmPurge}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isPurging ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
