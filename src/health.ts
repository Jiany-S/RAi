export interface HealthStatus {
  readonly status: 'ok';
  readonly service: 'rai';
}

export function getHealth(): HealthStatus {
  return { status: 'ok', service: 'rai' };
}

export interface ReadinessProbe {
  check(): Promise<void>;
}
