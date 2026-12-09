import { BadRequestException } from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';

type Color = {
  name: string;
  hex: string;
  usage?: 'PRIMARY' | 'SECONDARY' | 'ACCENT' | 'BACKGROUND' | 'TEXT';
};
type Font = {
  family: string;
  role: 'HEADING' | 'BODY' | 'DISPLAY';
  weight?: number;
};
export interface BrandKitInput {
  colors: Color[];
  fonts: Font[];
  visualGuidelines: string[];
  logoAssetId: string | null;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Invalid brand kit');
  return value as Record<string, unknown>;
}
function shortText(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 200
  );
}

/** Validate one brand kit color. */
function parseColor(item: unknown): Color {
  const color = object(item);
  if (
    Object.keys(color).some((key) => !['name', 'hex', 'usage'].includes(key)) ||
    !shortText(color.name) ||
    typeof color.hex !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(color.hex) ||
    (color.usage !== undefined &&
      !['PRIMARY', 'SECONDARY', 'ACCENT', 'BACKGROUND', 'TEXT'].includes(
        color.usage as string,
      ))
  )
    throw new BadRequestException('Invalid color');
  return {
    name: color.name,
    hex: color.hex,
    ...(color.usage === undefined
      ? {}
      : { usage: color.usage as Color['usage'] }),
  };
}

/** Validate one brand kit font. */
function parseFont(item: unknown): Font {
  const font = object(item);
  if (
    Object.keys(font).some(
      (key) => !['family', 'role', 'weight'].includes(key),
    ) ||
    !shortText(font.family) ||
    !['HEADING', 'BODY', 'DISPLAY'].includes(font.role as string) ||
    (font.weight !== undefined &&
      (!Number.isInteger(font.weight) ||
        (font.weight as number) < 100 ||
        (font.weight as number) > 900))
  )
    throw new BadRequestException('Invalid font');
  return {
    family: font.family,
    role: font.role as Font['role'],
    ...(font.weight === undefined ? {} : { weight: font.weight as number }),
  };
}

/** Validate optional guidelines and provide an empty list by default. */
function parseGuidelines(value: unknown): string[] {
  const guidelines = value === undefined ? [] : value;
  if (
    !Array.isArray(guidelines) ||
    guidelines.length > 100 ||
    guidelines.some((item) => typeof item !== 'string' || item.length > 2000)
  )
    throw new BadRequestException('Invalid visual guidelines');
  return guidelines as string[];
}

/** Validate an optional logo asset identifier. */
function parseLogoAssetId(value: unknown): string | null {
  if (value !== undefined && (typeof value !== 'string' || !isUuid(value)))
    throw new BadRequestException('Invalid logo asset ID');
  return value === undefined ? null : (value as string);
}

/** Validate the visual identity settings for a brand. */
export function parseBrandKit(input: unknown): BrandKitInput {
  const data = object(input);
  if (
    Object.keys(data).some(
      (key) =>
        !['colors', 'fonts', 'visualGuidelines', 'logoAssetId'].includes(key),
    )
  )
    throw new BadRequestException('Invalid brand kit');
  if (
    !Array.isArray(data.colors) ||
    data.colors.length > 100 ||
    !Array.isArray(data.fonts) ||
    data.fonts.length > 100
  )
    throw new BadRequestException('Invalid brand kit');
  const colors = data.colors.map(parseColor);
  const fonts = data.fonts.map(parseFont);
  const guidelines = parseGuidelines(data.visualGuidelines);
  const logoAssetId = parseLogoAssetId(data.logoAssetId);
  return {
    colors,
    fonts,
    visualGuidelines: guidelines,
    logoAssetId,
  };
}
