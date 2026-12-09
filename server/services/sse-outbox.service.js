import { randomUUID } from 'node:crypto';
import { createRealtimeEventForRedis } from '../jobs/realtime-event.js';
import { isSyncEventAuthorizedForContext } from './live-event-access.service.js';

export const SSE_REPLAY_WINDOW_MS = 5 * 60_000;
export const SSE_REPLAY_OVERLAP_MS = 10_000;
export const SSE_REPLAY_MAX_EVENTS = 500;
export const SSE_SHUTDOWN_RETRY_MS = 2_500;
export const OUTBOX_SEQ_PATTERN = /^[1-9][0-9]{0,18}$/;

const MAX_PG_BIGINT = 9223372036854775807n;

export function parseOutboxSeq(value) {
  const str = String(value ?? '').trim();
  if (!OUTBOX_SEQ_PATTERN.test(str)) return null;
  try {
    const parsed = BigInt(str);
    if (parsed <= 0n || parsed > MAX_PG_BIGINT) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function compareOutboxSeq(a, b) {
  const seqA = parseOutboxSeq(a);
  const seqB = parseOutboxSeq(b);
  if (!seqA || !seqB) return null;
  const bigA = BigInt(seqA);
  const bigB = BigInt(seqB);
  if (bigA < bigB) return -1;
  if (bigA > bigB) return 1;
  return 0;
}

export function parseLastEventId(rawHeader) {
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof raw !== 'string') {
    return { present: false, valid: false, seq: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { present: false, valid: false, seq: null };
  }
  const normalized = parseOutboxSeq(trimmed);
  if (!normalized) {
    return { present: true, valid: false, seq: null };
  }
  return { present: true, valid: true, seq: normalized };
}

export function parseLastEventTimestamp(rawHeader) {
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof raw !== 'string') {
    return { present: false, valid: false, timestamp: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { present: false, valid: false, timestamp: null };
  }
  let ms = NaN;
  if (/^[0-9]{10,16}$/.test(trimmed)) {
    ms = Number(trimmed);
  } else {
    ms = Date.parse(trimmed);
  }
  if (!Number.isFinite(ms) || ms <= 0) {
    return { present: true, valid: false, timestamp: null };
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return { present: true, valid: false, timestamp: null };
  }
  return { present: true, valid: true, timestamp: date };
}

export function formatSseMessage({ id = null, event = null, data, retry = null } = {}) {
  let frame = '';
  if (retry !== null && retry !== undefined && Number.isFinite(Number(retry))) {
    frame += `retry: ${Math.max(0, Math.floor(Number(retry)))}\n`;
  }
  if (id !== null && id !== undefined && String(id).trim() !== '') {
    frame += `id: ${String(id).replace(/[\r\n]/g, '')}\n`;
  }
  if (event !== null && event !== undefined && String(event).trim() !== '') {
    frame += `event: ${String(event).replace(/[\r\n]/g, '')}\n`;
  }
  const serialized = typeof data === 'string' ? data : JSON.stringify(data);
  frame += `data: ${serialized}\n\n`;
  return frame;
}

export async function insertOutboxEvent(
  txOrPrisma,
  {
    eventType,
    aggregateId,
    priority = 10,
    payload = {},
    markPublished = false,
  },
) {
  const eventId = randomUUID();
  const safeType = String(eventType || 'sync.event').slice(0, 80);
  const safeAggregateId = String(aggregateId || 'global').slice(0, 255);
  const safePriority = Math.min(100, Math.max(1, Math.floor(Number(priority) || 10)));
  const serializedPayload = JSON.stringify(payload || {});

  if (typeof txOrPrisma?.$queryRawUnsafe === 'function') {
    const sql = markPublished
      ? 'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq'
      : 'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING seq::text AS seq';
    const rows = await txOrPrisma.$queryRawUnsafe(
      sql,
      eventId,
      safeType,
      safeAggregateId,
      safePriority,
      serializedPayload,
    );
    return rows?.[0]?.seq ? String(rows[0].seq) : null;
  }

  const sql = markPublished
    ? 'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW())'
    : 'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload) VALUES($1,$2,$3,$4,$5::jsonb)';
  await txOrPrisma.$executeRawUnsafe(
    sql,
    eventId,
    safeType,
    safeAggregateId,
    safePriority,
    serializedPayload,
  );
  return null;
}

export async function queryOutboxReplay(
  prismaClient,
  {
    lastEventHeader,
    lastEventTimestampHeader = null,
    windowMs = SSE_REPLAY_WINDOW_MS,
    overlapMs = SSE_REPLAY_OVERLAP_MS,
    maxEvents = SSE_REPLAY_MAX_EVENTS,
  } = {},
) {
  const parsed = parseLastEventId(lastEventHeader);
  const parsedTs = parseLastEventTimestamp(lastEventTimestampHeader);
  if (!parsed.present && !parsedTs.present) {
    return { mode: 'live', lastEventSeq: null, events: [] };
  }
  if (parsed.present && !parsed.valid) {
    return { mode: 'resync', reason: 'invalid_last_event_id', lastEventSeq: null, events: [] };
  }
  if (parsedTs.present && !parsedTs.valid) {
    return { mode: 'resync', reason: 'invalid_last_event_timestamp', lastEventSeq: parsed.seq, events: [] };
  }

  const safeWindowMs = Math.max(1000, Number(windowMs) || SSE_REPLAY_WINDOW_MS);
  const safeOverlapMs = Math.max(0, Number(overlapMs) ?? SSE_REPLAY_OVERLAP_MS);
  const safeMaxEvents = Math.max(1, Math.min(SSE_REPLAY_MAX_EVENTS, Math.floor(Number(maxEvents) || SSE_REPLAY_MAX_EVENTS)));

  let anchorDate = parsedTs.valid ? parsedTs.timestamp : null;

  if (anchorDate) {
    const windowCheck = await prismaClient.$queryRawUnsafe(
      `SELECT ($1::timestamptz < NOW() - ($2::double precision * INTERVAL '1 millisecond')) AS expired`,
      anchorDate.toISOString(),
      safeWindowMs,
    );
    if (windowCheck?.[0]?.expired) {
      return { mode: 'resync', reason: 'outside_time_window', lastEventSeq: parsed.seq, events: [] };
    }
  } else {
    const anchorRows = await prismaClient.$queryRawUnsafe(
      `SELECT seq::text AS seq,
              created_at AS "createdAt",
              (created_at < NOW() - ($2::double precision * INTERVAL '1 millisecond')) AS expired
       FROM outbox_events
       WHERE seq = $1::bigint
       LIMIT 1`,
      parsed.seq,
      safeWindowMs,
    );

    if (!anchorRows?.length) {
      return { mode: 'resync', reason: 'last_event_id_not_found', lastEventSeq: parsed.seq, events: [] };
    }
    if (anchorRows[0].expired) {
      return { mode: 'resync', reason: 'outside_time_window', lastEventSeq: parsed.seq, events: [] };
    }
    anchorDate = new Date(anchorRows[0].createdAt);
  }

  const rows = await prismaClient.$queryRawUnsafe(
    `SELECT seq::text AS seq,
            id,
            event_type AS "eventType",
            aggregate_id AS "aggregateId",
            payload,
            created_at AS "createdAt"
     FROM outbox_events
     WHERE created_at >= GREATEST(
       NOW() - ($1::double precision * INTERVAL '1 millisecond'),
       $2::timestamptz - ($3::double precision * INTERVAL '1 millisecond')
     )
       AND event_type <> 'customer.profile.name.updated'
     ORDER BY created_at ASC, seq ASC
     LIMIT $4`,
    safeWindowMs,
    anchorDate.toISOString(),
    safeOverlapMs,
    safeMaxEvents + 1,
  );

  if (rows.length > safeMaxEvents) {
    return { mode: 'resync', reason: 'outside_event_window', lastEventSeq: parsed.seq, events: [] };
  }

  return {
    mode: 'replay',
    lastEventSeq: parsed.seq,
    events: rows,
  };
}

export function buildReplayEventPayload(row) {
  const basePayload = row?.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? { ...row.payload }
    : {};
  if (row?.eventType && !basePayload.eventType) {
    basePayload.eventType = row.eventType;
  }
  if (row?.seq !== undefined && row?.seq !== null) {
    basePayload.sseId = String(row.seq);
  }
  if (row?.id) {
    basePayload.eventId = String(row.id);
  }
  if (row?.createdAt) {
    basePayload.createdAt = new Date(row.createdAt).toISOString();
  }
  return createRealtimeEventForRedis(basePayload);
}

export function filterAuthorizedReplayEvents(
  rows,
  context,
  { maxPerConnection = SSE_REPLAY_MAX_EVENTS } = {},
) {
  const cap = Math.max(1, Math.min(SSE_REPLAY_MAX_EVENTS, Math.floor(Number(maxPerConnection) || SSE_REPLAY_MAX_EVENTS)));
  const selected = [];
  for (const row of rows || []) {
    if (selected.length >= cap) break;
    const payload = buildReplayEventPayload(row);
    if (!isSyncEventAuthorizedForContext(context, payload)) continue;
    const seqId = row?.seq !== undefined && row?.seq !== null ? String(row.seq) : String(row.id);
    selected.push({
      id: seqId,
      payload,
    });
  }
  return selected;
}
