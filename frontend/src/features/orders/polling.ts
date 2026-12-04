export const POLL_FAST_MS = 1000;
export const POLL_SLOW_MS = 3000;
export const POLL_FAST_WINDOW_MS = 15_000;
export const POLL_STOP_MS = 60_000;

export function pollInterval(
  elapsedMs: number,
  status: string | undefined,
  hidden: boolean,
): number | false {
  if (hidden || (status !== undefined && status !== "PENDING") || elapsedMs >= POLL_STOP_MS) {
    return false;
  }
  return elapsedMs < POLL_FAST_WINDOW_MS ? POLL_FAST_MS : POLL_SLOW_MS;
}

export function isTerminalStatus(status: string | undefined): boolean {
  return status === "CONFIRMED" || status === "REJECTED" || status === "FAILED";
}
