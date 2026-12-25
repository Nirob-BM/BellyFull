// Pure forced-update state logic (unit-tested in tests/pwaUpdate.test.ts).
//
// Owner decision (2026-12-26): when a new service worker is waiting, the
// app/website must not be usable until the user updates. Known trade-off,
// accepted by the owner: a user mid-checkout will be interrupted by the
// blocking overlay and any unsaved form text can be lost on the update
// reload. Do not soften this to a dismissible banner without asking.

export type UpdatePhase = "idle" | "available" | "updating" | "failed";

export const UPDATE_ATTEMPT_KEY = "bf-pwa-update-attempt";
export const UPDATE_LOOP_WINDOW_MS = 60_000;
export const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

/** First install has no controller: never block a brand-new visitor. */
export function shouldBlockForUpdate(hasController: boolean): boolean {
  return hasController;
}

/**
 * If we already attempted an update reload moments ago and a worker is
 * still waiting, something is stuck (cache/SW mismatch). Show the failure
 * state with retry + cache-clear instructions instead of looping reloads.
 */
export function phaseOnWaiting(lastAttemptAt: number | null, now: number): UpdatePhase {
  if (lastAttemptAt !== null && now - lastAttemptAt < UPDATE_LOOP_WINDOW_MS) {
    return "failed";
  }
  return "available";
}

export function nextPhase(phase: UpdatePhase, event: "waiting" | "update-click" | "update-failed" | "retry-click"): UpdatePhase {
  switch (event) {
    case "waiting":
      return phase === "idle" ? "available" : phase;
    case "update-click":
    case "retry-click":
      return "updating";
    case "update-failed":
      return "failed";
  }
}
