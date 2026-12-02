/**
 * Time & date utilities for workshop schedule slot locking, shift validation,
 * and calendar (Day / Week / Month) navigation.
 * Always uses the user's local timezone to avoid UTC off-by-one-day bugs.
 */

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const base = parseLocalDate(dateStr);
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return getLocalDateString(next);
}

export function addMonthsToDateString(dateStr: string, months: number): string {
  const base = parseLocalDate(dateStr);
  const targetYear = base.getFullYear();
  const targetMonth = base.getMonth() + months;
  const firstOfTarget = new Date(targetYear, targetMonth, 1);
  const maxDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(base.getDate(), maxDay);
  return getLocalDateString(new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), clampedDay));
}

export function getWeekDateRange(anchorDateStr: string): string[] {
  const anchor = parseLocalDate(anchorDateStr);
  // Monday-first week (0 = Mon ... 6 = Sun)
  const dayOfWeek = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - dayOfWeek);
  return Array.from({ length: 7 }, (_, i) =>
    getLocalDateString(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i))
  );
}

export interface MonthGridCell {
  dateStr: string;
  dayNumber: number;
  isCurrentMonth: boolean;
}

export function getMonthCalendarGrid(anchorDateStr: string): MonthGridCell[] {
  const anchor = parseLocalDate(anchorDateStr);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Leading days from previous month (Monday = 0 ... Sunday = 6)
  const leadingCount = (firstDay.getDay() + 6) % 7;
  const totalCells = leadingCount + daysInMonth > 35 ? 42 : 35;

  const cells: MonthGridCell[] = [];
  for (let idx = 0; idx < totalCells; idx++) {
    const dayOffset = idx - leadingCount;
    const d = new Date(year, month, 1 + dayOffset);
    cells.push({
      dateStr: getLocalDateString(d),
      dayNumber: d.getDate(),
      isCurrentMonth: d.getMonth() === month,
    });
  }
  return cells;
}

export function formatDateVN(dateStr: string): string {
  const [y, m, d] = (dateStr || '').split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

export function formatShortDateVN(dateStr: string): string {
  const [, m, d] = (dateStr || '').split('-');
  if (!m || !d) return dateStr;
  return `${d}/${m}`;
}

export function getCurrentTimeString(date: Date = new Date()): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = (timeStr || '').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

export function minutesToTime(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const MORNING_SHIFT_START_MIN = 8 * 60; // 08:00
export const MORNING_SHIFT_END_MIN = 11 * 60 + 30; // 11:30
export const AFTERNOON_SHIFT_START_MIN = 13 * 60; // 13:00
export const AFTERNOON_SHIFT_END_MIN = 16 * 60 + 30; // 16:30

export function getShiftBoundsForTime(
  timeStr: string
): { shift: 'morning' | 'afternoon'; startMin: number; endMin: number; label: string } | null {
  const startMin = timeToMinutes(timeStr);
  if (startMin < 0) return null;
  if (startMin >= MORNING_SHIFT_START_MIN && startMin < MORNING_SHIFT_END_MIN) {
    return {
      shift: 'morning',
      startMin: MORNING_SHIFT_START_MIN,
      endMin: MORNING_SHIFT_END_MIN,
      label: 'Ca Sáng (08:00 – 11:30)',
    };
  }
  if (startMin >= AFTERNOON_SHIFT_START_MIN && startMin < AFTERNOON_SHIFT_END_MIN) {
    return {
      shift: 'afternoon',
      startMin: AFTERNOON_SHIFT_START_MIN,
      endMin: AFTERNOON_SHIFT_END_MIN,
      label: 'Ca Chiều (13:00 – 16:30)',
    };
  }
  return null;
}

export function doesDurationOverflowShift(timeStr: string, durationMinutes: number): boolean {
  const startMin = timeToMinutes(timeStr);
  const bounds = getShiftBoundsForTime(timeStr);
  if (startMin < 0 || !bounds) return true;
  return startMin + Math.max(15, durationMinutes) > bounds.endMin;
}

export function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number
): boolean {
  return startA < endB && endA > startB;
}

export function isPastDate(dateStr: string, now: Date = new Date()): boolean {
  return dateStr < getLocalDateString(now);
}

/**
 * Returns true if the given (YYYY-MM-DD, HH:mm) slot is in the past relative to `now`.
 */
export function isSlotInPast(
  dateStr: string,
  timeSlot: string,
  now: Date = new Date()
): boolean {
  const todayStr = getLocalDateString(now);
  if (dateStr < todayStr) return true;
  if (dateStr > todayStr) return false;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const slotMinutes = timeToMinutes(timeSlot);
  return slotMinutes < nowMinutes;
}

/**
 * Finds the next available (non-past) date and time slot starting from `preferredDate`.
 */
export function getNextAvailableSlot(
  preferredDate: string,
  allSlots: string[],
  now: Date = new Date()
): { date: string; timeSlot: string } {
  const todayStr = getLocalDateString(now);
  const candidateDate = preferredDate < todayStr ? todayStr : preferredDate;

  const openSlot = allSlots.find((slot) => !isSlotInPast(candidateDate, slot, now));
  if (openSlot) {
    return { date: candidateDate, timeSlot: openSlot };
  }

  const tomorrowStr = addDaysToDateString(candidateDate, 1);
  return { date: tomorrowStr, timeSlot: allSlots[0] || '08:00' };
}

/**
 * Calculates the exact horizontal percentage (0–100) for the live vertical time line
 * within a shift window (e.g. '08:00' to '11:30' or '13:00' to '16:30').
 */
export function getShiftLiveLinePercent(
  now: Date,
  shiftStart: string,
  shiftEnd: string
): number | null {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = timeToMinutes(shiftStart);
  const endMinutes = timeToMinutes(shiftEnd);

  if (nowMinutes < startMinutes || nowMinutes > endMinutes) {
    return null;
  }

  return ((nowMinutes - startMinutes) / (endMinutes - startMinutes)) * 100;
}
