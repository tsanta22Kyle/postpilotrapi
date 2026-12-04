import { BadRequestException } from '@nestjs/common';
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
export type SupportedAssetType = 'IMAGE' | 'LOGO' | 'ILLUSTRATION';
export interface AssetUploadInput {
  filename: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  type: SupportedAssetType;
  sizeBytes: number;
}
export function parseAssetUpload(input: unknown): AssetUploadInput {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid asset upload');
  const data = input as Record<string, unknown>;
  if (
    Object.keys(data).some(
      (key) => !['filename', 'mimeType', 'type', 'sizeBytes'].includes(key),
    ) ||
    typeof data.filename !== 'string' ||
    data.filename.length < 1 ||
    data.filename.length > 255 ||
    /[/\\]/.test(data.filename) ||
    data.filename === '.' ||
    data.filename === '..' ||
    data.filename
      .split('')
      .some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    typeof data.type !== 'string' ||
    !['IMAGE', 'LOGO', 'ILLUSTRATION'].includes(data.type) ||
    typeof data.mimeType !== 'string' ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(data.mimeType) ||
    !Number.isSafeInteger(data.sizeBytes) ||
    (data.sizeBytes as number) < 1 ||
    (data.sizeBytes as number) > MAX_ASSET_BYTES
  )
    throw new BadRequestException('Invalid or unsupported asset upload');
  const allowed =
    data.mimeType === 'image/png'
      ? /\.png$/i
      : data.mimeType === 'image/jpeg'
        ? /\.jpe?g$/i
        : /\.webp$/i;
  if (!allowed.test(data.filename))
    throw new BadRequestException('Filename and MIME type must match');
  return data as unknown as AssetUploadInput;
}
