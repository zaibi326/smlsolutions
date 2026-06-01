import { useEffect, useRef } from "react";
import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Returns a stable function that schedules a queryClient.invalidateQueries call,
 * coalescing multiple invocations within `delay` ms into a single refetch.
 * Prevents realtime event storms (e.g. inbound messages) from re-fetching
 * the same list 10x/second.
 */
export function useThrottledInvalidate(qc: QueryClient, key: QueryKey, delay = 800) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fnRef = useRef(() => {
    if (timerRef.current) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      qc.invalidateQueries({ queryKey: key });
    }, delay);
  });

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return fnRef.current;
}
