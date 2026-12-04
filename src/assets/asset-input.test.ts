import { describe, expect, it } from 'vitest';
import { parseAssetUpload } from './asset-input.js';

describe('asset upload validation', () => {
  it('accepts bounded JPEG, PNG and WebP image assets', () => {
    expect(
      parseAssetUpload({
        filename: 'photo.png',
        mimeType: 'image/png',
        type: 'IMAGE',
        sizeBytes: 100,
      }),
    ).toEqual({
      filename: 'photo.png',
      mimeType: 'image/png',
      type: 'IMAGE',
      sizeBytes: 100,
    });
  });
  it('rejects arbitrary paths, unsupported types, mismatched MIME types and oversized uploads', () => {
    expect(() =>
      parseAssetUpload({
        filename: '../secret',
        mimeType: 'image/png',
        type: 'IMAGE',
        sizeBytes: 100,
      }),
    ).toThrow();
    expect(() =>
      parseAssetUpload({
        filename: 'movie.mp4',
        mimeType: 'video/mp4',
        type: 'VIDEO',
        sizeBytes: 100,
      }),
    ).toThrow();
    expect(() =>
      parseAssetUpload({
        filename: 'photo.jpg',
        mimeType: 'image/png',
        type: 'IMAGE',
        sizeBytes: 100,
      }),
    ).toThrow();
    expect(() =>
      parseAssetUpload({
        filename: 'photo.png',
        mimeType: 'image/png',
        type: 'IMAGE',
        sizeBytes: 999999999,
      }),
    ).toThrow();
  });
});
