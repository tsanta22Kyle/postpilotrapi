import sharp, { type OverlayOptions } from 'sharp';
import {
  parseDesignInput,
  type DesignInput,
  type DesignLayer,
} from './design-input.js';

export interface PreviewRenderOptions {
  quality: 'LOW' | 'STANDARD';
  /** The caller must resolve only READY assets belonging to this design's brand. */
  readAsset: (assetId: string, signal?: AbortSignal) => Promise<Buffer>;
  signal?: AbortSignal;
}
export interface RenderedPreview {
  bytes: Buffer;
  mimeType: 'image/webp';
  width: number;
  height: number;
}
const MAX_ASSET_BYTES = 20 * 1024 * 1024;
const MAX_LAYER_PIXELS = 16_000_000;
const COLOR = /^#[0-9a-f]{6}$/i;

function aborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Preview rendering aborted');
}
function keys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): void {
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new Error('Unsupported design property');
}
function color(value: unknown): string {
  if (typeof value !== 'string' || !COLOR.test(value))
    throw new Error('Invalid preview color');
  return value;
}
function escapeMarkup(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
function supportedImage(data: Buffer): boolean {
  return (
    (data.length >= 8 &&
      data
        .subarray(0, 8)
        .equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        )) ||
    (data.length >= 3 &&
      data[0] === 0xff &&
      data[1] === 0xd8 &&
      data[2] === 0xff) ||
    (data.length >= 12 &&
      data.toString('ascii', 0, 4) === 'RIFF' &&
      data.toString('ascii', 8, 12) === 'WEBP')
  );
}

async function renderShape(
  p: Record<string, unknown>,
  layerWidth: number,
  layerHeight: number,
): Promise<Buffer> {
  if (p.shape !== 'RECTANGLE') throw new Error('Unsupported shape');
  const image = await sharp({
    create: {
      width: layerWidth,
      height: layerHeight,
      channels: 4,
      background: color(p.fill),
    },
  })
    .png()
    .toBuffer();
  return image;
}
async function renderText(
  p: Record<string, unknown>,
  layerWidth: number,
  layerHeight: number,
  scale: number,
): Promise<Buffer> {
  if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 4000)
    throw new Error('Invalid preview text');
  const fontSize = p.fontSize === undefined ? 32 : p.fontSize;
  if (
    typeof fontSize !== 'number' ||
    !Number.isInteger(fontSize) ||
    fontSize < 1 ||
    fontSize > 512
  )
    throw new Error('Invalid font size');
  const fill = p.fill === undefined ? '#000000' : color(p.fill);
  const markup = `<span foreground="${fill}">${escapeMarkup(p.text)}</span>`;
  const image = await sharp({
    text: {
      text: markup,
      font: `sans ${Math.max(1, Math.round(fontSize * scale))}`,
      width: layerWidth,
      height: layerHeight,
      rgba: true,
    },
  })
    .png()
    .toBuffer();
  return image;
}
async function renderImage(
  layer: DesignLayer,
  p: Record<string, unknown>,
  layerWidth: number,
  layerHeight: number,
  options: PreviewRenderOptions,
): Promise<Buffer> {
  if (!layer.assetId) throw new Error('Image asset is required');
  if (p.fit !== undefined && p.fit !== 'contain' && p.fit !== 'cover')
    throw new Error('Unsupported image fit');
  const source = await options.readAsset(layer.assetId, options.signal);
  aborted(options.signal);
  if (
    !Buffer.isBuffer(source) ||
    source.length > MAX_ASSET_BYTES ||
    !supportedImage(source)
  )
    throw new Error('Invalid preview image');
  const imageSource = sharp(source, {
    limitInputPixels: 40_000_000,
    failOn: 'error',
    animated: false,
  });
  const metadata = await imageSource.metadata();
  if (
    !['jpeg', 'png', 'webp'].includes(metadata.format ?? '') ||
    !metadata.width ||
    !metadata.height ||
    (metadata.pages ?? 1) !== 1
  )
    throw new Error('Invalid preview image');
  const image = await imageSource
    .rotate()
    .resize({
      width: layerWidth,
      height: layerHeight,
      fit: (p.fit as 'contain' | 'cover' | undefined) ?? 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  return image;
}

function previewGeometry(
  layer: DesignLayer,
  design: DesignInput,
  width: number,
  height: number,
  scale: number,
) {
  if (!['IMAGE', 'ILLUSTRATION', 'TEXT', 'SHAPE'].includes(layer.type))
    throw new Error('Unsupported visible design layer');
  if (['TEXT', 'SHAPE'].includes(layer.type) && layer.assetId != null)
    throw new Error('Unsupported layer asset');
  const p = layer.properties;
  const allowed =
    layer.type === 'TEXT'
      ? ['x', 'y', 'width', 'height', 'text', 'fontSize', 'fill']
      : layer.type === 'SHAPE'
        ? ['x', 'y', 'width', 'height', 'shape', 'fill']
        : ['x', 'y', 'width', 'height', 'fit'];
  keys(p, allowed);
  for (const k of ['x', 'y', 'width', 'height'] as const)
    if (typeof p[k] !== 'number' || !Number.isSafeInteger(p[k]))
      throw new Error('Invalid layer geometry');
  const x = p.x as number,
    y = p.y as number,
    w = p.width as number,
    h = p.height as number;
  if (
    x < 0 ||
    y < 0 ||
    w < 1 ||
    h < 1 ||
    x + w > design.width ||
    y + h > design.height
  )
    throw new Error('Invalid layer geometry');
  const left = Math.min(width - 1, Math.floor(x * scale)),
    top = Math.min(height - 1, Math.floor(y * scale));
  const layerWidth = Math.min(
      width - left,
      Math.max(1, Math.round((x + w) * scale) - left),
    ),
    layerHeight = Math.min(
      height - top,
      Math.max(1, Math.round((y + h) * scale) - top),
    );
  return { p, left, top, layerWidth, layerHeight };
}

/** Renders a documented subset and rejects every unsupported visible feature. */
export async function renderPreview(
  input: DesignInput,
  options: PreviewRenderOptions,
): Promise<RenderedPreview> {
  if (
    !options ||
    !['LOW', 'STANDARD'].includes(options.quality) ||
    typeof options.readAsset !== 'function'
  )
    throw new Error('Invalid preview options');
  aborted(options.signal);
  const design = parseDesignInput(input);
  keys(design.background, ['color']);
  const background =
    design.background.color === undefined
      ? '#ffffff'
      : color(design.background.color);
  const maxEdge = options.quality === 'LOW' ? 1024 : 2048;
  const scale = Math.min(1, maxEdge / Math.max(design.width, design.height));
  const width = Math.max(1, Math.round(design.width * scale)),
    height = Math.max(1, Math.round(design.height * scale));
  const layers = design.layers
    .filter((layer) => layer.visible)
    .sort((a, b) => a.zIndex - b.zIndex);
  if (layers.length > 40) throw new Error('Too many visible preview layers');
  const overlays: OverlayOptions[] = [];
  let totalPixels = 0;
  for (const layer of layers) {
    aborted(options.signal);
    const { p, left, top, layerWidth, layerHeight } = previewGeometry(
      layer,
      design,
      width,
      height,
      scale,
    );
    totalPixels += layerWidth * layerHeight;
    if (totalPixels > MAX_LAYER_PIXELS)
      throw new Error('Preview layers exceed resource limits');
    const image =
      layer.type === 'SHAPE'
        ? await renderShape(p, layerWidth, layerHeight)
        : layer.type === 'TEXT'
          ? await renderText(p, layerWidth, layerHeight, scale)
          : await renderImage(layer, p, layerWidth, layerHeight, options);
    aborted(options.signal);
    overlays.push({ input: image, left, top });
  }
  let canvas = sharp({ create: { width, height, channels: 4, background } });
  if (overlays.length) canvas = canvas.composite(overlays);
  const bytes = await canvas.webp({ lossless: true }).toBuffer();
  aborted(options.signal);
  if (bytes.length > MAX_ASSET_BYTES)
    throw new Error('Preview output exceeds resource limits');
  return { bytes, mimeType: 'image/webp', width, height };
}
