import React, { useMemo } from 'react';
import { Appointment } from '../types/appointment';
import { ChevronLeft, ChevronRight, Plus, CheckCircle2, Clock, User } from 'lucide-react';
import {
  addDaysToDateString,
  formatDateVN,
  formatShortDateVN,
  getLocalDateString,
  getWeekDateRange,
  isPastDate,
} from '../utils/timeSlots';
import { useLiveClock } from '../hooks/useWorkshopRuntime';

interface WeekCalendarViewProps {
  currentDate: string;
  appointments: Appointment[];
  canCreate: boolean;
  canQuickConfirm: boolean;
  now?: Date;
  onDateChange: (date: string) => void;
  onSelectDayTimeline: (date: string) => void;
  onCreateForDate: (date: string) => void;
  onEditAppointment: (appointment: Appointment) => void;
  onQuickConfirm?: (appointment: Appointment) => void;
}

const WEEKDAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'];

export const WeekCalendarView: React.FC<WeekCalendarViewProps> = ({
  currentDate,
  appointments,
  canCreate,
  canQuickConfirm,
  now: nowProp,
  onDateChange,
  onSelectDayTimeline,
  onCreateForDate,
  onEditAppointment,
  onQuickConfirm,
}) => {
  const liveNow = useLiveClock(30000);
  const now = nowProp ?? liveNow;
  const todayStr = getLocalDateString(now);
  const weekDates = useMemo(() => getWeekDateRange(currentDate), [currentDate]);
  const weekStart = weekDates[0];
  const weekEnd = weekDates[6];

  const { dayAppointmentsMap, activeWeekCount, pendingConfirmCount } = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    let active = 0;
    let pending = 0;
    for (const a of appointments) {
      if (a.appointmentDate < weekStart || a.appointmentDate > weekEnd) continue;
      if (a.status !== 'Đã Hủy') active++;
      if (a.status === 'Chờ Xác Nhận') pending++;
      const bucket = map.get(a.appointmentDate);
      if (bucket) bucket.push(a);
      else map.set(a.appointmentDate, [a]);
    }
    map.forEach((list) => list.sort((a, b) => a.appointmentTime.localeCompare(b.appointmentTime)));
    return {
      dayAppointmentsMap: map,
      activeWeekCount: active,
      pendingConfirmCount: pending,
    };
  }, [appointments, weekStart, weekEnd]);

  const getCardAccent = (status: Appointment['status']) => {
    switch (status) {
      case 'Chờ Xác Nhận':
        return 'border-l-cyan-500 bg-cyan-50/70 dark:bg-cyan-950/30 border-cyan-200 dark:border-cyan-800/60';
      case 'Đã Xác Nhận':
        return 'border-l-violet-500 bg-violet-50/70 dark:bg-violet-950/30 border-violet-200 dark:border-violet-800/60';
      case 'Chờ Tiếp Nhận':
        return 'border-l-blue-500 bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/60';
      case 'Đang Làm':
        return 'border-l-amber-500 bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60';
      case 'Hoàn Thành':
        return 'border-l-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60';
      case 'Đã Hủy':
        return 'border-l-red-400 bg-red-50/50 dark:bg-red-950/20 border-red-200/80 dark:border-red-900/50 opacity-70';
      default:
        return 'border-l-slate-400 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800';
    }
  };

  const getStatusTextClass = (status: Appointment['status']) => {
    switch (status) {
      case 'Chờ Xác Nhận':
        return 'text-cyan-700 dark:text-cyan-300';
      case 'Đã Xác Nhận':
        return 'text-violet-700 dark:text-violet-300';
      case 'Chờ Tiếp Nhận':
        return 'text-blue-700 dark:text-blue-300';
      case 'Đang Làm':
        return 'text-amber-700 dark:text-amber-300';
      case 'Hoàn Thành':
        return 'text-emerald-700 dark:text-emerald-300';
      case 'Đã Hủy':
        return 'text-red-600 dark:text-red-400';
      default:
        return 'text-slate-600 dark:text-slate-400';
    }
  };

  return (
    <div className="w-full bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs flex flex-col">
      {/* Top Week Navigation Bar */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/80 dark:bg-[#121c2e] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-white dark:bg-[#182337] border border-slate-200 dark:border-slate-700/80 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onDateChange(addDaysToDateString(currentDate, -7))}
              title="Tuần trước"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-3.5 py-1 text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-white select-none">
              {formatShortDateVN(weekStart)} – {formatDateVN(weekEnd)}
            </div>
            <button
              type="button"
              onClick={() => onDateChange(addDaysToDateString(currentDate, 7))}
              title="Tuần sau"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onDateChange(todayStr)}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700/70 transition-colors cursor-pointer"
          >
            Tuần Này
          </button>

          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Hiệu lực trong tuần:{' '}
            <strong className="font-mono text-slate-900 dark:text-white">{activeWeekCount}</strong>
          </span>

          {pendingConfirmCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-300 text-xs font-semibold">
              Chờ xác nhận: {pendingConfirmCount}
            </span>
          )}
        </div>

        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Nhấn tiêu đề ngày để mở lưới khoang chi tiết
        </span>
      </div>

      {/* 7-Day Columns */}
      <div className="overflow-x-auto">
        <div className="grid grid-cols-7 min-w-[1120px] divide-x divide-slate-200 dark:divide-slate-800">
          {weekDates.map((dateStr, idx) => {
            const isToday = dateStr === todayStr;
            const isPast = isPastDate(dateStr, now);
            const dayApts = dayAppointmentsMap.get(dateStr) || [];
            const activeCount = dayApts.filter((a) => a.status !== 'Đã Hủy').length;

            return (
              <div
                key={dateStr}
                className={`flex flex-col min-h-[520px] ${
                  isToday
                    ? 'bg-blue-50/25 dark:bg-blue-950/10'
                    : isPast
                    ? 'bg-slate-50/50 dark:bg-[#0b1120]/60'
                    : 'bg-white dark:bg-[#0f172a]'
                }`}
              >
                {/* Day Header */}
                <div
                  className={`px-2.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1 ${
                    isToday ? 'bg-blue-50 dark:bg-blue-900/25' : 'bg-slate-50/80 dark:bg-[#121c2e]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectDayTimeline(dateStr)}
                    className="text-left group cursor-pointer min-w-0"
                    title={`Mở lịch chi tiết ngày ${formatDateVN(dateStr)}`}
                  >
                    <div
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isToday
                          ? 'text-blue-700 dark:text-blue-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {WEEKDAY_LABELS[idx]}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span
                        className={`text-sm font-mono font-bold group-hover:underline ${
                          isToday
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatShortDateVN(dateStr)}
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                        {activeCount}
                      </span>
                    </div>
                  </button>

                  {canCreate && !isPast && (
                    <button
                      type="button"
                      onClick={() => onCreateForDate(dateStr)}
                      title={`Đặt hẹn mới ngày ${formatDateVN(dateStr)}`}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-500/20 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Day Appointment Cards */}
                <div className="p-2 space-y-2 flex-1">
                  {dayApts.length === 0 ? (
                    <div className="py-10 text-center text-[11px] text-slate-400 dark:text-slate-600">
                      Trống lịch
                    </div>
                  ) : (
                    dayApts.map((apt) => (
                      <div
                        key={apt.id}
                        onClick={() => onEditAppointment(apt)}
                        className={`rounded-lg border border-l-[3px] p-2 cursor-pointer transition-all hover:shadow-xs ${getCardAccent(
                          apt.status
                        )}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200">
                            <Clock className="w-3 h-3 text-slate-400" />
                            {apt.appointmentTime}
                          </span>
                          <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                            {apt.bayName || apt.bayId}
                          </span>
                        </div>

                        <div
                          className={`mt-1 font-mono font-bold text-xs text-slate-900 dark:text-white truncate ${
                            apt.status === 'Đã Hủy' ? 'line-through' : ''
                          }`}
                        >
                          {apt.licensePlate}
                        </div>

                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate flex items-center gap-1">
                          <User className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{apt.customerName}</span>
                        </div>

                        <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {apt.serviceTypes.join(', ')} · {apt.content}
                        </div>

                        <div className="mt-1 text-[10px] text-slate-600 dark:text-slate-300 truncate">
                          Đặt hẹn:{' '}
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {apt.bookingStaff || apt.createdByName || '—'}
                          </span>
                        </div>

                        <div className="mt-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/50 flex items-center justify-between gap-1">
                          <span className={`text-[10px] font-bold ${getStatusTextClass(apt.status)}`}>
                            {apt.status}
                          </span>
                          {canQuickConfirm &&
                            apt.status === 'Chờ Xác Nhận' &&
                            onQuickConfirm && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickConfirm(apt);
                                }}
                                title="Xác nhận lịch hẹn"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Chốt
                              </button>
                            )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
