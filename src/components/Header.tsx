import React from 'react';
import {
  Car,
  Search,
  LayoutGrid,
  ListFilter,
  Users,
  CalendarDays,
  CalendarRange,
  Calendar,
  ClipboardList,
  Settings,
  LogOut,
  Sun,
  Moon,
  Plus,
  BarChart3,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  Appointment,
  ServiceAdvisor,
  UserAccount,
  UserRole,
  SystemSettings,
} from '../types/appointment';
import { SERVICE_TYPE_OPTIONS, STATUS_OPTIONS } from '../data/mockData';
import { ThemeMode } from '../hooks/useTheme';

export type AppointmentViewMode = 'day' | 'week' | 'month' | 'table';

interface HeaderProps {
  user: User | null;
  currentUser: UserAccount;
  systemSettings: SystemSettings;
  appointments: Appointment[];
  advisors: ServiceAdvisor[];
  selectedDate: string;
  viewMode: AppointmentViewMode;
  activeMainTab: 'dat_hen' | 'le_tan' | 'co_van' | 'bao_cao' | 'cai_dat';
  waitingReceptionCount: number;
  advisorRequestsCount?: number;
  advisorReceivingCount?: number;
  pendingRequestsCount: number;
  searchQuery: string;
  selectedAdvisorFilter: string;
  selectedStatusFilter: string;
  selectedServiceTypeFilter: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onTabChange: (tab: 'dat_hen' | 'le_tan' | 'co_van' | 'bao_cao' | 'cai_dat') => void;
  onSignOut: () => void;
  onToggleViewMode: (mode: AppointmentViewMode) => void;
  onDateChange: (date: string) => void;
  onSearchChange: (query: string) => void;
  onAdvisorFilterChange: (advisor: string) => void;
  onStatusFilterChange: (status: string) => void;
  onServiceTypeFilterChange: (serviceType: string) => void;
  onOpenNewAppointment?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  systemSettings,
  advisors,
  selectedDate,
  viewMode,
  activeMainTab,
  waitingReceptionCount,
  advisorRequestsCount = 0,
  advisorReceivingCount = 0,
  pendingRequestsCount,
  searchQuery,
  selectedAdvisorFilter,
  selectedStatusFilter,
  selectedServiceTypeFilter,
  theme,
  onToggleTheme,
  onTabChange,
  onSignOut,
  onToggleViewMode,
  onDateChange,
  onSearchChange,
  onAdvisorFilterChange,
  onStatusFilterChange,
  onServiceTypeFilterChange,
  onOpenNewAppointment,
}) => {
  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'quan_ly':
        return {
          label: 'Quản Lý',
          badgeClass:
            'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/35',
        };
      case 'le_tan':
        return {
          label: 'Lễ Tân',
          badgeClass:
            'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/35',
        };
      case 'co_van':
        return {
          label: 'Cố Vấn',
          badgeClass:
            'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/35',
        };
      case 'dat_hen':
        return {
          label: 'Đặt Hẹn',
          badgeClass:
            'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/35',
        };
      default:
        return {
          label: 'Nhân Viên',
          badgeClass:
            'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        };
    }
  };

  const roleInfo = getRoleBadge(currentUser.role);
  const perms = currentUser.permissions;
  const canCreateAppointments =
    currentUser.role === 'quan_ly' ||
    currentUser.role === 'co_van' ||
    perms.canCreateAppointments;

  return (
    <header className="bg-[#FFFFFF] dark:bg-[#141417] border-b border-[#E2E8F0] dark:border-[#27272A] sticky top-0 z-30 transition-colors duration-200">
      {/* Top Bar: Brand Left | Theme Switcher & Account Top-Right */}
      <div className="w-full px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3">
        {/* Logo & Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#18181B] dark:bg-[#F4F4F5] flex items-center justify-center text-[#FFFFFF] dark:text-[#09090B] shrink-0">
            <Car className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-[#18181B] dark:text-[#F4F4F5] uppercase whitespace-nowrap truncate">
              {systemSettings.workshopName || 'Toyota Vũng Tàu'}
            </h1>
            <span className="text-[#CBD5E1] dark:text-[#3F3F46] hidden md:inline shrink-0">·</span>
            <span className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap hidden md:inline truncate">
              {systemSettings.branchName || 'Phòng dịch vụ'}
            </span>
          </div>
        </div>

        {/* Top-Right Controls: Light/Dark Mode + Authenticated Account */}
        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            aria-label="Chuyển đổi giao diện Sáng / Tối"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#FAFAFA] hover:bg-[#F4F4F5] dark:bg-[#18181B] dark:hover:bg-[#27272A] border border-[#E2E8F0] dark:border-[#27272A] text-[#52525B] dark:text-[#F4F4F5] text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden sm:inline">Sáng</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#52525B] shrink-0" />
                <span className="hidden sm:inline">Tối</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2 pl-2 pr-1.5 py-1 bg-[#FAFAFA] dark:bg-[#18181B] border border-[#E2E8F0] dark:border-[#27272A] rounded-md shrink-0">
            <img
              src={currentUser.avatar}
              alt={currentUser.fullName}
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-full border border-[#E2E8F0] dark:border-[#27272A] shrink-0 object-cover"
            />
            <div className="leading-tight hidden sm:block">
              <div className="text-xs font-semibold text-[#18181B] dark:text-[#F4F4F5] flex items-center gap-1.5 whitespace-nowrap">
                <span className="truncate max-w-[130px]">{currentUser.fullName}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border leading-none ${roleInfo.badgeClass}`}
                >
                  {roleInfo.label}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Đăng xuất"
              className="p-1 text-[#71717A] hover:text-red-600 dark:text-[#A1A1AA] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Navigation Tabs & Sub-toolbar */}
      <div className="bg-[#FAFAFA] dark:bg-[#18181B] border-t border-[#E2E8F0] dark:border-[#27272A] transition-colors duration-200">
        <div className="w-full px-3 sm:px-5 flex items-center justify-between flex-wrap gap-2">
          <nav className="flex items-center overflow-x-auto text-xs sm:text-[13px] font-medium">
            {perms.canAccessDatHen && (
              <button
                type="button"
                onClick={() => onTabChange('dat_hen')}
                className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  activeMainTab === 'dat_hen'
                    ? 'border-[#18181B] dark:border-[#F4F4F5] text-[#18181B] dark:text-[#F4F4F5] bg-[#FFFFFF] dark:bg-[#111114] font-semibold'
                    : 'border-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                <span>Đặt Hẹn</span>
              </button>
            )}

            {perms.canAccessLeTan && (
              <button
                type="button"
                onClick={() => onTabChange('le_tan')}
                className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  activeMainTab === 'le_tan'
                    ? 'border-[#18181B] dark:border-[#F4F4F5] text-[#18181B] dark:text-[#F4F4F5] bg-[#FFFFFF] dark:bg-[#111114] font-semibold'
                    : 'border-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span>Lễ Tân</span>
                {waitingReceptionCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#EF4444] text-white text-[10px] font-mono font-bold leading-none tabular-nums">
                    {waitingReceptionCount}
                  </span>
                )}
                {advisorRequestsCount > 0 && (
                  <span
                    title={`${advisorRequestsCount} Cố Vấn đang gọi xe`}
                    className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 text-[10px] font-mono font-bold leading-none tabular-nums"
                  >
                    Gọi xe: {advisorRequestsCount}
                  </span>
                )}
              </button>
            )}

            {perms.canAccessCoVan && (
              <button
                type="button"
                onClick={() => onTabChange('co_van')}
                className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  activeMainTab === 'co_van'
                    ? 'border-[#18181B] dark:border-[#F4F4F5] text-[#18181B] dark:text-[#F4F4F5] bg-[#FFFFFF] dark:bg-[#111114] font-semibold'
                    : 'border-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>Cố Vấn</span>
                {advisorReceivingCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#18181B] dark:bg-[#F4F4F5] text-[#FFFFFF] dark:text-[#09090B] text-[10px] font-mono font-bold leading-none tabular-nums">
                    {advisorReceivingCount}
                  </span>
                )}
              </button>
            )}

            {(currentUser.role === 'quan_ly' || perms.canAccessReports) && (
              <button
                type="button"
                onClick={() => onTabChange('bao_cao')}
                className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  activeMainTab === 'bao_cao'
                    ? 'border-[#18181B] dark:border-[#F4F4F5] text-[#18181B] dark:text-[#F4F4F5] bg-[#FFFFFF] dark:bg-[#111114] font-semibold'
                    : 'border-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span>Báo Cáo</span>
              </button>
            )}

            {perms.canAccessSettings && (
              <button
                type="button"
                onClick={() => onTabChange('cai_dat')}
                className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  activeMainTab === 'cai_dat'
                    ? 'border-[#18181B] dark:border-[#F4F4F5] text-[#18181B] dark:text-[#F4F4F5] bg-[#FFFFFF] dark:bg-[#111114] font-semibold'
                    : 'border-transparent text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <Settings className="w-3.5 h-3.5 shrink-0" />
                <span>Cài Đặt</span>
                {pendingRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#451A03] text-[10px] font-mono font-bold leading-none tabular-nums">
                    {pendingRequestsCount}
                  </span>
                )}
              </button>
            )}
          </nav>

          {/* Compact inline filter controls & Day/Week/Month/Table switcher on Đặt Hẹn tab */}
          {activeMainTab === 'dat_hen' && (
            <div className="flex items-center gap-2 py-1.5 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-md bg-[#F1F5F9] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A]">
                <button
                  type="button"
                  onClick={() => onToggleViewMode('day')}
                  title="Lịch theo Ngày (Timeline)"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-[4px] text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'day'
                      ? 'bg-[#FFFFFF] dark:bg-[#27272A] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs font-semibold'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Ngày</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleViewMode('week')}
                  title="Lịch theo Tuần"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-[4px] text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'week'
                      ? 'bg-[#FFFFFF] dark:bg-[#27272A] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs font-semibold'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  <span>Tuần</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleViewMode('month')}
                  title="Lịch theo Tháng"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-[4px] text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'month'
                      ? 'bg-[#FFFFFF] dark:bg-[#27272A] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs font-semibold'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Tháng</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleViewMode('table')}
                  title="Xem dạng Bảng Danh Sách"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-[4px] text-xs font-medium transition-colors cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-[#FFFFFF] dark:bg-[#27272A] text-[#18181B] dark:text-[#F4F4F5] shadow-2xs font-semibold'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#18181B] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <ListFilter className="w-3.5 h-3.5" />
                  <span>Bảng</span>
                </button>
              </div>

              <div className="relative min-w-[170px] sm:w-52">
                <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Tìm biển số, KH, SĐT..."
                  className="w-full pl-8 pr-2.5 py-1 bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-md text-[#18181B] dark:text-[#F4F4F5] text-xs placeholder-[#71717A] focus:outline-none focus:border-[#18181B] dark:focus:border-[#F4F4F5]"
                />
              </div>

              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && onDateChange(e.target.value)}
                title="Chọn ngày xem lịch"
                className="px-2 py-1 bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-md text-[#18181B] dark:text-[#F4F4F5] text-xs font-mono tabular-nums focus:outline-none focus:border-[#18181B] dark:focus:border-[#F4F4F5]"
              />

              <select
                value={selectedServiceTypeFilter}
                onChange={(e) => onServiceTypeFilterChange(e.target.value)}
                className="px-2.5 py-1 bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-md text-[#18181B] dark:text-[#F4F4F5] text-xs focus:outline-none focus:border-[#18181B] dark:focus:border-[#F4F4F5]"
              >
                <option value="">Tất cả Dịch Vụ</option>
                {SERVICE_TYPE_OPTIONS.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>

              <select
                value={selectedStatusFilter}
                onChange={(e) => onStatusFilterChange(e.target.value)}
                className="px-2.5 py-1 bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-md text-[#18181B] dark:text-[#F4F4F5] text-xs focus:outline-none focus:border-[#18181B] dark:focus:border-[#F4F4F5]"
              >
                <option value="">Tất cả Trạng Thái</option>
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                value={selectedAdvisorFilter}
                onChange={(e) => onAdvisorFilterChange(e.target.value)}
                className="px-2.5 py-1 bg-[#FFFFFF] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#27272A] rounded-md text-[#18181B] dark:text-[#F4F4F5] text-xs focus:outline-none focus:border-[#18181B] dark:focus:border-[#F4F4F5]"
              >
                <option value="">Tất cả Cố Vấn</option>
                {advisors.map((adv) => (
                  <option key={adv.id} value={adv.name}>
                    {adv.name}
                  </option>
                ))}
              </select>

              {canCreateAppointments && onOpenNewAppointment && (
                <button
                  type="button"
                  onClick={onOpenNewAppointment}
                  className="inline-flex items-center gap-1 px-3 py-1 bg-[#18181B] hover:bg-[#27272A] text-[#FFFFFF] dark:bg-[#F4F4F5] dark:hover:bg-[#E4E4E7] dark:text-[#09090B] text-xs font-semibold rounded-md transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Đặt Hẹn</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
