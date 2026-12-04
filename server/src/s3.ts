import { S3Client, PutObjectCommand, GetObjectCommand, HeadBucketCommand, DeleteObjectCommand, ListObjectsV2Command, HeadObjectCommand } from '@aws-sdk/client-s3';
import { config } from './config.ts';

/** The blob operations the app needs. S3/R2 in production; the tests swap in an
 *  in-memory implementation so a round-trip needs no bucket. */
export interface BlobStore {
  put(key: string, body: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  list(prefix: string): Promise<string[]>;
  del(key: string): Promise<void>;
  /** Size in bytes, or null when the object does not exist. Optional: the in-memory test store falls back to get(). */
  head?(key: string): Promise<number | null>;
  /** Like list(), with size and last-modified (epoch ms). Optional: used by the orphan-file finder (T10.3). */
  listInfo?(prefix: string): Promise<{ key: string; size: number; modified: number }[]>;
}

export interface S3Config {
  endpoint: string; region: string; bucket: string;
  accessKey: string; secretKey: string; forcePathStyle: boolean;
  /** Optional key prefix applied to every operation (used to read mail from the backup mirror). */
  keyPrefix?: string;
}

export type Store = BlobStore & { bucket: string; headBucket(): Promise<void> };

export function validateS3Endpoint(value: string): string {
  const endpoint = value.trim();
  const scheme = endpoint.match(/^https?:\/\//i)?.[0];
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (!scheme || endpoint.slice(scheme.length).includes('://') ||
      !url?.hostname || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid S3 endpoint. Enter one complete HTTP or HTTPS URL, for example https://s3.us-west-004.backblazeb2.com.');
  }
  return endpoint;
}

export function makeStore(cfg: S3Config): Store {
  let client: S3Client | undefined;
  function getClient(): S3Client {
    if (client) return client;
    client = new S3Client({
      endpoint: validateS3Endpoint(cfg.endpoint),
      region: cfg.region,
      forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
    });
    return client;
  }

  const kp = cfg.keyPrefix ?? '';
  const base: Store = {
    bucket: cfg.bucket,

    async headBucket() {
      try {
        await getClient().send(new HeadBucketCommand({ Bucket: cfg.bucket }));
      } catch (cause) {
        const error = cause as { $metadata?: { httpStatusCode?: number }; code?: string; message?: string };
        const status = error?.$metadata?.httpStatusCode;
        let detail = error?.message ?? String(cause);
        if (status === 404) detail = 'Bucket not found. Check the existing bucket name, endpoint, and region. Backblaze B2 requires the bucket name.';
        else if (status === 401 || status === 403) detail = 'Access denied. Check the application key and its permissions for this bucket.';
        else if (error?.code === 'EAI_AGAIN' || error?.code === 'ENOTFOUND') detail = `DNS lookup failed. Check the S3 endpoint and the container’s DNS settings (${detail}).`;
        throw new Error(`S3 bucket "${cfg.bucket}": ${detail}`, { cause });
      }
    },

    async put(key, body, contentType = 'message/rfc822') {
      await getClient().send(new PutObjectCommand({ Bucket: cfg.bucket, Key: key, Body: body, ContentType: contentType }));
    },

    async get(key) {
      const res = await getClient().send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    },

    async del(key) {
      await getClient().send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
    },

    async head(key) {
      try {
        const r = await getClient().send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
        return Number(r.ContentLength ?? 0);
      } catch (err: any) {
        if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') return null;
        throw err;
      }
    },

    /** Paged, so a bucket holding years of mail still enumerates a prefix fully. */
    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const res = await getClient().send(new ListObjectsV2Command({
          Bucket: cfg.bucket, Prefix: prefix, ContinuationToken: token,
        }));
        for (const o of res.Contents ?? []) if (o.Key) keys.push(o.Key);
        token = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },

    async listInfo(prefix) {
      const out: { key: string; size: number; modified: number }[] = [];
      let token: string | undefined;
      do {
        const res = await getClient().send(new ListObjectsV2Command({ Bucket: cfg.bucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of res.Contents ?? []) if (o.Key) out.push({ key: o.Key, size: Number(o.Size ?? 0), modified: o.LastModified ? o.LastModified.getTime() : Date.now() });
        token = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return out;
    },
  };
  return kp ? withKeyPrefix(base, kp) : base;
}

/** Wraps a store so every key is transparently under `prefix`. */
export function withKeyPrefix<T extends BlobStore>(inner: T, prefix: string): T {
  return {
    ...inner,
    put: (k, b, ct) => inner.put(prefix + k, b, ct),
    get: (k) => inner.get(prefix + k),
    del: (k) => inner.del(prefix + k),
    head: inner.head ? (k: string) => inner.head!(prefix + k) : undefined,
    list: async (p) => (await inner.list(prefix + p)).map((k) => k.slice(prefix.length)),
    listInfo: inner.listInfo ? async (p: string) => (await inner.listInfo!(prefix + p)).map((o) => ({ ...o, key: o.key.slice(prefix.length) })) : undefined,
  };
}

/** Mail blobs (.eml archive) and database backups are separate stores, so backups can live
 *  in another bucket — or another provider — from the mail they protect. They collapse to
 *  the same bucket when no S3_BACKUP_* vars are set.
 *
 *  The mail store is REPOINTABLE at runtime: a restore brings the mail-bucket config back
 *  inside the backup, and the running server has to start reading blobs from wherever that
 *  says — without a restart, since the restore happens through the web UI. */
let mailCfg: S3Config = { ...config.s3 };
let mail = makeStore(mailCfg);

export function mailStoreConfig(): S3Config { return { ...mailCfg }; }

/** Where the mail lives, minus the credentials — safe to log, show, or put in a manifest. */
export function mailStoreLocation(): { endpoint: string; region: string; bucket: string; forcePathStyle: boolean } {
  const { endpoint, region, bucket, forcePathStyle } = mailCfg;
  return { endpoint, region, bucket, forcePathStyle };
}

export function setMailStore(cfg: S3Config): void {
  mailCfg = { ...cfg };
  mail = makeStore(mailCfg);
  backupSharesMailBucket = computeShared();
}

/** Indirect on purpose: every caller below re-reads `mail`, so repointing the store takes
 *  effect immediately for code that imported these helpers at module load. */
export const mailStore: BlobStore & { bucket: string; headBucket(): Promise<void> } = {
  get bucket() { return mailCfg.bucket; },
  headBucket: () => mail.headBucket(),
  put: (k, b, ct) => mail.put(k, b, ct),
  get: (k) => mail.get(k),
  list: (p) => mail.list(p),
  del: (k) => mail.del(k),
  listInfo: (p) => (mail.listInfo ? mail.listInfo(p) : Promise.reject(new Error('this storage cannot list object ages'))),
};

/** The backup store is repointable too (a `storage_targets` row with role='backup'). */
let backupCfg: S3Config = { ...config.s3Backup };
let backup = makeStore(backupCfg);

export function backupStoreConfig(): S3Config { return { ...backupCfg }; }
export function setBackupStore(cfg: S3Config): void {
  backupCfg = { ...cfg };
  backup = makeStore(backupCfg);
  backupSharesMailBucket = computeShared();
}

export const backupStore: BlobStore & { bucket: string; headBucket(): Promise<void> } = {
  get bucket() { return backupCfg.bucket; },
  headBucket: () => backup.headBucket(),
  put: (k, b, ct) => backup.put(k, b, ct),
  get: (k) => backup.get(k),
  list: (p) => backup.list(p),
  del: (k) => backup.del(k),
};

const computeShared = () => backupCfg.bucket === mailCfg.bucket && backupCfg.endpoint === mailCfg.endpoint;
/** Same bucket + endpoint means one store is doing both jobs (the default). */
export let backupSharesMailBucket = computeShared();

export async function checkStorageBuckets(): Promise<void> {
  const checks = [{ role: 'Mail', check: mailStore.headBucket() }];
  if (!backupSharesMailBucket || backupCfg.accessKey !== mailCfg.accessKey || backupCfg.secretKey !== mailCfg.secretKey ||
      backupCfg.region !== mailCfg.region || backupCfg.forcePathStyle !== mailCfg.forcePathStyle) {
    checks.push({ role: 'Backup', check: backupStore.headBucket() });
  }
  const results = await Promise.allSettled(checks.map(({ check }) => check));
  results.forEach((result, i) => {
    if (result.status === 'rejected') console.error(`${checks[i]!.role} storage unavailable: ${result.reason?.message ?? result.reason}`);
  });
}

// mail-blob helpers used across ingest/send/safe-delete
export const putBlob: BlobStore['put'] = (k, b, ct) => mail.put(k, b, ct);
export const getBlob: BlobStore['get'] = (k) => mail.get(k);
export const deleteBlob: BlobStore['del'] = (k) => mail.del(k);
export const listKeys: BlobStore['list'] = (p) => mail.list(p);

/** @deprecated use `mailStore`; kept so existing imports keep meaning the mail bucket. */
export const s3Store: BlobStore = mailStore;
