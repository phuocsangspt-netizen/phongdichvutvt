import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Download,
  Calendar,
  Filter,
  AlertTriangle,
  Clock,
  CheckCircle2,
  XCircle,
  Car,
  Gauge,
} from 'lucide-react';
import {
  Appointment,
  ReceptionEntry,
  ServiceAdvisor,
} from '../types/appointment';
import { SERVICE_BAYS, SERVICE_TYPE_OPTIONS } from '../data/mockData';
import { getLocalDateString } from '../utils/timeSlots';
import { normalizePlateKey } from '../services/firestoreService';
import { ThemeMode } from '../hooks/useTheme';
import { useLiveClock } from '../hooks/useWorkshopRuntime';

interface ReportsTabProps {
  appointments: Appointment[];
  receptionEntries: ReceptionEntry[];
  advisors: ServiceAdvisor[];
  now?: Date;
  theme: ThemeMode;
  workshopName: string;
  onDateRangeChange?: (range: { startDate: string; endDate: string }) => void;
}

type DatePreset = 'today' | 'week' | 'month' | 'custom';

const HOURLY_BUCKETS = ['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'];
const DAILY_BAY_CAPACITY_MINUTES = 420; // 7 working hours per bay (08:00–11:30 & 13:00–16:30)

function getDateRangeForPreset(preset: DatePreset, now: Date): { start: string; end: string } {
  const today = getLocalDateString(now);
  if (preset === 'today') {
    return { start: today, end: today };
  }
  if (preset === 'week') {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = d.getDay(); // 0=Sun..6=Sat
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(d);
    monday.setDate(d.getDate() + diffToMon);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return { start: getLocalDateString(monday), end: getLocalDateString(sunday) };
  }
  if (preset === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: getLocalDateString(first), end: getLocalDateString(last) };
  }
  return { start: today, end: today };
}

function enumerateDateStrings(startStr: string, endStr: string, maxDays = 62): string[] {
  if (!startStr || !endStr || startStr > endStr) return [];
  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  const cur = new Date(sy, (sm || 1) - 1, sd || 1);
  const end = new Date(ey, (em || 1) - 1, ed || 1);
  const out: string[] = [];
  while (cur <= end && out.length < maxDays) {
    out.push(getLocalDateString(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function shortDateLabel(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

function diffMinutesSafe(startIso?: string, endIso?: string, maxValidMinutes = 1440): number | null {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  const mins = Math.round((e - s) / 60000);
  if (mins > maxValidMinutes) return null;
  return mins;
}

function parseDeliveryDateMs(raw?: string): number | null {
  if (!raw || !raw.trim()) return null;
  const parsed = new Date(raw).getTime();
  if (!Number.isNaN(parsed)) return parsed;
  return null;
}

function formatDurationText(mins: number | null): string {
  if (mins === null || Number.isNaN(mins)) return '—';
  const rounded = Math.round(mins);
  if (rounded >= 60) {
    const h = Math.floor(rounded / 60);
    const m = rounded % 60;
    return m > 0 ? `${h}g ${m}p` : `${h}g`;
  }
  return `${rounded} phút`;
}

function isCompletedReception(status: ReceptionEntry['status']): boolean {
  return status === 'Đã Giao Xe' || status === 'Hoàn Thành';
}

function normalizeHourBucket(timeStr?: string): string | null {
  if (!timeStr) return null;
  const match = timeStr.match(/(\d{1,2}):\d{2}/);
  if (!match) return null;
  const hh = Number(match[1]);
  if (Number.isNaN(hh)) return null;
  if (hh < 8) return '08:00';
  if (hh === 12) return '11:00';
  if (hh > 16) return '16:00';
  return `${String(hh).padStart(2, '0')}:00`;
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ReportsTab: React.FC<ReportsTabProps> = ({
  appointments,
  receptionEntries,
  advisors,
  now: nowProp,
  theme,
  workshopName,
  onDateRangeChange,
}) => {
  const liveNow = useLiveClock(60000);
  const now = nowProp ?? liveNow;
  const [preset, setPreset] = useState<DatePreset>('month');
  const initialRange = useMemo(() => getDateRangeForPreset('month', now), []);
  const [startDate, setStartDate] = useState<string>(initialRange.start);
  const [endDate, setEndDate] = useState<string>(initialRange.end);
  const [advisorFilter, setAdvisorFilter] = useState<string>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');

  useEffect(() => {
    if (!onDateRangeChange || !startDate || !endDate || startDate > endDate) return;
    onDateRangeChange({ startDate, endDate });
  }, [startDate, endDate, onDateRangeChange]);

  const handleSelectPreset = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') {
      const range = getDateRangeForPreset(nextPreset, now);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  // Filtered datasets for the selected period & facets
  const filteredAppointments = useMemo(() => {
    return appointments.filter((apt) => {
      if (apt.appointmentDate < startDate || apt.appointmentDate > endDate) return false;
      if (advisorFilter !== 'all' && apt.advisorName !== advisorFilter) return false;
      if (
        serviceFilter !== 'all' &&
        !apt.serviceTypes.some((t) => t.toLowerCase().includes(serviceFilter.toLowerCase()))
      ) {
        return false;
      }
      return true;
    });
  }, [appointments, startDate, endDate, advisorFilter, serviceFilter]);

  const filteredReceptions = useMemo(() => {
    return receptionEntries.filter((entry) => {
      if (entry.checkInDate < startDate || entry.checkInDate > endDate) return false;
      if (advisorFilter !== 'all' && entry.advisorName !== advisorFilter) return false;
      if (
        serviceFilter !== 'all' &&
        !entry.serviceTypes.some((t) => t.toLowerCase().includes(serviceFilter.toLowerCase()))
      ) {
        return false;
      }
      return true;
    });
  }, [receptionEntries, startDate, endDate, advisorFilter, serviceFilter]);

  // Fast lookup for appointment -> check-in matching
  const checkedInAppointmentIndex = useMemo(() => {
    const byId = new Set<string>();
    const byDatePlate = new Set<string>();
    receptionEntries.forEach((e) => {
      if (e.appointmentId) byId.add(e.appointmentId);
      const norm = normalizePlateKey(e.licensePlate);
      if (norm && e.checkInDate) {
        byDatePlate.add(`${e.checkInDate}|${norm}`);
      }
    });
    return { byId, byDatePlate };
  }, [receptionEntries]);

  const didAppointmentArrive = (apt: Appointment): boolean => {
    if (
      apt.status === 'Chờ Tiếp Nhận' ||
      apt.status === 'Đang Làm' ||
      apt.status === 'Hoàn Thành'
    ) {
      return true;
    }
    if (checkedInAppointmentIndex.byId.has(apt.id)) return true;
    const key = `${apt.appointmentDate}|${normalizePlateKey(apt.licensePlate)}`;
    return checkedInAppointmentIndex.byDatePlate.has(key);
  };

  // =========================================================================
  // 1. Core 6 KPIs (100% Real Data)
  // =========================================================================
  const kpis = useMemo(() => {
    const totalVehicles = filteredReceptions.length;
    const withAppointmentCount = filteredReceptions.filter((e) => e.hasAppointment).length;
    const walkInCount = totalVehicles - withAppointmentCount;
    const appointmentSharePct =
      totalVehicles > 0 ? Math.round((withAppointmentCount / totalVehicles) * 100) : 0;

    const totalAppointments = filteredAppointments.length;
    const cancelledAppointments = filteredAppointments.filter((a) => a.status === 'Đã Hủy');
    const validAppointments = filteredAppointments.filter((a) => a.status !== 'Đã Hủy');
    const arrivedAppointments = validAppointments.filter(didAppointmentArrive);

    const showUpRatePct =
      validAppointments.length > 0
        ? Math.round((arrivedAppointments.length / validAppointments.length) * 100)
        : null;

    const cancelRatePct =
      totalAppointments > 0
        ? Math.round((cancelledAppointments.length / totalAppointments) * 100)
        : 0;

    // Wait & intake timing averages
    const receptionWaitSamples: number[] = [];
    const advisorIntakeSamples: number[] = [];
    const totalIntakeSamples: number[] = [];
    const turnaroundSamples: number[] = [];

    let promisedDeliveredCount = 0;
    let onTimeDeliveredCount = 0;

    filteredReceptions.forEach((e) => {
      const waitMins = diffMinutesSafe(e.createdAt, e.assignedAt, 480);
      if (waitMins !== null) receptionWaitSamples.push(waitMins);

      const intakeMins = diffMinutesSafe(e.assignedAt, e.receivedAt, 480);
      if (intakeMins !== null) advisorIntakeSamples.push(intakeMins);

      const combinedMins = diffMinutesSafe(e.createdAt, e.receivedAt, 480);
      if (combinedMins !== null) totalIntakeSamples.push(combinedMins);

      const turnaroundMins = diffMinutesSafe(e.createdAt, e.deliveredAt, 4320); // up to 3 days
      if (turnaroundMins !== null) turnaroundSamples.push(turnaroundMins);

      if (isCompletedReception(e.status) && e.deliveredAt && e.deliveryDate) {
        const promisedMs = parseDeliveryDateMs(e.deliveryDate);
        const deliveredMs = new Date(e.deliveredAt).getTime();
        if (promisedMs !== null && !Number.isNaN(deliveredMs)) {
          promisedDeliveredCount += 1;
          if (deliveredMs <= promisedMs) {
            onTimeDeliveredCount += 1;
          }
        }
      }
    });

    const avg = (arr: number[]) =>
      arr.length > 0 ? arr.reduce((sum, n) => sum + n, 0) / arr.length : null;

    const avgReceptionWait = avg(receptionWaitSamples);
    const avgAdvisorIntake = avg(advisorIntakeSamples);
    const avgTotalIntake =
      avg(totalIntakeSamples) ??
      (avgReceptionWait !== null && avgAdvisorIntake !== null
        ? avgReceptionWait + avgAdvisorIntake
        : avgReceptionWait ?? avgAdvisorIntake);
    const avgTurnaround = avg(turnaroundSamples);
    const onTimeRatePct =
      promisedDeliveredCount > 0
        ? Math.round((onTimeDeliveredCount / promisedDeliveredCount) * 100)
        : null;

    // Bay utilization across selected dates
    const dateList = enumerateDateStrings(startDate, endDate, 90);
    const activeDaysCount = Math.max(1, dateList.length);
    const totalBookedMinutes = validAppointments.reduce(
      (sum, a) => sum + (a.durationMinutes || 30),
      0
    );
    const totalCapacityMinutes =
      activeDaysCount * SERVICE_BAYS.length * DAILY_BAY_CAPACITY_MINUTES;
    const bayUtilizationPct =
      totalCapacityMinutes > 0
        ? Math.min(100, Math.round((totalBookedMinutes / totalCapacityMinutes) * 100))
        : 0;

    return {
      totalVehicles,
      withAppointmentCount,
      walkInCount,
      appointmentSharePct,
      totalAppointments,
      validAppointmentsCount: validAppointments.length,
      arrivedAppointmentsCount: arrivedAppointments.length,
      cancelledAppointmentsCount: cancelledAppointments.length,
      showUpRatePct,
      cancelRatePct,
      avgReceptionWait,
      avgAdvisorIntake,
      avgTotalIntake,
      avgTurnaround,
      promisedDeliveredCount,
      onTimeDeliveredCount,
      onTimeRatePct,
      totalBookedMinutes,
      totalCapacityMinutes,
      bayUtilizationPct,
      activeDaysCount,
    };
  }, [filteredReceptions, filteredAppointments, startDate, endDate, checkedInAppointmentIndex]);

  // =========================================================================
  // 2. Charts Data (Daily Trend, Hourly Density, Service Mix, Bay Capacity)
  // =========================================================================
  const dailyTrendData = useMemo(() => {
    const dates = enumerateDateStrings(startDate, endDate, 31);
    const map: Record<string, { date: string; label: string; coHen: number; vangLai: number }> = {};
    dates.forEach((d) => {
      map[d] = { date: d, label: shortDateLabel(d), coHen: 0, vangLai: 0 };
    });

    filteredReceptions.forEach((e) => {
      if (!map[e.checkInDate]) {
        map[e.checkInDate] = {
          date: e.checkInDate,
          label: shortDateLabel(e.checkInDate),
          coHen: 0,
          vangLai: 0,
        };
      }
      if (e.hasAppointment) {
        map[e.checkInDate].coHen += 1;
      } else {
        map[e.checkInDate].vangLai += 1;
      }
    });

    return Object.values(map).sort((a, b) => a.date.localeCompare(b.date));
  }, [filteredReceptions, startDate, endDate]);

  const hourlyDensityData = useMemo(() => {
    const map: Record<string, { hour: string; lichHen: number; tiepNhan: number; total: number }> =
      {};
    HOURLY_BUCKETS.forEach((h) => {
      map[h] = { hour: h, lichHen: 0, tiepNhan: 0, total: 0 };
    });

    filteredAppointments
      .filter((a) => a.status !== 'Đã Hủy')
      .forEach((a) => {
        const bucket = normalizeHourBucket(a.appointmentTime);
        if (bucket && map[bucket]) {
          map[bucket].lichHen += 1;
          map[bucket].total += 1;
        }
      });

    filteredReceptions.forEach((e) => {
      const bucket = normalizeHourBucket(e.checkInTime);
      if (bucket && map[bucket]) {
        map[bucket].tiepNhan += 1;
        map[bucket].total += 1;
      }
    });

    return HOURLY_BUCKETS.map((h) => map[h]);
  }, [filteredAppointments, filteredReceptions]);

  const peakHour = useMemo(() => {
    const sorted = [...hourlyDensityData].sort((a, b) => b.total - a.total);
    return sorted[0] && sorted[0].total > 0 ? sorted[0] : null;
  }, [hourlyDensityData]);

  const serviceBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    const sourceRecords =
      filteredReceptions.length > 0
        ? filteredReceptions.map((e) => e.serviceTypes)
        : filteredAppointments
            .filter((a) => a.status !== 'Đã Hủy')
            .map((a) => a.serviceTypes);

    let totalTags = 0;
    sourceRecords.forEach((types) => {
      types.forEach((raw) => {
        const normalized = raw.toLowerCase().includes('sửa chữa')
          ? 'Sửa Chữa'
          : raw.toLowerCase().includes('bảo dưỡng')
          ? 'Bảo Dưỡng'
          : raw.toLowerCase().includes('đồng sơn')
          ? 'Đồng Sơn'
          : raw.toLowerCase().includes('bh') || raw.toLowerCase().includes('bảo hiểm')
          ? 'BG Bảo Hiểm'
          : raw;
        counts[normalized] = (counts[normalized] || 0) + 1;
        totalTags += 1;
      });
    });

    return Object.entries(counts)
      .map(([name, count]) => ({
        name,
        count,
        pct: totalTags > 0 ? Math.round((count / totalTags) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredReceptions, filteredAppointments]);

  const bayUtilizationRows = useMemo(() => {
    const validApts = filteredAppointments.filter((a) => a.status !== 'Đã Hủy');
    const bayCapacityMins = kpis.activeDaysCount * DAILY_BAY_CAPACITY_MINUTES;

    return SERVICE_BAYS.map((bay) => {
      const bayApts = validApts.filter((a) => a.bayId === bay.id);
      const bookedMins = bayApts.reduce((sum, a) => sum + (a.durationMinutes || 30), 0);
      const pct =
        bayCapacityMins > 0 ? Math.min(100, Math.round((bookedMins / bayCapacityMins) * 100)) : 0;
      return {
        id: bay.id,
        code: bay.code,
        name: bay.name,
        category: bay.category,
        count: bayApts.length,
        bookedMins,
        pct,
      };
    });
  }, [filteredAppointments, kpis.activeDaysCount]);

  // =========================================================================
  // 3. Detailed Tables: Advisor Performance, Booking Conversion, Cancel & Bottlenecks
  // =========================================================================
  const advisorPerformanceRows = useMemo(() => {
    const namesSet = new Set<string>();
    advisors.forEach((a) => namesSet.add(a.name));
    filteredReceptions.forEach((e) => {
      if (e.advisorName && e.advisorName.trim()) namesSet.add(e.advisorName.trim());
    });

    const rows = Array.from(namesSet)
      .filter((name) => advisorFilter === 'all' || name === advisorFilter)
      .map((name) => {
        const list = filteredReceptions.filter((e) => e.advisorName === name);
        const completed = list.filter((e) => isCompletedReception(e.status));
        const inProgress = list.filter(
          (e) => e.status !== 'Chờ Tiếp Nhận' && !isCompletedReception(e.status)
        );

        const intakeSamples: number[] = [];
        const turnaroundSamples: number[] = [];
        let promisedCount = 0;
        let onTimeCount = 0;

        list.forEach((e) => {
          const intake = diffMinutesSafe(e.assignedAt, e.receivedAt, 480);
          if (intake !== null) intakeSamples.push(intake);

          const turnaround = diffMinutesSafe(e.createdAt, e.deliveredAt, 4320);
          if (turnaround !== null) turnaroundSamples.push(turnaround);

          if (isCompletedReception(e.status) && e.deliveredAt && e.deliveryDate) {
            const pMs = parseDeliveryDateMs(e.deliveryDate);
            const dMs = new Date(e.deliveredAt).getTime();
            if (pMs !== null && !Number.isNaN(dMs)) {
              promisedCount += 1;
              if (dMs <= pMs) onTimeCount += 1;
            }
          }
        });

        const avgIntake =
          intakeSamples.length > 0
            ? intakeSamples.reduce((s, n) => s + n, 0) / intakeSamples.length
            : null;
        const avgTurnaround =
          turnaroundSamples.length > 0
            ? turnaroundSamples.reduce((s, n) => s + n, 0) / turnaroundSamples.length
            : null;
        const onTimePct =
          promisedCount > 0 ? Math.round((onTimeCount / promisedCount) * 100) : null;

        return {
          name,
          total: list.length,
          inProgress: inProgress.length,
          completed: completed.length,
          avgIntake,
          avgTurnaround,
          promisedCount,
          onTimeCount,
          onTimePct,
        };
      })
      .sort((a, b) => b.total - a.total || b.completed - a.completed);

    return rows;
  }, [advisors, filteredReceptions, advisorFilter]);

  const bookingStaffRows = useMemo(() => {
    const groups: Record<string, Appointment[]> = {};
    filteredAppointments.forEach((apt) => {
      const staff = (apt.bookingStaff || apt.createdByName || 'Chưa ghi nhận').trim();
      if (!groups[staff]) groups[staff] = [];
      groups[staff].push(apt);
    });

    return Object.entries(groups)
      .map(([staffName, list]) => {
        const total = list.length;
        const cancelled = list.filter((a) => a.status === 'Đã Hủy').length;
        const confirmed = list.filter(
          (a) => a.status !== 'Chờ Xác Nhận' && a.status !== 'Đã Hủy'
        ).length;
        const valid = list.filter((a) => a.status !== 'Đã Hủy');
        const arrived = valid.filter(didAppointmentArrive).length;
        const arrivalRatePct =
          valid.length > 0 ? Math.round((arrived / valid.length) * 100) : null;

        return {
          staffName,
          total,
          confirmed,
          arrived,
          cancelled,
          arrivalRatePct,
        };
      })
      .sort((a, b) => b.total - a.total || b.arrived - a.arrived);
  }, [filteredAppointments, checkedInAppointmentIndex]);

  const cancelReasonRows = useMemo(() => {
    const cancelled = filteredAppointments.filter((a) => a.status === 'Đã Hủy');
    const counts: Record<string, number> = {};
    cancelled.forEach((a) => {
      const reason = (a.cancelReason || '').trim() || 'Không ghi lý do cụ thể';
      counts[reason] = (counts[reason] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([reason, count]) => ({
        reason,
        count,
        pct: cancelled.length > 0 ? Math.round((count / cancelled.length) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredAppointments]);

  const liveBottlenecks = useMemo(() => {
    const alerts: Array<{
      id: string;
      licensePlate: string;
      customerName: string;
      advisorName: string;
      category: 'waiting' | 'receiving' | 'delivery_overdue';
      message: string;
      severity: 'high' | 'medium';
    }> = [];

    receptionEntries.forEach((e) => {
      if (isCompletedReception(e.status)) return;

      if (e.status === 'Chờ Tiếp Nhận' && e.createdAt) {
        const mins = diffMinutesSafe(e.createdAt, now.toISOString(), 1440);
        if (mins !== null && mins >= 15) {
          alerts.push({
            id: `${e.id}_wait`,
            licensePlate: e.licensePlate,
            customerName: e.customerName,
            advisorName: e.suggestedAdvisorName || 'Chưa phân CV',
            category: 'waiting',
            message: `Đang chờ tại Lễ Tân ${formatDurationText(mins)}`,
            severity: mins >= 30 ? 'high' : 'medium',
          });
        }
      }

      if (
        (e.status === 'Đang Tiếp Nhận' || e.status === 'Cố Vấn Đang Tiếp Nhận') &&
        e.assignedAt
      ) {
        const mins = diffMinutesSafe(e.assignedAt, now.toISOString(), 1440);
        if (mins !== null && mins >= 20) {
          alerts.push({
            id: `${e.id}_rec`,
            licensePlate: e.licensePlate,
            customerName: e.customerName,
            advisorName: e.advisorName || 'Cố Vấn',
            category: 'receiving',
            message: `Cố vấn tiếp nhận kéo dài ${formatDurationText(mins)}`,
            severity: mins >= 35 ? 'high' : 'medium',
          });
        }
      }

      if (e.deliveryDate) {
        const promisedMs = parseDeliveryDateMs(e.deliveryDate);
        if (promisedMs !== null) {
          const diffMins = Math.round((promisedMs - now.getTime()) / 60000);
          if (diffMins <= 30) {
            alerts.push({
              id: `${e.id}_del`,
              licensePlate: e.licensePlate,
              customerName: e.customerName,
              advisorName: e.advisorName || 'Chưa phân CV',
              category: 'delivery_overdue',
              message:
                diffMins < 0
                  ? `Trễ hẹn giao xe ${formatDurationText(Math.abs(diffMins))}`
                  : `Sắp tới giờ hẹn giao (còn ${diffMins} phút)`,
              severity: diffMins < 0 ? 'high' : 'medium',
            });
          }
        }
      }
    });

    return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
  }, [receptionEntries, now]);

  // =========================================================================
  // 4. Export CSV / Excel (UTF-8 BOM for clean Vietnamese in Microsoft Excel)
  // =========================================================================
  const handleExportCsv = () => {
    const lines: string[] = [];
    const pushRow = (cols: Array<string | number>) => {
      lines.push(cols.map(escapeCsvCell).join(','));
    };

    pushRow([`BÁO CÁO HIỆU SUẤT PHÒNG DỊCH VỤ - ${workshopName}`]);
    pushRow([`Kỳ báo cáo: ${startDate} đến ${endDate}`]);
    pushRow([
      `Lọc Cố Vấn: ${advisorFilter === 'all' ? 'Tất cả' : advisorFilter}`,
      `Lọc Dịch Vụ: ${serviceFilter === 'all' ? 'Tất cả' : serviceFilter}`,
    ]);
    lines.push('');

    pushRow(['1. CHỈ SỐ HIỆU SUẤT TỔNG QUAN (KPI)']);
    pushRow(['Chỉ số', 'Giá trị', 'Chi tiết']);
    pushRow([
      'Tổng lượt xe vào xưởng',
      kpis.totalVehicles,
      `Có hẹn: ${kpis.withAppointmentCount} (${kpis.appointmentSharePct}%) | Vãng lai: ${kpis.walkInCount}`,
    ]);
    pushRow([
      'Tỷ lệ khách đến hẹn (Show-up)',
      kpis.showUpRatePct !== null ? `${kpis.showUpRatePct}%` : '—',
      `${kpis.arrivedAppointmentsCount}/${kpis.validAppointmentsCount} lịch hợp lệ`,
    ]);
    pushRow([
      'Tỷ lệ hủy lịch hẹn',
      `${kpis.cancelRatePct}%`,
      `${kpis.cancelledAppointmentsCount}/${kpis.totalAppointments} lịch đã tạo`,
    ]);
    pushRow([
      'Thời gian chờ & tiếp nhận TB',
      formatDurationText(kpis.avgTotalIntake),
      `Chờ Lễ Tân: ${formatDurationText(kpis.avgReceptionWait)} | CV tiếp nhận: ${formatDurationText(kpis.avgAdvisorIntake)}`,
    ]);
    pushRow([
      'Tỷ lệ giao xe đúng hẹn',
      kpis.onTimeRatePct !== null ? `${kpis.onTimeRatePct}%` : '—',
      `${kpis.onTimeDeliveredCount}/${kpis.promisedDeliveredCount} xe có giờ hẹn giao | TG xử lý TB: ${formatDurationText(kpis.avgTurnaround)}`,
    ]);
    pushRow([
      'Công suất sử dụng khoang',
      `${kpis.bayUtilizationPct}%`,
      `${kpis.totalBookedMinutes} / ${kpis.totalCapacityMinutes} phút (${kpis.activeDaysCount} ngày)`,
    ]);
    lines.push('');

    pushRow(['2. HIỆU SUẤT CỐ VẤN DỊCH VỤ']);
    pushRow([
      'Cố Vấn',
      'Tổng xe nhận',
      'Đang xử lý',
      'Đã hoàn thành',
      'Tiếp nhận TB',
      'Hoàn thành TB',
      'Giao đúng hẹn (%)',
    ]);
    advisorPerformanceRows.forEach((row) => {
      pushRow([
        row.name,
        row.total,
        row.inProgress,
        row.completed,
        formatDurationText(row.avgIntake),
        formatDurationText(row.avgTurnaround),
        row.onTimePct !== null ? `${row.onTimePct}% (${row.onTimeCount}/${row.promisedCount})` : '—',
      ]);
    });
    lines.push('');

    pushRow(['3. HIỆU SUẤT TẠO & CHUYỂN ĐỔI LỊCH HẸN']);
    pushRow([
      'Nhân viên tạo lịch',
      'Tổng lịch tạo',
      'Đã xác nhận',
      'Đã vào xưởng',
      'Đã hủy',
      'Tỷ lệ khách đến (%)',
    ]);
    bookingStaffRows.forEach((row) => {
      pushRow([
        row.staffName,
        row.total,
        row.confirmed,
        row.arrived,
        row.cancelled,
        row.arrivalRatePct !== null ? `${row.arrivalRatePct}%` : '—',
      ]);
    });
    lines.push('');

    pushRow(['4. CÔNG SUẤT TỪNG KHOANG XƯỞNG']);
    pushRow(['Mã khoang', 'Tên khoang', 'Nhóm', 'Số lịch hẹn', 'Tổng phút', 'Công suất (%)']);
    bayUtilizationRows.forEach((b) => {
      pushRow([b.code, b.name, b.category, b.count, b.bookedMins, `${b.pct}%`]);
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Bao_Cao_Hieu_Suat_${startDate}_den_${endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Chart theming for crisp contrast in both Light and Dark mode
  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisStroke = isDark ? '#94a3b8' : '#64748b';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: '8px',
    fontSize: '12px',
    color: isDark ? '#f8fafc' : '#0f172a',
  };

  return (
    <div className="space-y-4">
      {/* 1. Filter Bar & Export Controls */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Báo Cáo Hiệu Suất Phòng Dịch Vụ
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              Dữ liệu thực tế từ {shortDateLabel(startDate)} đến {shortDateLabel(endDate)} ·{' '}
              {kpis.totalVehicles} lượt xe · {kpis.totalAppointments} lịch hẹn
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Quick Date Presets */}
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0b1120] border border-slate-200 dark:border-slate-800">
            {(
              [
                { id: 'today', label: 'Hôm nay' },
                { id: 'week', label: 'Tuần này' },
                { id: 'month', label: 'Tháng này' },
                { id: 'custom', label: 'Tùy chọn' },
              ] as Array<{ id: DatePreset; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPreset(item.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  preset === item.id
                    ? 'bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Custom Date Range Pickers */}
          {preset === 'custom' && (
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-[#161f30] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-transparent text-slate-800 dark:text-slate-100 font-mono text-xs focus:outline-none"
              />
              <span className="text-slate-400">→</span>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-transparent text-slate-800 dark:text-slate-100 font-mono text-xs focus:outline-none"
              />
            </div>
          )}

          {/* Advisor Filter */}
          <div className="inline-flex items-center gap-1.5 bg-slate-50 dark:bg-[#161f30] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={advisorFilter}
              onChange={(e) => setAdvisorFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-white dark:bg-[#111827]">
                Tất cả Cố Vấn
              </option>
              {advisors.map((adv) => (
                <option key={adv.id} value={adv.name} className="bg-white dark:bg-[#111827]">
                  {adv.name}
                </option>
              ))}
            </select>
          </div>

          {/* Service Type Filter */}
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="bg-slate-50 dark:bg-[#161f30] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
          >
            <option value="all" className="bg-white dark:bg-[#111827]">
              Tất cả Dịch Vụ
            </option>
            {SERVICE_TYPE_OPTIONS.map((svc) => (
              <option key={svc} value={svc} className="bg-white dark:bg-[#111827]">
                {svc}
              </option>
            ))}
          </select>

          {/* Export CSV Button */}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV / Excel</span>
          </button>
        </div>
      </div>

      {/* 2. Core 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {/* KPI 1: Total Throughput */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Tổng lượt xe vào xưởng</span>
            <Car className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.totalVehicles}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Có hẹn {kpis.withAppointmentCount} ({kpis.appointmentSharePct}%) · Vãng lai{' '}
            {kpis.walkInCount}
          </div>
        </div>

        {/* KPI 2: Show-up Rate */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Tỷ lệ khách đến hẹn</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {kpis.showUpRatePct !== null ? `${kpis.showUpRatePct}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.arrivedAppointmentsCount}/{kpis.validAppointmentsCount} lịch hẹn hợp lệ đã đến
          </div>
        </div>

        {/* KPI 3: Cancel Rate */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Tỷ lệ hủy lịch hẹn</span>
            <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          </div>
          <div
            className={`text-2xl font-bold tabular-nums ${
              kpis.cancelRatePct >= 20
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {kpis.cancelRatePct}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {kpis.cancelledAppointmentsCount}/{kpis.totalAppointments} lịch hủy
            {cancelReasonRows[0] ? ` · ${cancelReasonRows[0].reason}` : ''}
          </div>
        </div>

        {/* KPI 4: Avg Wait & Intake Time */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Chờ &amp; tiếp nhận TB</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatDurationText(kpis.avgTotalIntake)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Lễ Tân {formatDurationText(kpis.avgReceptionWait)} · CV{' '}
            {formatDurationText(kpis.avgAdvisorIntake)}
          </div>
        </div>

        {/* KPI 5: On-Time Delivery & Avg Turnaround */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Giao xe đúng hẹn</span>
            <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.onTimeRatePct !== null ? `${kpis.onTimeRatePct}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Xử lý TB {formatDurationText(kpis.avgTurnaround)}
            {kpis.promisedDeliveredCount > 0
              ? ` · ${kpis.onTimeDeliveredCount}/${kpis.promisedDeliveredCount} xe`
              : ''}
          </div>
        </div>

        {/* KPI 6: Bay Utilization */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Công suất khoang</span>
            <Gauge className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.bayUtilizationPct}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {Math.round(kpis.totalBookedMinutes / 60)}g / {Math.round(kpis.totalCapacityMinutes / 60)}g
            ({SERVICE_BAYS.length} khoang)
          </div>
        </div>
      </div>

      {/* 3. Visual Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Daily Throughput Trend */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Xu Hướng Lượt Xe Vào Xưởng Theo Ngày
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                So sánh lượng xe Có Hẹn và Khách Vãng Lai
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {kpis.totalVehicles} xe
            </span>
          </div>

          <div className="h-[250px] w-full">
            {kpis.totalVehicles === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Chưa có lượt xe tiếp nhận nào trong khoảng thời gian đã chọn.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyTrendData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: axisStroke }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: axisStroke }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="coHen"
                    name="Xe Có Hẹn"
                    stackId="a"
                    fill="#2563eb"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="vangLai"
                    name="Khách Vãng Lai"
                    stackId="a"
                    fill="#0d9488"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Chart 2: Hourly Density */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Mật Độ Lưu Lượng Theo Khung Giờ (08:00 – 16:30)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nhận diện khung giờ cao điểm để điều tiết giãn lịch hẹn
              </p>
            </div>
            {peakHour && (
              <span className="text-xs font-semibold text-blue-700 dark:text-blue-300 tabular-nums">
                Cao điểm: {peakHour.hour} ({peakHour.total} lượt)
              </span>
            )}
          </div>

          <div className="h-[250px] w-full">
            {kpis.totalVehicles === 0 && kpis.validAppointmentsCount === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Chưa có dữ liệu lịch hẹn hoặc tiếp nhận trong kỳ báo cáo.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={hourlyDensityData}
                  margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="hour"
                    tick={{ fontSize: 11, fill: axisStroke }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: axisStroke }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="lichHen"
                    name="Lịch hẹn đặt"
                    fill="#6366f1"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="tiepNhan"
                    name="Xe thực tế check-in"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* 3B. Service Mix & Per-Bay Capacity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Service Type Breakdown */}
        <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Cơ Cấu Loại Dịch Vụ
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tỷ trọng các hạng mục dịch vụ phát sinh trong kỳ
            </p>
          </div>

          {serviceBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Chưa có dữ liệu hạng mục dịch vụ trong kỳ.
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {serviceBreakdown.map((item) => (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {item.name}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.count} lượt · {item.pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                      style={{ width: `${Math.max(item.pct, 2)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Per-Bay Utilization */}
        <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Công Suất Sử Dụng Từng Khoang Xưởng
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tính theo tổng thời lượng lịch hẹn trên 7 giờ làm việc/khoang/ngày
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {kpis.activeDaysCount} ngày
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            {bayUtilizationRows.map((bay) => (
              <div key={bay.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                <div className="col-span-5 sm:col-span-4 truncate">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {bay.code}
                  </span>
                  <span className="text-slate-400 mx-1">·</span>
                  <span className="text-slate-500 dark:text-slate-400">{bay.category}</span>
                </div>
                <div className="col-span-4 sm:col-span-5">
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        bay.pct >= 80
                          ? 'bg-amber-500'
                          : bay.pct >= 40
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-blue-600 dark:bg-blue-500'
                      }`}
                      style={{ width: `${bay.pct}%` }}
                    />
                  </div>
                </div>
                <div className="col-span-3 text-right font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  {bay.pct}% ({bay.count} hẹn)
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Detailed Performance Tables */}
      {/* Table 1: Advisor Performance */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Bảng 1 · Hiệu Suất Cố Vấn Dịch Vụ
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Thống kê sản lượng xe, tốc độ tiếp nhận, thời gian xử lý và tỷ lệ giao xe đúng hẹn
            </p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {advisorPerformanceRows.length} Cố Vấn
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead className="bg-slate-50 dark:bg-[#141f33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 font-semibold">Cố Vấn Dịch Vụ</th>
                <th className="py-3 px-4 font-semibold text-right">Tổng xe nhận</th>
                <th className="py-3 px-4 font-semibold text-right">Đang xử lý</th>
                <th className="py-3 px-4 font-semibold text-right">Đã hoàn thành</th>
                <th className="py-3 px-4 font-semibold text-right">Tiếp nhận TB</th>
                <th className="py-3 px-4 font-semibold text-right">Hoàn thành TB</th>
                <th className="py-3 px-4 font-semibold text-right">Giao đúng hẹn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {advisorPerformanceRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Chưa có dữ liệu Cố Vấn trong kỳ báo cáo.
                  </td>
                </tr>
              ) : (
                advisorPerformanceRows.map((row) => (
                  <tr
                    key={row.name}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/25 transition-colors"
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                      {row.name}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {row.total}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700 dark:text-amber-300 tabular-nums">
                      {row.inProgress}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {row.completed}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatDurationText(row.avgIntake)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatDurationText(row.avgTurnaround)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {row.onTimePct !== null ? (
                        <span
                          className={
                            row.onTimePct >= 85
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : row.onTimePct >= 65
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {row.onTimePct}% ({row.onTimeCount}/{row.promisedCount})
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 2 + Table 3 Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Table 2: Booking Staff Conversion */}
        <div className="xl:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Bảng 2 · Hiệu Suất Tạo &amp; Chuyển Đổi Lịch Hẹn
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Theo nhân viên tạo lịch (Đặt Hẹn / Lễ Tân / Cố Vấn) trong kỳ
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[540px]">
              <thead className="bg-slate-50 dark:bg-[#141f33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">Nhân Viên Tạo Lịch</th>
                  <th className="py-3 px-3 font-semibold text-right">Tổng tạo</th>
                  <th className="py-3 px-3 font-semibold text-right">Đã XN</th>
                  <th className="py-3 px-3 font-semibold text-right">Đã đến</th>
                  <th className="py-3 px-3 font-semibold text-right">Đã hủy</th>
                  <th className="py-3 px-4 font-semibold text-right">Tỷ lệ đến</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {bookingStaffRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-8 text-center text-slate-500 dark:text-slate-400"
                    >
                      Chưa có lịch hẹn nào được tạo trong kỳ báo cáo.
                    </td>
                  </tr>
                ) : (
                  bookingStaffRows.map((row) => (
                    <tr
                      key={row.staffName}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/25 transition-colors"
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {row.staffName}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {row.total}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-blue-700 dark:text-blue-300 tabular-nums">
                        {row.confirmed}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {row.arrived}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-red-600 dark:text-red-400 tabular-nums">
                        {row.cancelled}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                        {row.arrivalRatePct !== null ? (
                          <span
                            className={
                              row.arrivalRatePct >= 75
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : row.arrivalRatePct >= 50
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            {row.arrivalRatePct}%
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Table 3: Cancel Reasons + Live Workshop Bottlenecks */}
        <div className="xl:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Bảng 3 · Lý Do Hủy Hẹn &amp; Điểm Nghẽn Hiện Tại
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nguyên nhân hủy trong kỳ và cảnh báo trực tiếp xe đang chờ lâu / trễ hẹn
            </p>
          </div>

          <div className="p-4 space-y-5 flex-1">
            {/* Cancel Reasons */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Nguyên nhân hủy lịch hẹn ({kpis.cancelledAppointmentsCount})
              </div>
              {cancelReasonRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Không có lịch hẹn nào bị hủy trong kỳ báo cáo.
                </p>
              ) : (
                <div className="space-y-2">
                  {cancelReasonRows.map((row) => (
                    <div key={row.reason} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          {row.reason}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {row.count} ({row.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-red-500"
                          style={{ width: `${Math.max(row.pct, 4)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Live Bottleneck Alerts */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Cảnh báo điểm nghẽn trực tiếp
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {liveBottlenecks.length} cảnh báo
                </span>
              </div>

              {liveBottlenecks.length === 0 ? (
                <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  Hiện tại xưởng vận hành thông suốt, không có xe chờ quá hạn hoặc trễ giờ giao.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800/80 max-h-[220px] overflow-y-auto">
                  {liveBottlenecks.map((alert) => (
                    <div
                      key={alert.id}
                      className="py-2 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              alert.severity === 'high'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          />
                          <span className="font-mono">{alert.licensePlate}</span>
                          <span className="text-slate-400">·</span>
                          <span className="truncate text-slate-600 dark:text-slate-300 font-normal">
                            {alert.advisorName}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            alert.severity === 'high'
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {alert.message}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
