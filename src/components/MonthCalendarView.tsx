import React, { useMemo } from 'react';
import { Appointment } from '../types/appointment';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  addMonthsToDateString,
  formatDateVN,
  getLocalDateString,
  getMonthCalendarGrid,
  isPastDate,
  parseLocalDate,
} from '../utils/timeSlots';
import { useLiveClock } from '../hooks/useWorkshopRuntime';

interface MonthCalendarViewProps {
  currentDate: string;
  appointments: Appointment[];
  canCreate: boolean;
  now?: Date;
  onDateChange: (date: string) => void;
  onSelectDayTimeline: (date: string) => void;
  onCreateForDate: (date: string) => void;
  onEditAppointment: (appointment: Appointment) => void;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export const MonthCalendarView: React.FC<MonthCalendarViewProps> = ({
  currentDate,
  appointments,
  canCreate,
  now: nowProp,
  onDateChange,
  onSelectDayTimeline,
  onCreateForDate,
  onEditAppointment,
}) => {
  const liveNow = useLiveClock(30000);
  const now = nowProp ?? liveNow;
  const todayStr = getLocalDateString(now);
  const anchor = parseLocalDate(currentDate);
  const monthLabel = `Tháng ${String(anchor.getMonth() + 1).padStart(2, '0')} / ${anchor.getFullYear()}`;
  const monthPrefix = `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, '0')}`;
  const cells = useMemo(() => getMonthCalendarGrid(currentDate), [currentDate]);

  const { dayAppointmentsMap, activeMonthCount, cancelledMonthCount, completedMonthCount } =
    useMemo(() => {
      const map = new Map<string, Appointment[]>();
      let active = 0;
      let cancelled = 0;
      let completed = 0;

      for (const a of appointments) {
        const bucket = map.get(a.appointmentDate);
        if (bucket) bucket.push(a);
        else map.set(a.appointmentDate, [a]);

        if (a.appointmentDate.startsWith(monthPrefix)) {
          if (a.status === 'Đã Hủy') cancelled++;
          else active++;
          if (a.status === 'Hoàn Thành') completed++;
        }
      }

      map.forEach((list) => list.sort((a, b) => a.appointmentTime.localeCompare(b.appointmentTime)));

      return {
        dayAppointmentsMap: map,
        activeMonthCount: active,
        cancelledMonthCount: cancelled,
        completedMonthCount: completed,
      };
    }, [appointments, monthPrefix]);

  const getChipStyle = (status: Appointment['status']) => {
    switch (status) {
      case 'Chờ Xác Nhận':
        return 'bg-cyan-50 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 border-cyan-200 dark:border-cyan-500/40';
      case 'Đã Xác Nhận':
        return 'bg-violet-50 dark:bg-violet-500/20 text-violet-800 dark:text-violet-200 border-violet-200 dark:border-violet-500/40';
      case 'Chờ Tiếp Nhận':
        return 'bg-blue-50 dark:bg-blue-500/20 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-500/40';
      case 'Đang Làm':
        return 'bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-500/40';
      case 'Hoàn Thành':
        return 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-500/40';
      case 'Đã Hủy':
        return 'bg-red-50/70 dark:bg-red-500/15 text-red-600 dark:text-red-300 border-red-200 dark:border-red-500/30 line-through opacity-70';
      default:
        return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  };

  return (
    <div className="w-full bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs flex flex-col">
      {/* Month Header */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/80 dark:bg-[#121c2e] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-white dark:bg-[#182337] border border-slate-200 dark:border-slate-700/80 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onDateChange(addMonthsToDateString(currentDate, -1))}
              title="Tháng trước"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-4 py-1 text-sm font-bold text-slate-900 dark:text-white select-none">
              {monthLabel}
            </div>
            <button
              type="button"
              onClick={() => onDateChange(addMonthsToDateString(currentDate, 1))}
              title="Tháng sau"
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
            Tháng Này
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 flex-wrap">
          <span>
            Hiệu lực: <strong className="font-mono text-slate-900 dark:text-white">{activeMonthCount}</strong>
          </span>
          <span>
            Hoàn thành:{' '}
            <strong className="font-mono text-emerald-700 dark:text-emerald-400">
              {completedMonthCount}
            </strong>
          </span>
          <span>
            Đã hủy:{' '}
            <strong className="font-mono text-red-600 dark:text-red-400">{cancelledMonthCount}</strong>
          </span>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="overflow-x-auto">
        <div className="min-w-[840px]">
          <div className="grid grid-cols-7 bg-slate-50 dark:bg-[#121c2e] border-b border-slate-200 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {WEEKDAY_HEADERS.map((label, i) => (
              <div
                key={label}
                className={`py-2 px-3 text-center border-r last:border-r-0 border-slate-200 dark:border-slate-800 ${
                  i === 6 ? 'text-red-500 dark:text-red-400' : ''
                }`}
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-slate-200 dark:divide-slate-800">
            {cells.map((cell) => {
              const isToday = cell.dateStr === todayStr;
              const isSelected = cell.dateStr === currentDate;
              const isPast = isPastDate(cell.dateStr, now);
              const dayApts = dayAppointmentsMap.get(cell.dateStr) || [];
              const activeDayApts = dayApts.filter((a) => a.status !== 'Đã Hủy');
              const visibleApts = dayApts.slice(0, 3);
              const overflowCount = dayApts.length - visibleApts.length;

              return (
                <div
                  key={cell.dateStr}
                  onClick={() => onSelectDayTimeline(cell.dateStr)}
                  className={`min-h-[126px] p-2 flex flex-col gap-1 cursor-pointer transition-colors group ${
                    !cell.isCurrentMonth
                      ? 'bg-slate-50/80 dark:bg-[#090e1a] opacity-60'
                      : isToday
                      ? 'bg-blue-50/40 dark:bg-blue-950/20'
                      : 'bg-white dark:bg-[#0f172a] hover:bg-slate-50/80 dark:hover:bg-slate-900/50'
                  } ${isSelected ? 'ring-1 ring-inset ring-blue-500/70' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-mono font-bold ${
                        isToday
                          ? 'bg-blue-600 text-white'
                          : cell.isCurrentMonth
                          ? 'text-slate-800 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>

                    <div className="flex items-center gap-1">
                      {activeDayApts.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300">
                          {activeDayApts.length} xe
                        </span>
                      )}
                      {canCreate && !isPast && cell.isCurrentMonth && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCreateForDate(cell.dateStr);
                          }}
                          title={`Đặt hẹn ngày ${formatDateVN(cell.dateStr)}`}
                          className="p-0.5 rounded opacity-0 group-hover:opacity-100 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/20 transition-all cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {visibleApts.map((apt) => (
                    <button
                      key={apt.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditAppointment(apt);
                      }}
                      title={`${apt.appointmentTime} · ${apt.licensePlate} · ${apt.customerName} (${apt.status})`}
                      className={`w-full text-left px-1.5 py-0.5 rounded border text-[11px] flex items-center gap-1 truncate cursor-pointer hover:brightness-95 ${getChipStyle(
                        apt.status
                      )}`}
                    >
                      <span className="font-mono font-bold shrink-0">{apt.appointmentTime}</span>
                      <span className="font-mono font-semibold truncate">{apt.licensePlate}</span>
                    </button>
                  ))}

                  {overflowCount > 0 && (
                    <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 pl-1 mt-auto">
                      +{overflowCount} lịch khác →
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
