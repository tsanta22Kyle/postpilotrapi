import { BadRequestException } from '@nestjs/common';
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
export type SupportedAssetType = 'IMAGE' | 'LOGO' | 'ILLUSTRATION';
export interface AssetUploadInput {
  filename: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  type: SupportedAssetType;
  sizeBytes: number;
}

const filenameExtensions: Record<AssetUploadInput['mimeType'], RegExp> = {
  'image/png': /\.png$/i,
  'image/jpeg': /\.jpe?g$/i,
  'image/webp': /\.webp$/i,
};
/** Check that an upload name is a single, printable file name. */
function isValidFilename(filename: unknown): filename is string {
  return (
    typeof filename === 'string' &&
    filename.length >= 1 &&
    filename.length <= 255 &&
    !/[/\\]/.test(filename) &&
    filename !== '.' &&
    filename !== '..' &&
    !filename
      .split('')
      .some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
  );
}

/** Restrict uploads to the supported image formats and size limit. */
function hasSupportedAssetProperties(data: Record<string, unknown>): boolean {
  return (
    typeof data.type === 'string' &&
    ['IMAGE', 'LOGO', 'ILLUSTRATION'].includes(data.type) &&
    typeof data.mimeType === 'string' &&
    ['image/png', 'image/jpeg', 'image/webp'].includes(data.mimeType) &&
    Number.isSafeInteger(data.sizeBytes) &&
    (data.sizeBytes as number) >= 1 &&
    (data.sizeBytes as number) <= MAX_ASSET_BYTES
  );
}

/** Validate an upload request before issuing storage credentials. */
export function parseAssetUpload(input: unknown): AssetUploadInput {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid asset upload');
  const data = input as Record<string, unknown>;
  if (
    Object.keys(data).some(
      (key) => !['filename', 'mimeType', 'type', 'sizeBytes'].includes(key),
    ) ||
    !isValidFilename(data.filename) ||
    !hasSupportedAssetProperties(data)
  )
    throw new BadRequestException('Invalid or unsupported asset upload');
  const allowed =
    filenameExtensions[data.mimeType as AssetUploadInput['mimeType']];
  if (!allowed.test(data.filename))
    throw new BadRequestException('Filename and MIME type must match');
  return data as unknown as AssetUploadInput;
}
