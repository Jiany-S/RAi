import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
export const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'),
  );
export const json = (
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
) => new Response(JSON.stringify(value), { status, headers });
export function clock() {
  let time = Date.parse('2026-11-15T12:00:00Z');
  const sleep = vi.fn(async (ms: number, signal: AbortSignal) => {
    signal.throwIfAborted();
    time += ms;
  });
  return {
    now: () => time,
    sleep,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
