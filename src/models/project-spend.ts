import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rmdir, unlink } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

const micros = z.number().int().nonnegative().safe();
const entrySchema = z.strictObject({
  id: z.uuid(),
  reservedMicros: micros.positive(),
  chargedMicros: micros.nullable(),
  state: z.enum(['reserved', 'dispatched', 'uncertain', 'settled', 'released']),
});
const stateSchema = z.strictObject({
  version: z.literal(1),
  capMicros: micros,
  priorSpentMicros: micros,
  blocked: z.boolean(),
  entries: z.array(entrySchema).max(10_000),
});
type State = z.infer<typeof stateSchema>;
type Entry = z.infer<typeof entrySchema>;
export interface ProjectSpendSnapshot {
  capUsd: number;
  priorSpentUsd: number;
  spentUsd: number | null;
  knownSpentUsd: number;
  committedUsd: number;
  /** True while a dispatch is unsettled, or after a permanent accounting breach. */
  blocked: boolean;
  entries: {
    id: string;
    reservedUsd: number;
    chargedUsd: number | null;
    state: Entry['state'];
  }[];
}
export interface ProjectSpendLedger {
  reserve(usd: number): Promise<string | null>;
  markDispatched(id: string): Promise<void>;
  releaseUndispatched(id: string): Promise<void>;
  markUncertain(id: string): Promise<void>;
  settle(
    id: string,
    actualUsd: number,
    ceilingBreached?: boolean,
  ): Promise<void>;
  snapshot(): Promise<ProjectSpendSnapshot>;
}

/** Round charges/reservations upward; a missing charge must never enter here as zero. */
function toMicros(usd: number) {
  if (!Number.isFinite(usd) || usd < 0 || usd > 100_000)
    throw new Error('INVALID_SPEND_AMOUNT');
  return Math.ceil(usd * 1_000_000);
}
function committed(state: State) {
  return state.entries.reduce(
    (sum, entry) =>
      sum +
      (entry.state === 'released'
        ? 0
        : entry.state === 'settled'
          ? entry.chargedMicros!
          : entry.reservedMicros),
    state.priorSpentMicros,
  );
}
function dispatchBlocked(state: State) {
  return (
    state.blocked ||
    state.entries.some(
      (entry) => entry.state === 'dispatched' || entry.state === 'uncertain',
    )
  );
}
function validateState(raw: unknown): State {
  const state = stateSchema.parse(raw);
  const ids = new Set<string>();
  for (const entry of state.entries) {
    if (
      ids.has(entry.id) ||
      (entry.state === 'settled') !== (entry.chargedMicros !== null)
    )
      throw new Error('INVALID_SPEND_LEDGER');
    ids.add(entry.id);
  }
  if (!Number.isSafeInteger(committed(state)))
    throw new Error('INVALID_SPEND_LEDGER');
  if (
    !state.blocked &&
    (committed(state) > state.capMicros ||
      state.entries.some(
        (entry) =>
          entry.state === 'uncertain' ||
          (entry.chargedMicros !== null &&
            entry.chargedMicros > entry.reservedMicros),
      ))
  )
    throw new Error('INVALID_SPEND_LEDGER');
  return state;
}

/**
 * One shared local file for the WHOLE project, including previous expenditure.
 * Atomic replacement + exclusive lock directory coordinate local processes.
 * Never remove a stale lock automatically: an operator must investigate it.
 * At most one dispatch may be unsettled across all processes. New reservations
 * and dispatches are refused until that call settles. A crashed process leaves
 * its dispatch gated after restart until the operator reconciles its true cost.
 * Opening another instance never changes an active dispatch into a permanent
 * failure. Unknown charges and accounting breaches still block permanently.
 * This is not a distributed ledger or a provider-side spending guarantee.
 */
export async function createProjectSpendLedger(options: {
  path: string;
  capUsd: number;
  priorSpentUsd: number;
}): Promise<ProjectSpendLedger> {
  if (!isAbsolute(options.path)) throw new Error('INVALID_SPEND_LEDGER_PATH');
  const capMicros = Math.floor(options.capUsd * 1_000_000);
  const priorSpentMicros = toMicros(options.priorSpentUsd);
  if (
    !Number.isSafeInteger(capMicros) ||
    capMicros < 0 ||
    capMicros > 100_000_000
  )
    throw new Error('INVALID_SPEND_CAP');
  const lock = options.path + '.lock';
  let initialized = false;
  async function transaction<T>(change: (state: State) => T, write = true) {
    let locked = false;
    let temporary: string | undefined;
    try {
      await mkdir(dirname(options.path), { recursive: true });
      for (let attempt = 0; attempt < 100; attempt++) {
        try {
          await mkdir(lock);
          locked = true;
          break;
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !('code' in error) ||
            error.code !== 'EEXIST'
          )
            throw error;
          await delay(10);
        }
      }
      if (!locked) throw new Error('SPEND_LEDGER_BUSY');
      let state: State;
      try {
        const handle = await open(options.path, 'r');
        try {
          if ((await handle.stat()).size > 2_000_000)
            throw new Error('INVALID_SPEND_LEDGER');
          state = validateState(JSON.parse(await handle.readFile('utf8')));
        } finally {
          await handle.close();
        }
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !('code' in error) ||
          error.code !== 'ENOENT' ||
          initialized
        )
          throw error;
        state = {
          version: 1,
          capMicros,
          priorSpentMicros,
          blocked: priorSpentMicros > capMicros,
          entries: [],
        };
      }
      if (
        state.capMicros !== capMicros ||
        state.priorSpentMicros !== priorSpentMicros
      )
        throw new Error('SPEND_LEDGER_CONFIGURATION_MISMATCH');
      const result = change(state);
      if (write) {
        validateState(state);
        temporary = options.path + '.' + randomUUID() + '.tmp';
        const handle = await open(temporary, 'wx', 0o600);
        try {
          await handle.writeFile(JSON.stringify(state));
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, options.path);
      }
      return result;
    } catch {
      // OS errors can contain private filesystem paths. Do not forward them.
      throw new Error('SPEND_LEDGER_UNAVAILABLE');
    } finally {
      if (temporary) await unlink(temporary).catch(() => {});
      if (locked) await rmdir(lock).catch(() => {});
    }
  }
  const find = (state: State, id: string, allowed: Entry['state'][]) => {
    const entry = state.entries.find((entry) => entry.id === id);
    if (!entry || !allowed.includes(entry.state))
      throw new Error('INVALID_SPEND_TRANSITION');
    return entry;
  };
  await transaction(() => {});
  initialized = true;
  return {
    reserve: (usd) => {
      const amount = toMicros(usd);
      if (!amount) throw new Error('INVALID_SPEND_AMOUNT');
      return transaction((state) => {
        if (
          dispatchBlocked(state) ||
          state.entries.length >= 10_000 ||
          committed(state) + amount > state.capMicros
        )
          return null;
        const id = randomUUID();
        state.entries.push({
          id,
          reservedMicros: amount,
          chargedMicros: null,
          state: 'reserved',
        });
        return id;
      });
    },
    markDispatched: (id) =>
      transaction((state) => {
        if (dispatchBlocked(state)) throw new Error('SPEND_LEDGER_BLOCKED');
        find(state, id, ['reserved']).state = 'dispatched';
      }),
    releaseUndispatched: (id) =>
      transaction((state) => {
        find(state, id, ['reserved']).state = 'released';
      }),
    markUncertain: (id) =>
      transaction((state) => {
        find(state, id, ['dispatched']).state = 'uncertain';
        state.blocked = true;
      }),
    settle: (id, actualUsd, ceilingBreached = false) => {
      const actual = toMicros(actualUsd);
      return transaction((state) => {
        const entry = find(state, id, ['dispatched', 'uncertain']);
        entry.chargedMicros = actual;
        entry.state = 'settled';
        // Record the TRUE reported charge even when the ceiling was wrong.
        // A breach permanently blocks dispatch pending operator investigation.
        if (
          ceilingBreached ||
          actual > entry.reservedMicros ||
          committed(state) > state.capMicros
        )
          state.blocked = true;
      });
    },
    snapshot: () =>
      transaction(
        (state) => ({
          capUsd: state.capMicros / 1_000_000,
          priorSpentUsd: state.priorSpentMicros / 1_000_000,
          spentUsd: state.entries.some(
            (entry) =>
              entry.state === 'dispatched' || entry.state === 'uncertain',
          )
            ? null
            : (state.priorSpentMicros +
                state.entries.reduce(
                  (sum, entry) => sum + (entry.chargedMicros ?? 0),
                  0,
                )) /
              1_000_000,
          knownSpentUsd:
            (state.priorSpentMicros +
              state.entries.reduce(
                (sum, entry) => sum + (entry.chargedMicros ?? 0),
                0,
              )) /
            1_000_000,
          committedUsd: committed(state) / 1_000_000,
          blocked: dispatchBlocked(state),
          entries: state.entries.map((entry) => ({
            id: entry.id,
            reservedUsd: entry.reservedMicros / 1_000_000,
            chargedUsd:
              entry.chargedMicros === null
                ? null
                : entry.chargedMicros / 1_000_000,
            state: entry.state,
          })),
        }),
        false,
      ),
  };
}
