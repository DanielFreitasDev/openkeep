import { randomUUID } from 'node:crypto';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { GenericContainer, Wait } from 'testcontainers';
import type { S3Config } from '../src/config.js';

/**
 * An S3-compatible server for the tests that need a real one.
 *
 * MinIO's own images are no longer published (Docker Hub `minio/minio` and
 * `quay.io/minio/minio` no longer pull), so the default is Chainguard's rebuild of
 * MinIO from its upstream source: `cgr.dev/chainguard/minio:latest`, anonymous pull,
 * the same `minio server` binary. Override with OPENKEEP_TEST_S3_IMAGE for another
 * MinIO build, or point the tests at a server that already runs with
 * OPENKEEP_TEST_S3_ENDPOINT (+ OPENKEEP_TEST_S3_ACCESS_KEY / _SECRET_KEY), which
 * is then used as it is. See docs/DEPLOYMENT.md ("Running the S3 tests").
 */
export const S3_TEST_IMAGE =
  process.env.OPENKEEP_TEST_S3_IMAGE ?? 'cgr.dev/chainguard/minio:latest';

const ACCESS_KEY = 'openkeep-test';
const SECRET_KEY = 'openkeep-test-secret';

export interface S3TestServer {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** What server answered: image name, or "external". */
  label: string;
  /** A new empty bucket, with the S3Config that points at it. */
  newBucket: (prefix?: string) => Promise<S3Config>;
  stop: () => Promise<void>;
}

export async function startS3Server(): Promise<S3TestServer> {
  const external = process.env.OPENKEEP_TEST_S3_ENDPOINT;
  let endpoint: string;
  let accessKeyId = ACCESS_KEY;
  let secretAccessKey = SECRET_KEY;
  let stop = async () => {};
  let label = 'external';
  if (external) {
    endpoint = external;
    accessKeyId = process.env.OPENKEEP_TEST_S3_ACCESS_KEY ?? accessKeyId;
    secretAccessKey = process.env.OPENKEEP_TEST_S3_SECRET_KEY ?? secretAccessKey;
  } else {
    const container = await new GenericContainer(S3_TEST_IMAGE)
      .withExposedPorts(9000)
      .withEnvironment({ MINIO_ROOT_USER: accessKeyId, MINIO_ROOT_PASSWORD: secretAccessKey })
      .withCommand(['server', '/data'])
      .withWaitStrategy(Wait.forHttp('/minio/health/ready', 9000))
      .start();
    endpoint = `http://${container.getHost()}:${container.getMappedPort(9000)}`;
    stop = async () => {
      await container.stop();
    };
    label = S3_TEST_IMAGE;
  }

  const admin = new S3Client({
    endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    label,
    newBucket: async (keyPrefix = '') => {
      const bucket = `ok-${randomUUID().slice(0, 12)}`;
      await admin.send(new CreateBucketCommand({ Bucket: bucket }));
      return {
        endpoint,
        region: 'us-east-1',
        bucket,
        credentials: { accessKeyId, secretAccessKey },
        forcePathStyle: true,
        keyPrefix,
      };
    },
    stop: async () => {
      admin.destroy();
      await stop();
    },
  };
}

/** The env a config built from this bucket would come from, for `createTestApp`. */
export function s3Env(cfg: S3Config, driver: 'disk' | 's3' = 's3'): Record<string, string> {
  return {
    STORAGE_DRIVER: driver,
    S3_ENDPOINT: cfg.endpoint ?? '',
    S3_REGION: cfg.region,
    S3_BUCKET: cfg.bucket,
    S3_ACCESS_KEY_ID: cfg.credentials?.accessKeyId ?? '',
    S3_SECRET_ACCESS_KEY: cfg.credentials?.secretAccessKey ?? '',
    S3_FORCE_PATH_STYLE: String(cfg.forcePathStyle),
    S3_KEY_PREFIX: cfg.keyPrefix,
  };
}
