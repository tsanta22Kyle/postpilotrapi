import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { renderPreview } from './preview-renderer.js';
import type { DesignLayer } from './design-input.js';

const assetId = 'd3c46860-d740-48a8-bdaf-738fb712d496';
const layer = (
  id: string,
  type: string,
  zIndex: number,
  properties: Record<string, unknown>,
  asset?: string,
): DesignLayer => ({
  id,
  type,
  zIndex,
  properties,
  name: id,
  visible: true,
  locked: false,
  ...(asset ? { assetId: asset } : {}),
});
describe('design preview renderer', () => {
  it('renders rectangles and owned images in z-index order', async () => {
    const red = await sharp({
      create: { width: 4, height: 4, channels: 4, background: '#ff0000' },
    })
      .png()
      .toBuffer();
    const readAsset = vi.fn().mockResolvedValue(red);
    const result = await renderPreview(
      {
        width: 16,
        height: 16,
        background: { color: '#ffffff' },
        layers: [
          layer(
            'photo',
            'IMAGE',
            1,
            { x: 4, y: 4, width: 4, height: 4 },
            assetId,
          ),
          layer('rect', 'SHAPE', 0, {
            shape: 'RECTANGLE',
            x: 0,
            y: 0,
            width: 16,
            height: 16,
            fill: '#0000ff',
          }),
        ],
      },
      { quality: 'STANDARD', readAsset },
    );
    expect(result).toMatchObject({
      width: 16,
      height: 16,
      mimeType: 'image/webp',
    });
    expect(readAsset).toHaveBeenCalledWith(assetId, undefined); // skipcq: JS-W1042
    const pixels = await sharp(result.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) =>
      Array.from(
        pixels.data.subarray(
          (y * 16 + x) * pixels.info.channels,
          (y * 16 + x) * pixels.info.channels + 3,
        ),
      );
    expect(pixel(1, 1)[2]).toBeGreaterThan(180);
    expect(pixel(5, 5)[0]).toBeGreaterThan(180);
  });
  it('rejects unsupported visible features and invalid asset formats instead of silently omitting them', async () => {
    const readAsset = vi.fn().mockResolvedValue(Buffer.from('<svg></svg>'));
    await expect(
      renderPreview(
        {
          width: 16,
          height: 16,
          background: {},
          layers: [layer('fx', 'EFFECT', 0, {})],
        },
        { quality: 'LOW', readAsset },
      ),
    ).rejects.toThrow('Unsupported');
    await expect(
      renderPreview(
        {
          width: 16,
          height: 16,
          background: {},
          layers: [
            layer(
              'img',
              'IMAGE',
              0,
              { x: 0, y: 0, width: 10, height: 10 },
              assetId,
            ),
          ],
        },
        { quality: 'LOW', readAsset },
      ),
    ).rejects.toThrow();
    await expect(
      renderPreview(
        {
          width: 16,
          height: 16,
          background: {},
          layers: [
            layer(
              'rect',
              'SHAPE',
              0,
              {
                shape: 'RECTANGLE',
                x: 0,
                y: 0,
                width: 10,
                height: 10,
                fill: '#ffffff',
              },
              assetId,
            ),
          ],
        },
        { quality: 'LOW', readAsset },
      ),
    ).rejects.toThrow('Unsupported');
  });
  it('scales large previews and honors cancellation', async () => {
    const readAsset = vi.fn();
    const result = await renderPreview(
      { width: 2160, height: 1080, background: {}, layers: [] },
      { quality: 'LOW', readAsset },
    );
    expect(result).toMatchObject({ width: 1024, height: 512 });
    const controller = new AbortController();
    controller.abort();
    await expect(
      renderPreview(
        { width: 10, height: 10, background: {}, layers: [] },
        { quality: 'LOW', readAsset, signal: controller.signal },
      ),
    ).rejects.toThrow('aborted');
  });
  it('renders text as escaped literal content rather than Pango markup', async () => {
    const readAsset = vi.fn();
    const result = await renderPreview(
      {
        width: 240,
        height: 80,
        background: {},
        layers: [
          layer('title', 'TEXT', 0, {
            x: 0,
            y: 0,
            width: 240,
            height: 80,
            text: '<b>Literal & title</b>',
            fontSize: 18,
            fill: '#000000',
          }),
        ],
      },
      { quality: 'STANDARD', readAsset },
    );
    const pixels = await sharp(result.bytes).removeAlpha().raw().toBuffer();
    expect(pixels.some((value) => value < 200)).toBe(true);
  });
});
