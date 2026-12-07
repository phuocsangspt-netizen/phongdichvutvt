import React, { useEffect, useMemo, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  ArrowLeft,
  Tv,
  Pause,
  Play,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { ReceptionEntry, SystemSettings } from '../types/appointment';
import { useLiveClock, useSharedSecondNow } from '../hooks/useWorkshopRuntime';

interface ReceptionTvBoardProps {
  receptionEntries: ReceptionEntry[];
  systemSettings: SystemSettings;
  isStandaloneTab?: boolean;
  onExitTvMode?: () => void;
}

const ROWS_PER_PAGE = 10;
const AUTO_ROTATE_MS = 12000;

function getWaitedMinutes(entry: ReceptionEntry, now: Date): number {
  if (entry.createdAt) {
    const parsed = new Date(entry.createdAt).getTime();
    if (!Number.isNaN(parsed)) {
      return Math.max(0, Math.floor((now.getTime() - parsed) / 60000));
    }
  }
  if (entry.checkInDate && entry.checkInTime) {
    const [y, m, d] = entry.checkInDate.split('-').map(Number);
    const [hh, mm] = entry.checkInTime.split(':').map(Number);
    if (y && m && d && !Number.isNaN(hh) && !Number.isNaN(mm)) {
      const checkInMs = new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
      return Math.max(0, Math.floor((now.getTime() - checkInMs) / 60000));
    }
  }
  return 0;
}

const TvHeaderClock: React.FC = React.memo(() => {
  const nowMs = useSharedSecondNow(true);
  const nowDate = new Date(nowMs);
  const formattedTime = nowDate.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const formattedDate = nowDate.toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return (
    <div className="px-3.5 py-1.5 rounded-lg bg-[#0B0E17] border border-[#232A3E] text-right leading-tight">
      <div className="text-lg sm:text-xl font-bold text-white tabular-nums tracking-wide">
        {formattedTime}
      </div>
      <div className="text-[11px] text-slate-400 capitalize">{formattedDate}</div>
    </div>
  );
});

export const ReceptionTvBoard: React.FC<ReceptionTvBoardProps> = ({
  receptionEntries,
  systemSettings,
  isStandaloneTab = false,
  onExitTvMode,
}) => {
  // Table displays wait time in whole minutes -> refresh table every 30s (header clock ticks 1s independently)
  const clockNow = useLiveClock(30000);
  const [pageIndex, setPageIndex] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Track native Fullscreen API state
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be restricted in sandboxed iframes; fail silently
    }
  };

  // Only display vehicles actually waiting for reception; once transferred to an advisor they leave the TV queue
  const displayEntries = useMemo(() => {
    return receptionEntries
      .filter((e) => e.status === 'Chờ Tiếp Nhận')
      .sort((a, b) =>
        (a.createdAt || a.checkInTime || '').localeCompare(b.createdAt || b.checkInTime || '')
      );
  }, [receptionEntries]);

  const totalPages = Math.max(1, Math.ceil(displayEntries.length / ROWS_PER_PAGE));

  useEffect(() => {
    if (pageIndex >= totalPages) {
      setPageIndex(0);
    }
  }, [pageIndex, totalPages]);

  // Smooth auto-pagination when list exceeds one TV screen (> 10 vehicles)
  useEffect(() => {
    if (!autoRotate || totalPages <= 1) return;
    const timer = window.setInterval(() => {
      setPageIndex((prev) => (prev + 1) % totalPages);
    }, AUTO_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [autoRotate, totalPages]);

  const visibleEntries = useMemo(() => {
    const start = pageIndex * ROWS_PER_PAGE;
    return displayEntries.slice(start, start + ROWS_PER_PAGE);
  }, [displayEntries, pageIndex]);

  return (
    <div className="min-h-screen w-full bg-[#0B0E17] text-slate-100 flex flex-col font-sans select-none">
      {/* Top TV Header Bar */}
      <header className="px-5 sm:px-7 py-3.5 bg-[#111624] border-b border-[#22293C] flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#7C4DFF]/20 border border-[#8B5CF6]/40 flex items-center justify-center text-[#A78BFA] shrink-0">
            <Tv className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl lg:text-2xl font-bold tracking-wide text-white uppercase truncate">
              Thông Tin Tiếp Nhận Dịch Vụ
            </h1>
            <div className="text-xs sm:text-sm text-slate-400 flex items-center gap-2 truncate">
              <span className="font-semibold text-slate-300">
                {systemSettings.workshopName || 'Toyota Vũng Tàu'}
              </span>
              {(systemSettings.branchName || 'Phòng dịch vụ') && (
                <>
                  <span>·</span>
                  <span>{systemSettings.branchName || 'Phòng dịch vụ'}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Waiting Count + Live Clock + TV Controls */}
        <div className="flex items-center gap-3 flex-wrap ml-auto">
          {/* Active Waiting Counter */}
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B0E17] border border-[#232A3E] text-xs sm:text-sm font-semibold text-slate-300 tabular-nums">
            <span className="w-2 h-2 rounded-full bg-[#8B5CF6]" />
            <span>Đang chờ:</span>
            <span className="text-white font-bold">{displayEntries.length} xe</span>
          </div>

          {/* Live Date & Clock (isolated 1s tick, zero full-table re-renders) */}
          <TvHeaderClock />

          {/* Fullscreen & Exit Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Thoát toàn màn hình' : 'Chiếu toàn màn hình (F11)'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B2234] hover:bg-[#252E45] border border-[#2D3650] text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
              </span>
            </button>

            {onExitTvMode && (
              <button
                type="button"
                onClick={onExitTvMode}
                title={isStandaloneTab ? 'Mở giao diện quản lý đầy đủ' : 'Quay lại Lễ Tân'}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B2234] hover:bg-[#252E45] border border-[#2D3650] text-slate-300 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">
                  {isStandaloneTab ? 'Vào Quản Lý' : 'Quay lại'}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main TV Display Table matching exact reference layout */}
      <main className="flex-1 p-4 sm:p-6 flex flex-col">
        <div className="flex-1 bg-[#131826] border border-[#232A3E] rounded-xl overflow-hidden shadow-2xl flex flex-col">
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B2234] border-b border-[#283149] text-[#9CA3AF] text-xs sm:text-sm font-semibold uppercase tracking-wider">
                  <th className="py-4 px-5 w-16">#</th>
                  <th className="py-4 px-5 min-w-[230px]">BIỂN SỐ</th>
                  <th className="py-4 px-5 min-w-[200px]">CỐ VẤN</th>
                  <th className="py-4 px-5 w-28">SỐ THẺ</th>
                  <th className="py-4 px-5 min-w-[140px]">HẸN</th>
                  <th className="py-4 px-5 min-w-[190px]">LHSC</th>
                  <th className="py-4 px-5 min-w-[190px]">TÊN KH</th>
                  <th className="py-4 px-5 w-36 text-right">ĐÃ CHỜ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#22293C]">
                {visibleEntries.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-24 text-center">
                      <div className="text-slate-400 text-lg font-semibold">
                        Hiện không có xe nào đang chờ tiếp nhận
                      </div>
                      <div className="text-slate-500 text-sm mt-1.5">
                        Xe mới sẽ tự động hiển thị khi Lễ Tân đưa vào hàng chờ và biến mất ngay khi chuyển cho Cố Vấn.
                      </div>
                    </td>
                  </tr>
                ) : (
                  visibleEntries.map((entry, idx) => {
                    const rowNumber = pageIndex * ROWS_PER_PAGE + idx + 1;
                    const badgeLetter =
                      entry.badgeType || (entry.hasAppointment ? 'H' : '');
                    const ticketBadge = entry.cardTicketNumber?.trim() || '';
                    const slotOrCardValue =
                      entry.cardSlotCode && entry.cardSlotCode !== '0'
                        ? entry.cardSlotCode
                        : ticketBadge || entry.cardSlotCode || '0';
                    const advisorDisplay =
                      entry.advisorName || entry.suggestedAdvisorName || '';
                    const waitedMins = getWaitedMinutes(entry, clockNow);
                    const waitColorClass =
                      waitedMins >= 30
                        ? 'text-red-400 font-bold'
                        : waitedMins >= 15
                        ? 'text-amber-300 font-semibold'
                        : 'text-slate-200 font-semibold';

                    return (
                      <tr
                        key={entry.id}
                        className={`transition-colors ${
                          idx % 2 === 1 ? 'bg-[#151B2B]' : 'bg-[#111624]'
                        }`}
                      >
                        {/* # */}
                        <td className="py-4 px-5 text-base lg:text-lg font-medium text-slate-200 tabular-nums">
                          {rowNumber}
                        </td>

                        {/* BIỂN SỐ: Purple Pill + White S/H Circle + Top-Right Red Badge */}
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <div className="relative inline-flex items-center">
                            <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-lg bg-[#8B5CF6] text-white shadow-sm min-w-[148px]">
                              {badgeLetter && (
                                <span className="w-6 h-6 rounded-full bg-white text-[#7C3AED] font-extrabold text-xs flex items-center justify-center shrink-0 leading-none">
                                  {badgeLetter}
                                </span>
                              )}
                              <span className="text-base lg:text-lg font-bold tracking-wider tabular-nums leading-none">
                                {entry.licensePlate}
                              </span>
                            </div>

                            {ticketBadge && (
                              <span className="absolute -top-2 -right-2.5 min-w-[28px] h-[22px] px-1.5 rounded-full bg-[#EF4444] text-white text-[11px] font-bold flex items-center justify-center shadow border border-[#131826] tabular-nums leading-none">
                                {ticketBadge}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* CỐ VẤN */}
                        <td className="py-4 px-5 whitespace-nowrap">
                          {advisorDisplay ? (
                            <span className="text-base lg:text-lg font-semibold text-white">
                              {advisorDisplay}
                            </span>
                          ) : (
                            <span className="text-sm lg:text-base font-medium text-slate-400 italic">
                              Chờ phân bổ
                            </span>
                          )}
                        </td>

                        {/* SỐ THẺ */}
                        <td className="py-4 px-5 text-base lg:text-lg font-medium text-slate-200 tabular-nums whitespace-nowrap">
                          {slotOrCardValue}
                        </td>

                        {/* HẸN */}
                        <td className="py-4 px-5 text-base lg:text-lg font-medium text-slate-200 tabular-nums whitespace-nowrap">
                          {entry.hasAppointment ? entry.appointmentTime || '' : ''}
                        </td>

                        {/* LHSC */}
                        <td className="py-4 px-5 text-base lg:text-lg font-medium text-slate-200">
                          {entry.serviceTypes.join(', ')}
                        </td>

                        {/* TÊN KH */}
                        <td className="py-4 px-5 text-base lg:text-lg font-medium text-slate-100">
                          {entry.customerName}
                        </td>

                        {/* ĐÃ CHỜ */}
                        <td
                          className={`py-4 px-5 text-base lg:text-lg text-right tabular-nums whitespace-nowrap ${waitColorClass}`}
                        >
                          {waitedMins} phút
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Footer Pagination Bar (only shown when > 1 page) */}
          {totalPages > 1 && (
            <div className="px-5 py-3 bg-[#1B2234] border-t border-[#283149] flex items-center justify-between text-xs sm:text-sm text-slate-300">
              <div className="tabular-nums">
                Hiển thị{' '}
                <strong className="text-white">
                  {pageIndex * ROWS_PER_PAGE + 1}–
                  {Math.min((pageIndex + 1) * ROWS_PER_PAGE, displayEntries.length)}
                </strong>{' '}
                / <strong className="text-white">{displayEntries.length}</strong> xe
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#111624] hover:bg-[#0B0E17] border border-[#2D3650] text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{autoRotate ? 'Tự chuyển trang' : 'Đang tạm dừng'}</span>
                </button>

                <div className="inline-flex items-center gap-1 bg-[#111624] border border-[#2D3650] rounded-md p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPageIndex((prev) => (prev === 0 ? totalPages - 1 : prev - 1))
                    }
                    className="p-1 text-slate-300 hover:text-white cursor-pointer"
                    title="Trang trước"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 font-semibold tabular-nums">
                    {pageIndex + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPageIndex((prev) => (prev + 1) % totalPages)}
                    className="p-1 text-slate-300 hover:text-white cursor-pointer"
                    title="Trang sau"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
