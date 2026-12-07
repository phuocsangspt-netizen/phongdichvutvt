import { useEffect, useRef, useState } from 'react';
import { getLocalDateString } from '../utils/timeSlots';

/**
 * Local live clock hook so individual views (Timeline, Reception, Advisor, Reports)
 * can refresh time indicators / wait minutes without forcing the root App component
 * (and open forms/modals) to re-render every 30 seconds.
 */
export function useLiveClock(intervalMs = 30000): Date {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNow(new Date());
    };
    const timer = window.setInterval(tick, intervalMs);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [intervalMs]);

  return now;
}

// Single shared 1-second ticker across all active wait stopwatches so 100 rows share 1 interval
const secondTickerListeners = new Set<(nowMs: number) => void>();
let secondTickerId: number | null = null;
let secondTickerVisibilityBound = false;

function broadcastSecondTick() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const nowMs = Date.now();
  secondTickerListeners.forEach((cb) => cb(nowMs));
}

function handleSecondTickerVisibility() {
  if (document.visibilityState === 'visible') {
    const nowMs = Date.now();
    secondTickerListeners.forEach((cb) => cb(nowMs));
  }
}

export function useSharedSecondNow(enabled: boolean): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!enabled) return;

    const listener = (ms: number) => setNowMs(ms);
    secondTickerListeners.add(listener);
    setNowMs(Date.now());

    if (secondTickerId === null) {
      secondTickerId = window.setInterval(broadcastSecondTick, 1000);
    }
    if (!secondTickerVisibilityBound && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleSecondTickerVisibility);
      secondTickerVisibilityBound = true;
    }

    return () => {
      secondTickerListeners.delete(listener);
      if (secondTickerListeners.size === 0) {
        if (secondTickerId !== null) {
          window.clearInterval(secondTickerId);
          secondTickerId = null;
        }
        if (secondTickerVisibilityBound && typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleSecondTickerVisibility);
          secondTickerVisibilityBound = false;
        }
      }
    };
  }, [enabled]);

  return nowMs;
}


/**
 * Tracks browser online/offline state and briefly flags reconnection so
 * dealership staff get immediate feedback when Wi-Fi drops or recovers.
 */
export function useNetworkStatus(): { isOnline: boolean; justReconnected: boolean } {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);
  const reconnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        setJustReconnected(false);
      }, 4000);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setJustReconnected(false);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
    };
  }, []);

  return { isOnline, justReconnected };
}

/**
 * Detects local midnight rollover (or waking a workstation/TV after midnight)
 * and invokes `onNewDay(newToday, previousToday)` without triggering periodic root re-renders.
 */
export function useMidnightRollover(
  onNewDay: (newToday: string, previousToday: string) => void
): void {
  const lastTodayRef = useRef<string>(getLocalDateString(new Date()));
  const callbackRef = useRef(onNewDay);
  callbackRef.current = onNewDay;

  useEffect(() => {
    const checkDate = () => {
      const currentToday = getLocalDateString(new Date());
      if (currentToday !== lastTodayRef.current) {
        const previousToday = lastTodayRef.current;
        lastTodayRef.current = currentToday;
        callbackRef.current(currentToday, previousToday);
      }
    };

    const timer = window.setInterval(checkDate, 60000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkDate();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);
}
