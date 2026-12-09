import sharp, { type OverlayOptions, type Sharp } from 'sharp';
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
/** Identify a PNG by its fixed eight-byte signature. */
function isPng(data: Buffer): boolean {
  return (
    data.length >= 8 &&
    data
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  );
}

/** Identify a JPEG by its leading marker. */
function isJpeg(data: Buffer): boolean {
  return (
    data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
  );
}

/** Identify a WebP image by its RIFF container header. */
function isWebp(data: Buffer): boolean {
  return (
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  );
}

/** Accept only image formats supported by the preview renderer. */
function supportedImage(data: Buffer): boolean {
  return isPng(data) || isJpeg(data) || isWebp(data);
}

async function renderShape(
  properties: Record<string, unknown>,
  layerWidth: number,
  layerHeight: number,
): Promise<Buffer> {
  if (properties.shape !== 'RECTANGLE') throw new Error('Unsupported shape');
  const image = await sharp({
    create: {
      width: layerWidth,
      height: layerHeight,
      channels: 4,
      background: color(properties.fill),
    },
  })
    .png()
    .toBuffer();
  return image;
}
/** Choose the default font size and reject values outside renderer limits. */
function previewFontSize(value: unknown): number {
  const fontSize = value === undefined ? 32 : value;
  if (
    typeof fontSize !== 'number' ||
    !Number.isInteger(fontSize) ||
    fontSize < 1 ||
    fontSize > 512
  )
    throw new Error('Invalid font size');
  return fontSize;
}

/** Render one text layer with escaped markup and bounded dimensions. */
async function renderText(
  properties: Record<string, unknown>,
  layerWidth: number,
  layerHeight: number,
  scale: number,
): Promise<Buffer> {
  if (
    typeof properties.text !== 'string' ||
    !properties.text.trim() ||
    properties.text.length > 4000
  )
    throw new Error('Invalid preview text');
  const fontSize = previewFontSize(properties.fontSize);
  const fill =
    properties.fill === undefined ? '#000000' : color(properties.fill);
  const markup = `<span foreground="${fill}">${escapeMarkup(properties.text)}</span>`;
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
/** Accept only a single-frame image with a supported format and dimensions. */
function hasValidImageMetadata(metadata: {
  format?: string;
  width?: number;
  height?: number;
  pages?: number;
}): boolean {
  return (
    ['jpeg', 'png', 'webp'].includes(metadata.format ?? '') &&
    Boolean(metadata.width) &&
    Boolean(metadata.height) &&
    (metadata.pages ?? 1) === 1
  );
}

/** Load an authorized image and verify its format and resource bounds. */
async function loadPreviewImage(
  assetId: string,
  options: PreviewRenderOptions,
): Promise<Sharp> {
  const source = await options.readAsset(assetId, options.signal);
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
  if (!hasValidImageMetadata(metadata))
    throw new Error('Invalid preview image');
  return imageSource;
}

/** Load an authorized image and render it into the layer bounds. */
async function renderImage(
  layer: DesignLayer,
  properties: Record<string, unknown>,
  layerWidth: number,
  layerHeight: number,
  options: PreviewRenderOptions,
): Promise<Buffer> {
  if (!layer.assetId) throw new Error('Image asset is required');
  if (
    properties.fit !== undefined &&
    properties.fit !== 'contain' &&
    properties.fit !== 'cover'
  )
    throw new Error('Unsupported image fit');
  const imageSource = await loadPreviewImage(layer.assetId, options);
  const image = await imageSource
    .rotate()
    .resize({
      width: layerWidth,
      height: layerHeight,
      fit: (properties.fit as 'contain' | 'cover' | undefined) ?? 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
  return image;
}

/** Check the supported layer type, properties and numeric geometry. */
function validatePreviewLayer(layer: DesignLayer): Record<string, unknown> {
  if (!['IMAGE', 'ILLUSTRATION', 'TEXT', 'SHAPE'].includes(layer.type))
    throw new Error('Unsupported visible design layer');
  if (['TEXT', 'SHAPE'].includes(layer.type) && layer.assetId != null)
    throw new Error('Unsupported layer asset');
  const properties = layer.properties;
  const allowed =
    layer.type === 'TEXT'
      ? ['x', 'y', 'width', 'height', 'text', 'fontSize', 'fill']
      : layer.type === 'SHAPE'
        ? ['x', 'y', 'width', 'height', 'shape', 'fill']
        : ['x', 'y', 'width', 'height', 'fit'];
  keys(properties, allowed);
  for (const key of ['x', 'y', 'width', 'height'] as const)
    if (
      typeof properties[key] !== 'number' ||
      !Number.isSafeInteger(properties[key])
    )
      throw new Error('Invalid layer geometry');
  return properties;
}

function previewGeometry(
  layer: DesignLayer,
  design: DesignInput,
  width: number,
  height: number,
  scale: number,
) {
  const properties = validatePreviewLayer(layer);
  const x = properties.x as number,
    y = properties.y as number,
    sourceWidth = properties.width as number,
    sourceHeight = properties.height as number;
  if (
    x < 0 ||
    y < 0 ||
    sourceWidth < 1 ||
    sourceHeight < 1 ||
    x + sourceWidth > design.width ||
    y + sourceHeight > design.height
  )
    throw new Error('Invalid layer geometry');
  const left = Math.min(width - 1, Math.floor(x * scale)),
    top = Math.min(height - 1, Math.floor(y * scale));
  const layerWidth = Math.min(
      width - left,
      Math.max(1, Math.round((x + sourceWidth) * scale) - left),
    ),
    layerHeight = Math.min(
      height - top,
      Math.max(1, Math.round((y + sourceHeight) * scale) - top),
    );
  return { properties, left, top, layerWidth, layerHeight };
}

/** Render a visible layer with the renderer for its supported type. */
async function renderLayer(
  layer: DesignLayer,
  properties: Record<string, unknown>,
  width: number,
  height: number,
  scale: number,
  options: PreviewRenderOptions,
): Promise<Buffer> {
  if (layer.type === 'SHAPE') return renderShape(properties, width, height);
  if (layer.type === 'TEXT')
    return renderText(properties, width, height, scale);
  return renderImage(layer, properties, width, height, options);
}

/** Render visible layers in order while enforcing the aggregate pixel budget. */
async function renderOverlays(
  layers: DesignLayer[],
  design: DesignInput,
  width: number,
  height: number,
  scale: number,
  options: PreviewRenderOptions,
): Promise<OverlayOptions[]> {
  const overlays: OverlayOptions[] = [];
  let totalPixels = 0;
  for (const layer of layers) {
    aborted(options.signal);
    const { properties, left, top, layerWidth, layerHeight } = previewGeometry(
      layer,
      design,
      width,
      height,
      scale,
    );
    totalPixels += layerWidth * layerHeight;
    if (totalPixels > MAX_LAYER_PIXELS)
      throw new Error('Preview layers exceed resource limits');
    const image = await renderLayer(
      layer,
      properties,
      layerWidth,
      layerHeight,
      scale,
      options,
    );
    aborted(options.signal);
    overlays.push({ input: image, left, top });
  }
  return overlays;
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
  const overlays = await renderOverlays(
    layers,
    design,
    width,
    height,
    scale,
    options,
  );
  let canvas = sharp({ create: { width, height, channels: 4, background } });
  if (overlays.length) canvas = canvas.composite(overlays);
  const bytes = await canvas.webp({ lossless: true }).toBuffer();
  aborted(options.signal);
  if (bytes.length > MAX_ASSET_BYTES)
    throw new Error('Preview output exceeds resource limits');
  return { bytes, mimeType: 'image/webp', width, height };
}
