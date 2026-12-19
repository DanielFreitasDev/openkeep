import type { Config } from '../config.js';
import { DiskStorage } from './storage-disk.js';
import { S3Storage } from './storage-s3.js';
import type { Storage } from './storage-types.js';

export type {
  ListedObject,
  Storage,
  StorageArea,
  StoredObject,
} from './storage-types.js';
export { newStorageKey } from './storage-types.js';

export function createStorage(config: Config): Storage {
  const disk = new DiskStorage(config.storageDirAbs);
  if (config.STORAGE_DRIVER === 's3') {
    if (!config.s3) throw new Error('STORAGE_DRIVER=s3 needs S3_BUCKET');
    return new S3Storage(config.s3, disk);
  }
  return disk;
}
