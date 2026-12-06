import type { ApiFilter, FilterCondition } from '@seamless/shared';
import { q } from '../db.ts';

export interface FilterableMessage {
  from: string;      // "Name <addr>" combined string
  to: string;
  cc: string;
  subject: string;
  body: string;
  hasAttachment: boolean;
  accountEmail: string;
}

export interface FilterMessageRow {
  from_name: string; from_addr: string; to_json: string; cc_json: string;
  subject: string; has_attachments: boolean; account_email: string;
}

export function filterMessage(row: FilterMessageRow, body: string): FilterableMessage {
  const addresses = (value: string) => (JSON.parse(value) as { name: string; email: string }[])
    .map((address) => `${address.name} <${address.email}>`).join(', ');
  return { from: `${row.from_name} <${row.from_addr}>`, to: addresses(row.to_json), cc: addresses(row.cc_json),
    subject: row.subject, body, hasAttachment: row.has_attachments, accountEmail: row.account_email };
}

export function firstFilterMove(actions: ApiFilter['actions']) {
  return actions.find((action) => action.type === 'move' || action.type === 'delete');
}

function fieldValue(msg: FilterableMessage, field: FilterCondition['field']): string {
  switch (field) {
    case 'from': return msg.from;
    case 'to': return msg.to;
    case 'cc': return msg.cc;
    case 'subject': return msg.subject;
    case 'body': return msg.body;
    case 'has_attachment': return msg.hasAttachment ? 'yes' : 'no';
    case 'account': return msg.accountEmail;
  }
}

export function conditionMatches(msg: FilterableMessage, cond: FilterCondition): boolean {
  const value = fieldValue(msg, cond.field).toLowerCase();
  const target = cond.value.toLowerCase();
  switch (cond.op) {
    case 'contains': return value.includes(target);
    case 'not_contains': return !value.includes(target);
    case 'equals': return value === target;
    case 'starts_with': return value.startsWith(target);
    case 'ends_with': return value.endsWith(target);
  }
}

export function filterMatches(msg: FilterableMessage, filter: Pick<ApiFilter, 'match' | 'conditions'>): boolean {
  if (filter.conditions.length === 0) return false;
  const results = filter.conditions.map((c) => conditionMatches(msg, c));
  return filter.match === 'all' ? results.every(Boolean) : results.some(Boolean);
}

export async function loadFilters(userId: number): Promise<ApiFilter[]> {
  const rows = await q('SELECT * FROM filters WHERE user_id = ? ORDER BY sort, id', [userId]);
  return rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    enabled: !!r.enabled,
    sort: r.sort,
    match: r.match,
    conditions: JSON.parse(r.conditions),
    actions: JSON.parse(r.actions),
    stop: !!r.stop,
  }));
}

/**
 * Run enabled filters against a message; returns the combined action list
 * (execution — IMAP moves, label writes — happens in the ingest pipeline).
 */
export function matchingFilters(msg: FilterableMessage, filters: ApiFilter[]): ApiFilter[] {
  const matched: ApiFilter[] = [];
  for (const filter of filters) {
    if (!filter.enabled || !filterMatches(msg, filter)) continue;
    matched.push(filter);
    if (filter.stop) break;
  }
  return matched;
}

export function evaluateFilters(msg: FilterableMessage, filters: ApiFilter[]) {
  return matchingFilters(msg, filters).flatMap((filter) => filter.actions);
}
