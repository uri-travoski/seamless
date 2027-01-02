import { expect, it, vi } from 'vitest';
import { resetDb, makeAccount, makeMailbox, makeUser, ingest, rawEmail, TEST_USER } from './helpers.ts';
import * as providers from '../src/ai/client.ts';
import * as ai from '../src/classify/ai.ts';
import { one, run } from '../src/db.ts';
import { previewRetention } from '../src/classify/retention.ts';
import { queryEmails } from '../src/mail/store.ts';
import { login, makeApp } from './app.ts';

it('previews only owned cleanup candidates and keeps notes private', async () => {
  await resetDb();
  const acct = await makeAccount('team@example.test');
  const inbox = await makeMailbox(acct, 'INBOX', 'inbox');
  const trash = await makeMailbox(acct, 'Trash', 'trash');
  for (const subject of ['Move', 'Purge', 'Leave']) {
    await ingest(acct, subject === 'Purge' ? trash : inbox, rawEmail({ subject, from:'client@example.test', to:'team@example.test' }));
  }
  const id = (await one<{id:number}>("SELECT id FROM messages WHERE subject = 'Move'"))!.id;
  await run("UPDATE messages SET disposition='delete', delete_at = 1 WHERE subject = 'Move'");
  await run("UPDATE messages SET trashed_at = 1 WHERE subject = 'Purge'");
  const other = await makeUser('other@example.test');
  const preview = await previewRetention(TEST_USER);
  expect(preview.move.map(m => m.subject)).toEqual(['Move']);
  expect(preview.purge.map(m => m.subject)).toEqual(['Purge']);
  expect((await previewRetention(other)).move).toEqual([]);
  expect((await previewRetention(TEST_USER)).purge).toEqual(preview.purge);
  const notes = () => queryEmails(TEST_USER, { filter:{text:'has:note'}, limit:20, position:0 });
  const insert = (uid:number) => run('INSERT INTO notes(user_id,email_id,body,updated_at) VALUES (?,?,?,?)',[uid,'m'+id,'private',Date.now()]);
  await insert(other);
  expect((await notes()).ids).toEqual([]);
  await insert(TEST_USER);
  expect((await notes()).ids).toEqual(['m'+id]);
  const app = await makeApp();
  const cookie = await login(app);
  const response = await app.inject({method:'POST',url:'/api/processor-notes/preview',headers:{cookie},payload:{emailId:'m'+id}});
  expect(response.json()).toMatchObject({available:false,samples:[]});
  const otherAccount = await makeAccount('other@example.test', { userId: other });
  const otherBin = await makeMailbox(otherAccount, 'Trash', 'trash');
  await ingest(otherAccount, otherBin, rawEmail({subject: 'Unrelated', from:'sender@example.test', to:'other@example.test'}));
  await run("UPDATE messages SET trashed_at = 1 WHERE subject = 'Unrelated'");
  expect((await previewRetention(other)).purge).toHaveLength(1);
  const sweep = await app.inject({method:'POST',url:'/api/retention/sweep',headers:{cookie}});
  expect(sweep.json()).toEqual({dryRun:2, trashed:0, purged:0});
  await app.close();
});

it('compares recent messages with the selected embedding model without teaching a rule', async () => {
  await resetDb();
  const account = await makeAccount('team@example.test');
  const inbox = await makeMailbox(account, 'INBOX', 'inbox');
  await run("INSERT INTO labels(user_id, name, color, description) VALUES (?, 'Finance', '#ff0000', 'Invoices')", [TEST_USER]);
  for (const subject of ['Source', 'Match', 'Different', 'Other model']) {
    await ingest(account, inbox, rawEmail({ subject, from: 'client@example.test', to: 'team@example.test', date: new Date().toUTCString() }));
  }
  await run(`INSERT INTO email_vectors(message_id,user_id,label_id,dim,embedding,created_at,model)
    SELECT m.id, m.user_id, l.id, 2, (CASE WHEN m.subject = 'Different' THEN '[0,1]' ELSE '[1,0]' END)::vector, ?,
      CASE WHEN m.subject = 'Other model' THEN 'old' ELSE 'current' END
    FROM messages m JOIN labels l ON l.user_id = m.user_id AND l.name = 'Finance'`, [Date.now()]);
  const source = await one<{id:number}>("SELECT id FROM messages WHERE subject = 'Source'");
  const app = await makeApp();
  try {
    const cookie = await login(app);
    vi.spyOn(providers, 'getTaskProvider').mockResolvedValue({id:1, name:'Mock', baseUrl:'', apiKey:'', model:'current'});
    vi.spyOn(ai, 'embedText').mockResolvedValue([1,0]);
    const response = await app.inject({method:'POST',url:'/api/processor-notes/preview',headers:{cookie},payload:{emailId:'m'+source!.id}});
    expect(response.json()).toMatchObject({available:true, samples:[{subject:'Match',matched:true},{subject:'Different',matched:false}]});
  } finally {
    vi.restoreAllMocks();
    await app.close();
  }
});
