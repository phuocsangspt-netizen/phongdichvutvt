import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Trash2,
  AlertCircle,
  Lock,
  CheckCircle2,
  Ban,
  ArrowRightLeft,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  Appointment,
  CardColor,
  PriorityLevel,
  AppointmentStatus,
  ReceptionEntry,
  ServiceAdvisor,
} from '../types/appointment';
import {
  ALL_TIME_SLOTS,
  AFTERNOON_SLOTS,
  LOCATION_OPTIONS,
  MORNING_SLOTS,
  PRIORITY_OPTIONS,
  SERVICE_BAYS,
  SERVICE_TYPE_OPTIONS,
  STATUS_OPTIONS,
} from '../data/mockData';
import {
  doesDurationOverflowShift,
  formatDateVN,
  getLocalDateString,
  intervalsOverlap,
  isSlotInPast,
  minutesToTime,
  timeToMinutes,
} from '../utils/timeSlots';
import {
  isActiveAppointmentRecord,
  isTerminalReceptionStatus,
  normalizePlateKey,
} from '../services/firestoreService';

const PRE_CHECKIN_STATUSES: AppointmentStatus[] = ['Chờ Xác Nhận', 'Đã Xác Nhận'];

const CANCEL_REASON_PRESETS = [
  'Khách bận / đổi kế hoạch',
  'Khách hẹn lại ngày khác',
  'Đặt nhầm thông tin',
  'Không liên lạc được',
];

interface AppointmentModalProps {
  isOpen: boolean;
  appointment: Partial<Appointment> | null;
  isDeletedExternally?: boolean;
  existingAppointments?: Appointment[];
  receptionEntries?: ReceptionEntry[];
  advisors: ServiceAdvisor[];
  selectedDate: string;
  defaultTimeSlot?: string;
  defaultBayId?: string;
  now?: Date;
  editMode?: 'full' | 'status_only' | 'read_only';
  isAdmin?: boolean;
  canDelete?: boolean;
  canQuickConfirm?: boolean;
  forcePendingConfirmOnCreate?: boolean;
  currentStaffName?: string;
  defaultAdvisorName?: string;
  onClose: () => void;
  onSave: (appointment: Appointment) => Promise<void> | void;
  onDelete?: (id: string) => void;
  onSwitchToAppointment?: (appointment: Appointment) => void;
}

export const AppointmentModal: React.FC<AppointmentModalProps> = ({
  isOpen,
  appointment,
  isDeletedExternally = false,
  existingAppointments = [],
  receptionEntries = [],
  advisors,
  selectedDate,
  defaultTimeSlot = '14:00',
  defaultBayId,
  now = new Date(),
  editMode = 'full',
  isAdmin = false,
  canDelete = false,
  canQuickConfirm = false,
  forcePendingConfirmOnCreate = false,
  currentStaffName,
  defaultAdvisorName,
  onClose,
  onSave,
  onDelete,
  onSwitchToAppointment,
}) => {
  const isEditing = Boolean(appointment && appointment.id);
  const isCreateStatusLocked = !isEditing && forcePendingConfirmOnCreate;
  const existingStatus = appointment?.status as AppointmentStatus | undefined;
  const isPreCheckIn = !isEditing || !existingStatus || PRE_CHECKIN_STATUSES.includes(existingStatus);

  // Non-admin booking staff can only edit/reschedule/confirm/cancel while vehicle is pre-check-in
  const isLockedAfterCheckIn = isEditing && !isAdmin && editMode === 'full' && !isPreCheckIn;
  const isReadOnly = (isEditing && editMode === 'read_only') || isLockedAfterCheckIn;
  const isStatusOnly = isEditing && !isReadOnly && editMode === 'status_only';
  const isGeneralFieldLocked = isReadOnly || isStatusOnly;
  const isTimeFieldLocked = isGeneralFieldLocked;
  const canConfirmThisAppointment =
    isEditing &&
    existingStatus === 'Chờ Xác Nhận' &&
    (canQuickConfirm || !isGeneralFieldLocked);
  const todayStr = getLocalDateString(now);

  const [licensePlate, setLicensePlate] = useState('');
  const [advisorName, setAdvisorName] = useState('Nguyễn Văn Toàn');
  const [selectedTypes, setSelectedTypes] = useState<string[]>(['Bảo Dưỡng']);
  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [bookingStaff, setBookingStaff] = useState('Nguyễn Văn Toàn');
  const [status, setStatus] = useState<AppointmentStatus>('Chờ Xác Nhận');
  const [priority, setPriority] = useState<PriorityLevel>('Thường');
  const [location, setLocation] = useState('Vũng Tàu');
  const [appointmentDate, setAppointmentDate] = useState(selectedDate);
  const [appointmentTime, setAppointmentTime] = useState(defaultTimeSlot);
  const [bayId, setBayId] = useState(defaultBayId || 'bay_bd_1');
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [content, setContent] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelPanel, setShowCancelPanel] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savingAppointmentId, setSavingAppointmentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const getStatusColorDot = (st: AppointmentStatus) => {
    switch (st) {
      case 'Chờ Xác Nhận':
        return 'bg-cyan-500';
      case 'Chờ Tiếp Nhận':
        return 'bg-blue-500';
      case 'Đã Xác Nhận':
        return 'bg-purple-500';
      case 'Đang Làm':
        return 'bg-amber-500';
      case 'Hoàn Thành':
        return 'bg-emerald-500';
      case 'Đã Hủy':
        return 'bg-red-500';
      default:
        return 'bg-purple-500';
    }
  };

  const getCardColorByStatus = (st: AppointmentStatus): CardColor => {
    switch (st) {
      case 'Chờ Xác Nhận':
        return 'blue';
      case 'Chờ Tiếp Nhận':
        return 'blue';
      case 'Đã Xác Nhận':
        return 'purple';
      case 'Đang Làm':
        return 'amber';
      case 'Hoàn Thành':
        return 'green';
      case 'Đã Hủy':
        return 'pink';
      default:
        return 'purple';
    }
  };

  const quickNotes = [
    'BD NHỎ',
    'BD 5.000km',
    'BD 10.000km',
    'BD 20.000km',
    'BD LỚN 40.000km',
  ];

  const lastInitializedSessionRef = useRef<string | null>(null);
  const [openedUpdatedAt, setOpenedUpdatedAt] = useState<string | null>(null);
  const [forceReloadTick, setForceReloadTick] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      lastInitializedSessionRef.current = null;
      setOpenedUpdatedAt(null);
      setIsSaving(false);
      setSavingAppointmentId(null);
      return;
    }

    const sessionKey = appointment?.id
      ? `edit:${appointment.id}:${forceReloadTick}`
      : `new:${selectedDate}:${defaultTimeSlot}:${defaultBayId || ''}`;

    // Never wipe user input if this exact modal session is already open
    if (lastInitializedSessionRef.current === sessionKey) {
      return;
    }
    lastInitializedSessionRef.current = sessionKey;
    setOpenedUpdatedAt(appointment?.updatedAt || null);

    const firstAdvisorName = advisors[0]?.name || 'Cố Vấn Dịch Vụ';
    const preferredAdvisorName =
      defaultAdvisorName && advisors.some((a) => a.name === defaultAdvisorName)
        ? defaultAdvisorName
        : firstAdvisorName;
    if (appointment) {
      setLicensePlate(appointment.licensePlate || '');
      setAdvisorName(appointment.advisorName || preferredAdvisorName);
      setSelectedTypes(
        appointment.serviceTypes && appointment.serviceTypes.length > 0
          ? appointment.serviceTypes
          : ['Bảo Dưỡng']
      );
      setCustomerName(appointment.customerName || '');
      setPhoneNumber(appointment.phoneNumber || '');
      setBookingStaff(appointment.bookingStaff || appointment.advisorName || firstAdvisorName);
      setStatus((appointment.status as AppointmentStatus) || 'Chờ Xác Nhận');
      setPriority(appointment.priority || 'Thường');
      setLocation(appointment.location || 'Vũng Tàu');
      setAppointmentDate(appointment.appointmentDate || selectedDate);
      setAppointmentTime(appointment.appointmentTime || defaultTimeSlot);
      setBayId(appointment.bayId || defaultBayId || 'bay_bd_1');
      setDurationMinutes(appointment.durationMinutes || 30);
      setContent(appointment.content || '');
      setCancelReason(appointment.cancelReason || '');
    } else {
      setLicensePlate('');
      setAdvisorName(preferredAdvisorName);
      setSelectedTypes(['Bảo Dưỡng']);
      setCustomerName('');
      setPhoneNumber('');
      setBookingStaff(currentStaffName || preferredAdvisorName);
      setStatus('Chờ Xác Nhận');
      setPriority('Thường');
      setLocation('Vũng Tàu');
      setAppointmentDate(selectedDate);
      setAppointmentTime(defaultTimeSlot);
      setBayId(defaultBayId || 'bay_bd_1');
      setDurationMinutes(30);
      setContent('');
      setCancelReason('');
    }
    setShowCancelPanel(false);
    setIsSaving(false);
    setSavingAppointmentId(null);
    setError(null);
  }, [
    appointment,
    isOpen,
    selectedDate,
    defaultTimeSlot,
    defaultBayId,
    advisors,
    forcePendingConfirmOnCreate,
    currentStaffName,
    defaultAdvisorName,
    forceReloadTick,
  ]);

  const hasConcurrentRemoteEdit = Boolean(
    isEditing &&
      !isSaving &&
      !isDeletedExternally &&
      openedUpdatedAt !== null &&
      appointment?.updatedAt &&
      appointment.updatedAt !== openedUpdatedAt
  );

  const effectiveSelfId = appointment?.id || savingAppointmentId;

  // Layer 1A: Map every 30-min slot on (appointmentDate, bayId) to occupying appointment
  const occupiedSlotMap = useMemo(() => {
    const map: Record<string, Appointment> = {};
    if (!isOpen || isSaving) return map;
    for (const apt of existingAppointments) {
      if (effectiveSelfId && apt.id === effectiveSelfId) continue;
      if (apt.status === 'Đã Hủy') continue;
      if (apt.appointmentDate !== appointmentDate || apt.bayId !== bayId) continue;
      const startMin = timeToMinutes(apt.appointmentTime);
      if (startMin < 0) continue;
      const endMin = startMin + (apt.durationMinutes || 30);
      for (const slot of ALL_TIME_SLOTS) {
        const slotMin = timeToMinutes(slot);
        if (slotMin >= startMin && slotMin < endMin) {
          map[slot] = apt;
        }
      }
    }
    return map;
  }, [isOpen, isSaving, existingAppointments, effectiveSelfId, appointmentDate, bayId]);

  // Layer 1B: Evaluate Bay+Time conflict for ANY duration (always active when editable & not cancelling)
  const findBayConflictForDuration = (
    dateStr: string,
    timeStr: string,
    targetBayId: string,
    mins: number
  ): Appointment | null => {
    if (isSaving) return null;
    const startMin = timeToMinutes(timeStr);
    if (startMin < 0) return null;
    const endMin = startMin + (mins || 30);

    return (
      existingAppointments.find((apt) => {
        if (effectiveSelfId && apt.id === effectiveSelfId) return false;
        if (apt.status === 'Đã Hủy') return false;
        if (apt.appointmentDate !== dateStr) return false;
        if (apt.bayId !== targetBayId) return false;
        const otherStart = timeToMinutes(apt.appointmentTime);
        if (otherStart < 0) return false;
        const otherEnd = otherStart + (apt.durationMinutes || 30);
        return intervalsOverlap(startMin, endMin, otherStart, otherEnd);
      }) || null
    );
  };

  const conflictingAppointment = useMemo(() => {
    if (!isOpen || isSaving || isGeneralFieldLocked || status === 'Đã Hủy') return null;
    return findBayConflictForDuration(appointmentDate, appointmentTime, bayId, durationMinutes);
  }, [
    isOpen,
    isSaving,
    isGeneralFieldLocked,
    status,
    existingAppointments,
    effectiveSelfId,
    appointmentDate,
    appointmentTime,
    durationMinutes,
    bayId,
  ]);

  const isShiftOverflow = useMemo(() => {
    if (!isOpen || isSaving || isGeneralFieldLocked || status === 'Đã Hủy') return false;
    return doesDurationOverflowShift(appointmentTime, durationMinutes);
  }, [isOpen, isSaving, isGeneralFieldLocked, status, appointmentTime, durationMinutes]);

  // Layer 2 (Option 1 STRICT): Single active appointment per normalized license plate across all dates
  const normalizedTypedPlate = normalizePlateKey(licensePlate);

  const activePlateConflict = useMemo(() => {
    if (!isOpen || isSaving || isGeneralFieldLocked || status === 'Đã Hủy') return null;
    if (normalizedTypedPlate.length < 3) return null;
    return (
      existingAppointments.find((apt) => {
        if (effectiveSelfId && apt.id === effectiveSelfId) return false;
        if (!isActiveAppointmentRecord(apt, todayStr)) return false;
        return normalizePlateKey(apt.licensePlate) === normalizedTypedPlate;
      }) || null
    );
  }, [
    isOpen,
    isSaving,
    isGeneralFieldLocked,
    status,
    normalizedTypedPlate,
    existingAppointments,
    effectiveSelfId,
    todayStr,
  ]);

  // Informational alert: vehicle currently active in Reception/Advisor workshop today
  const inWorkshopConflict = useMemo(() => {
    if (!isOpen || isSaving || isGeneralFieldLocked || status === 'Đã Hủy') return null;
    if (normalizedTypedPlate.length < 3 || appointmentDate !== todayStr) return null;
    return (
      receptionEntries.find(
        (rec) =>
          !isTerminalReceptionStatus(rec.status) &&
          normalizePlateKey(rec.licensePlate) === normalizedTypedPlate
      ) || null
    );
  }, [
    isOpen,
    isSaving,
    isGeneralFieldLocked,
    status,
    normalizedTypedPlate,
    appointmentDate,
    todayStr,
    receptionEntries,
  ]);

  // Auto-suggest returning customer info when typing a known plate on new appointment
  const returningCustomerMatch = useMemo(() => {
    if (!isOpen || isSaving || isEditing || activePlateConflict || normalizedTypedPlate.length < 4) return null;
    const matches = existingAppointments
      .filter((apt) => {
        if (effectiveSelfId && apt.id === effectiveSelfId) return false;
        return normalizePlateKey(apt.licensePlate) === normalizedTypedPlate;
      })
      .sort((a, b) =>
        `${b.appointmentDate} ${b.appointmentTime}`.localeCompare(
          `${a.appointmentDate} ${a.appointmentTime}`
        )
      );
    return matches[0] || null;
  }, [isOpen, isSaving, isEditing, activePlateConflict, normalizedTypedPlate, existingAppointments, effectiveSelfId]);

  const allowedStatusOptions = useMemo<AppointmentStatus[]>(() => {
    if (isCreateStatusLocked) return ['Chờ Xác Nhận'];
    if (isAdmin) return STATUS_OPTIONS as AppointmentStatus[];
    if (isStatusOnly) {
      const base: AppointmentStatus[] = ['Chờ Tiếp Nhận', 'Đang Làm', 'Hoàn Thành'];
      if (existingStatus && !base.includes(existingStatus)) {
        return [existingStatus, ...base];
      }
      return base;
    }
    if (!isEditing) return ['Chờ Xác Nhận', 'Đã Xác Nhận'];
    return ['Chờ Xác Nhận', 'Đã Xác Nhận', 'Đã Hủy'];
  }, [isCreateStatusLocked, isAdmin, isStatusOnly, existingStatus, isEditing]);

  if (!isOpen) return null;

  const handleToggleType = (type: string) => {
    if (selectedTypes.includes(type)) {
      if (selectedTypes.length > 1) {
        setSelectedTypes(selectedTypes.filter((t) => t !== type));
      }
    } else {
      setSelectedTypes([...selectedTypes, type]);
    }
  };

  const isSlotDisabledInModal = (dateStr: string, slot: string) => {
    if (
      isEditing &&
      appointment?.appointmentDate === dateStr &&
      appointment?.appointmentTime === slot
    ) {
      return false;
    }
    return isSlotInPast(dateStr, slot, now);
  };

  const handleDateInputChange = (newDate: string) => {
    if (isTimeFieldLocked) return;
    setAppointmentDate(newDate);
    setError(null);
    if (isSlotDisabledInModal(newDate, appointmentTime)) {
      const nextValid = ALL_TIME_SLOTS.find((s) => !isSlotDisabledInModal(newDate, s));
      if (nextValid) {
        setAppointmentTime(nextValid);
      }
    }
  };

  const buildPayload = (
    overrideStatus?: AppointmentStatus,
    overrideCancelReason?: string
  ): Appointment => {
    const finalStatus: AppointmentStatus = isCreateStatusLocked
      ? 'Chờ Xác Nhận'
      : overrideStatus || status;
    const selectedBay = SERVICE_BAYS.find((b) => b.id === bayId);
    const selectedAdvisor = advisors.find((a) => a.name === advisorName);

    return {
      id: appointment?.id || `apt-${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      licensePlate: licensePlate.toUpperCase().trim(),
      advisorName,
      advisorAvatar:
        selectedAdvisor?.avatar ||
        'https://api.dicebear.com/7.x/avataaars/svg?seed=Felix&backgroundColor=b6e3f4',
      serviceTypes: selectedTypes,
      customerName: customerName.trim() || 'KHÁCH HÀNG',
      phoneNumber: phoneNumber.trim(),
      bookingStaff: bookingStaff || advisorName,
      status: finalStatus,
      priority,
      location,
      appointmentDate,
      appointmentTime,
      durationMinutes,
      bayId,
      bayName: selectedBay ? selectedBay.code : 'EM 01',
      content: content.trim() || 'BD NHỎ',
      cancelReason:
        finalStatus === 'Đã Hủy'
          ? (overrideCancelReason ?? cancelReason).trim()
          : undefined,
      cardColor: getCardColorByStatus(finalStatus),
      createdAt: appointment?.createdAt,
      createdByUid: appointment?.createdByUid,
      createdByEmail: appointment?.createdByEmail,
      createdByName: appointment?.createdByName,
      updatedAt: new Date().toISOString(),
    };
  };

  const persistAppointment = async (payload: Appointment) => {
    setSavingAppointmentId(payload.id);
    setIsSaving(true);
    setError(null);
    try {
      await onSave(payload);
      onClose();
    } catch (err: any) {
      setSavingAppointmentId(null);
      setIsSaving(false);
      setError(err?.message || 'Không thể lưu lịch hẹn. Vui lòng kiểm tra lại thông tin.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || isSaving) return;

    if (!licensePlate.trim()) {
      setError('Vui lòng nhập Biển Số xe');
      return;
    }

    if (!appointmentTime) {
      setError('Vui lòng chọn Giờ Hẹn');
      return;
    }

    if (status !== 'Đã Hủy' && !isGeneralFieldLocked) {
      if (isSlotDisabledInModal(appointmentDate, appointmentTime)) {
        setError('Khung giờ này đã qua, không thể đặt hẹn. Vui lòng chọn ngày hoặc khung giờ khác!');
        return;
      }
      if (isShiftOverflow) {
        setError(
          `Thời lượng ${durationMinutes} phút lúc ${appointmentTime} vượt quá giờ kết thúc ca làm việc (11:30 sáng / 16:30 chiều). Vui lòng chọn thời lượng ngắn hơn hoặc khung giờ sớm hơn.`
        );
        return;
      }
      if (conflictingAppointment) {
        const cStart = timeToMinutes(conflictingAppointment.appointmentTime);
        const cEnd = minutesToTime(cStart + (conflictingAppointment.durationMinutes || 30));
        setError(
          `Khung giờ bị trùng với xe ${conflictingAppointment.licensePlate} (${conflictingAppointment.appointmentTime} – ${cEnd}) ở cùng khoang. Vui lòng chọn khung giờ hoặc khoang khác.`
        );
        return;
      }
      if (activePlateConflict) {
        setError(
          `Xe ${activePlateConflict.licensePlate} đã có lịch hẹn lúc ${activePlateConflict.appointmentTime} ngày ${formatDateVN(
            activePlateConflict.appointmentDate
          )} (Khoang ${activePlateConflict.bayName || activePlateConflict.bayId}). Vui lòng bấm "Mở / Dời Lịch Cũ" thay vì tạo trùng.`
        );
        return;
      }
    }

    await persistAppointment(buildPayload());
  };

  const handleQuickConfirm = async () => {
    if (!canConfirmThisAppointment || isSaving || !isEditing) return;
    if (!isGeneralFieldLocked && (conflictingAppointment || isShiftOverflow || activePlateConflict)) {
      setError('Lịch hẹn hiện có xung đột khoang hoặc biển số — vui lòng kiểm tra trước khi xác nhận.');
      return;
    }
    await persistAppointment(buildPayload('Đã Xác Nhận'));
  };

  const handleConfirmCancel = async () => {
    if (isReadOnly || isSaving || !isEditing) return;
    await persistAppointment(buildPayload('Đã Hủy', cancelReason));
  };

  const inputClass =
    'w-full px-3.5 py-2.5 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-900 dark:text-white text-sm placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed';

  const labelClass =
    'block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5';

  const hasBlockingConflict =
    !isGeneralFieldLocked &&
    status !== 'Đã Hủy' &&
    Boolean(conflictingAppointment || isShiftOverflow || activePlateConflict);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#111927] border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-2xl text-slate-900 dark:text-slate-100 overflow-hidden my-8"
        role="dialog"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#162032] gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-2 h-5 bg-blue-600 dark:bg-blue-500 rounded-xs shrink-0" />
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {isEditing ? 'Chi Tiết, Dời Lịch & Cập Nhật Hẹn' : 'Đặt Hẹn Mới'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canConfirmThisAppointment && status === 'Chờ Xác Nhận' && (
              <button
                type="button"
                disabled={isSaving || hasBlockingConflict}
                onClick={handleQuickConfirm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Xác Nhận Hẹn
              </button>
            )}
            <button
              onClick={onClose}
              type="button"
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {isDeletedExternally && (
            <div className="p-3 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 rounded-lg text-red-700 dark:text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Lịch hẹn này vừa bị xóa bởi nhân viên khác. Vui lòng đóng cửa sổ.</span>
            </div>
          )}

          {hasConcurrentRemoteEdit && (
            <div className="p-3 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/40 rounded-lg text-amber-800 dark:text-amber-200 text-xs flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  Lịch hẹn này vừa được cập nhật bởi{' '}
                  <strong>{appointment?.updatedByName || 'đồng nghiệp'}</strong> (Trạng thái hiện tại:{' '}
                  <strong>{appointment?.status}</strong>).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setForceReloadTick((n) => n + 1)}
                className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] transition-colors cursor-pointer shrink-0"
              >
                Tải lại mới nhất
              </button>
            </div>
          )}

          {isLockedAfterCheckIn && (
            <div className="p-3 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/40 rounded-lg text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                Lịch hẹn đang ở trạng thái <strong>{existingStatus}</strong> (đã vào quy trình xưởng / đã kết thúc) — chế độ chỉ xem đối với nhân viên Đặt Hẹn.
              </span>
            </div>
          )}

          {isReadOnly && !isLockedAfterCheckIn && (
            <div className="p-3 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {canConfirmThisAppointment
                  ? 'Chế độ chỉ xem thông tin — bạn có thể bấm nút "Xác Nhận Hẹn" ở góc trên để chuyển sang Đã Xác Nhận.'
                  : 'Chế độ chỉ xem.'}
              </span>
            </div>
          )}

          {isStatusOnly && (
            <div className="p-3 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 rounded-lg text-blue-800 dark:text-blue-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                Chế độ Cố Vấn — cập nhật <strong>Trạng Thái</strong> và <strong>Nội Dung Hẹn</strong>.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 rounded-lg text-red-700 dark:text-red-300 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Option 1 Strict Active Plate Conflict Card */}
          {activePlateConflict && (
            <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/50 rounded-xl space-y-2">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
                  <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-red-900 dark:text-red-100">
                      Xe {activePlateConflict.licensePlate} đã có lịch hẹn hiệu lực!
                    </div>
                    <div className="mt-0.5 leading-relaxed">
                      Lịch hiện có:{' '}
                      <strong className="font-mono">
                        {activePlateConflict.appointmentTime} ngày{' '}
                        {formatDateVN(activePlateConflict.appointmentDate)}
                      </strong>{' '}
                      · Khoang <strong>{activePlateConflict.bayName || activePlateConflict.bayId}</strong> · CV{' '}
                      <strong>{activePlateConflict.advisorName}</strong> ·{' '}
                      <span className="font-semibold">{activePlateConflict.status}</span>
                    </div>
                    <div className="text-[11px] text-red-700/90 dark:text-red-300/90 mt-1">
                      Theo quy tắc chống trùng, mỗi xe chỉ giữ 1 lịch hẹn chờ — vui lòng mở và dời lịch cũ.
                    </div>
                  </div>
                </div>
                {onSwitchToAppointment && (
                  <button
                    type="button"
                    onClick={() => onSwitchToAppointment(activePlateConflict)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg shrink-0 transition-colors cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    {forcePendingConfirmOnCreate ? 'Xem Lịch Đã Có' : 'Mở / Dời Lịch Cũ'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Vehicle currently in workshop today notice */}
          {!activePlateConflict && inWorkshopConflict && (
            <div className="p-3 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/40 rounded-lg text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
              <Wrench className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                Lưu ý: Xe <strong>{inWorkshopConflict.licensePlate}</strong> hiện đang có mặt trong xưởng hôm nay (
                <strong>{inWorkshopConflict.status}</strong>
                {inWorkshopConflict.advisorName ? ` · CV: ${inWorkshopConflict.advisorName}` : ''}).
              </span>
            </div>
          )}

          {/* Returning customer quick-fill */}
          {returningCustomerMatch && (!customerName.trim() || !phoneNumber.trim()) && (
            <div className="p-2.5 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 rounded-lg flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-2 text-blue-800 dark:text-blue-200">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>
                  Khách cũ: <strong>{returningCustomerMatch.customerName}</strong>
                  {returningCustomerMatch.phoneNumber ? ` · ${returningCustomerMatch.phoneNumber}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!customerName.trim()) setCustomerName(returningCustomerMatch.customerName);
                  if (!phoneNumber.trim() && returningCustomerMatch.phoneNumber) {
                    setPhoneNumber(returningCustomerMatch.phoneNumber);
                  }
                  if (returningCustomerMatch.location) setLocation(returningCustomerMatch.location);
                }}
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-semibold text-[11px] cursor-pointer"
              >
                Điền nhanh thông tin
              </button>
            </div>
          )}

          {/* Row 1: Biển Số & Cố Vấn */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>
                Biển Số <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={licensePlate}
                disabled={isGeneralFieldLocked}
                onChange={(e) => {
                  setLicensePlate(e.target.value.toUpperCase());
                  setError(null);
                }}
                placeholder="VD: 51M-364.64"
                required
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-900 dark:text-white font-mono text-base font-bold placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 tracking-wider disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className={labelClass}>Cố Vấn Dự Kiến</label>
              <select
                value={advisorName}
                disabled={isGeneralFieldLocked}
                onChange={(e) => {
                  setAdvisorName(e.target.value);
                  if (!isEditing) setBookingStaff(e.target.value);
                }}
                className={inputClass}
              >
                {advisorName && !advisors.some((a) => a.name === advisorName) && (
                  <option value={advisorName}>{advisorName}</option>
                )}
                {advisors.map((advisor) => (
                  <option key={advisor.id} value={advisor.name}>
                    {advisor.name} ({advisor.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Loại Hình */}
          <div>
            <label className={labelClass}>Loại Dịch Vụ</label>
            <div
              className={`flex flex-wrap items-center gap-2 p-2 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700/90 rounded-lg min-h-[44px] ${
                isGeneralFieldLocked ? 'opacity-60' : ''
              }`}
            >
              {selectedTypes.map((type) => (
                <span
                  key={type}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 dark:bg-slate-900/90 text-blue-700 dark:text-blue-200 border border-blue-200 dark:border-slate-700 text-xs font-semibold"
                >
                  {type}
                  {!isGeneralFieldLocked && (
                    <button
                      type="button"
                      onClick={() => handleToggleType(type)}
                      className="hover:text-red-500 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              ))}
              {!isGeneralFieldLocked && (
                <div className="flex items-center gap-1 ml-auto flex-wrap">
                  {SERVICE_TYPE_OPTIONS.filter((t) => !selectedTypes.includes(t)).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleToggleType(type)}
                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 text-xs border border-slate-200 dark:border-slate-700/60 cursor-pointer"
                    >
                      + {type}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Khách Hàng & Số Điện Thoại */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Khách Hàng</label>
              <input
                type="text"
                value={customerName}
                disabled={isGeneralFieldLocked}
                onChange={(e) => setCustomerName(e.target.value.toUpperCase())}
                placeholder="VD: ANH KHOA"
                className={`${inputClass} font-medium`}
              />
            </div>

            <div>
              <label className={labelClass}>Số Điện Thoại</label>
              <input
                type="tel"
                value={phoneNumber}
                disabled={isGeneralFieldLocked}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="VD: 0908123456"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          {/* Row 4: Nhân Viên Hẹn & Trạng Thái */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Nhân Viên Hẹn</label>
              <input
                type="text"
                value={bookingStaff}
                disabled={isGeneralFieldLocked}
                onChange={(e) => setBookingStaff(e.target.value)}
                placeholder="VD: Nguyễn Văn Toàn"
                className={inputClass}
              />
            </div>

            <div>
              <label className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                <span className="flex items-center gap-2">
                  <span>Trạng Thái</span>
                  <span className={`w-2.5 h-2.5 rounded-full ${getStatusColorDot(status)}`} />
                </span>
                {isCreateStatusLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold normal-case tracking-normal text-cyan-700 dark:text-cyan-300">
                    <Lock className="w-3 h-3" />
                    Chờ Đặt Hẹn xác nhận
                  </span>
                )}
              </label>
              <select
                value={isCreateStatusLocked ? 'Chờ Xác Nhận' : status}
                disabled={isReadOnly || isCreateStatusLocked}
                onChange={(e) => {
                  if (isCreateStatusLocked) return;
                  setStatus(e.target.value as AppointmentStatus);
                  setError(null);
                }}
                className={inputClass}
              >
                {!allowedStatusOptions.includes(status) && !isCreateStatusLocked && (
                  <option value={status}>{status}</option>
                )}
                {allowedStatusOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cancel Reason input whenever status === 'Đã Hủy' */}
          {status === 'Đã Hủy' && (
            <div className="p-3 bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 rounded-lg space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
                Lý Do Hủy Lịch Hẹn
              </label>
              <input
                type="text"
                value={cancelReason}
                disabled={isReadOnly}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Nhập lý do hủy hẹn (VD: Khách bận, đổi ngày khác...)"
                className={inputClass}
              />
              {!isReadOnly && (
                <div className="flex flex-wrap gap-1.5">
                  {CANCEL_REASON_PRESETS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setCancelReason(reason)}
                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800/50 text-[11px] text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Row 5: Ưu Tiên & Khu Vực */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Ưu Tiên</label>
              <select
                value={priority}
                disabled={isGeneralFieldLocked}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className={inputClass}
              >
                {PRIORITY_OPTIONS.map((pr) => (
                  <option key={pr} value={pr}>
                    {pr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Khu Vực</label>
              <select
                value={location}
                disabled={isGeneralFieldLocked}
                onChange={(e) => setLocation(e.target.value)}
                className={inputClass}
              >
                {LOCATION_OPTIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 6: Ngày Giờ Hẹn & Khoang Hẹn */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                <span>Ngày & Giờ Hẹn (Dời Lịch)</span>
                {isTimeFieldLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold normal-case tracking-normal text-amber-600 dark:text-amber-300">
                    <Lock className="w-3 h-3" />
                    Đã khóa
                  </span>
                )}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={appointmentDate}
                  disabled={isTimeFieldLocked}
                  min={isAdmin ? undefined : todayStr}
                  onChange={(e) => handleDateInputChange(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-900 dark:text-white text-sm focus:outline-none focus:border-blue-500 font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <select
                  value={appointmentTime}
                  disabled={isTimeFieldLocked}
                  onChange={(e) => {
                    setAppointmentTime(e.target.value);
                    setError(null);
                  }}
                  className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-900 dark:text-white text-sm focus:outline-none focus:border-blue-500 font-mono disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <optgroup label="Sáng (08:00 – 11:30)">
                    {MORNING_SLOTS.map((slot) => {
                      const past = isSlotDisabledInModal(appointmentDate, slot);
                      const occupied = occupiedSlotMap[slot];
                      const disabled = past || Boolean(occupied);
                      return (
                        <option key={slot} value={slot} disabled={disabled}>
                          {past
                            ? `${slot} (Đã qua)`
                            : occupied
                            ? `${slot} (Kín: ${occupied.licensePlate})`
                            : slot}
                        </option>
                      );
                    })}
                  </optgroup>
                  <optgroup label="Chiều (13:00 – 16:30)">
                    {AFTERNOON_SLOTS.map((slot) => {
                      const past = isSlotDisabledInModal(appointmentDate, slot);
                      const occupied = occupiedSlotMap[slot];
                      const disabled = past || Boolean(occupied);
                      return (
                        <option key={slot} value={slot} disabled={disabled}>
                          {past
                            ? `${slot} (Đã qua)`
                            : occupied
                            ? `${slot} (Kín: ${occupied.licensePlate})`
                            : slot}
                        </option>
                      );
                    })}
                  </optgroup>
                </select>
              </div>
            </div>

            <div>
              <label className={labelClass}>Khoang Hẹn</label>
              <select
                value={bayId}
                disabled={isGeneralFieldLocked}
                onChange={(e) => {
                  setBayId(e.target.value);
                  setError(null);
                }}
                className={inputClass}
              >
                {SERVICE_BAYS.map((bay) => (
                  <option key={bay.id} value={bay.id}>
                    {bay.code} - {bay.category} ({bay.name})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 7: Thời Lượng Dự Kiến */}
          <div>
            <label className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              <span>Thời Lượng Dự Kiến</span>
              <span className="text-[11px] font-mono normal-case text-slate-500 dark:text-slate-400">
                {appointmentTime} –{' '}
                {minutesToTime(timeToMinutes(appointmentTime) + (durationMinutes || 30))}
              </span>
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[30, 60, 90, 120].map((mins) => {
                const overflows = doesDurationOverflowShift(appointmentTime, mins);
                const bayHit = findBayConflictForDuration(
                  appointmentDate,
                  appointmentTime,
                  bayId,
                  mins
                );
                const optionBlocked =
                  !isTimeFieldLocked && status !== 'Đã Hủy' && (overflows || Boolean(bayHit));

                return (
                  <button
                    key={mins}
                    type="button"
                    disabled={isTimeFieldLocked || optionBlocked}
                    title={
                      overflows
                        ? 'Vượt quá giờ kết thúc ca (11:30 / 16:30)'
                        : bayHit
                        ? `Đụng lịch xe ${bayHit.licensePlate} lúc ${bayHit.appointmentTime}`
                        : `${mins} phút`
                    }
                    onClick={() => {
                      if (!isTimeFieldLocked && !optionBlocked) {
                        setDurationMinutes(mins);
                        setError(null);
                      }
                    }}
                    className={`py-2 px-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      durationMinutes === mins
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-slate-50 dark:bg-[#1a2538] border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {mins} phút
                  </button>
                );
              })}
            </div>

            {isShiftOverflow && (
              <div className="mt-2 p-2.5 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 rounded-lg text-red-700 dark:text-red-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                <span>
                  Thời lượng <strong>{durationMinutes} phút</strong> lúc <strong>{appointmentTime}</strong> vượt quá giờ kết thúc ca (11:30 sáng / 16:30 chiều). Hãy chọn thời lượng ngắn hơn hoặc khung giờ sớm hơn.
                </span>
              </div>
            )}

            {conflictingAppointment && (
              <div className="mt-2 p-2.5 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/40 rounded-lg text-red-700 dark:text-red-200 text-xs flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                <span>
                  Trùng khoang với xe <strong>{conflictingAppointment.licensePlate}</strong> lúc{' '}
                  <strong>{conflictingAppointment.appointmentTime}</strong> ({conflictingAppointment.durationMinutes} phút).
                </span>
              </div>
            )}
          </div>

          {/* Row 8: Nội Dung Hẹn */}
          <div>
            <label className={labelClass}>Nội Dung Hẹn</label>
            <textarea
              rows={3}
              value={content}
              disabled={isReadOnly}
              onChange={(e) => setContent(e.target.value)}
              placeholder="VD: BD NHỎ, thay nhớt hộp số, kiểm tra tiếng kêu..."
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-[#1a2538] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-900 dark:text-white text-sm placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 resize-none font-sans disabled:opacity-60 disabled:cursor-not-allowed"
            />
            {!isReadOnly && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {quickNotes.map((note) => (
                  <button
                    key={note}
                    type="button"
                    onClick={() => setContent(note)}
                    className="px-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700/60 transition-colors cursor-pointer"
                  >
                    {note}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Inline Quick Cancel Confirmation Panel */}
          {showCancelPanel && isEditing && !isGeneralFieldLocked && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/50 space-y-2.5">
              <div className="text-xs font-bold text-red-800 dark:text-red-200 flex items-center gap-1.5">
                <Ban className="w-4 h-4" />
                Xác nhận hủy lịch hẹn xe {licensePlate} (vẫn lưu lịch sử)
              </div>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Lý do hủy hẹn (không bắt buộc)..."
                className={inputClass}
              />
              <div className="flex flex-wrap gap-1.5">
                {CANCEL_REASON_PRESETS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setCancelReason(reason)}
                    className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800/50 text-[11px] text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
                  >
                    {reason}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCancelPanel(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Quay lại
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleConfirmCancel}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSaving ? 'Đang hủy...' : 'Xác Nhận Hủy Hẹn'}
                </button>
              </div>
            </div>
          )}

          {/* Form Actions */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800 gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {isEditing && !isGeneralFieldLocked && existingStatus !== 'Đã Hủy' && !showCancelPanel && (
                <button
                  type="button"
                  onClick={() => setShowCancelPanel(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/15 rounded-lg border border-red-200 dark:border-red-500/30 transition-colors cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Hủy Lịch Hẹn
                </button>
              )}

              {isEditing && canDelete && !isReadOnly && onDelete && (
                <button
                  type="button"
                  onClick={() => {
                    if (appointment?.id) onDelete(appointment.id);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa Hẳn
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                {isReadOnly ? 'Đóng' : 'Hủy'}
              </button>
              {!isReadOnly && (
                <button
                  type="submit"
                  disabled={isSaving || hasBlockingConflict}
                  className="px-6 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs transition-all cursor-pointer"
                >
                  {isSaving ? 'Đang lưu...' : isEditing ? 'Lưu Thay Đổi' : 'Lưu Đặt Hẹn'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
