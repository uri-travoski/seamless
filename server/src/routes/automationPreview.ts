import type { FastifyInstance } from 'fastify';
import type { ApiFilter, ApiRule, FilterAction, FilterCondition } from '@seamless/shared';
import { labelDisposition, type LabelRetention } from '../classify/engine.ts';
import { evaluateRules, ruleMessage, type RuleMessageRow, type RuleRow } from '../classify/rules.ts';
import { q } from '../db.ts';
import { filterMatches, filterMessage, firstFilterMove, loadFilters, matchingFilters, type FilterMessageRow } from '../mail/filters.ts';
import { VIP_SQL } from '../mail/vip.ts';
import { uid } from './util.ts';

const SAMPLE_SIZE = 40;
const FIELDS = new Set(['from', 'to', 'cc', 'subject', 'body', 'has_attachment', 'account']);
const OPERATORS = new Set(['contains', 'not_contains', 'equals', 'starts_with', 'ends_with']);
const ACTIONS = new Set(['move', 'label', 'markRead', 'star', 'delete', 'send_to_webhook', 'send_to_dms', 'send_to_bizbooks', 'create_task']);
const RULE_FIELDS = new Set(['from', 'from_domain', 'to', 'delivered_to', 'subject_contains', 'body_contains', 'header', 'list_id', 'category']);

interface SampleRow extends FilterMessageRow, RuleMessageRow {
  id: number; date: number; body: string | null; label_ids: number[]; touched: boolean; vip: boolean;
}
interface PreviewBody {
  accountId?: number;
  subject?: string;
  filter?: Partial<ApiFilter>;
  rule?: Partial<ApiRule>;
  bulkFilterId?: number;
  bulkDraft?: boolean;
}

class InvalidPreview extends Error { statusCode = 400; }

function draftFilter(draft: Partial<ApiFilter>): ApiFilter {
  if (!Array.isArray(draft.conditions) || !draft.conditions.length || draft.conditions.length > 30 ||
      draft.conditions.some((c: FilterCondition) => !c || !FIELDS.has(c.field) || !OPERATORS.has(c.op) || typeof c.value !== 'string' || c.value.length > 2000) ||
      !Array.isArray(draft.actions) || !draft.actions.length || draft.actions.length > 30 ||
      draft.actions.some((a: FilterAction) => !a || !ACTIONS.has(a.type) || (a.value !== undefined && (typeof a.value !== 'string' || a.value.length > 2000)))) {
    throw new InvalidPreview('Choose valid filter conditions and actions.');
  }
  return { id: Number(draft.id) || Number.MAX_SAFE_INTEGER, name: String(draft.name || 'Draft filter').slice(0, 100),
    enabled: true, sort: Number(draft.sort) || 0, match: draft.match === 'any' ? 'any' : 'all',
    conditions: draft.conditions, actions: draft.actions, stop: draft.stop === true };
}

function draftRule(userId: number, draft: Partial<ApiRule>): RuleRow {
  if (!RULE_FIELDS.has(draft.matchField ?? '') || typeof draft.matchValue !== 'string' || !draft.matchValue.trim() || draft.matchValue.length > 2000 ||
      (draft.excludeContains !== undefined && (typeof draft.excludeContains !== 'string' || draft.excludeContains.length > 2000)) ||
      (draft.action !== 'ai' && (draft.action !== 'label' || !Number.isSafeInteger(draft.labelId) || (draft.labelId ?? 0) <= 0))) {
    throw new InvalidPreview('Choose a valid rule condition and action.');
  }
  return { id: Number(draft.id) || Number.MAX_SAFE_INTEGER, user_id: userId, enabled: true, ord: Number(draft.ord) || 0,
    match_field: draft.matchField!, match_value: draft.matchValue, exclude_contains: draft.excludeContains ?? '',
    action: draft.action, label_id: draft.action === 'label' ? draft.labelId! : null, stop: draft.stop !== false, note: '', source: 'preview' };
}

async function sample(userId: number, body: PreviewBody, rules: boolean) {
  const account = body.accountId ?? null;
  const subject = body.subject ?? '';
  if ((account !== null && (!Number.isSafeInteger(account) || account <= 0)) || typeof subject !== 'string' || subject.length > 200) {
    throw new InvalidPreview('Choose a valid mailbox and a subject filter of up to 200 characters.');
  }
  return q<SampleRow>(`
    SELECT m.id, m.date, m.subject, m.from_name, m.from_addr, m.to_json, m.cc_json, m.delivered_to, m.headers_json,
      m.has_attachments, a.email AS account_email, f.body, m.user_touched AS touched, ${VIP_SQL} AS vip,
      ARRAY(SELECT label_id FROM message_labels ml WHERE ml.message_id = m.id) AS label_ids
    FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id JOIN accounts a ON a.id = m.account_id
    LEFT JOIN message_fts f ON f.message_id = m.id
    WHERE m.user_id = ? AND NOT a.gmail_takeout AND a.inbound_kind <> 'imap_backup'
      AND (mb.role = 'inbox' OR (? AND (mb.role = 'archive' OR mb.role IS NULL)))
      AND (?::int IS NULL OR m.account_id = ?) AND m.subject ILIKE ?
    ORDER BY m.date DESC, m.id DESC LIMIT ${SAMPLE_SIZE}
  `, [userId, userId, rules, account, account, `%${subject.replace(/[\\%_]/g, '\\$&')}%`]);
}

const external = (action: FilterAction) => ['send_to_webhook', 'send_to_dms', 'send_to_bizbooks', 'create_task'].includes(action.type);
const destination = (action?: FilterAction) => action?.type === 'delete' ? 'trash' : action?.type === 'move' ? action.value?.replace(/^u:/, '') : undefined;
const FOLDERS: Record<string, string> = { trash: 'Bin', junk: 'Spam', archive: 'Archive', inbox: 'Inbox' };
const folderName = (name: string) => FOLDERS[name] ?? name;

function actionText(action: FilterAction, labels: Map<number, LabelRetention>, bulk: boolean) {
  if (action.type === 'label') return `Add label ${labels.get(Number(action.value))?.name ?? action.value ?? '(choose a label)'}`;
  if (action.type === 'markRead') return 'Mark as read';
  if (action.type === 'star') return 'Star message';
  if (action.type === 'delete' || action.type === 'move') return `Move to ${folderName(destination(action) ?? '(choose a folder)')}`;
  const name = { send_to_webhook: 'Send to webhook', send_to_dms: 'Send to DMS', send_to_bizbooks: 'Send to BizBooks', create_task: 'Create task' }[action.type];
  return bulk ? `${name} · runs only on arrival` : name;
}

async function preview(userId: number, body: PreviewBody, kind: 'filters' | 'rules') {
  const rulesOnly = kind === 'rules';
  const [rows, storedRules, storedFilters, labelRows] = await Promise.all([
    sample(userId, body, rulesOnly),
    q<RuleRow>('SELECT * FROM rules WHERE user_id = ? ORDER BY ord, id', [userId]),
    rulesOnly ? Promise.resolve([]) : loadFilters(userId),
    q<LabelRetention>('SELECT id, name, keep_default, retention_days, protected, auto_mark_read FROM labels WHERE user_id = ?', [userId]),
  ]);
  const rule = rulesOnly && body.rule ? draftRule(userId, body.rule) : undefined;
  const filter = !rulesOnly && body.filter ? draftFilter(body.filter) : undefined;
  const bulk = !rulesOnly && (body.bulkFilterId !== undefined || body.bulkDraft === true);
  const single = bulk ? (body.bulkDraft ? filter : storedFilters.find((f) => f.id === body.bulkFilterId)) : undefined;
  if (bulk && !single) throw new InvalidPreview('Filter not found.');
  const rules = rule ? [...storedRules.filter((r) => r.id !== rule.id), rule] : storedRules;
  const filters = filter ? [...storedFilters.filter((f) => f.id !== filter.id), filter].sort((a, b) => a.sort - b.sort || a.id - b.id) : storedFilters;
  const labels = new Map(labelRows.map((label) => [label.id, label]));

  const results = rows.flatMap((row) => {
    const filterInput = filterMessage(row, row.body ?? '');
    const filterHits = single ? (filterMatches(filterInput, single) ? [single] : []) : matchingFilters(filterInput, filters);
    const ruleHits = bulk ? [] : evaluateRules(ruleMessage(row, row.body ?? ''), rules);
    if (rulesOnly ? !ruleHits.length : !filterHits.length) return [];
    const actions = filterHits.flatMap((hit) => hit.actions);
    const move = destination(firstFilterMove(actions));
    const classificationSkipped = move && move !== 'archive' && move !== 'inbox' && !move.startsWith('mb:');
    const steps = filterHits.map((hit) => ({ name: hit.name, actions: hit.actions.map((action) => actionText(action, labels, bulk)), stop: !bulk && hit.stop }));
    if (!classificationSkipped) {
      for (const hit of ruleHits) steps.push({ name: `Rule · ${hit.match_field} ${hit.match_value}`,
        actions: [hit.action === 'ai' ? 'Pass guidance to the classifier' : `Apply label ${labels.get(hit.label_id ?? 0)?.name ?? '(label unavailable)'}`],
        stop: hit.stop });
    }
    const protectedRule = ruleHits.some((hit) => {
      const label = labels.get(hit.label_id ?? 0);
      return hit.action === 'label' && (label?.protected || label?.keep_default);
    });
    const ruleLabels = ruleHits.flatMap((hit) => hit.action === 'label' && hit.label_id ? [hit.label_id] : []);
    const applied = [...new Set([...row.label_ids, ...actions.filter((a) => a.type === 'label').map((a) => Number(a.value)),
      ...(classificationSkipped ? [] : ruleLabels)])].flatMap((id) => labels.get(id) ?? []);
    const retention = labelDisposition(row.date, row.touched, row.vip, applied);
    const warnings: string[] = [];
    if (new Set(actions.map(destination).filter(Boolean)).size > 1) warnings.push('Several folder actions match. The first folder action wins.');
    if ((move === 'trash' || move === 'junk') && (applied.some((label) => label.protected || label.keep_default) || protectedRule || row.vip)) {
      warnings.push('A protective label or VIP sender conflicts with this filter. The folder move happens before retention or classification protection.');
    }
    if (applied.some((label) => label.protected || label.keep_default) && applied.some((label) => (label.retention_days ?? 0) > 0)) {
      warnings.push('A keep label and a timed label both match. The keep label wins for label retention.');
    }
    if (bulk && actions.some(external)) warnings.push('Bulk runs apply folder, label and flag actions. Connector actions are only used on incoming mail.');
    if (classificationSkipped && ruleHits.length) warnings.push('The matched classification rules are skipped in the destination folder.');
    const outcome = [
      ...(move ? [`Move to ${folderName(move)}`] : []),
      ...(actions.some((a) => a.type === 'markRead') || (!classificationSkipped && ruleLabels.some((id) => labels.get(id)?.auto_mark_read)) ? ['Mark as read'] : []),
      ...(actions.some((a) => a.type === 'star') ? ['Star message'] : []),
      ...(!move && !bulk ? [retention.deleteAt ? `Label retention due ${new Date(retention.deleteAt).toISOString().slice(0, 10)}`
        : retention.reason ? `Keep · ${retention.reason}` : 'No timed label retention'] : []),
    ];
    return [{ id: `m${row.id}`, subject: row.subject, mailbox: row.account_email, steps, outcome, warnings }];
  });
  return { sampled: rows.length, matched: results.length, results };
}

export function register(app: FastifyInstance) {
  for (const kind of ['filters', 'rules'] as const) {
    app.post<{ Body: PreviewBody }>(`/api/${kind}/preview`, async (req, reply) => {
      try { return await preview(uid(req), req.body ?? {}, kind); }
      catch (error) {
        if (error instanceof InvalidPreview) return reply.code(400).send({ error: error.message });
        throw error;
      }
    });
  }
}
