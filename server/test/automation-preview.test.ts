import { expect, it } from 'vitest';
import { makeAccount, makeMailbox, makeUser, ingest, rawEmail, resetDb } from './helpers.ts';
import { makeApp, login, resetLimiters } from './app.ts';
import { one } from '../src/db.ts';

it('previews drafts and conflicts in order without changing rules, mail or jobs', async () => {
  await resetDb();
  resetLimiters();
  const owner = await makeUser('owner@example.test');
  const other = await makeUser('other@example.test');
  for (const userId of [owner, other]) {
    const account = await makeAccount(`account${userId}@example.test`, { userId });
    const box = await makeMailbox(account, 'INBOX', 'inbox');
    await ingest(account, box, rawEmail({ from: 'vendor@example.test', to: 'user@example.test',
      subject: userId === owner ? 'Invoice 3' : 'Invoice private' }));
  }
  const app = await makeApp();
  try {
    const cookie = await login(app, 'owner@example.test');
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { cookie } });
    const label = (await post('/api/labels', { name: 'Protected', protected: true })).json().id;
    const storedRule = { matchField: 'subject_contains', matchValue: 'invoice', action: 'label', labelId: label, stop: true, ord: 10 };
    expect((await post('/api/rules', storedRule)).statusCode).toBe(200);
    const condition = { field: 'subject', op: 'contains', value: 'invoice' };
    const storedFilter = (await post('/api/filters', { name: 'First folder', conditions: [condition], actions: [{ type: 'delete' }], sort: 10 })).json();
    const snapshot = () => one(`SELECT (SELECT COUNT(*) FROM rules) AS rules, (SELECT SUM(hit_count) FROM rules) AS hits,
      (SELECT COUNT(*) FROM filters) AS filters, (SELECT COUNT(*) FROM message_labels) AS labels,
      (SELECT COUNT(*) FROM jobs) AS jobs, (SELECT SUM(mailbox_id) FROM messages) AS folders`);
    const before = await snapshot();
    const simulated = await post('/api/filters/preview', { filter: { name: 'Draft move', sort: 20, enabled: false,
      conditions: [condition], actions: [{ type: 'move', value: 'archive' }], stop: true } });
    expect(simulated.statusCode).toBe(200);
    const { results, sampled } = simulated.json();
    expect(sampled).toBe(1);
    expect(results[0].subject).toBe('Invoice 3');
    expect(results[0].steps.map((step: { name: string }) => step.name)).toEqual(['First folder', 'Draft move']);
    expect(results[0].outcome).toContain('Move to Bin');
    expect(results[0].warnings).toEqual(expect.arrayContaining([expect.stringContaining('first folder action'), expect.stringContaining('protective label')]));

    const runOne = await post('/api/filters/preview', { bulkFilterId: storedFilter.id });
    expect(runOne.json().results[0].steps).toHaveLength(1);
    const preview = await post('/api/rules/preview', { rule: { ...storedRule, action: 'ai', ord: 5, enabled: false } });
    expect(preview.json().results[0].steps).toEqual([{ name: 'Rule · subject_contains invoice', actions: ['Pass guidance to the classifier'], stop: true }]);
    expect(await snapshot()).toEqual(before);
  } finally {
    await app.close();
  }
});
