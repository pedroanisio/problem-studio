export interface CircuitBreakerOptions {
  failureThreshold?: number;
  resetAfterMs?: number;
  nowMs?: () => number;
}

interface CircuitBreakerState {
  failureCount: number;
  openedAtMs: number | null;
}

export type CircuitBreakerRegistry = Map<string, CircuitBreakerState>;

const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_RESET_AFTER_MS = 30_000;

function threshold(options?: CircuitBreakerOptions): number {
  return Math.max(1, options?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD);
}

function resetAfterMs(options?: CircuitBreakerOptions): number {
  return Math.max(0, options?.resetAfterMs ?? DEFAULT_RESET_AFTER_MS);
}

function nowMs(options?: CircuitBreakerOptions): number {
  return options?.nowMs?.() ?? Date.now();
}

function stateFor(registry: CircuitBreakerRegistry, key: string): CircuitBreakerState {
  const existing = registry.get(key);
  if (existing) return existing;
  const created = { failureCount: 0, openedAtMs: null };
  registry.set(key, created);
  return created;
}

export function circuitBreakerAllowsRequest(
  registry: CircuitBreakerRegistry,
  key: string,
  options?: CircuitBreakerOptions,
): boolean {
  const state = stateFor(registry, key);
  if (state.openedAtMs === null) return true;
  if (nowMs(options) - state.openedAtMs >= resetAfterMs(options)) {
    state.failureCount = 0;
    state.openedAtMs = null;
    return true;
  }
  return false;
}

export function recordCircuitBreakerSuccess(registry: CircuitBreakerRegistry, key: string): void {
  const state = stateFor(registry, key);
  state.failureCount = 0;
  state.openedAtMs = null;
}

export function recordCircuitBreakerFailure(
  registry: CircuitBreakerRegistry,
  key: string,
  options?: CircuitBreakerOptions,
): void {
  const state = stateFor(registry, key);
  state.failureCount += 1;
  if (state.failureCount >= threshold(options)) {
    state.openedAtMs = nowMs(options);
  }
}

export function resetCircuitBreakerRegistry(registry: CircuitBreakerRegistry): void {
  registry.clear();
}
