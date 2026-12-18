// All deadlines use the monotonic clock. Wall time is only for diagnostics.
export const defaults = {
  healthTimeoutMs: 6000,
  intervalMs: 10_000,
  startupGraceMs: 60_000,
  stallMs: 180_000,
  drainMs: 5000,
  termMs: 12_000,
  backoffMs: 1000,
  stableMs: 60_000,
  windowMs: 300_000,
  maxRestarts: 5,
  cooldownMs: 300_000,
};

export type Timing = typeof defaults;

// Keep the budget across child generations, including briefly healthy ones.
export class RestartBudget {
  private attempts: number[] = [];
  private failures = 0;
  private healthySince?: number;
  private open = false;
  private readonly timing: Timing;

  constructor(timing: Timing) {
    this.timing = timing;
  }

  healthy(now: number) {
    this.healthySince ??= now;
    if (now - this.healthySince >= this.timing.stableMs) {
      this.failures = 0;
      this.open = false;
    }
  }

  // Count actual automatic attempts, including the trial after cooldown.
  // A stable child resets the exponent but cannot erase the sliding window.
  restarting(now: number) {
    this.attempts.push(now);
  }

  unhealthy() {
    this.healthySince = undefined;
  }

  failed(now: number) {
    this.unhealthy();
    const { backoffMs, windowMs, cooldownMs, maxRestarts } = this.timing;
    this.attempts = this.attempts.filter(at => now - at < windowMs);
    if (this.open || this.attempts.length >= maxRestarts) {
      // One trial after each cooldown until the child stabilizes.
      this.open = true;
      return { delayMs: cooldownMs, circuit: true };
    }
    const delayMs = Math.min(30_000, backoffMs * 2 ** Math.min(this.failures++, 30));
    return { delayMs, circuit: false };
  }
}

export class Watchdog {
  readonly bornAt = performance.now();
  private silentSince?: number;
  private idleSince?: number;
  scheduledFailures = 0;
  failures = 0;
  probeMs?: number;
  inFlight: number | null = null;

  healthy() {
    this.silentSince = undefined;
    this.idleSince = undefined;
    this.scheduledFailures = 0;
    this.failures = 0;
    this.inFlight = null;
  }

  // Only scheduled observations advance the counter. A live status endpoint
  // reporting work keeps extending the deadline, even across long streams.
  stalled(now: number, inFlight: number | null, timing: Timing) {
    this.inFlight = inFlight;
    this.silentSince ??= now;
    // Unknown status breaks an idle streak, but does not prove activity.
    if (inFlight === 0) this.idleSince ??= now;
    else this.idleSince = undefined;
    if (inFlight !== null && inFlight > 0) {
      this.silentSince = now;
      return false;
    }
    const idle = this.idleSince !== undefined && now - this.idleSince >= timing.stallMs;
    return this.scheduledFailures >= 3 && now - this.bornAt >= timing.startupGraceMs
      && (idle || now - this.silentSince >= 2 * timing.stallMs);
  }
}
