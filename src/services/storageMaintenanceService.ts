import {
  collection,
  DocumentData,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  Query,
  query,
  QueryDocumentSnapshot,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db } from './firebaseAuth';
import { handleFirestoreError, OperationType, writeAuditLog } from './firestoreService';
import { Appointment, AuditLogEntry, ReceptionEntry, UserAccount } from '../types/appointment';

export type CleanupTarget = 'auditLogs' | 'receptionEntries' | 'appointments';
export type RetentionMonths = 3 | 6 | 12 | 24;

export const FREE_TIER_STORAGE_MB = 1024; // 1 GiB Spark/Enterprise Free Tier
export const STORAGE_WARN_PERCENT = 70;
export const STORAGE_CRITICAL_PERCENT = 85;

// Realistic Firestore average footprint per document (payload + automatic single-field indexes)
export const AVG_KB_PER_DOC: Record<CleanupTarget | 'staff', number> = {
  appointments: 2.0,
  receptionEntries: 2.3,
  auditLogs: 1.2,
  staff: 1.5,
};

export const FIREBASE_CONSOLE_USAGE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/usage`;

export interface CollectionStorageStat {
  key: CleanupTarget;
  label: string;
  description: string;
  totalCount: number;
  estimatedMb: number;
  oldCount: number;
  oldEstimatedMb: number;
}

export interface StorageUsageSnapshot {
  checkedAtIso: string;
  retentionMonths: RetentionMonths;
  cutoffDateStr: string;
  totalDocs: number;
  staffCount: number;
  estimatedTotalMb: number;
  usagePercent: number;
  collections: Record<CleanupTarget, CollectionStorageStat>;
}

export interface PurgeProgress {
  deleted: number;
  skippedActive: number;
  scanned: number;
}

const SNAPSHOT_CACHE_KEY = 'tvt_firestore_storage_snapshot_v1';
const TERMINAL_RECEPTION_STATUSES = new Set<string>(['Đã Giao Xe', 'Hoàn Thành']);
const ACTIVE_APPOINTMENT_STATUSES = new Set<string>(['Đang Làm', 'Chờ Tiếp Nhận']);

export function computeRetentionCutoff(months: RetentionMonths): {
  cutoffDateStr: string;
  cutoffIsoStr: string;
  cutoffDisplayVN: string;
} {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setMonth(d.getMonth() - months);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return {
    cutoffDateStr: `${year}-${month}-${day}`,
    cutoffIsoStr: d.toISOString(),
    cutoffDisplayVN: `${day}/${month}/${year}`,
  };
}

function kbToMb(kb: number): number {
  return kb / 1024;
}

export function loadCachedStorageSnapshot(
  retentionMonths: RetentionMonths
): StorageUsageSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StorageUsageSnapshot;
    if (!parsed || !parsed.checkedAtIso || parsed.retentionMonths !== retentionMonths) {
      return null;
    }
    const ageMs = Date.now() - new Date(parsed.checkedAtIso).getTime();
    // Reuse cache within 12 hours unless Manager clicks refresh
    if (!Number.isFinite(ageMs) || ageMs > 12 * 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearCachedStorageSnapshot(): void {
  try {
    localStorage.removeItem(SNAPSHOT_CACHE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export async function fetchStorageUsageSnapshot(
  retentionMonths: RetentionMonths
): Promise<StorageUsageSnapshot> {
  const { cutoffDateStr, cutoffIsoStr } = computeRetentionCutoff(retentionMonths);

  try {
    const [
      aptTotalSnap,
      recTotalSnap,
      auditTotalSnap,
      staffTotalSnap,
      aptOldSnap,
      recOldSnap,
      auditOldSnap,
    ] = await Promise.all([
      getCountFromServer(collection(db, 'appointments')),
      getCountFromServer(collection(db, 'receptionEntries')),
      getCountFromServer(collection(db, 'auditLogs')),
      getCountFromServer(collection(db, 'staff')),
      getCountFromServer(
        query(collection(db, 'appointments'), where('appointmentDate', '<', cutoffDateStr))
      ),
      getCountFromServer(
        query(collection(db, 'receptionEntries'), where('checkInDate', '<', cutoffDateStr))
      ),
      getCountFromServer(
        query(collection(db, 'auditLogs'), where('createdAt', '<', cutoffIsoStr))
      ),
    ]);

    const aptTotal = aptTotalSnap.data().count;
    const recTotal = recTotalSnap.data().count;
    const auditTotal = auditTotalSnap.data().count;
    const staffCount = staffTotalSnap.data().count;

    const aptOld = aptOldSnap.data().count;
    const recOld = recOldSnap.data().count;
    const auditOld = auditOldSnap.data().count;

    const aptMb = kbToMb(aptTotal * AVG_KB_PER_DOC.appointments);
    const recMb = kbToMb(recTotal * AVG_KB_PER_DOC.receptionEntries);
    const auditMb = kbToMb(auditTotal * AVG_KB_PER_DOC.auditLogs);
    const staffMb = kbToMb(staffCount * AVG_KB_PER_DOC.staff);

    const estimatedTotalMb = aptMb + recMb + auditMb + staffMb;
    const usagePercent = Math.min(100, (estimatedTotalMb / FREE_TIER_STORAGE_MB) * 100);

    const snapshot: StorageUsageSnapshot = {
      checkedAtIso: new Date().toISOString(),
      retentionMonths,
      cutoffDateStr,
      totalDocs: aptTotal + recTotal + auditTotal + staffCount,
      staffCount,
      estimatedTotalMb,
      usagePercent,
      collections: {
        auditLogs: {
          key: 'auditLogs',
          label: 'Nhật ký thao tác hệ thống',
          description: 'Lịch sử chỉnh sửa & đăng nhập. Khuyên dọn trước vì không ảnh hưởng báo cáo.',
          totalCount: auditTotal,
          estimatedMb: auditMb,
          oldCount: auditOld,
          oldEstimatedMb: kbToMb(auditOld * AVG_KB_PER_DOC.auditLogs),
        },
        receptionEntries: {
          key: 'receptionEntries',
          label: 'Lượt tiếp nhận xe',
          description: 'Chỉ xóa hồ sơ đã Giao Xe / Hoàn Thành; xe đang xử lý luôn được giữ an toàn.',
          totalCount: recTotal,
          estimatedMb: recMb,
          oldCount: recOld,
          oldEstimatedMb: kbToMb(recOld * AVG_KB_PER_DOC.receptionEntries),
        },
        appointments: {
          key: 'appointments',
          label: 'Lịch hẹn dịch vụ',
          description: 'Chỉ xóa lịch hẹn đã qua mốc thời gian; bỏ qua lịch đang tiếp nhận / đang làm.',
          totalCount: aptTotal,
          estimatedMb: aptMb,
          oldCount: aptOld,
          oldEstimatedMb: kbToMb(aptOld * AVG_KB_PER_DOC.appointments),
        },
      },
    };

    try {
      localStorage.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      // Non-fatal cache failure
    }

    return snapshot;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'storage_usage_snapshot');
  }
}

function isDeletableRecord(target: CleanupTarget, data: Record<string, any>): boolean {
  if (target === 'auditLogs') return true;
  if (target === 'receptionEntries') {
    return TERMINAL_RECEPTION_STATUSES.has(String(data.status || ''));
  }
  return !ACTIVE_APPOINTMENT_STATUSES.has(String(data.status || ''));
}

function getQueryConfig(target: CleanupTarget, retentionMonths: RetentionMonths) {
  const { cutoffDateStr, cutoffIsoStr } = computeRetentionCutoff(retentionMonths);
  if (target === 'auditLogs') {
    return { colName: 'auditLogs', field: 'createdAt', cutoff: cutoffIsoStr, cutoffDateStr };
  }
  if (target === 'receptionEntries') {
    return { colName: 'receptionEntries', field: 'checkInDate', cutoff: cutoffDateStr, cutoffDateStr };
  }
  return { colName: 'appointments', field: 'appointmentDate', cutoff: cutoffDateStr, cutoffDateStr };
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportOldRecordsBackupCsv(
  target: CleanupTarget,
  retentionMonths: RetentionMonths
): Promise<{ exportedCount: number; skippedActive: number; fileName: string }> {
  const { colName, field, cutoff, cutoffDateStr } = getQueryConfig(target, retentionMonths);
  const rows: string[][] = [];
  let skippedActive = 0;
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
  const PAGE_SIZE = 500;

  try {
    while (true) {
      const q: Query<DocumentData> = lastDoc
        ? query(
            collection(db, colName),
            where(field, '<', cutoff),
            orderBy(field, 'asc'),
            startAfter(lastDoc),
            limit(PAGE_SIZE)
          )
        : query(
            collection(db, colName),
            where(field, '<', cutoff),
            orderBy(field, 'asc'),
            limit(PAGE_SIZE)
          );

      const snap = await getDocs(q);
      if (snap.empty) break;

      snap.docs.forEach((d) => {
        const data = d.data() as Record<string, any>;
        if (!isDeletableRecord(target, data)) {
          skippedActive += 1;
          return;
        }
        if (target === 'auditLogs') {
          const log = data as AuditLogEntry;
          rows.push([
            log.createdAt || '',
            log.actorName || '',
            log.actorEmail || '',
            log.actorRole || '',
            log.action || '',
            log.targetType || '',
            log.targetId || '',
            log.summary || '',
          ]);
        } else if (target === 'receptionEntries') {
          const rec = data as ReceptionEntry;
          rows.push([
            rec.checkInDate || '',
            rec.checkInTime || '',
            rec.licensePlate || '',
            rec.cardTicketNumber || '',
            rec.customerName || '',
            rec.phoneNumber || '',
            rec.hasAppointment ? 'Có hẹn' : 'Vãng lai',
            (rec.serviceTypes || []).join(' + '),
            rec.advisorName || '',
            rec.status || '',
            rec.assignedAt || '',
            rec.receivedAt || '',
            rec.deliveredAt || '',
            rec.notes || '',
          ]);
        } else {
          const apt = data as Appointment;
          rows.push([
            apt.appointmentDate || '',
            apt.appointmentTime || '',
            apt.licensePlate || '',
            apt.customerName || '',
            apt.phoneNumber || '',
            (apt.serviceTypes || []).join(' + '),
            apt.advisorName || '',
            apt.bayName || apt.bayId || '',
            String(apt.durationMinutes ?? ''),
            apt.status || '',
            apt.content || '',
            apt.cancelReason || '',
          ]);
        }
      });

      lastDoc = snap.docs[snap.docs.length - 1];
      if (snap.docs.length < PAGE_SIZE) break;
    }

    const headers =
      target === 'auditLogs'
        ? ['Thời gian', 'Người thao tác', 'Email', 'Vai trò', 'Hành động', 'Loại đối tượng', 'Mã đối tượng', 'Nội dung']
        : target === 'receptionEntries'
        ? [
            'Ngày vào',
            'Giờ vào',
            'Biển số',
            'Số thẻ',
            'Khách hàng',
            'SĐT',
            'Nguồn khách',
            'Loại hình',
            'Cố vấn',
            'Trạng thái',
            'Giờ chuyển CV',
            'Giờ CV tiếp nhận',
            'Giờ giao xe',
            'Ghi chú',
          ]
        : [
            'Ngày hẹn',
            'Giờ hẹn',
            'Biển số',
            'Khách hàng',
            'SĐT',
            'Loại hình',
            'Cố vấn',
            'Khoang',
            'Thời lượng (phút)',
            'Trạng thái',
            'Nội dung',
            'Lý do hủy',
          ];

    const fileName = `TVT_SaoLuu_${target}_truoc_${cutoffDateStr}.csv`;
    if (rows.length > 0) {
      const csvLines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((r) => r.map(escapeCsvCell).join(',')),
      ];
      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    return { exportedCount: rows.length, skippedActive, fileName };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${colName}_backup_export`);
  }
}

export async function purgeOldRecords(
  target: CleanupTarget,
  retentionMonths: RetentionMonths,
  actor: UserAccount,
  onProgress?: (progress: PurgeProgress) => void
): Promise<{ deletedCount: number; skippedActive: number }> {
  const { colName, field, cutoff, cutoffDateStr } = getQueryConfig(target, retentionMonths);
  const PAGE_SIZE = 350;

  let deleted = 0;
  let skippedActive = 0;
  let scanned = 0;
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  try {
    while (true) {
      const q: Query<DocumentData> = cursor
        ? query(
            collection(db, colName),
            where(field, '<', cutoff),
            orderBy(field, 'asc'),
            startAfter(cursor),
            limit(PAGE_SIZE)
          )
        : query(
            collection(db, colName),
            where(field, '<', cutoff),
            orderBy(field, 'asc'),
            limit(PAGE_SIZE)
          );

      const snap = await getDocs(q);
      if (snap.empty) break;

      const batch = writeBatch(db);
      let batchCount = 0;
      let pageSkipped = 0;

      snap.docs.forEach((docSnap) => {
        scanned += 1;
        if (isDeletableRecord(target, docSnap.data() as Record<string, any>)) {
          batch.delete(docSnap.ref);
          batchCount += 1;
        } else {
          skippedActive += 1;
          pageSkipped += 1;
        }
      });

      if (batchCount > 0) {
        await batch.commit();
        deleted += batchCount;
      }

      onProgress?.({ deleted, skippedActive, scanned });

      // Advance cursor whenever we kept any docs on this page so we never loop over skipped active records
      if (pageSkipped > 0) {
        cursor = snap.docs[snap.docs.length - 1];
      } else {
        // Every doc on this page was deleted; next query starts from the beginning cleanly
        cursor = null;
      }

      if (snap.docs.length < PAGE_SIZE) break;
    }

    clearCachedStorageSnapshot();

    if (deleted > 0) {
      const label =
        target === 'auditLogs'
          ? 'nhật ký thao tác'
          : target === 'receptionEntries'
          ? 'lượt tiếp nhận hoàn thành'
          : 'lịch hẹn cũ';
      void writeAuditLog({
        action: 'PURGE_OLD_DATA',
        targetType: 'settings',
        targetId: target,
        summary: `Dọn ${deleted} ${label} cũ hơn mốc ${cutoffDateStr} (giữ ${retentionMonths} tháng gần nhất)`,
        actor,
      });
    }

    return { deletedCount: deleted, skippedActive };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}_purge_old`);
  }
}
