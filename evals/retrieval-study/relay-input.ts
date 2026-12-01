import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { RELAY_LIMITS } from '../../scripts/citation-review-relay.js';
import {
  captureLine,
  decode,
  fileReceipt,
  ordinal,
  receipt,
} from './capture.js';
import {
  DUAL_COPY_ROUTE,
  verifyDualCopyCapture,
  type DualCopyApproval,
} from './dual-copy-capture.js';
import { inspectReply, object } from './observations.js';

export async function optionalBytes(path: string) {
  try {
    return await readFile(path);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw cause;
  }
}

async function optionalJson(path: string) {
  const bytes = await optionalBytes(path);
  if (!bytes) return null;
  const value = object(JSON.parse(decode(bytes)));
  if (!value) throw new Error('INVALID_OPERATOR_OR_RELAY_ARTIFACT');
  return value;
}

type Binding = {
  arm: 'B' | 'C';
  revision: string;
  draftSha256: string;
  snapshotSha256: string;
};
export type Response = {
  channel: 'ordinary-file' | 'relay' | 'unsent-lock' | 'locked-input';
  turn: number | null;
  original: string;
  bytes: Buffer;
  intent: 'final-review' | 'tool-requests' | 'unclassified';
  intentBasis:
    | 'capture-slot'
    | 'relay-parser'
    | 'malformed-final-marker'
    | 'operator-observation'
    | 'unknown';
  inspected: ReturnType<typeof inspectReply>;
};

export function response(
  channel: Response['channel'],
  turn: number | null,
  original: string,
  bytes: Buffer,
  declaredFinal = false,
  captureError?: 'INVALID_OUTER_BLOCK' | 'DUAL_COPY_FAILURE',
): Response {
  const parsed = inspectReply(bytes);
  const inspected = captureError
    ? { ...parsed, raw: null, error: captureError }
    : parsed;
  const kind = object(inspected.raw)?.kind;
  const intent =
    channel === 'ordinary-file' || declaredFinal || inspected.finalIntent
      ? 'final-review'
      : kind === 'tool-requests'
        ? 'tool-requests'
        : 'unclassified';
  const intentBasis =
    channel === 'ordinary-file'
      ? 'capture-slot'
      : kind === 'final-review' || (kind === 'tool-requests' && !declaredFinal)
        ? 'relay-parser'
        : inspected.finalIntent
          ? 'malformed-final-marker'
          : declaredFinal
            ? 'operator-observation'
            : 'unknown';
  return { channel, turn, original, bytes, intent, intentBasis, inspected };
}

async function names(path: string) {
  try {
    return await readdir(path);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw cause;
  }
}

function verifyReceipt(raw: unknown, bytes: Buffer) {
  const expected = object(raw);
  const actual = receipt(bytes);
  return expected?.bytes === actual.bytes && expected?.sha256 === actual.sha256;
}

async function verifyDualCopyTurns(
  operatorDir: string,
  relayDir: string,
  relayFiles: string[] | null,
  responses: Response[],
  literalEvents: { value: Record<string, unknown> }[],
  frames: { value: Record<string, unknown> }[],
  lock: Record<string, unknown> | null,
  expectedApproval?: DualCopyApproval | false,
) {
  const operatorFiles = await names(operatorDir);
  const route = await optionalJson(join(operatorDir, 'capture-route.json'));
  const directories = (operatorFiles ?? [])
    .filter((file) => /^capture-\d{2}-dual$/u.test(file))
    .sort();
  const withForcedInvalid = literalEvents.some(
    ({ value }) => value.invalidOuterBlock === true,
  );
  const mismatch = () => {
    throw new Error('DUAL_COPY_DISPOSITION_MISMATCH');
  };
  if (!route) {
    if (
      (expectedApproval && (relayFiles || operatorFiles)) ||
      directories.length ||
      withForcedInvalid ||
      lock?.code === 'DUAL_COPY_FAILURE'
    )
      mismatch();
    return;
  }
  if (
    expectedApproval === false ||
    route.route !== DUAL_COPY_ROUTE ||
    typeof route.approval !== 'string' ||
    (route.allowIdenticalBareJson !== undefined &&
      route.allowIdenticalBareJson !== true)
  )
    return mismatch();
  const approval = {
    record: route.approval,
    allowIdenticalBareJson: route.allowIdenticalBareJson === true,
  };
  if (
    expectedApproval &&
    (approval.record !== expectedApproval.record ||
      approval.allowIdenticalBareJson !==
        (expectedApproval.allowIdenticalBareJson === true))
  )
    return mismatch();
  const feederRecords = (operatorFiles ?? []).filter((file) =>
    /^capture-\d{2}\.json$/u.test(file),
  );
  const feederReplies = (operatorFiles ?? []).filter((file) =>
    /^capture-\d{2}\.reply$/u.test(file),
  );
  const relayEnvelopes = (relayFiles ?? []).filter((file) =>
    /^turn-\d{2}-capture\.txt$/u.test(file),
  );
  if (directories.length !== feederRecords.length) mismatch();
  let dispatched = 0;
  let retained = 0;
  let failed = false;
  for (const [index, name] of directories.entries()) {
    const turn = index + 1;
    const stem = 'capture-' + ordinal(turn);
    if (name !== stem + '-dual' || failed) mismatch();
    const verified = await verifyDualCopyCapture(
      join(operatorDir, name),
      approval,
    );
    const saved = await optionalJson(join(operatorDir, stem + '.json'));
    const pin = object(saved?.dualCopy);
    const selected = verified.selected;
    if (
      saved?.capture !== turn ||
      saved.intendedTurn !== turn ||
      pin?.bytes !== verified.recordPin.bytes ||
      pin.sha256 !== verified.recordPin.sha256 ||
      (selected &&
        saved.inputName !==
          (verified.record.status === 'accepted'
            ? 'code.reply'
            : 'whole.reply'))
    )
      return mismatch();

    const rawPath = join(operatorDir, stem + '.reply');
    if (selected) {
      const raw = await fileReceipt(rawPath).catch(() => null);
      if (
        !raw ||
        raw.bytes !== selected.pin.bytes ||
        raw.sha256 !== selected.pin.sha256 ||
        saved.rawFile !== stem + '.reply' ||
        saved.bytes !== raw.bytes ||
        saved.sha256 !== raw.sha256
      )
        mismatch();
      ++retained;
    }
    if (verified.record.status === 'capture-failure') {
      if (
        saved.status !== 'capture-failure' ||
        saved.code !== 'DUAL_COPY_FAILURE' ||
        lock?.capture !== turn ||
        lock.turn !== turn ||
        lock.code !== 'DUAL_COPY_FAILURE' ||
        lock.nothingSent !== true
      )
        mismatch();
      failed = true;
      continue;
    }

    const invalid = verified.record.status === 'format-failure';
    const bytes = selected?.bytes;
    const turnFile = 'turn-' + ordinal(turn);
    const reply = responses.find(
      (item) => item.channel === 'relay' && item.turn === turn,
    );
    const events = literalEvents.filter(({ value }) => value.turn === turn);
    const event = events.length === 1 ? events[0]!.value : undefined;
    if (
      !bytes ||
      !reply?.bytes.equals(bytes) ||
      saved.status !== 'ready' ||
      saved.invalidOuterBlock !== (invalid ? true : undefined) ||
      !event ||
      event.invalidOuterBlock !== (invalid ? true : undefined) ||
      !verifyReceipt(event.literal, bytes)
    )
      return mismatch();
    if (
      invalid &&
      (relayFiles?.includes(turnFile + '-final.json') ||
        frames.some(
          ({ value }) =>
            value.turn === turn &&
            (value.kind === 'final-retained' || value.kind === 'tool-results'),
        ))
    )
      mismatch();
    const envelope = captureLine(decode(bytes), invalid);
    const wire = await optionalBytes(join(relayDir, turnFile + '-capture.txt'));
    if (
      !wire?.equals(envelope) ||
      !verifyReceipt(saved.envelope, envelope) ||
      !verifyReceipt(event.capture, envelope)
    )
      mismatch();
    ++dispatched;
  }
  if (
    responses.filter(({ channel }) => channel === 'relay').length !==
      dispatched ||
    literalEvents.length !== dispatched ||
    relayEnvelopes.length !== dispatched ||
    feederReplies.length !== retained ||
    (lock !== null && !failed)
  )
    mismatch();
}

export async function collectRelay(
  directory: string,
  operatorDir: string,
  binding: Binding,
  declaredTurns: number[],
  lockedCaptureFinal: boolean,
  expectedApproval?: DualCopyApproval | false,
) {
  const files = await names(directory);
  const lock = await optionalJson(join(operatorDir, 'attempt-lock.json'));
  const operatorSummary = await optionalJson(
    join(operatorDir, 'operator-summary.json'),
  );
  const summary = await optionalJson(join(directory, 'summary.json'));
  const manifest = await optionalJson(join(directory, 'manifest.json'));
  const issues: string[] = [];
  const integrityReasons: string[] = [];
  function integrityFailure(code: string) {
    integrityReasons.push(code);
    issues.push(code);
  }
  if (manifest) {
    const bindings = object(manifest.bindings);
    const hashes = object(bindings?.inputFileHashes);
    const condition = binding.arm === 'B' ? 'mcp-generic' : 'mcp-rai';
    if (
      manifest.condition !== condition ||
      bindings?.currentDraftRevision !== binding.revision ||
      hashes?.draft !== binding.draftSha256 ||
      hashes?.sourceSnapshot !== binding.snapshotSha256
    ) {
      throw new Error('RELAY_PLAN_BINDING_MISMATCH');
    }
  } else if (files || lock || operatorSummary) {
    integrityFailure('RELAY_MANIFEST_MISSING');
  }

  const responses: Response[] = [];
  for (const file of files ?? []) {
    const match = /^turn-(\d{2})-response\.txt$/u.exec(file);
    if (!match) continue;
    const turn = Number(match[1]);
    const bytes = await optionalBytes(join(directory, file));
    if (bytes)
      responses.push(
        response('relay', turn, file, bytes, declaredTurns.includes(turn)),
      );
  }
  responses.sort((left, right) => left.turn! - right.turn!);
  if (
    declaredTurns.some((turn) => !responses.some((item) => item.turn === turn))
  ) {
    issues.push('DECLARED_FINAL_TURN_HAS_NO_RELAY_RESPONSE');
  }
  if (lock && Number.isInteger(lock.capture) && Number(lock.capture) > 0) {
    const stem = 'capture-' + String(lock.capture).padStart(2, '0');
    const file = stem + '.reply';
    const record = await optionalJson(join(operatorDir, stem + '.json'));
    const tooLarge =
      lock.code === 'DUAL_COPY_FAILURE' &&
      typeof record?.bytes === 'number' &&
      record.bytes > RELAY_LIMITS.responseBytes;
    const bytes = tooLarge
      ? null
      : await optionalBytes(join(operatorDir, file));
    if (bytes) {
      if (record?.sha256 && !verifyReceipt(record, bytes))
        integrityFailure('LOCKED_CAPTURE_RECEIPT_MISMATCH');
      if (lock.nothingSent === true) {
        responses.push(
          response(
            'unsent-lock',
            null,
            file,
            bytes,
            lockedCaptureFinal,
            lock.code === 'DUAL_COPY_FAILURE' ? 'DUAL_COPY_FAILURE' : undefined,
          ),
        );
      } else {
        const turn = typeof lock.turn === 'number' ? lock.turn : null;
        const relayIndex =
          turn === null
            ? -1
            : responses.findIndex((item) => item.turn === turn);
        if (relayIndex < 0 || !responses[relayIndex]!.bytes.equals(bytes)) {
          const declared =
            lockedCaptureFinal ||
            (turn !== null && declaredTurns.includes(turn));
          const original = response(
            'locked-input',
            turn,
            file,
            bytes,
            declared,
          );
          responses.splice(
            relayIndex < 0 ? responses.length : relayIndex,
            0,
            original,
          );
        }
      }
    } else if (record?.rawFile && !tooLarge) {
      integrityFailure('LOCKED_RAW_CAPTURE_MISSING');
    }
  }

  const events: {
    sequence: number;
    type: string;
    value: Record<string, unknown>;
  }[] = [];
  for (const file of (files ?? [])
    .filter((name) => /^event-\d{4}\.json$/u.test(name))
    .sort()) {
    const event = await optionalJson(join(directory, file));
    const value = object(event?.value);
    if (
      !event ||
      !value ||
      typeof event.type !== 'string' ||
      !Number.isInteger(event.sequence)
    ) {
      throw new Error('INVALID_RELAY_EVENT');
    }
    events.push({ sequence: Number(event.sequence), type: event.type, value });
  }
  const literalEvents = events.filter(
    ({ type }) => type === 'response-captured',
  );
  await verifyDualCopyTurns(
    operatorDir,
    directory,
    files,
    responses,
    literalEvents,
    events.filter(({ type }) => type === 'relay-frame'),
    lock,
    expectedApproval,
  );
  for (const item of responses.filter((row) => row.channel === 'relay')) {
    const event = literalEvents.find(({ value }) => value.turn === item.turn);
    if (!event || !verifyReceipt(event.value.literal, item.bytes)) {
      integrityFailure('RELAY_RESPONSE_RECEIPT_MISMATCH:turn-' + item.turn);
    } else if (event.value.invalidOuterBlock === true) {
      Object.assign(
        item,
        response(
          item.channel,
          item.turn,
          item.original,
          item.bytes,
          item.turn !== null && declaredTurns.includes(item.turn),
          'INVALID_OUTER_BLOCK',
        ),
      );
    }
  }
  for (const event of literalEvents) {
    if (
      !responses.some(
        (item) => item.channel === 'relay' && item.turn === event.value.turn,
      )
    ) {
      integrityFailure('RELAY_RESPONSE_MISSING:turn-' + event.value.turn);
    }
  }

  let accepted: Response | null = null;
  if (summary?.finalReceived === true) {
    const finalFrames = events.filter(
      ({ type, value }) =>
        type === 'relay-frame' && value.kind === 'final-retained',
    );
    const frame = finalFrames.length === 1 ? finalFrames[0]?.value : undefined;
    const candidate =
      frame &&
      responses.find(
        (item) => item.channel === 'relay' && item.turn === frame.turn,
      );
    if (
      candidate &&
      object(candidate.inspected.raw)?.kind === 'final-review' &&
      verifyReceipt(frame?.literal, candidate.bytes)
    ) {
      accepted = candidate;
    } else {
      integrityFailure('RELAY_ACCEPTED_FINAL_UNVERIFIED');
    }
  }

  type CoverageReport = { sequence: number; coverage: Record<string, unknown> };
  let paragraphReport: CoverageReport | null = null;
  let citedReport: CoverageReport | null = null;
  const assessedParagraphIds = new Set<string>();
  const assessedCitedBindingIds = new Set<string>();
  const relayErrors: { sequence: number; code: unknown; turn: unknown }[] = [];
  const toolErrors: {
    sequence: number;
    name: unknown;
    code: unknown;
    count: number;
    dispatched: boolean;
  }[] = [];
  let request: Record<string, unknown> | undefined;
  for (const { sequence, type, value } of events) {
    if (type === 'mcp-request') request = value;
    if (type === 'relay-frame' && value.kind === 'relay-error') {
      relayErrors.push({
        sequence,
        code: value.code,
        turn: object(value.counts)?.turns ?? null,
      });
    }
    if (type === 'request-denied' || type === 'requests-not-dispatched') {
      toolErrors.push({
        sequence,
        name: object(value.request)?.name ?? null,
        code: value.code,
        count: Number(value.count ?? 1),
        dispatched: false,
      });
    }
    if (type !== 'mcp-result') continue;
    const result = object(value.result);
    const wrapped = object(result?.structuredContent);
    const body = object(wrapped?.result);
    const error =
      value.error ??
      wrapped?.code ??
      (body?.ok === false ? (body.reason ?? 'DOMAIN_ERROR') : undefined);
    if (
      error !== undefined ||
      result?.isError === true ||
      wrapped?.status === 'error'
    ) {
      toolErrors.push({
        sequence,
        name: value.name ?? null,
        code: error ?? 'MCP_TOOL_ERROR',
        count: 1,
        dispatched: true,
      });
      continue;
    }
    if (!manifest || wrapped?.status !== 'ok' || !body) continue;
    const coverage = object(body.coverage);
    if (coverage && body.revision === binding.revision) {
      if (
        [
          'rai_review_open',
          'rai_review_record_assessment',
          'rai_review_report',
        ].includes(String(value.name))
      ) {
        paragraphReport = { sequence, coverage };
      }
      if (value.name === 'rai_review_cited_report')
        citedReport = { sequence, coverage };
    }
    if (
      value.name === 'rai_review_record_assessment' &&
      body.revision === binding.revision &&
      request?.name === value.name
    ) {
      const paragraphs = object(
        object(request.arguments)?.assessment,
      )?.paragraphs;
      if (Array.isArray(paragraphs))
        for (const row of paragraphs) {
          const id = object(row)?.paragraphId;
          if (typeof id === 'string') assessedParagraphIds.add(id);
        }
    }
    if (
      value.name === 'rai_review_record_cited_assessment' &&
      body.ok === true &&
      request?.name === value.name &&
      object(request.arguments)?.revision === binding.revision
    ) {
      const id = object(body.value)?.bindingId;
      if (typeof id === 'string') assessedCitedBindingIds.add(id);
    }
  }

  const operatorFailure = object(operatorSummary?.failure);
  const locked = !!lock || operatorSummary?.reason === 'capture-failure';
  return {
    present: files !== null || lock !== null || operatorSummary !== null,
    locked,
    responses,
    accepted,
    issues,
    integrityReasons,
    terminal: {
      reason: locked
        ? 'capture-failure'
        : (operatorSummary?.reason ?? summary?.reason ?? null),
      code: lock?.code ?? operatorFailure?.code ?? null,
      relayReason: summary?.reason ?? operatorSummary?.relayReason ?? null,
      relayFinalReceived: summary?.finalReceived ?? null,
    },
    server:
      manifest || events.length
        ? {
            paragraphs: {
              report: paragraphReport,
              assessedIds: [...assessedParagraphIds],
            },
            citedClaims: {
              report: citedReport,
              assessedBindingIds: [...assessedCitedBindingIds],
            },
            relayErrors,
            toolErrors,
            counts: summary?.counts ?? null,
          }
        : null,
  };
}
