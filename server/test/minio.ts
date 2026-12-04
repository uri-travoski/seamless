import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import type { S3Config } from '../src/s3.ts';

export async function provisionTestBucket(cfg: S3Config): Promise<void> {
  const client = new S3Client({
    endpoint: cfg.endpoint, region: cfg.region, forcePathStyle: cfg.forcePathStyle,
    credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
  });
  try {
    await client.send(new CreateBucketCommand({ Bucket: cfg.bucket }));
  } catch (err) {
    if ((err as Error)?.name !== 'BucketAlreadyOwnedByYou') throw err;
  } finally {
    client.destroy();
  }
}
