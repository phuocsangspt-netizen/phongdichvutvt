import React, { useMemo, useState } from 'react';
import { Appointment } from '../types/appointment';
import { MORNING_SLOTS, AFTERNOON_SLOTS, SERVICE_BAYS } from '../data/mockData';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  User,
  FileText,
  Lock,
  Ban,
} from 'lucide-react';
import {
  addDaysToDateString,
  getCurrentTimeString,
  getLocalDateString,
  getShiftLiveLinePercent,
  isPastDate,
  isSlotInPast,
  timeToMinutes,
} from '../utils/timeSlots';
import { useLiveClock } from '../hooks/useWorkshopRuntime';

const MORNING_SLOT_SET = new Set(MORNING_SLOTS);
const AFTERNOON_SLOT_SET = new Set(AFTERNOON_SLOTS);
const ALL_SHIFT_SLOTS = [...MORNING_SLOTS, ...AFTERNOON_SLOTS];

interface TimelineGridProps {
  currentDate: string; // YYYY-MM-DD
  appointments: Appointment[];
  canCreate?: boolean;
  onDateChange: (date: string) => void;
  onSelectSlot: (bayId: string, timeSlot: string, bayCategory: string) => void;
  onEditAppointment: (appointment: Appointment) => void;
  now?: Date;
}

interface ChipTheme {
  card: string;
  accentBar: string;
  plate: string;
  advisor: string;
  serviceTag: string;
}

const getChipTheme = (status: string): ChipTheme => {
  switch (status) {
    case 'Chờ Xác Nhận':
      return {
        card: 'bg-[#FCD34D] hover:bg-[#FBBF24] border-[#F59E0B] dark:bg-[#78350F] dark:hover:bg-[#92400E] dark:border-[#B45309]',
        accentBar: 'bg-[#B45309] dark:bg-[#FBBF24]',
        plate: 'text-[#451A03] dark:text-[#FEF3C7]',
        advisor: 'text-[#78350F] dark:text-[#FDE68A]',
        serviceTag: 'bg-[#FDE68A] text-[#78350F] dark:bg-[#92400E] dark:text-[#FEF3C7]',
      };
    case 'Chờ Tiếp Nhận':
    case 'Đang Làm':
      return {
        card: 'bg-[#6EE7B7] hover:bg-[#52E0A8] border-[#34D399] dark:bg-[#065F46] dark:hover:bg-[#047857] dark:border-[#059669]',
        accentBar: 'bg-[#047857] dark:bg-[#34D399]',
        plate: 'text-[#022C22] dark:text-[#ECFDF5]',
        advisor: 'text-[#064E3B] dark:text-[#A7F3D0]',
        serviceTag: 'bg-[#A7F3D0] text-[#064E3B] dark:bg-[#047857] dark:text-[#ECFDF5]',
      };
    case 'Hoàn Thành':
      return {
        card: 'bg-[#CBD5E1] hover:bg-[#B8C5D6] border-[#94A3B8] dark:bg-[#334155] dark:hover:bg-[#475569] dark:border-[#475569]',
        accentBar: 'bg-[#475569] dark:bg-[#94A3B8]',
        plate: 'text-[#0F172A] dark:text-[#F8FAFC]',
        advisor: 'text-[#334155] dark:text-[#CBD5E1]',
        serviceTag: 'bg-[#E2E8F0] text-[#334155] dark:bg-[#475569] dark:text-[#F8FAFC]',
      };
    case 'Đã Xác Nhận':
    default:
      return {
        card: 'bg-[#93C5FD] hover:bg-[#7CB8FC] border-[#60A5FA] dark:bg-[#1E3A8A] dark:hover:bg-[#1E40AF] dark:border-[#2563EB]',
        accentBar: 'bg-[#1D4ED8] dark:bg-[#60A5FA]',
        plate: 'text-[#172554] dark:text-[#EFF6FF]',
        advisor: 'text-[#1E3A8A] dark:text-[#BFDBFE]',
        serviceTag: 'bg-[#BFDBFE] text-[#1E3A8A] dark:bg-[#1E40AF] dark:text-[#EFF6FF]',
      };
  }
};

const getBayGroupDotColor = (category: string): string => {
  if (category.includes('Bảo Dưỡng')) return 'bg-[#3B82F6]';
  if (category.includes('Sửa Chữa')) return 'bg-[#F59E0B]';
  if (category.includes('Đồng Sơn')) return 'bg-[#71717A]';
  return 'bg-[#10B981]'; // BG BHểm / BG Bảo Hiểm
};

const getBayCategoryDisplay = (category: string): string => {
  if (category === 'BG BHểm') return 'BG Bảo Hiểm';
  return category;
};

const getAdvisorShortName = (fullName?: string): string => {
  const cleaned = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Chưa gắn';
  const parts = cleaned.split(' ');
  return parts[parts.length - 1];
};

const getAdvisorInitials = (fullName?: string): string => {
  const shortName = getAdvisorShortName(fullName);
  if (!shortName || shortName === 'Chưa gắn') return '--';
  const chars = Array.from(shortName);
  return chars.slice(0, 2).join('').toLocaleUpperCase('vi-VN');
};

const formatCompactStaffName = (fullName: string, isSingleSlot: boolean): string => {
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (!isSingleSlot || cleaned.length <= 10) return cleaned;

  const parts = cleaned.split(' ');
  if (parts.length < 2) return cleaned;

  const lastName = parts[parts.length - 1];
  const initials = parts
    .slice(0, -1)
    .map((part) => `${(Array.from(part)[0] || '').toLocaleUpperCase('vi-VN')}.`)
    .join('');

  const withAllInitials = `${initials} ${lastName}`;
  if (withAllInitials.length <= 12) return withAllInitials;

  const firstInitial = (Array.from(parts[0])[0] || '').toLocaleUpperCase('vi-VN');
  return `${firstInitial}. ${lastName}`;
};

export const TimelineGrid: React.FC<TimelineGridProps> = ({
  currentDate,
  appointments,
  canCreate = true,
  onDateChange,
  onSelectSlot,
  onEditAppointment,
  now: nowProp,
}) => {
  const liveNow = useLiveClock(30000);
  const now = nowProp ?? liveNow;
  const [hoveredAppointment, setHoveredAppointment] = useState<Appointment | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [showCancelledDrawer, setShowCancelledDrawer] = useState(false);
  const [hoveredBayId, setHoveredBayId] = useState<string | null>(null);

  const todayStr = getLocalDateString(now);
  const isToday = currentDate === todayStr;
  const isDateInPast = isPastDate(currentDate, now);
  const currentTimeString = getCurrentTimeString(now);

  const formatDateDisplay = (dateStr: string) => {
    try {
      const [year, month, day] = dateStr.split('-');
      return `${day}-${month}-${year}`;
    } catch {
      return dateStr;
    }
  };

  const handlePrevDay = () => {
    onDateChange(addDaysToDateString(currentDate, -1));
  };

  const handleNextDay = () => {
    onDateChange(addDaysToDateString(currentDate, 1));
  };

  const {
    activeDayAppointments,
    cancelledDayAppointments,
    morningCount,
    afternoonCount,
    bayTotalCounts,
    morningBayMap,
    afternoonBayMap,
    occupiedCellMap,
  } = useMemo(() => {
    const active: Appointment[] = [];
    const cancelled: Appointment[] = [];
    let morning = 0;
    let afternoon = 0;
    const totals = new Map<string, number>();
    const morningMap = new Map<string, Appointment[]>();
    const afternoonMap = new Map<string, Appointment[]>();
    const occupied = new Map<string, Appointment>();

    for (const apt of appointments) {
      if (apt.appointmentDate !== currentDate) continue;
      if (apt.status === 'Đã Hủy') {
        cancelled.push(apt);
        continue;
      }
      active.push(apt);
      totals.set(apt.bayId, (totals.get(apt.bayId) || 0) + 1);

      const isMorning = MORNING_SLOT_SET.has(apt.appointmentTime);
      const isAfternoon = !isMorning && AFTERNOON_SLOT_SET.has(apt.appointmentTime);
      if (isMorning) {
        morning++;
        const bucket = morningMap.get(apt.bayId);
        if (bucket) bucket.push(apt);
        else morningMap.set(apt.bayId, [apt]);
      } else if (isAfternoon) {
        afternoon++;
        const bucket = afternoonMap.get(apt.bayId);
        if (bucket) bucket.push(apt);
        else afternoonMap.set(apt.bayId, [apt]);
      }

      const startMin = timeToMinutes(apt.appointmentTime);
      if (startMin >= 0) {
        const endMin = startMin + (apt.durationMinutes || 30);
        const shiftSlots = isMorning ? MORNING_SLOTS : isAfternoon ? AFTERNOON_SLOTS : ALL_SHIFT_SLOTS;
        for (const slot of shiftSlots) {
          const slotMin = timeToMinutes(slot);
          if (slotMin >= startMin && slotMin < endMin) {
            occupied.set(`${apt.bayId}__${slot}`, apt);
          }
        }
      }
    }

    cancelled.sort((a, b) => a.appointmentTime.localeCompare(b.appointmentTime));

    return {
      activeDayAppointments: active,
      cancelledDayAppointments: cancelled,
      morningCount: morning,
      afternoonCount: afternoon,
      bayTotalCounts: totals,
      morningBayMap: morningMap,
      afternoonBayMap: afternoonMap,
      occupiedCellMap: occupied,
    };
  }, [appointments, currentDate]);

  const getTooltipStatusStyle = (status: string) => {
    switch (status) {
      case 'Chờ Xác Nhận':
        return 'bg-[#FCD34D] text-[#451A03] border border-[#F59E0B] dark:bg-[#78350F] dark:text-[#FEF3C7] dark:border-[#B45309]';
      case 'Chờ Tiếp Nhận':
      case 'Đang Làm':
        return 'bg-[#6EE7B7] text-[#022C22] border border-[#34D399] dark:bg-[#065F46] dark:text-[#ECFDF5] dark:border-[#059669]';
      case 'Hoàn Thành':
        return 'bg-[#CBD5E1] text-[#0F172A] border border-[#94A3B8] dark:bg-[#334155] dark:text-[#F8FAFC] dark:border-[#475569]';
      case 'Đã Hủy':
        return 'bg-red-100 text-red-900 border border-red-300 dark:bg-red-950 dark:text-red-200 dark:border-red-800';
      case 'Đã Xác Nhận':
      default:
        return 'bg-[#93C5FD] text-[#172554] border border-[#60A5FA] dark:bg-[#1E3A8A] dark:text-[#EFF6FF] dark:border-[#2563EB]';
    }
  };

  const getSlotPosition = (timeStr: string, durationMinutes: number = 30, slots: string[]) => {
    const startIndex = slots.indexOf(timeStr);
    if (startIndex === -1) return null;

    const spanCount = Math.max(1, Math.round(durationMinutes / 30));
    const effectiveSpan = Math.min(spanCount, slots.length - startIndex);

    const slotWidthPercent = 100 / slots.length;
    const leftPercent = startIndex * slotWidthPercent;
    const widthPercent = effectiveSpan * slotWidthPercent;

    return { leftPercent, widthPercent, startIndex, spanCount, effectiveSpan };
  };

  const morningLivePercent = isToday ? getShiftLiveLinePercent(now, '08:00', '11:30') : null;
  const lunchLivePercent = isToday ? getShiftLiveLinePercent(now, '11:30', '13:00') : null;
  const afternoonLivePercent = isToday ? getShiftLiveLinePercent(now, '13:00', '16:30') : null;

  const renderShiftColumn = (
    shiftLabel: string,
    vehicleCount: number,
    slots: string[],
    livePercent: number | null,
    keyPrefix: string,
    shiftBayMap: Map<string, Appointment[]>
  ) => (
    <div className="flex flex-col relative min-w-0">
      {/* Shift Header Row (36px) */}
      <div className="h-9 px-3 bg-[#FAFAFA] dark:bg-[#141417] border-b border-[#E2E8F0] dark:border-[#27272A] flex items-center justify-between">
        <span className="text-xs font-bold tracking-wide text-[#52525B] dark:text-[#A1A1AA] uppercase">
          {shiftLabel}
        </span>
        <span className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
          {vehicleCount} xe
        </span>
      </div>

      {/* Time Ruler Row (40px) */}
      <div className="h-10 grid grid-cols-7 bg-[#FFFFFF] dark:bg-[#18181B] border-b border-[#E2E8F0] dark:border-[#27272A]">
        {slots.map((slot, idx) => {
          const slotLocked = isSlotInPast(currentDate, slot, now);
          const isHalfHour = slot.endsWith(':30');
          return (
            <div
              key={`${keyPrefix}-ruler-${slot}`}
              className={`px-2 flex items-center justify-between text-[13px] sm:text-sm tabular-nums select-none ${
                idx === 0
                  ? ''
                  : isHalfHour
                  ? 'border-l border-dashed border-[#E2E8F0] dark:border-[#27272A]'
                  : 'border-l border-solid border-[#E2E8F0] dark:border-[#27272A]'
              } ${
                slotLocked
                  ? 'text-[#A1A1AA] dark:text-[#52525B] font-medium'
                  : isHalfHour
                  ? 'text-[#52525B] dark:text-[#A1A1AA] font-medium'
                  : 'text-[#18181B] dark:text-[#F4F4F5] font-bold'
              }`}
            >
              <span>{slot}</span>
              {slotLocked && <Lock className="w-3 h-3 opacity-45 shrink-0" />}
            </div>
          );
        })}
      </div>

      {/* Continuous Current Time Indicator (1.5px Red Line + Top Time Pill) */}
      {livePercent !== null && (
        <div
          style={{ left: `${livePercent}%` }}
          className="absolute top-9 bottom-0 w-[1.5px] bg-[#EF4444] z-[25] pointer-events-none"
        >
          <span className="absolute -top-[21px] left-1/2 -translate-x-1/2 px-2 py-[3px] rounded-[4px] bg-[#EF4444] text-white text-[11px] font-bold leading-none tabular-nums whitespace-nowrap shadow-xs">
            {currentTimeString}
          </span>
        </div>
      )}

      {/* Bay Rows */}
      <div className="flex flex-col">
        {SERVICE_BAYS.map((bay, rowIdx) => {
          const bayApts = shiftBayMap.get(bay.id) || [];
          const isLastRow = rowIdx === SERVICE_BAYS.length - 1;
          const isRowHovered = hoveredBayId === bay.id;

          return (
            <div
              key={`${keyPrefix}-${bay.id}`}
              onMouseEnter={() => setHoveredBayId(bay.id)}
              onMouseLeave={() => setHoveredBayId((prev) => (prev === bay.id ? null : prev))}
              className={`grid grid-cols-7 h-[80px] relative transition-colors ${
                !isLastRow ? 'border-b border-[#E2E8F0] dark:border-[#27272A]' : ''
              } ${
                isRowHovered
                  ? 'bg-[#F8FAFC]/80 dark:bg-[#18181B]/60'
                  : 'bg-[#FFFFFF] dark:bg-[#111114]'
              }`}
            >
              {/* Background Time Cells */}
              {slots.map((slot, idx) => {
                const slotLocked = isSlotInPast(currentDate, slot, now);
                const occupyingApt = occupiedCellMap.get(`${bay.id}__${slot}`) || null;
                const canBookCell = !slotLocked && !occupyingApt && canCreate;
                const isHalfHour = slot.endsWith(':30');

                return (
                  <div
                    key={`cell-${keyPrefix}-${bay.id}-${slot}`}
                    onClick={() => {
                      if (occupyingApt) {
                        onEditAppointment(occupyingApt);
                      } else if (canBookCell) {
                        onSelectSlot(bay.id, slot, bay.category);
                      }
                    }}
                    aria-disabled={!canBookCell && !occupyingApt}
                    title={
                      occupyingApt
                        ? `Ô đã kín: ${occupyingApt.licensePlate} (${occupyingApt.appointmentTime})`
                        : slotLocked
                        ? `Khung giờ ${slot} đã qua — đã khóa đặt hẹn`
                        : canCreate
                        ? `Đặt hẹn ${bay.category} (${bay.code}) lúc ${slot}`
                        : `Khung giờ ${slot}`
                    }
                    className={`group/cell relative flex items-center justify-center transition-colors ${
                      idx === 0
                        ? ''
                        : isHalfHour
                        ? 'border-l border-dashed border-[#E2E8F0] dark:border-[#27272A]'
                        : 'border-l border-solid border-[#E2E8F0] dark:border-[#27272A]'
                    } ${
                      slotLocked
                        ? 'bg-past-hatch cursor-not-allowed select-none'
                        : occupyingApt
                        ? 'cursor-pointer'
                        : canCreate
                        ? 'cursor-pointer hover:bg-[#F1F5F9]/80 dark:hover:bg-[#18181B]'
                        : 'cursor-default'
                    }`}
                  >
                    {canBookCell && (
                      <Plus className="w-3.5 h-3.5 text-[#A1A1AA] dark:text-[#52525B] opacity-0 group-hover/cell:opacity-100 transition-opacity" />
                    )}
                  </div>
                );
              })}

              {/* Solid Opaque Mid-Tone Appointment Chips */}
              <div className="absolute inset-0 pointer-events-none">
                {bayApts.map((apt) => {
                  const pos = getSlotPosition(apt.appointmentTime, apt.durationMinutes, slots);
                  if (!pos) return null;
                  const chip = getChipTheme(apt.status);
                  const isSingleSlot = pos.effectiveSpan === 1;
                  const advisorDisplayName =
                    formatCompactStaffName(apt.advisorName || '', isSingleSlot) || 'Chưa gắn';
                  const advisorInitials = getAdvisorInitials(apt.advisorName);
                  const serviceLabel = apt.content || apt.serviceTypes[0] || '';

                  return (
                    <div
                      key={apt.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditAppointment(apt);
                      }}
                      onMouseEnter={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setTooltipPos({ x: rect.left, y: rect.bottom + 6 });
                        setHoveredAppointment(apt);
                      }}
                      onMouseLeave={() => setHoveredAppointment(null)}
                      style={{
                        left: `calc(${pos.leftPercent}% + 3px)`,
                        width: `calc(${pos.widthPercent}% - 6px)`,
                      }}
                      className={`absolute top-[6px] bottom-[6px] rounded-[6px] border overflow-hidden pl-[10px] pr-2 py-1.5 flex flex-col justify-between shadow-[0_1px_2px_rgba(0,0,0,0.04)] pointer-events-auto cursor-pointer transition-colors duration-150 z-10 ${chip.card}`}
                    >
                      {/* 3.5px Left Accent Bar */}
                      <span
                        aria-hidden="true"
                        className={`absolute inset-y-0 left-0 w-[3.5px] ${chip.accentBar}`}
                      />

                      {/* Top Row: License Plate + 22px Advisor Initials Avatar */}
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <span
                          className={`font-bold text-[13px] tracking-tight truncate tabular-nums leading-none ${chip.plate}`}
                        >
                          {apt.licensePlate}
                        </span>
                        <span
                          title={`Cố vấn: ${apt.advisorName || 'Chưa phân công'}`}
                          className="w-[22px] h-[22px] rounded-full shrink-0 flex items-center justify-center text-[9.5px] font-bold tracking-tight bg-white/90 text-[#18181B] dark:bg-[#18181B] dark:text-[#F4F4F5] border border-black/5 dark:border-white/10 select-none"
                        >
                          {advisorInitials}
                        </span>
                      </div>

                      {/* Bottom Row: Advisor Name (left) & Service Tag (right on 60p+) */}
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span
                          title={apt.advisorName || 'Chưa phân công'}
                          className={`text-[12px] font-semibold truncate leading-tight ${chip.advisor}`}
                        >
                          {advisorDisplayName}
                        </span>

                        {!isSingleSlot && serviceLabel && (
                          <span
                            title={serviceLabel}
                            className={`px-1.5 py-[2px] rounded-[4px] text-[10.5px] font-medium truncate max-w-[120px] shrink-0 leading-tight ${chip.serviceTag}`}
                          >
                            {serviceLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="w-full bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-lg overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col">
      {/* Sub-toolbar: Date Navigation + Operational Alerts + 4-Status Legend */}
      <div className="px-4 py-2.5 bg-[#FAFAFA] dark:bg-[#18181B] border-b border-[#E2E8F0] dark:border-[#27272A] flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-md p-0.5">
            <button
              type="button"
              onClick={handlePrevDay}
              title="Ngày trước"
              className="p-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#27272A] rounded transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-3.5 py-0.5 text-sm font-bold text-[#18181B] dark:text-[#F4F4F5] tracking-normal tabular-nums select-none">
              {formatDateDisplay(currentDate)}
            </div>
            <button
              type="button"
              onClick={handleNextDay}
              title="Ngày sau"
              className="p-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5] hover:bg-[#F4F4F5] dark:hover:bg-[#27272A] rounded transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onDateChange(getLocalDateString(new Date()))}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              isToday
                ? 'bg-[#18181B] border-[#18181B] text-[#FFFFFF] dark:bg-[#F4F4F5] dark:border-[#F4F4F5] dark:text-[#09090B]'
                : 'bg-[#FFFFFF] dark:bg-[#111114] hover:bg-[#F4F4F5] dark:hover:bg-[#27272A] text-[#52525B] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#27272A]'
            }`}
          >
            Hôm Nay
          </button>

          {isDateInPast && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#F4F4F5] dark:bg-[#27272A] text-[#52525B] dark:text-[#A1A1AA] text-xs font-medium">
              <Lock className="w-3 h-3" />
              Đã qua
            </span>
          )}

          {cancelledDayAppointments.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCancelledDrawer((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                showCancelledDrawer
                  ? 'bg-[#EF4444] border-[#EF4444] text-white'
                  : 'bg-[#FFFFFF] dark:bg-[#111114] border-[#E2E8F0] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA] hover:border-red-300 hover:text-red-600'
              }`}
            >
              <Ban className="w-3 h-3" />
              <span className="font-mono tabular-nums">Đã hủy: {cancelledDayAppointments.length}</span>
            </button>
          )}
        </div>

        {/* 4-Status Balanced Solid Legend + Live Clock */}
        <div className="flex items-center flex-wrap gap-3.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-[3px] bg-[#FCD34D] dark:bg-[#78350F] border border-[#F59E0B] dark:border-[#B45309] border-l-[3px] border-l-[#B45309] dark:border-l-[#FBBF24]" />
            <span>Chờ xác nhận</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-[3px] bg-[#93C5FD] dark:bg-[#1E3A8A] border border-[#60A5FA] dark:border-[#2563EB] border-l-[3px] border-l-[#1D4ED8] dark:border-l-[#60A5FA]" />
            <span>Đã xác nhận</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-[3px] bg-[#6EE7B7] dark:bg-[#065F46] border border-[#34D399] dark:border-[#059669] border-l-[3px] border-l-[#047857] dark:border-l-[#34D399]" />
            <span>Xe đã vào / Đang làm</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-[3px] bg-[#CBD5E1] dark:bg-[#334155] border border-[#94A3B8] dark:border-[#475569] border-l-[3px] border-l-[#475569] dark:border-l-[#94A3B8]" />
            <span>Hoàn thành</span>
          </div>

          <div className="flex items-center gap-1.5 pl-3 border-l border-[#E2E8F0] dark:border-[#27272A] text-xs font-bold text-[#EF4444] tabular-nums">
            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
            <span>{currentTimeString}</span>
          </div>
        </div>
      </div>

      {/* Seamless Unified Service Bay Timeline: [Bay Sidebar 156px | Morning 7 slots | Lunch 44px | Afternoon 7 slots] */}
      <div className="overflow-x-auto w-full">
        <div className="w-full min-w-[1440px] grid grid-cols-[156px_minmax(0,1fr)_48px_minmax(0,1fr)] bg-[#FFFFFF] dark:bg-[#111114]">
          {/* Column 1: Sticky Left Service Bay Sidebar */}
          <div className="sticky left-0 z-30 flex flex-col bg-[#FFFFFF] dark:bg-[#141417] border-r border-[#E2E8F0] dark:border-[#27272A]">
            {/* Corner Header matching Shift Header (36px) + Time Ruler (40px) = 76px */}
            <div className="h-[76px] px-3 bg-[#FAFAFA] dark:bg-[#141417] border-b border-[#E2E8F0] dark:border-[#27272A] flex flex-col justify-center">
              <span className="text-xs font-bold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                Khoang dịch vụ
              </span>
              <span className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                {activeDayAppointments.length} lịch hẹn
              </span>
            </div>

            {/* Bay Labels with Group Color Dots */}
            {SERVICE_BAYS.map((bay, rowIdx) => {
              const isLastRow = rowIdx === SERVICE_BAYS.length - 1;
              const isRowHovered = hoveredBayId === bay.id;
              const bayCount = bayTotalCounts.get(bay.id) || 0;

              return (
                <div
                  key={`sidebar-${bay.id}`}
                  onMouseEnter={() => setHoveredBayId(bay.id)}
                  onMouseLeave={() => setHoveredBayId((prev) => (prev === bay.id ? null : prev))}
                  className={`h-[80px] px-3 flex flex-col justify-center transition-colors ${
                    !isLastRow ? 'border-b border-[#E2E8F0] dark:border-[#27272A]' : ''
                  } ${
                    isRowHovered
                      ? 'bg-[#F8FAFC] dark:bg-[#18181B]'
                      : 'bg-[#FFFFFF] dark:bg-[#141417]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${getBayGroupDotColor(
                          bay.category
                        )}`}
                      />
                      <span className="text-[13px] font-semibold text-[#18181B] dark:text-[#F4F4F5] truncate">
                        {getBayCategoryDisplay(bay.category)}
                      </span>
                    </div>
                    {bayCount > 0 && (
                      <span className="text-[11px] font-semibold text-[#71717A] dark:text-[#A1A1AA] tabular-nums shrink-0">
                        {bayCount}
                      </span>
                    )}
                  </div>
                  <span className="pl-4 text-[11.5px] font-medium text-[#71717A] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                    {bay.code}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Column 2: Morning Shift (08:00 – 11:30) */}
          {renderShiftColumn(
            'Ca Sáng · 08:00 – 11:30',
            morningCount,
            MORNING_SLOTS,
            morningLivePercent,
            'morning',
            morningBayMap
          )}

          {/* Column 3: Seamless Lunch Break Divider (Nghỉ Trưa) */}
          <div className="w-[48px] flex flex-col relative border-x border-[#E2E8F0] dark:border-[#27272A] select-none">
            {/* Lunch Shift Header (36px) */}
            <div className="h-9 bg-lunch-hatch border-b border-[#E2E8F0] dark:border-[#27272A] flex items-center justify-center">
              <span className="text-[10.5px] font-bold tracking-wider text-[#71717A] dark:text-[#A1A1AA] uppercase">
                Trưa
              </span>
            </div>
            {/* Lunch Time Mark (40px) */}
            <div className="h-10 bg-lunch-hatch border-b border-[#E2E8F0] dark:border-[#27272A] flex items-center justify-center">
              <span className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                11:30
              </span>
            </div>
            {/* Full-height Diagonal Hatched Lunch Body */}
            <div className="flex-1 bg-lunch-hatch flex items-center justify-center relative">
              <span className="[writing-mode:vertical-rl] rotate-180 text-[11px] font-semibold tracking-[0.12em] text-[#71717A] dark:text-[#A1A1AA] uppercase whitespace-nowrap">
                Nghỉ trưa · 11:30–13:00
              </span>
            </div>

            {/* Current Time Indicator if during Lunch (11:30–13:00) */}
            {lunchLivePercent !== null && (
              <div
                style={{ left: `${lunchLivePercent}%` }}
                className="absolute top-9 bottom-0 w-[1.5px] bg-[#EF4444] z-[25] pointer-events-none"
              >
                <span className="absolute -top-[21px] left-1/2 -translate-x-1/2 px-2 py-[3px] rounded-[4px] bg-[#EF4444] text-white text-[11px] font-bold leading-none tabular-nums whitespace-nowrap shadow-xs">
                  {currentTimeString}
                </span>
              </div>
            )}
          </div>

          {/* Column 4: Afternoon Shift (13:00 – 16:30) */}
          {renderShiftColumn(
            'Ca Chiều · 13:00 – 16:30',
            afternoonCount,
            AFTERNOON_SLOTS,
            afternoonLivePercent,
            'afternoon',
            afternoonBayMap
          )}
        </div>
      </div>

      {/* Collapsible Cancelled Appointments Drawer */}
      {showCancelledDrawer && cancelledDayAppointments.length > 0 && (
        <div className="px-4 py-3 bg-[#FAFAFA] dark:bg-[#141417] border-t border-[#E2E8F0] dark:border-[#27272A]">
          <div className="text-xs font-semibold text-[#DC2626] dark:text-red-400 mb-2 flex items-center gap-1.5">
            <Ban className="w-3.5 h-3.5" />
            Lịch hẹn đã hủy ngày {formatDateDisplay(currentDate)} (đã nhả ô khoang trống)
          </div>
          <div className="flex flex-wrap gap-2">
            {cancelledDayAppointments.map((apt) => (
              <button
                key={apt.id}
                type="button"
                onClick={() => onEditAppointment(apt)}
                className="px-2.5 py-1.5 rounded-md bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E2E8F0] dark:border-[#27272A] text-left text-xs hover:border-red-400 transition-colors cursor-pointer flex items-center gap-2"
              >
                <span className="font-mono font-bold text-[#DC2626] dark:text-red-400 line-through tabular-nums">
                  {apt.licensePlate}
                </span>
                <span className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
                  {apt.appointmentTime} · {apt.bayName || apt.bayId}
                </span>
                <span className="text-[#18181B] dark:text-[#F4F4F5] truncate max-w-[160px]">
                  {apt.customerName}
                </span>
                {apt.cancelReason && (
                  <span className="text-[11px] text-[#DC2626] dark:text-red-400 italic truncate max-w-[180px]">
                    ({apt.cancelReason})
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Clean Precision Hover Popover */}
      {hoveredAppointment && tooltipPos && (
        <div
          style={{
            position: 'fixed',
            left: `${Math.min(tooltipPos.x, window.innerWidth - 304)}px`,
            top: `${Math.min(tooltipPos.y, window.innerHeight - 220)}px`,
          }}
          className="z-50 w-72 bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E2E8F0] dark:border-[#27272A] rounded-lg shadow-lg p-3.5 text-[#52525B] dark:text-[#A1A1AA] text-xs pointer-events-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] dark:border-[#27272A] pb-2 mb-2">
            <span className="font-mono font-bold text-sm text-[#18181B] dark:text-[#F4F4F5] tabular-nums">
              {hoveredAppointment.licensePlate}
            </span>
            <span
              className={`px-2 py-0.5 rounded-[4px] text-[10px] font-semibold ${getTooltipStatusStyle(
                hoveredAppointment.status
              )}`}
            >
              {hoveredAppointment.status}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <User className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
              <span className="font-semibold text-[#18181B] dark:text-[#F4F4F5] truncate">
                {hoveredAppointment.customerName}
              </span>
              {hoveredAppointment.phoneNumber && (
                <span className="text-[#71717A] font-mono tabular-nums shrink-0">
                  ({hoveredAppointment.phoneNumber})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
              <span className="font-mono tabular-nums text-[11px]">
                {hoveredAppointment.appointmentTime} ({hoveredAppointment.durationMinutes}p) ·{' '}
                {hoveredAppointment.bayName}
              </span>
            </div>

            <div className="flex items-start gap-2">
              <FileText className="w-3.5 h-3.5 text-[#71717A] shrink-0 mt-0.5" />
              <span className="text-[#18181B] dark:text-[#F4F4F5] font-medium">
                {hoveredAppointment.content || hoveredAppointment.serviceTypes.join(', ')}
              </span>
            </div>

            <div className="pt-2 text-[11px] space-y-1 border-t border-[#E2E8F0] dark:border-[#27272A] mt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#71717A]">Người đặt hẹn:</span>
                <strong className="text-[#18181B] dark:text-[#F4F4F5] font-semibold truncate">
                  {hoveredAppointment.bookingStaff || hoveredAppointment.createdByName || '—'}
                </strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#71717A]">
                  Cố vấn:{' '}
                  <strong className="text-[#18181B] dark:text-[#F4F4F5] font-semibold">
                    {hoveredAppointment.advisorName}
                  </strong>
                </span>
                <span className="text-[#71717A]">Ưu tiên: {hoveredAppointment.priority}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
