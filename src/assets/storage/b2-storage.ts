import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const variants = ['original', 'thumbnail', 'small', 'medium', 'large'] as const;
export type AssetObjectVariant = (typeof variants)[number];
export interface AssetObjectRef {
  brandId: string;
  assetId: string;
  variant: AssetObjectVariant;
}
export interface B2StorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Parse and restrict the endpoint before it can receive storage credentials. */
function parseStorageEndpoint(config: B2StorageConfig): URL {
  try {
    return new URL(config.endpoint);
  } catch {
    throw new Error('Invalid B2 endpoint');
  }
}

/** Ensure the storage endpoint is HTTPS and does not embed credentials or query data. */
function validateStorageConfig(endpoint: URL, config: B2StorageConfig): void {
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !config.region ||
    !config.accessKeyId ||
    !config.secretAccessKey
  )
    throw new Error('Invalid B2 configuration');
}

/** Check an identifier before including it in a storage object key. */
function isAssetIdentifier(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** Object references must come from an authorized database record, never a client path. */
export function assetObjectKey(ref: AssetObjectRef): string {
  if (
    !ref ||
    !isAssetIdentifier(ref.brandId) ||
    !isAssetIdentifier(ref.assetId) ||
    !variants.includes(ref.variant)
  )
    throw new Error('Invalid asset object reference');
  return `brands/${ref.brandId.toLowerCase()}/assets/${ref.assetId.toLowerCase()}/${ref.variant}`;
}

/** Restrict signed URL lifetimes to the accepted range. */
function validateExpiry(seconds: number): void {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600)
    throw new Error('Invalid signed URL lifetime');
}
/** Reject empty, oversized or control-character object versions. */
function validateVersion(versionId: string): void {
  if (
    typeof versionId !== 'string' ||
    !versionId ||
    versionId.length > 1024 ||
    Array.from(versionId).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    throw new Error('Invalid object version');
}

/** Reject original objects, empty data and unsupported derived image types. */
function validateDerivative(
  ref: AssetObjectRef,
  data: Buffer,
  mimeType: string,
): void {
  if (
    ref.variant === 'original' ||
    !Buffer.isBuffer(data) ||
    !data.length ||
    data.length > 20 * 1024 * 1024 ||
    mimeType !== 'image/webp'
  )
    throw new Error('Invalid derivative');
}

/** Recognize a missing object without hiding other storage failures. */
function isObjectNotFound(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === 'object' &&
    '$metadata' in error &&
    (error as { $metadata?: { httpStatusCode?: number } }).$metadata
      ?.httpStatusCode === 404,
  );
}

/** Collect versions only for the exact object key, never its neighbours. */
function collectExactVersionIds(
  items: Array<{ Key?: string; VersionId?: string }>,
  key: string,
  versions: Set<string>,
): void {
  for (const item of items) {
    if (item.Key !== key) continue;
    if (!item.VersionId)
      throw new Error('Storage returned an object without a version ID');
    versions.add(item.VersionId);
  }
}

export class B2Storage {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly sign: typeof getSignedUrl = getSignedUrl,
  ) {
    if (typeof bucket !== 'string' || !bucket.trim())
      throw new Error('Invalid storage bucket');
  }

  /** Build the S3-compatible client after validating connection settings. */
  static create(config: B2StorageConfig): B2Storage {
    const endpoint = parseStorageEndpoint(config);
    validateStorageConfig(endpoint, config);
    const client = new S3Client({
      endpoint: endpoint.toString(),
      region: config.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
    return new B2Storage(client, config.bucket);
  }

  /** Create a time-limited upload URL for a validated object reference. */
  async createUpload(ref: AssetObjectRef, mimeType: string, expiresIn = 300) {
    const key = assetObjectKey(ref);
    validateExpiry(expiresIn);
    if (
      typeof mimeType !== 'string' ||
      mimeType.length > 255 ||
      !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(mimeType)
    )
      throw new Error('Invalid MIME type');
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: mimeType,
    });
    const url = await this.sign(this.client, command, {
      expiresIn,
      signableHeaders: new Set(['content-type']),
    });
    return {
      url,
      method: 'PUT' as const,
      headers: { 'content-type': mimeType },
      expiresIn,
    };
  }

  /** Create a time-limited read URL for one exact object version. */
  // Preserve promise rejections for synchronous validation or storage errors. skipcq: JS-0116
  async createReadUrl(
    ref: AssetObjectRef,
    versionId: string,
    expiresIn = 300,
  ): Promise<string> {
    const key = assetObjectKey(ref);
    validateExpiry(expiresIn);
    validateVersion(versionId);
    return this.sign(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        VersionId: versionId,
      }),
      { expiresIn },
    );
  }

  /** Internal consumer: inspect length and enforce a bounded read before processing. */
  // Preserve promise rejections for synchronous validation or storage errors. skipcq: JS-0116
  async openRead(ref: AssetObjectRef, versionId: string, signal?: AbortSignal) {
    const key = assetObjectKey(ref);
    validateVersion(versionId);
    return this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        VersionId: versionId,
      }),
      { abortSignal: signal },
    );
  }

  /** Store an allowed derivative and return its validated object version. */
  async putDerivative(
    ref: AssetObjectRef,
    data: Buffer,
    mimeType: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const key = assetObjectKey(ref);
    validateDerivative(ref, data, mimeType);
    const result = await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: mimeType,
        Body: data,
      }),
      { abortSignal: signal },
    );
    if (!result.VersionId)
      throw new Error('Storage did not return a derivative version');
    validateVersion(result.VersionId);
    return result.VersionId;
  }

  /** Read object metadata, returning null only when the object is missing. */
  async head(ref: AssetObjectRef): Promise<{
    sizeBytes: number | undefined;
    mimeType: string | undefined;
    etag: string | undefined;
    versionId: string | undefined;
  } | null> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: assetObjectKey(ref),
        }),
      );
      return {
        sizeBytes: result.ContentLength,
        mimeType: result.ContentType,
        etag: result.ETag,
        versionId: result.VersionId,
      };
    } catch (error) {
      if (isObjectNotFound(error)) return null;
      throw error;
    }
  }

  /** Collect exact-key versions before deleting any page of results. */
  private async listExactVersions(
    key: string,
    signal?: AbortSignal,
    checkpoint?: () => Promise<void>,
  ): Promise<Set<string>> {
    let keyMarker: string | undefined;
    let versionIdMarker: string | undefined;
    const versions = new Set<string>();
    let hasMore = true;
    while (hasMore) {
      await checkpoint?.();
      const page = await this.client.send(
        new ListObjectVersionsCommand({
          Bucket: this.bucket,
          Prefix: key,
          KeyMarker: keyMarker,
          VersionIdMarker: versionIdMarker,
        }),
        { abortSignal: signal },
      );
      collectExactVersionIds(
        [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])],
        key,
        versions,
      );
      if (!page.IsTruncated) {
        hasMore = false;
        continue;
      }
      if (
        !page.NextKeyMarker ||
        !page.NextVersionIdMarker ||
        (page.NextKeyMarker === keyMarker &&
          page.NextVersionIdMarker === versionIdMarker)
      )
        throw new Error('Invalid storage pagination');
      keyMarker = page.NextKeyMarker;
      versionIdMarker = page.NextVersionIdMarker;
    }
    return versions;
  }

  /** The caller must block uploads and retry cleanup after presigned PUT expiry. */
  async deleteAllVersions(
    ref: AssetObjectRef,
    signal?: AbortSignal,
    checkpoint?: () => Promise<void>,
  ): Promise<void> {
    const key = assetObjectKey(ref);
    const versions = await this.listExactVersions(key, signal, checkpoint);
    for (const versionId of versions) {
      await checkpoint?.();
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
          VersionId: versionId,
        }),
        { abortSignal: signal },
      );
    }
  }

  /** Release the storage client resources. */
  close(): void {
    this.client.destroy();
  }
  /** Release the storage client during application shutdown. */
  onApplicationShutdown(): void {
    this.close();
  }
}
