import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { isUuid } from '../brands/brand-input.js';

export interface DesignLayer {
  id: string;
  type: string;
  name: string;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  properties: Record<string, unknown>;
  assetId?: string | null;
}
export interface DesignInput {
  width: number;
  height: number;
  background: Record<string, unknown>;
  layers: DesignLayer[];
}
const layerTypes = [
  'BACKGROUND',
  'IMAGE',
  'ILLUSTRATION',
  'TEXT',
  'SHAPE',
  'EFFECT',
  'BRANDING',
];
function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Invalid design document');
  return input as Record<string, unknown>;
}

export function parseIfMatch(header: unknown): number {
  if (header === undefined)
    throw new HttpException(
      'If-Match is required',
      HttpStatus.PRECONDITION_REQUIRED,
    );
  if (typeof header !== 'string' || !/^"(0|[1-9][0-9]*)"$/.test(header))
    throw new BadRequestException('Invalid If-Match');
  const version = Number(header.slice(1, -1));
  if (!Number.isSafeInteger(version) || version > 2147483646)
    throw new BadRequestException('Invalid If-Match');
  return version;
}

function assertLayerMetadata(
  layer: Record<string, unknown>,
): asserts layer is Record<string, unknown> & {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  locked: boolean;
} {
  if (
    Object.keys(layer).some(
      (key) =>
        ![
          'id',
          'type',
          'name',
          'visible',
          'locked',
          'zIndex',
          'properties',
          'assetId',
        ].includes(key),
    ) ||
    typeof layer.id !== 'string' ||
    !layer.id.trim() ||
    layer.id.length > 100 ||
    typeof layer.name !== 'string' ||
    !layer.name.trim() ||
    layer.name.length > 200 ||
    typeof layer.type !== 'string' ||
    !layerTypes.includes(layer.type) ||
    typeof layer.visible !== 'boolean' ||
    typeof layer.locked !== 'boolean' ||
    !Number.isSafeInteger(layer.zIndex)
  )
    throw new BadRequestException('Invalid design layer');
}

/** Validate text content and asset requirements for a particular layer. */
function validateLayerContent(
  layer: Record<string, unknown> & { type: string },
  properties: Record<string, unknown>,
): void {
  if (
    layer.type === 'TEXT' &&
    (typeof properties.text !== 'string' ||
      !properties.text ||
      properties.text.length > 10000)
  )
    throw new BadRequestException('Invalid text layer');
  if (
    layer.assetId !== undefined &&
    layer.assetId !== null &&
    (typeof layer.assetId !== 'string' || !isUuid(layer.assetId))
  )
    throw new BadRequestException('Invalid design asset');
  if (
    ['IMAGE', 'ILLUSTRATION'].includes(layer.type) &&
    typeof layer.assetId !== 'string'
  )
    throw new BadRequestException('Image layer requires an asset');
}

/** Validate one editable layer and keep its identifier and order unique. */
function parseLayer(
  value: unknown,
  ids: Set<string>,
  order: Set<number>,
): DesignLayer {
  const layer = record(value);
  assertLayerMetadata(layer);
  const properties = record(layer.properties);
  validateLayerContent(layer, properties);
  if (ids.has(layer.id) || order.has(layer.zIndex as number))
    throw new BadRequestException('Duplicate layer identifier or order');
  ids.add(layer.id);
  order.add(layer.zIndex as number);
  return {
    id: layer.id,
    type: layer.type,
    name: layer.name,
    visible: layer.visible,
    locked: layer.locked,
    zIndex: layer.zIndex as number,
    properties,
    ...(layer.assetId === undefined
      ? {}
      : { assetId: layer.assetId as string | null }),
  };
}

export function parseDesignInput(input: unknown): DesignInput {
  const doc = record(input);
  if (
    Object.keys(doc).some(
      (key) => !['width', 'height', 'background', 'layers'].includes(key),
    ) ||
    !Number.isInteger(doc.width) ||
    (doc.width as number) < 1 ||
    (doc.width as number) > 4320 ||
    !Number.isInteger(doc.height) ||
    (doc.height as number) < 1 ||
    (doc.height as number) > 4320 ||
    !Array.isArray(doc.layers) ||
    doc.layers.length > 200
  )
    throw new BadRequestException('Invalid design document');
  const background = doc.background === undefined ? {} : record(doc.background);
  const ids = new Set<string>(),
    order = new Set<number>();
  const layers = doc.layers.map((value) => parseLayer(value, ids, order));
  try {
    if (
      Buffer.byteLength(JSON.stringify({ background, layers }), 'utf8') >
      512_000
    )
      throw new Error();
  } catch {
    throw new BadRequestException('Invalid design document');
  }
  return {
    width: doc.width as number,
    height: doc.height as number,
    background,
    layers,
  };
}
