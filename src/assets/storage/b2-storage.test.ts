import { describe, expect, it, vi } from 'vitest';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { B2Storage, assetObjectKey } from './b2-storage.js';

const ref = {
  brandId: 'd3c46860-d740-48a8-bdaf-738fb712d496',
  assetId: 'd3c46860-d740-48a8-bdaf-738fb712d497',
  variant: 'original' as const,
};
const key = `brands/${ref.brandId}/assets/${ref.assetId}/original`;

describe('B2 storage', () => {
  it('constructs bounded keys from trusted identifiers only', () => {
    expect(assetObjectKey(ref)).toBe(key);
    expect(() => assetObjectKey({ ...ref, brandId: '../other' })).toThrow();
    expect(() =>
      assetObjectKey({ ...ref, variant: '../other' as never }),
    ).toThrow();
  });
  it('signs an object-scoped PUT with an enforced content-type header', async () => {
    const sign = vi.fn().mockResolvedValue('https://upload.invalid/signed');
    const storage = new B2Storage({} as S3Client, 'bucket', sign as never);
    expect(await storage.createUpload(ref, 'image/png', 300)).toEqual({
      url: 'https://upload.invalid/signed',
      method: 'PUT',
      headers: { 'content-type': 'image/png' },
      expiresIn: 300,
    });
    const [client, command, options] = sign.mock.calls[0];
    expect(client).toBeDefined();
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'bucket',
      Key: key,
      ContentType: 'image/png',
    });
    expect(options.expiresIn).toBe(300);
    expect(options.signableHeaders.has('content-type')).toBe(true);
    await expect(storage.createUpload(ref, 'image/png', 0)).rejects.toThrow();
  });
  it('presigns read-only GET and reports HEAD metadata without exposing credentials', async () => {
    const sign = vi.fn().mockResolvedValue('https://download.invalid/signed');
    const send = vi.fn().mockResolvedValue({
      ContentLength: 100,
      ContentType: 'image/png',
      ETag: 'etag',
      VersionId: 'v1',
    });
    const storage = new B2Storage(
      { send } as unknown as S3Client,
      'bucket',
      sign as never,
    );
    expect(await storage.head(ref)).toEqual({
      sizeBytes: 100,
      mimeType: 'image/png',
      etag: 'etag',
      versionId: 'v1',
    });
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
    expect(await storage.createReadUrl(ref, 'v1', 120)).toBe(
      'https://download.invalid/signed',
    );
    expect(sign.mock.calls[0][1]).toBeInstanceOf(GetObjectCommand);
    expect(sign.mock.calls[0][1].input.VersionId).toBe('v1');
    await expect(storage.createReadUrl(ref, '', 120)).rejects.toThrow();
  });
  it('returns null only for a missing object and propagates storage failures', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } })
      .mockRejectedValueOnce(new Error('network'));
    const storage = new B2Storage({ send } as unknown as S3Client, 'bucket');
    expect(await storage.head(ref)).toBeNull();
    await expect(storage.head(ref)).rejects.toThrow('network');
  });
  it('reads a specific immutable version for server-side processing', async () => {
    const send = vi.fn().mockResolvedValue({ ContentLength: 3, Body: 'body' });
    const storage = new B2Storage({ send } as unknown as S3Client, 'bucket');
    await expect(
      storage.openRead(ref, 'verified-version'),
    ).resolves.toMatchObject({ ContentLength: 3 });
    expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
    expect(send.mock.calls[0][0].input).toMatchObject({
      Bucket: 'bucket',
      Key: key,
      VersionId: 'verified-version',
    });
    await expect(storage.openRead(ref, '')).rejects.toThrow(
      'Invalid object version',
    );
  });
  it('stores a server-generated derivative and requires a version ID', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ VersionId: 'derived-v1' })
      .mockResolvedValueOnce({});
    const storage = new B2Storage({ send } as unknown as S3Client, 'bucket');
    const derivative = { ...ref, variant: 'thumbnail' as const };
    await expect(
      storage.putDerivative(derivative, Buffer.from('abc'), 'image/webp'),
    ).resolves.toBe('derived-v1');
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: 'bucket',
      Key: `brands/${ref.brandId}/assets/${ref.assetId}/thumbnail`,
      ContentType: 'image/webp',
    });
    await expect(
      storage.putDerivative(derivative, Buffer.from('abc'), 'image/webp'),
    ).rejects.toThrow('version');
    await expect(
      storage.putDerivative(ref, Buffer.from('abc'), 'image/webp'),
    ).rejects.toThrow();
  });
  it('deletes every exact-key version and marker, but never a prefix-matching neighbour', async () => {
    // Match the asynchronous dependency contract. skipcq: JS-0116
    const send = vi.fn(async (command: unknown) => {
      if (command instanceof ListObjectVersionsCommand)
        return {
          Versions: [
            { Key: key, VersionId: 'v1' },
            { Key: `${key}-other`, VersionId: 'other' },
          ],
          DeleteMarkers: [{ Key: key, VersionId: 'm1' }],
          IsTruncated: false,
        };
      if (command instanceof DeleteObjectCommand) return {};
      throw new Error('Unexpected command');
    });
    const storage = new B2Storage({ send } as unknown as S3Client, 'bucket');
    await storage.deleteAllVersions(ref);
    const deleted = send.mock.calls
      .map(([command]) => command)
      .filter((command) => command instanceof DeleteObjectCommand);
    expect(
      deleted.map((command) => (command as DeleteObjectCommand).input),
    ).toEqual([
      { Bucket: 'bucket', Key: key, VersionId: 'v1' },
      { Bucket: 'bucket', Key: key, VersionId: 'm1' },
    ]);
  });
  it('collects all pages before deleting and propagates deletion failures', async () => {
    // Match the asynchronous dependency contract. skipcq: JS-0116
    const send = vi.fn(async (command: unknown) => {
      if (command instanceof ListObjectVersionsCommand) {
        if (!command.input.KeyMarker)
          return {
            Versions: [{ Key: key, VersionId: 'v1' }],
            IsTruncated: true,
            NextKeyMarker: key,
            NextVersionIdMarker: 'v1',
          };
        return {
          Versions: [{ Key: key, VersionId: 'v2' }],
          IsTruncated: false,
        };
      }
      if (
        command instanceof DeleteObjectCommand &&
        command.input.VersionId === 'v2'
      )
        throw new Error('delete failed');
      return {};
    });
    const storage = new B2Storage({ send } as unknown as S3Client, 'bucket');
    await expect(storage.deleteAllVersions(ref)).rejects.toThrow(
      'delete failed',
    );
    expect(send.mock.calls[0][0]).toBeInstanceOf(ListObjectVersionsCommand);
    expect(send.mock.calls[1][0]).toBeInstanceOf(ListObjectVersionsCommand);
    expect(send.mock.calls[2][0]).toBeInstanceOf(DeleteObjectCommand);
  });
  it('refuses insecure B2 endpoints before creating a client', () => {
    expect(() =>
      B2Storage.create({
        endpoint: 'http://example.test',
        region: 'us-east-005',
        bucket: 'bucket',
        accessKeyId: 'id',
        secretAccessKey: 'secret',
      }),
    ).toThrow('Invalid B2 configuration');
  });
});
