import type { FastifyInstance } from 'fastify';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../config.ts';
import { importGmailTakeout, type TakeoutProgress } from '../import/gmailTakeout.ts';
import { broadcast } from '../ws.ts';
import { uid } from './util.ts';

interface ImportStatus extends TakeoutProgress {
  status: 'uploading' | 'importing' | 'done' | 'failed';
  error?: string;
}

export function register(app: FastifyInstance): void {
  const jobs = new Map<number, ImportStatus>();
  app.get('/api/accounts/gmail-takeout', async (req) => jobs.get(uid(req)) ?? null);
  app.post('/api/accounts/gmail-takeout', async (req, reply) => {
    const userId = uid(req);
    const previous = jobs.get(userId);
    if (previous?.status === 'uploading' || previous?.status === 'importing') {
      return reply.code(409).send({ error: 'A Gmail import is already in progress.' });
    }

    const job: ImportStatus = { status: 'uploading', accountId: null, imported: 0, duplicates: 0 };
    jobs.set(userId, job);
    let tempDir: string | undefined;
    try {
      const part = await req.file({ limits: { fileSize: 64 * 1024 ** 3, files: 1, fields: 2, fieldSize: 1024 } });
      const field = (key: string) => {
        const input = part?.fields[key];
        return input && !Array.isArray(input) && input.type === 'field' && typeof input.value === 'string'
          ? input.value.trim() : '';
      };
      const name = field('name');
      const email = field('email').toLowerCase();
      const extension = path.extname(part?.filename ?? '').toLowerCase();
      if (!part || !['.zip', '.mbox'].includes(extension) || !name || name.length > 150
        || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        part?.file.resume();
        jobs.delete(userId);
        return reply.code(400).send({ error: 'Enter an archive name, the Gmail address, and a Takeout ZIP or MBOX file.' });
      }

      tempDir = await mkdtemp(path.join(config.dataDir, 'gmail-takeout-'));
      const file = path.join(tempDir, 'input');
      await pipeline(part.file, createWriteStream(file, { mode: 0o600 }));
      if (part.file.truncated) {
        await rm(tempDir, { recursive: true, force: true });
        jobs.delete(userId);
        return reply.code(413).send({ error: 'Upload exceeds 64 GiB. Use smaller ZIP parts or MBOX files.' });
      }
      const directory = tempDir;
      job.status = 'importing';
      void (async () => {
        try {
          await importGmailTakeout(userId, name, email, file, extension === '.zip', job);
          job.status = 'done';
        } catch (error) {
          req.log.error({ err: error }, 'Gmail Takeout import failed');
          job.status = 'failed';
          job.error = error instanceof Error ? error.message : 'Gmail import failed.';
        } finally {
          broadcast({ type: 'stateChange' }, userId);
          await rm(directory, { recursive: true, force: true });
        }
      })().catch((error) => req.log.error({ err: error }, 'Gmail Takeout upload cleanup failed'));
      return reply.code(202).send(job);
    } catch (error) {
      jobs.delete(userId);
      if (tempDir) await rm(tempDir, { recursive: true, force: true });
      throw error;
    }
  });
}
