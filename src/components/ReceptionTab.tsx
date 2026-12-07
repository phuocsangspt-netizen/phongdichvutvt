import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  AdvisorPickupRequest,
  Appointment,
  ReceptionEntry,
  ServiceAdvisor,
  UserAccount,
} from '../types/appointment';
import {
  Search,
  Plus,
  CheckCircle2,
  Clock,
  Car,
  Trash2,
  BellRing,
  Send,
  RotateCcw,
  UserCheck,
  AlertTriangle,
  ChevronDown,
  Check,
  X,
  Pencil,
  Save,
  Tv,
  ExternalLink,
} from 'lucide-react';
import {
  normalizePlateKey,
  isTerminalReceptionStatus,
} from '../services/firestoreService';
import { formatDateVN, getLocalDateString } from '../utils/timeSlots';
import { useLiveClock, useSharedSecondNow } from '../hooks/useWorkshopRuntime';

const RECEPTION_SERVICE_TYPES = [
  'Bảo Dưỡng',
  'Sửa Chữa Chung',
  'BG BHiểm',
  'Đồng Sơn',
];

interface ReceptionTabProps {
  currentDate: string; // YYYY-MM-DD
  appointments: Appointment[];
  receptionEntries: ReceptionEntry[];
  advisors: ServiceAdvisor[];
  advisorRequests: AdvisorPickupRequest[];
  currentUser?: UserAccount;
  now?: Date;
  onAddReceptionEntry: (entry: ReceptionEntry) => Promise<void> | void;
  onUpdateReceptionEntry: (entry: ReceptionEntry) => Promise<void> | void;
  onTransferToAdvisor: (
    entry: ReceptionEntry,
    advisorName: string,
    requestIdToClear?: string
  ) => Promise<void>;
  onRecallFromAdvisor: (entry: ReceptionEntry) => Promise<void>;
  onDeleteReceptionEntry: (id: string) => Promise<void> | void;
  onOpenTvMode?: () => void;
}

function getElapsedMinutes(isoTimestamp: string | undefined, now: Date): number {
  if (!isoTimestamp) return 0;
  const parsed = new Date(isoTimestamp).getTime();
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.floor((now.getTime() - parsed) / 60000));
}

function getElapsedSecondsFromMs(
  startIso: string | undefined,
  endMs: number
): number {
  if (!startIso) return 0;
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
  return Math.max(0, Math.floor((endMs - startMs) / 1000));
}

function formatWaitDuration(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

interface LiveWaitTimerProps {
  createdAt?: string;
  assignedAt?: string;
  checkInTime: string;
  isWaiting: boolean;
}

const LiveWaitTimer: React.FC<LiveWaitTimerProps> = React.memo(
  ({ createdAt, assignedAt, checkInTime, isWaiting }) => {
    const sharedNowMs = useSharedSecondNow(isWaiting);
    const endMs = isWaiting
      ? sharedNowMs
      : assignedAt
      ? new Date(assignedAt).getTime()
      : sharedNowMs;
    const waitSeconds = getElapsedSecondsFromMs(createdAt, endMs);
    const waitMins = Math.floor(waitSeconds / 60);
    const waitBadgeClass = !isWaiting
      ? 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
      : waitMins >= 20
      ? 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-300'
      : waitMins >= 10
      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/40 text-amber-700 dark:text-amber-300'
      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200';

    return (
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono font-bold text-xs tabular-nums ${waitBadgeClass}`}
        title={
          isWaiting
            ? `Đang chờ từ lúc ${checkInTime}`
            : `Tổng thời gian chờ trước khi chuyển Cố Vấn`
        }
      >
        <Clock className="w-3.5 h-3.5 shrink-0 opacity-80" />
        <span>{formatWaitDuration(waitSeconds)}</span>
      </div>
    );
  }
);

function inferBadgeType(
  hasAppointment: boolean,
  serviceTypes: string[]
): 'H' | 'S' | '' {
  if (!hasAppointment) return '';
  const hasRepair = serviceTypes.some(
    (s) =>
      s.toLowerCase().includes('sửa chữa') ||
      s.toLowerCase().includes('đồng sơn')
  );
  return hasRepair ? 'S' : 'H';
}

export const ReceptionTab: React.FC<ReceptionTabProps> = ({
  currentDate,
  appointments,
  receptionEntries,
  advisors,
  advisorRequests,
  currentUser,
  now: nowProp,
  onAddReceptionEntry,
  onUpdateReceptionEntry,
  onTransferToAdvisor,
  onRecallFromAdvisor,
  onDeleteReceptionEntry,
  onOpenTvMode,
}) => {
  const liveNow = useLiveClock(30000);
  const now = nowProp ?? liveNow;
  const canCheckIn =
    !currentUser ||
    currentUser.role === 'quan_ly' ||
    currentUser.permissions.canCheckInCars;
  const canDelete =
    !currentUser ||
    currentUser.role === 'quan_ly' ||
    currentUser.permissions.canDeleteReception;

  const [inputPlate, setInputPlate] = useState('');
  const [matchedAppointment, setMatchedAppointment] = useState<Appointment | null>(null);
  const [otherDateAppointment, setOtherDateAppointment] = useState<Appointment | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const plateInputRef = useRef<HTMLInputElement>(null);
  const actualTodayStr = getLocalDateString(now);

  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [selectedAdvisor, setSelectedAdvisor] = useState<string>('');
  const [selectedServices, setSelectedServices] = useState<string[]>(['Bảo Dưỡng']);
  const [isServiceMenuOpen, setIsServiceMenuOpen] = useState(false);
  const serviceDropdownRef = useRef<HTMLDivElement>(null);
  const [cardTicketNumber, setCardTicketNumber] = useState('');
  const [cardSlotCode, setCardSlotCode] = useState('0');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formSuccessMessage, setFormSuccessMessage] = useState<string | null>(null);
  const [formWarningMessage, setFormWarningMessage] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<ReceptionEntry | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        serviceDropdownRef.current &&
        !serviceDropdownRef.current.contains(e.target as Node)
      ) {
        setIsServiceMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!formSuccessMessage) return;
    const timer = setTimeout(() => setFormSuccessMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [formSuccessMessage]);

  useEffect(() => {
    if (!formWarningMessage) return;
    const timer = setTimeout(() => setFormWarningMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [formWarningMessage]);

  // Concurrency guard: if another staff member transfers or deletes the entry currently being edited,
  // immediately exit edit mode so saving can never silently revert their transfer back to 'Chờ Tiếp Nhận'.
  useEffect(() => {
    if (!editingEntry || isSubmitting) return;
    const live = receptionEntries.find((e) => e.id === editingEntry.id);
    if (!live) {
      setEditingEntry(null);
      setInputPlate('');
      setMatchedAppointment(null);
      setOtherDateAppointment(null);
      setHasSearched(false);
      setCustomerName('');
      setPhoneNumber('');
      setSelectedAdvisor('');
      setSelectedServices(['Bảo Dưỡng']);
      setCardTicketNumber('');
      setFormWarningMessage(
        `Phiếu xe ${editingEntry.licensePlate} đã bị xóa bởi nhân viên khác.`
      );
      return;
    }
    if (live.status !== 'Chờ Tiếp Nhận') {
      setEditingEntry(null);
      setInputPlate('');
      setMatchedAppointment(null);
      setOtherDateAppointment(null);
      setHasSearched(false);
      setCustomerName('');
      setPhoneNumber('');
      setSelectedAdvisor('');
      setSelectedServices(['Bảo Dưỡng']);
      setCardTicketNumber('');
      setFormWarningMessage(
        `Phiếu xe ${live.licensePlate} vừa được chuyển sang Cố Vấn ${live.advisorName || ''} (${live.status}) bởi nhân viên khác.`
      );
    }
  }, [editingEntry, isSubmitting, receptionEntries]);

  const [activeRequestAdvisorId, setActiveRequestAdvisorId] = useState<string | null>(null);
  const [rowSelectedAdvisor, setRowSelectedAdvisor] = useState<Record<string, string>>({});
  const [transferringId, setTransferringId] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const [tableSearch, setTableSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'has_apt' | 'walk_in' | 'transferred'>('all');

  const advisorActiveLoad = useMemo(() => {
    const counts: Record<string, number> = {};
    receptionEntries.forEach((e) => {
      if (
        e.advisorName &&
        (e.status === 'Đang Tiếp Nhận' || e.status === 'Cố Vấn Đang Tiếp Nhận')
      ) {
        counts[e.advisorName] = (counts[e.advisorName] || 0) + 1;
      }
    });
    return counts;
  }, [receptionEntries]);

  const advisorNameSet = useMemo(() => new Set(advisors.map((a) => a.name)), [advisors]);

  const advisorRequestByName = useMemo(() => {
    const map = new Map<string, AdvisorPickupRequest>();
    advisorRequests.forEach((r) => {
      if (!map.has(r.advisorName)) map.set(r.advisorName, r);
    });
    return map;
  }, [advisorRequests]);

  // O(1) normalized-plate index for instant lookup while typing license plates
  const preCheckInAppointmentsByPlate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    appointments.forEach((a) => {
      if (a.status !== 'Chờ Xác Nhận' && a.status !== 'Đã Xác Nhận') return;
      const key = normalizePlateKey(a.licensePlate);
      if (key.length < 3) return;
      const bucket = map.get(key);
      if (bucket) {
        bucket.push(a);
      } else {
        map.set(key, [a]);
      }
    });
    return map;
  }, [appointments]);

  const priorityRequest: AdvisorPickupRequest | null = useMemo(() => {
    if (advisorRequests.length === 0) return null;
    if (activeRequestAdvisorId) {
      const matched = advisorRequests.find((r) => r.id === activeRequestAdvisorId);
      if (matched) return matched;
    }
    return advisorRequests[0];
  }, [advisorRequests, activeRequestAdvisorId]);

  const duplicateActiveEntry = useMemo(() => {
    if (isSubmitting) return null;
    const normalized = normalizePlateKey(inputPlate);
    if (normalized.length < 3) return null;
    return (
      receptionEntries.find(
        (e) =>
          (!editingEntry || e.id !== editingEntry.id) &&
          !isTerminalReceptionStatus(e.status) &&
          normalizePlateKey(e.licensePlate) === normalized
      ) || null
    );
  }, [isSubmitting, inputPlate, receptionEntries, editingEntry]);

  const duplicateActiveTicket = useMemo(() => {
    if (isSubmitting) return null;
    const ticket = cardTicketNumber.trim().toLowerCase();
    if (!ticket) return null;
    return (
      receptionEntries.find(
        (e) =>
          (!editingEntry || e.id !== editingEntry.id) &&
          !isTerminalReceptionStatus(e.status) &&
          (e.cardTicketNumber || '').trim().toLowerCase() === ticket
      ) || null
    );
  }, [isSubmitting, cardTicketNumber, receptionEntries, editingEntry]);

  const handleResetForm = (keepFocus = true) => {
    setEditingEntry(null);
    setInputPlate('');
    setMatchedAppointment(null);
    setOtherDateAppointment(null);
    setHasSearched(false);
    setCustomerName('');
    setPhoneNumber('');
    setSelectedAdvisor('');
    setSelectedServices(['Bảo Dưỡng']);
    setIsServiceMenuOpen(false);
    setCardTicketNumber('');
    if (keepFocus) {
      setTimeout(() => plateInputRef.current?.focus(), 0);
    }
  };

  const handleStartEditEntry = (entry: ReceptionEntry) => {
    setEditingEntry(entry);
    setInputPlate(entry.licensePlate);
    setMatchedAppointment(
      entry.appointmentId
        ? appointments.find((a) => a.id === entry.appointmentId) || null
        : null
    );
    setOtherDateAppointment(null);
    setHasSearched(true);
    setCustomerName(entry.customerName === 'KHÁCH HÀNG' ? '' : entry.customerName);
    setPhoneNumber(entry.phoneNumber || '');
    setSelectedAdvisor(entry.advisorName || entry.suggestedAdvisorName || '');
    setSelectedServices(
      entry.serviceTypes && entry.serviceTypes.length > 0 ? entry.serviceTypes : ['Bảo Dưỡng']
    );
    setCardTicketNumber(entry.cardTicketNumber || '');
    setIsServiceMenuOpen(false);
    setFormSuccessMessage(null);
    setTimeout(() => plateInputRef.current?.focus(), 0);
  };

  const handlePlateChange = (val: string) => {
    const formatted = val.toUpperCase();
    setInputPlate(formatted);
    setFormSuccessMessage(null);

    const normalized = normalizePlateKey(formatted);
    const todayStr = getLocalDateString(new Date());

    if (normalized.length >= 3) {
      const candidates = preCheckInAppointmentsByPlate.get(normalized) || [];
      const exactToday = candidates.find((a) => a.appointmentDate === todayStr);

      if (exactToday) {
        setMatchedAppointment(exactToday);
        setOtherDateAppointment(null);
        setCustomerName(exactToday.customerName);
        setPhoneNumber(exactToday.phoneNumber || '');
        setSelectedAdvisor(exactToday.advisorName || '');
        setSelectedServices(
          exactToday.serviceTypes.length > 0 ? exactToday.serviceTypes : ['Bảo Dưỡng']
        );
        setHasSearched(true);
      } else {
        if (matchedAppointment) {
          setCustomerName('');
          setPhoneNumber('');
          setSelectedAdvisor('');
          setSelectedServices(['Bảo Dưỡng']);
        }
        setMatchedAppointment(null);

        const upcomingOtherDay =
          candidates
            .filter((a) => a.appointmentDate > todayStr)
            .sort((a, b) =>
              `${a.appointmentDate} ${a.appointmentTime}`.localeCompare(
                `${b.appointmentDate} ${b.appointmentTime}`
              )
            )[0] || null;

        setOtherDateAppointment(upcomingOtherDay);
        setHasSearched(normalized.length >= 5);
      }
    } else {
      if (matchedAppointment) {
        setCustomerName('');
        setPhoneNumber('');
        setSelectedAdvisor('');
        setSelectedServices(['Bảo Dưỡng']);
      }
      setMatchedAppointment(null);
      setOtherDateAppointment(null);
      setHasSearched(false);
    }
  };

  const handleSelectSingleService = (type: string) => {
    setSelectedServices([type]);
    setIsServiceMenuOpen(false);
  };

  const handleToggleService = (type: string) => {
    if (selectedServices.includes(type)) {
      if (selectedServices.length > 1) {
        setSelectedServices(selectedServices.filter((s) => s !== type));
      }
    } else {
      setSelectedServices([...selectedServices, type]);
    }
  };

  const submitReception = async () => {
    if (!canCheckIn || !inputPlate.trim() || isSubmitting) return;
    if (duplicateActiveEntry) return;

    const formattedPlate = inputPlate.trim().replace(/\s+/g, ' ').toUpperCase();
    const chosenAdvisor = selectedAdvisor.trim();
    const ticketNum = cardTicketNumber.trim();
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actualToday = getLocalDateString(nowDate);

    setIsSubmitting(true);
    try {
      if (editingEntry) {
        const liveEntry = receptionEntries.find((e) => e.id === editingEntry.id);
        if (!liveEntry || liveEntry.status !== 'Chờ Tiếp Nhận') {
          setFormWarningMessage(
            `Phiếu xe ${editingEntry.licensePlate} đã thay đổi trạng thái bởi nhân viên khác. Đã hủy chế độ sửa để tránh ghi đè.`
          );
          handleResetForm(false);
          return;
        }
        const updatedEntry: ReceptionEntry = {
          ...liveEntry,
          licensePlate: formattedPlate,
          serviceTypes: selectedServices,
          cardTicketNumber: ticketNum,
          customerName: customerName.trim() || 'KHÁCH HÀNG',
          phoneNumber: phoneNumber.trim(),
          suggestedAdvisorName: chosenAdvisor,
          badgeType: inferBadgeType(liveEntry.hasAppointment, selectedServices),
        };
        await onUpdateReceptionEntry(updatedEntry);
        setFormSuccessMessage(`Đã cập nhật phiếu xe ${formattedPlate}`);
        handleResetForm(true);
        return;
      }

      let appointmentTimeStr: string | undefined = undefined;
      if (matchedAppointment) {
        const [, m, d] = (matchedAppointment.appointmentDate || actualToday).split('-');
        appointmentTimeStr = `${d}/${m} ${matchedAppointment.appointmentTime}`;
      }

      const checkInTimeStr = nowDate.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const newEntry: ReceptionEntry = {
        id: `rec-${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        licensePlate: formattedPlate,
        hasAppointment: Boolean(matchedAppointment),
        appointmentId: matchedAppointment?.id,
        appointmentTime: appointmentTimeStr,
        appointmentContent: matchedAppointment?.content || undefined,
        suggestedAdvisorName: chosenAdvisor || matchedAppointment?.advisorName || '',
        advisorName: '',
        cardTicketNumber: ticketNum,
        cardSlotCode: cardSlotCode.trim() || '0',
        serviceTypes: selectedServices,
        customerName: customerName.trim() || 'KHÁCH HÀNG',
        phoneNumber: phoneNumber.trim(),
        checkInTime: checkInTimeStr,
        checkInDate: actualToday,
        status: 'Chờ Tiếp Nhận',
        badgeType: inferBadgeType(Boolean(matchedAppointment), selectedServices),
        priority: matchedAppointment?.priority || '',
        location: matchedAppointment?.location || 'Vũng Tàu',
        notes: '',
        createdAt: nowIso,
      };

      await onAddReceptionEntry(newEntry);

      const ticketLabel = ticketNum ? ` (Thẻ #${ticketNum})` : '';
      setFormSuccessMessage(`Đã lưu xe ${formattedPlate}${ticketLabel} vào hàng chờ`);

      setCardSlotCode('0');
      handleResetForm(true);
    } catch {
      // Conflict or error toast already handled by App.tsx; keep form intact for user to fix
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitReception();
  };

  const handlePlateKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && inputPlate) {
      e.preventDefault();
      handleResetForm(true);
    }
  };

  const handleTransferClick = async (
    entry: ReceptionEntry,
    targetAdvisorName: string,
    requestIdToClear?: string
  ) => {
    if (!targetAdvisorName.trim()) return;
    setTransferringId(entry.id);
    try {
      await onTransferToAdvisor(entry, targetAdvisorName.trim(), requestIdToClear);
    } finally {
      setTransferringId(null);
    }
  };

  const handleRecallClick = async (entry: ReceptionEntry) => {
    if (busyRowId === entry.id) return;
    setBusyRowId(entry.id);
    try {
      await onRecallFromAdvisor(entry);
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDeleteClick = async (entryId: string) => {
    if (busyRowId === entryId) return;
    setBusyRowId(entryId);
    try {
      await onDeleteReceptionEntry(entryId);
    } finally {
      setBusyRowId(null);
    }
  };

  const waitingEntries = useMemo(
    () => receptionEntries.filter((e) => e.status === 'Chờ Tiếp Nhận'),
    [receptionEntries]
  );

  const transferredTodayEntries = useMemo(
    () =>
      receptionEntries.filter(
        (e) =>
          e.status !== 'Chờ Tiếp Nhận' &&
          !isTerminalReceptionStatus(e.status) &&
          (e.checkInDate === actualTodayStr ||
            (e.assignedAt ? e.assignedAt.slice(0, 10) === actualTodayStr : false))
      ),
    [receptionEntries, actualTodayStr]
  );

  const filteredEntries = useMemo(() => {
    const source = filterType === 'transferred' ? transferredTodayEntries : waitingEntries;

    const list = source.filter((entry) => {
      if (tableSearch.trim()) {
        const q = tableSearch.toLowerCase().trim();
        const matchPlate = entry.licensePlate.toLowerCase().includes(q);
        const matchName = entry.customerName.toLowerCase().includes(q);
        const matchAdvisor = (entry.advisorName || '').toLowerCase().includes(q);
        const matchSuggested = (entry.suggestedAdvisorName || '').toLowerCase().includes(q);
        const matchTicket = (entry.cardTicketNumber || '').toLowerCase().includes(q);
        const matchContent = (entry.appointmentContent || entry.notes || '')
          .toLowerCase()
          .includes(q);
        if (
          !matchPlate &&
          !matchName &&
          !matchAdvisor &&
          !matchSuggested &&
          !matchTicket &&
          !matchContent
        ) {
          return false;
        }
      }

      if (filterType === 'has_apt' && !entry.hasAppointment) return false;
      if (filterType === 'walk_in' && entry.hasAppointment) return false;
      return true;
    });

    if (filterType === 'transferred') {
      return [...list].sort((a, b) =>
        (b.assignedAt || b.updatedAt || b.createdAt || '').localeCompare(
          a.assignedAt || a.updatedAt || a.createdAt || ''
        )
      );
    }

    return [...list].sort((a, b) =>
      (a.createdAt || a.checkInTime).localeCompare(b.createdAt || b.checkInTime)
    );
  }, [waitingEntries, transferredTodayEntries, tableSearch, filterType]);

  const fieldClass =
    'w-full h-9 px-3 bg-slate-50 dark:bg-[#182337] border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-900 dark:text-white text-xs placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500';

  return (
    <div className="flex flex-col gap-3.5 md:h-[calc(100dvh-132px)] md:min-h-[540px]">
      {/* LIVE 2-WAY BANNER: Service Advisors Currently Requesting Vehicles */}
      {advisorRequests.length > 0 && (
        <div className="shrink-0 bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-500/45 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-400/40 flex items-center justify-center text-amber-700 dark:text-amber-300">
                <BellRing className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                Cố Vấn Đang Yêu Cầu Nhận Xe ({advisorRequests.length})
              </h3>
            </div>

            {priorityRequest &&
              waitingEntries.length > 0 &&
              canCheckIn &&
              (() => {
                const targetEntry =
                  waitingEntries.find(
                    (w) =>
                      w.advisorName === priorityRequest.advisorName ||
                      w.suggestedAdvisorName === priorityRequest.advisorName
                  ) ||
                  waitingEntries.find((w) => !w.advisorName && !w.suggestedAdvisorName) ||
                  waitingEntries[0];
                return (
                  <button
                    type="button"
                    disabled={transferringId !== null}
                    onClick={() =>
                      handleTransferClick(
                        targetEntry,
                        priorityRequest.advisorName,
                        priorityRequest.id
                      )
                    }
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      Chuyển {targetEntry.licensePlate} → {priorityRequest.advisorName}
                    </span>
                  </button>
                );
              })()}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {advisorRequests.map((req, idx) => {
              const isSelected = priorityRequest?.id === req.id;
              const waitMins = getElapsedMinutes(req.createdAt, now);
              const load = advisorActiveLoad[req.advisorName] || 0;
              return (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => setActiveRequestAdvisorId(req.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-amber-100 dark:bg-amber-500/20 border-amber-400 dark:border-amber-400 text-amber-950 dark:text-white'
                      : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-white dark:text-slate-950 font-bold text-[11px] flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold flex items-center gap-1.5">
                      <span>{req.advisorName}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {load} đang làm
                      </span>
                    </div>
                    <div className="text-[10px] text-amber-800/80 dark:text-amber-200/80 truncate max-w-[220px]">
                      {req.note || 'Sẵn sàng nhận xe'} • {waitMins}p trước
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 2-Column Left/Right Split (active from 768px+): Compact Left Form | Expanded Full-Height Right Queue */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[255px_minmax(0,1fr)] lg:grid-cols-[275px_minmax(0,1fr)] xl:grid-cols-[295px_minmax(0,1fr)] 2xl:grid-cols-[310px_minmax(0,1fr)] gap-3.5 items-stretch">
        {/* LEFT PANE: Nhập Thông Tin Xe Vào */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-xs self-start">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 mb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                  editingEntry
                    ? 'bg-amber-50 dark:bg-amber-500/20 border-amber-200 dark:border-amber-500/40 text-amber-600 dark:text-amber-300'
                    : 'bg-blue-50 dark:bg-blue-600/20 border-blue-200 dark:border-blue-500/30 text-blue-600 dark:text-blue-400'
                }`}
              >
                {editingEntry ? <Pencil className="w-4 h-4" /> : <Car className="w-4 h-4" />}
              </div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {editingEntry ? `Sửa Xe ${editingEntry.licensePlate}` : 'Nhập Thông Tin Xe Vào'}
              </h2>
            </div>

            {(inputPlate || editingEntry) && canCheckIn && (
              <button
                type="button"
                onClick={() => handleResetForm(true)}
                title={editingEntry ? 'Hủy chỉnh sửa' : 'Làm mới biểu mẫu (Esc)'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
              >
                {editingEntry ? <X className="w-3 h-3" /> : <RotateCcw className="w-3 h-3" />}
                <span>{editingEntry ? 'Hủy' : 'Mới'}</span>
              </button>
            )}
          </div>

          {formWarningMessage && (
            <div className="mb-3 px-3 py-2 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/40 rounded-lg text-amber-800 dark:text-amber-200 text-xs flex items-start justify-between gap-2">
              <div className="flex items-start gap-1.5 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span className="font-medium leading-snug">{formWarningMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setFormWarningMessage(null)}
                className="text-amber-700 dark:text-slate-300 hover:text-amber-900 dark:hover:text-white cursor-pointer shrink-0"
                title="Đóng"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {formSuccessMessage && (
            <div className="mb-3 px-3 py-2 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/40 rounded-lg text-emerald-800 dark:text-emerald-300 text-xs flex items-start justify-between gap-2">
              <div className="flex items-start gap-1.5 min-w-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <span className="font-medium leading-snug">{formSuccessMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setFormSuccessMessage(null)}
                className="text-emerald-700 dark:text-slate-300 hover:text-emerald-900 dark:hover:text-white cursor-pointer shrink-0"
                title="Đóng"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {canCheckIn ? (
            <form onSubmit={handleCheckInSubmit} className="space-y-3">
              {/* 1. Biển Số Xe (Tự động điền khi trùng chính xác biển số đã hẹn) */}
              <div className="relative">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Biển Số Xe <span className="text-red-500">*</span>
                  </label>
                  {matchedAppointment ? (
                    <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300 tabular-nums">
                      Có hẹn · {matchedAppointment.appointmentTime}
                    </span>
                  ) : hasSearched ? (
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      Khách vãng lai
                    </span>
                  ) : null}
                </div>

                <div className="relative">
                  <input
                    ref={plateInputRef}
                    type="text"
                    value={inputPlate}
                    onChange={(e) => handlePlateChange(e.target.value)}
                    onKeyDown={handlePlateKeyDown}
                    placeholder="Nhập biển số xe (VD: 72A-833.41)..."
                    required
                    autoComplete="off"
                    className={`w-full h-10 pl-3 pr-9 bg-white dark:bg-[#182337] border-2 rounded-lg text-slate-900 dark:text-white font-mono text-sm sm:text-base font-bold tracking-wider placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 transition-colors ${
                      matchedAppointment
                        ? 'border-purple-500 focus:border-purple-500 focus:ring-purple-500/20'
                        : 'border-blue-500 focus:border-blue-600 focus:ring-blue-500/20'
                    }`}
                  />
                  {inputPlate ? (
                    <button
                      type="button"
                      onClick={() => handleResetForm(true)}
                      title="Xóa & nhập lại (Esc)"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  )}
                </div>
              </div>

              {/* 2. Contextual Appointment Match */}
              {matchedAppointment && (
                <div className="px-2.5 py-2 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/40 rounded-lg text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-purple-600 text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                        {inferBadgeType(true, matchedAppointment.serviceTypes) || 'H'}
                      </span>
                      <span className="font-bold text-purple-900 dark:text-purple-200 font-mono tabular-nums">
                        {matchedAppointment.appointmentTime}
                      </span>
                      {matchedAppointment.advisorName && (
                        <span className="text-slate-600 dark:text-slate-300 truncate">
                          · {matchedAppointment.advisorName}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                      Đã nạp
                    </span>
                  </div>
                  {matchedAppointment.content && (
                    <div className="text-[11px] text-purple-800 dark:text-purple-200/90 pl-6 line-clamp-2">
                      {matchedAppointment.content}
                    </div>
                  )}
                </div>
              )}

              {!matchedAppointment && otherDateAppointment && (
                <div className="px-2.5 py-2 bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-500/40 rounded-lg text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
                  Xe có lịch hẹn khác ngày vào{' '}
                  <strong className="font-mono">
                    {otherDateAppointment.appointmentTime} ·{' '}
                    {formatDateVN(otherDateAppointment.appointmentDate)}
                  </strong>
                  {otherDateAppointment.advisorName
                    ? ` (CV: ${otherDateAppointment.advisorName})`
                    : ''}
                  . Hôm nay sẽ tiếp nhận như khách vãng lai.
                </div>
              )}

              {/* Hard Duplicate Active Vehicle Lock (Model A: never allow overlapping plates) */}
              {duplicateActiveEntry && (
                <div className="p-2.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/50 rounded-lg space-y-2 text-xs">
                  <div className="flex items-start gap-1.5 text-red-800 dark:text-red-200">
                    <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    <div className="leading-snug space-y-0.5">
                      <div>
                        Xe <strong className="font-mono">{duplicateActiveEntry.licensePlate}</strong> đang có mặt trong xưởng (
                        <strong>{duplicateActiveEntry.status}</strong>
                        {duplicateActiveEntry.advisorName
                          ? ` · CV: ${duplicateActiveEntry.advisorName}`
                          : ''}
                        {duplicateActiveEntry.cardTicketNumber?.trim()
                          ? ` · Thẻ #${duplicateActiveEntry.cardTicketNumber.trim()}`
                          : ''}
                        )
                      </div>
                      <div className="text-[11px] text-red-700/90 dark:text-red-300/90">
                        Không thể tạo phiếu trùng khi xe chưa giao.
                      </div>
                    </div>
                  </div>
                  {duplicateActiveEntry.status === 'Chờ Tiếp Nhận' && (
                    <button
                      type="button"
                      onClick={() => handleStartEditEntry(duplicateActiveEntry)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-red-900/40 hover:bg-red-100 dark:hover:bg-red-900/70 border border-red-300 dark:border-red-500/40 text-red-800 dark:text-red-100 font-semibold text-[11px] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Mở sửa phiếu đang chờ này</span>
                    </button>
                  )}
                </div>
              )}

              {/* 3. Loại Hình + Số Thẻ */}
              <div className="grid grid-cols-12 gap-2">
                <div ref={serviceDropdownRef} className="col-span-8 relative">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Loại Hình
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsServiceMenuOpen((prev) => !prev)}
                    className={`${fieldClass} flex items-center justify-between gap-1.5 text-left cursor-pointer ${
                      isServiceMenuOpen ? 'border-blue-500 ring-1 ring-blue-500' : ''
                    }`}
                  >
                    <span className="truncate font-semibold text-slate-900 dark:text-white">
                      {selectedServices.join(', ')}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {selectedServices.length > 1 && (
                        <span className="px-1 py-0.5 rounded bg-blue-100 dark:bg-blue-600/30 text-blue-700 dark:text-blue-200 font-mono text-[10px] font-bold">
                          {selectedServices.length}
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                          isServiceMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {isServiceMenuOpen && (
                    <div className="absolute left-0 right-0 mt-1 z-30 bg-white dark:bg-[#162032] border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl py-1 overflow-hidden">
                      {RECEPTION_SERVICE_TYPES.map((service) => {
                        const isSelected = selectedServices.includes(service);
                        return (
                          <div
                            key={service}
                            className={`flex items-center justify-between transition-colors ${
                              isSelected
                                ? 'bg-blue-50 dark:bg-blue-600/20 text-blue-700 dark:text-blue-200 font-semibold'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectSingleService(service)}
                              className="flex-1 px-3 py-2 text-xs text-left truncate cursor-pointer"
                            >
                              {service}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleService(service);
                              }}
                              title="Chọn thêm / bỏ chọn nhiều loại hình"
                              className="px-2.5 py-2 flex items-center justify-center cursor-pointer"
                            >
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center ${
                                  isSelected
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3" />}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Số Thẻ
                  </label>
                  <input
                    type="text"
                    value={cardTicketNumber}
                    onChange={(e) => setCardTicketNumber(e.target.value)}
                    placeholder="Nhập số"
                    className={`${fieldClass} font-bold font-mono text-center tabular-nums ${
                      duplicateActiveTicket
                        ? 'border-amber-500 focus:border-amber-500 focus:ring-amber-500'
                        : ''
                    }`}
                  />
                </div>
              </div>

              {duplicateActiveTicket && (
                <div className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/40 rounded-lg text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    Thẻ <strong className="font-mono">#{cardTicketNumber.trim()}</strong> đang gắn cho xe{' '}
                    <strong className="font-mono">{duplicateActiveTicket.licensePlate}</strong>
                  </span>
                </div>
              )}

              {/* 4. Phân Bổ Cố Vấn */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  <span>Phân Bổ Cố Vấn</span>
                  {matchedAppointment &&
                    matchedAppointment.advisorName &&
                    selectedAdvisor === matchedAppointment.advisorName && (
                      <span className="text-[10px] font-bold text-purple-600 dark:text-purple-300">
                        Theo hẹn
                      </span>
                    )}
                </label>
                <select
                  value={selectedAdvisor}
                  onChange={(e) => setSelectedAdvisor(e.target.value)}
                  className={`${fieldClass} ${
                    selectedAdvisor ? 'border-blue-500/70 font-medium' : ''
                  }`}
                >
                  <option value="" className="bg-white dark:bg-[#111927]">
                    Chưa chỉ định (None)
                  </option>
                  {selectedAdvisor && !advisors.some((a) => a.name === selectedAdvisor) && (
                    <option value={selectedAdvisor} className="bg-white dark:bg-[#111927]">
                      {selectedAdvisor} (Theo hẹn)
                    </option>
                  )}
                  {advisors.map((adv) => (
                    <option
                      key={adv.id}
                      value={adv.name}
                      className="bg-white dark:bg-[#111927]"
                    >
                      {adv.name} ({advisorActiveLoad[adv.name] || 0})
                    </option>
                  ))}
                </select>
              </div>

              {/* 5. Tên Khách Hàng & Số Điện Thoại */}
              <div className="grid grid-cols-1 2xl:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Tên Khách Hàng
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value.toUpperCase())}
                    placeholder="VD: ANH KHOA"
                    className={`${fieldClass} font-medium`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Số Điện Thoại
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="090xxxxxxx"
                    className={`${fieldClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {/* 6. Submit Action: Always Save to Waiting Queue */}
              <div className="pt-1">
                {editingEntry ? (
                  <button
                    type="submit"
                    disabled={isSubmitting || !inputPlate.trim() || Boolean(duplicateActiveEntry)}
                    className="w-full h-10 px-4 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-bold text-xs sm:text-sm rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Save className="w-4 h-4 shrink-0" />
                    <span>{isSubmitting ? 'Đang lưu...' : 'Lưu Cập Nhật Phiếu Xe'}</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isSubmitting || !inputPlate.trim() || Boolean(duplicateActiveEntry)}
                    className="w-full h-10 px-4 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-xs sm:text-sm rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>{isSubmitting ? 'Đang lưu...' : 'Lưu Vào Hàng Chờ'}</span>
                  </button>
                )}
              </div>
            </form>
          ) : (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Chế độ chỉ xem.
            </div>
          )}
        </div>

        {/* RIGHT PANE: Danh Sách Đang Chờ Tiếp Nhận */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs flex flex-col min-w-0 min-h-[480px] md:min-h-0 md:h-full">
          {/* Header + Filter Tabs + Search */}
          <div className="shrink-0 px-4 py-3 bg-slate-50/80 dark:bg-[#111928] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {filterType === 'transferred'
                  ? 'Xe Đã Chuyển Cố Vấn Hôm Nay'
                  : 'Danh Sách Đang Chờ Tiếp Nhận'}
              </h3>
              <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                ({filteredEntries.length})
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center bg-slate-100 dark:bg-[#172236] border border-slate-200 dark:border-slate-700/80 rounded-lg p-0.5 text-xs">
                {[
                  { key: 'all', label: `Đang chờ (${waitingEntries.length})` },
                  { key: 'has_apt', label: 'Có hẹn' },
                  { key: 'walk_in', label: 'Vãng lai' },
                  { key: 'transferred', label: `Đã chuyển (${transferredTodayEntries.length})` },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() =>
                      setFilterType(tab.key as 'all' | 'has_apt' | 'walk_in' | 'transferred')
                    }
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      filterType === tab.key
                        ? 'bg-white dark:bg-blue-600 text-blue-700 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[160px] sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Tìm biển số, KH, CV..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-white dark:bg-[#172236] border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-900 dark:text-white text-xs placeholder-slate-400 focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Dedicated TV Display Board Launchers */}
              <div className="inline-flex items-center gap-1.5 shrink-0">
                <a
                  href="?view=tv_tiep_nhan"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Mở bảng Thông Tin Tiếp Nhận Dịch Vụ ở tab trình duyệt riêng để chiếu lên màn hình TV"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] dark:bg-[#7C4DFF] dark:hover:bg-[#6D3DF5] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Tv className="w-3.5 h-3.5 shrink-0" />
                  <span>Mở Tab TV</span>
                  <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                </a>
                {onOpenTvMode && (
                  <button
                    type="button"
                    onClick={onOpenTvMode}
                    title="Xem ngay bảng TV toàn màn hình tại tab này"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#172236] dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Xem TV</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Adaptive 8-Column Queue Table (Scrollable with Sticky Header) */}
          <div className="overflow-auto flex-1 min-h-0">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-200">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#131d30] text-slate-500 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-2 w-8 text-center font-mono">#</th>
                  <th className="py-2.5 px-3">BIỂN SỐ &amp; HẸN</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">SỐ THẺ</th>
                  <th className="py-2.5 px-3">KHÁCH HÀNG &amp; LOẠI HÌNH</th>
                  <th className="py-2.5 px-3">TRẠNG THÁI</th>
                  <th className="py-2.5 px-3">CỐ VẤN</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">THỜI GIAN CHỜ</th>
                  <th className="py-2.5 px-3 text-right">CHUYỂN CỐ VẤN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-slate-500 dark:text-slate-400">
                      {filterType === 'transferred'
                        ? 'Chưa có xe nào được chuyển sang Cố Vấn hôm nay.'
                        : 'Không có xe nào đang chờ tiếp nhận.'}
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry, index) => {
                    const isWaiting = entry.status === 'Chờ Tiếp Nhận';
                    const isReceiving =
                      entry.status === 'Đang Tiếp Nhận' ||
                      entry.status === 'Cố Vấn Đang Tiếp Nhận';
                    const isInProgress = !isWaiting && !isReceiving;
                    const receivingMins = isReceiving
                      ? getElapsedMinutes(entry.assignedAt || entry.createdAt, now)
                      : 0;

                    const defaultRowAdvisor =
                      rowSelectedAdvisor[entry.id] ||
                      entry.advisorName ||
                      (entry.suggestedAdvisorName && advisorNameSet.has(entry.suggestedAdvisorName)
                        ? entry.suggestedAdvisorName
                        : priorityRequest?.advisorName || advisors[0]?.name || '');

                    const isBeingEdited = editingEntry?.id === entry.id;

                    return (
                      <tr
                        key={entry.id}
                        className={`transition-colors ${
                          isBeingEdited
                            ? 'bg-amber-50/70 dark:bg-amber-500/10'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-2 text-center font-bold text-slate-500 dark:text-slate-400 text-xs font-mono tabular-nums">
                          {index + 1}
                        </td>

                        {/* Biển số + Giờ vào + Giờ hẹn */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-600 text-white shadow-xs">
                            {entry.badgeType || entry.hasAppointment ? (
                              <div className="w-4 h-4 rounded-full bg-white text-purple-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                                {entry.badgeType || 'H'}
                              </div>
                            ) : null}
                            <span className="font-mono font-bold text-xs tracking-wider pr-0.5">
                              {entry.licensePlate}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5 font-mono tabular-nums">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{entry.checkInTime}</span>
                            {entry.hasAppointment ? (
                              <span className="text-purple-700 dark:text-purple-300 font-semibold">
                                · Hẹn {entry.appointmentTime || 'ngày'}
                              </span>
                            ) : (
                              <span className="font-sans text-slate-400 dark:text-slate-500">
                                · Vãng lai
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Cột riêng: Số Thẻ */}
                        <td className="py-3 px-2.5 text-center whitespace-nowrap">
                          {entry.cardTicketNumber?.trim() ? (
                            <span className="inline-flex items-center justify-center min-w-[30px] px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-300 font-mono font-bold text-xs tabular-nums">
                              {entry.cardTicketNumber.trim()}
                            </span>
                          ) : (
                            <span className="text-slate-300 dark:text-slate-600 font-mono text-xs">—</span>
                          )}
                        </td>

                        {/* Khách hàng + SĐT + Loại hình + Nội dung hẹn */}
                        <td className="py-3 px-3 max-w-[220px]">
                          <div className="font-bold text-slate-900 dark:text-slate-100 text-xs uppercase leading-snug truncate">
                            {entry.customerName}
                          </div>
                          <div className="text-[11px] text-blue-600 dark:text-blue-300 font-medium truncate">
                            {entry.serviceTypes.join(', ')}
                            {entry.phoneNumber && (
                              <span className="text-slate-500 dark:text-slate-400 font-mono font-normal tabular-nums">
                                {' '}· {entry.phoneNumber}
                              </span>
                            )}
                          </div>
                          {(entry.appointmentContent || entry.notes) && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {entry.appointmentContent || entry.notes}
                            </div>
                          )}
                        </td>

                        {/* Trạng thái */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {isWaiting && (
                            <div className="text-amber-700 dark:text-amber-300 font-bold text-[11px]">
                              Chờ Tiếp Nhận
                            </div>
                          )}

                          {isReceiving && (
                            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-violet-600 text-white font-semibold text-[11px]">
                              <span>Đang Tiếp Nhận</span>
                              <span className="font-mono font-bold text-[10px] tabular-nums">
                                {receivingMins}p
                              </span>
                            </div>
                          )}

                          {isInProgress && (
                            <div className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-bold text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{entry.status}</span>
                            </div>
                          )}
                        </td>

                        {/* Cột riêng: Cố Vấn */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {isWaiting ? (
                            canCheckIn ? (
                              <select
                                value={defaultRowAdvisor}
                                onChange={(e) =>
                                  setRowSelectedAdvisor((prev) => ({
                                    ...prev,
                                    [entry.id]: e.target.value,
                                  }))
                                }
                                className="w-full min-w-[145px] max-w-[185px] px-2.5 py-1.5 bg-slate-50 dark:bg-[#172236] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 text-xs font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 cursor-pointer"
                              >
                                {defaultRowAdvisor && !advisorNameSet.has(defaultRowAdvisor) && (
                                    <option
                                      value={defaultRowAdvisor}
                                      className="bg-white dark:bg-[#111927] text-slate-900 dark:text-slate-100"
                                    >
                                      {defaultRowAdvisor}
                                    </option>
                                  )}
                                {advisors.map((adv) => (
                                  <option
                                    key={adv.id}
                                    value={adv.name}
                                    className="bg-white dark:bg-[#111927] text-slate-900 dark:text-slate-100"
                                  >
                                    {adv.name} ({advisorActiveLoad[adv.name] || 0})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                                {entry.advisorName || entry.suggestedAdvisorName || (
                                  <span className="text-slate-400 dark:text-slate-500">Chưa gán</span>
                                )}
                              </div>
                            )
                          ) : (
                            <div className="text-xs text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1.5">
                              <UserCheck className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                              <span className="truncate max-w-[160px]">
                                {entry.advisorName || 'Chưa gán'}
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Cột riêng: Thời Gian Chờ (tính từ lúc Lễ Tân nhập xe vào bảng, tách riêng timer không gây re-render bảng) */}
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <LiveWaitTimer
                            createdAt={entry.createdAt}
                            assignedAt={entry.assignedAt}
                            checkInTime={entry.checkInTime}
                            isWaiting={isWaiting}
                          />
                        </td>

                        {/* Cột riêng: Nút Chuyển Cố Vấn & Thao tác */}
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {isWaiting && canCheckIn && (
                              <>
                                {priorityRequest && (
                                  <button
                                    type="button"
                                    disabled={transferringId === entry.id}
                                    onClick={() =>
                                      handleTransferClick(
                                        entry,
                                        priorityRequest.advisorName,
                                        priorityRequest.id
                                      )
                                    }
                                    title={`Chuyển ngay cho ${priorityRequest.advisorName}`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Send className="w-3 h-3" />
                                    <span>→ {priorityRequest.advisorName}</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  disabled={!defaultRowAdvisor || transferringId === entry.id}
                                  onClick={() => {
                                    const matchingReq = advisorRequestByName.get(defaultRowAdvisor);
                                    handleTransferClick(
                                      entry,
                                      defaultRowAdvisor,
                                      matchingReq?.id
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  <Send className="w-3 h-3 shrink-0" />
                                  <span>Chuyển</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleStartEditEntry(entry)}
                                  title="Sửa thông tin xe này"
                                  className="p-1.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {isReceiving && canCheckIn && (
                              <button
                                type="button"
                                disabled={busyRowId === entry.id}
                                onClick={() => handleRecallClick(entry)}
                                title="Thu hồi về hàng chờ Lễ Tân (nếu chuyển nhầm CV)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-500/20 text-slate-700 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-300 border border-slate-200 dark:border-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Thu hồi</span>
                              </button>
                            )}

                            {isInProgress && (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
                                Đang xử lý
                              </span>
                            )}

                            {canDelete && isWaiting && (
                              <button
                                type="button"
                                disabled={busyRowId === entry.id || transferringId === entry.id}
                                onClick={() => handleDeleteClick(entry.id)}
                                title="Xóa khỏi hàng chờ"
                                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        </div>
      </div>
    </div>
  );
};
