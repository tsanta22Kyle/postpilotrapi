import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AiProvidersModule } from './ai-providers.module.js';
import { OpenAiProvider } from './openai-provider.js';
const ASSETS = Symbol('assets');
@Module({
  providers: [
    {
      provide: ASSETS,
      useValue: {
        load() {
          throw new Error('unexpected');
        },
        save() {
          throw new Error('unexpected');
        },
      },
    },
  ],
  exports: [ASSETS],
})
class TestAssetsModule {} // skipcq: JS-0327
describe('AI providers module', () => {
  it('creates provider only with explicit assets and configuration, without network calls', async () => {
    const module = await Test.createTestingModule({
      imports: [AiProvidersModule.register(TestAssetsModule, ASSETS)],
    })
      .overrideProvider(ConfigService)
      .useValue({
        getOrThrow: (key: string) =>
          (
            ({
              OPENAI_API_KEY: 'test-key',
              AI_TEXT_MODEL: 'text',
              AI_IMAGE_MODEL: 'image',
            }) as Record<string, string>
          )[key],
      })
      .compile();
    expect(module.get(OpenAiProvider)).toBeInstanceOf(OpenAiProvider);
    await module.close();
  });
  it('rejects missing configuration at startup', async () => {
    await expect(
      Test.createTestingModule({
        imports: [AiProvidersModule.register(TestAssetsModule, ASSETS)],
      })
        .overrideProvider(ConfigService)
        .useValue({ getOrThrow: () => undefined })
        .compile(),
    ).rejects.toThrow();
  });
});

describe('text-only opt-in', () => {
  it('creates the text provider without an asset store or image model', async () => {
    const module = await Test.createTestingModule({
      imports: [AiProvidersModule.registerTextOnly()],
    })
      .overrideProvider(ConfigService)
      .useValue({
        getOrThrow: (key: string) =>
          (
            ({ OPENAI_API_KEY: 'test-key', AI_TEXT_MODEL: 'text' }) as Record<
              string,
              string
            >
          )[key],
      })
      .compile();
    const provider = module.get(OpenAiProvider);
    await expect(
      provider.generateImage({
        jobId: 'a',
        prompt: 'x',
        referenceAssetIds: [],
        size: '1024x1024',
        quality: 'low',
        format: 'png',
        timeoutMs: 100,
      }),
    ).rejects.toMatchObject({ code: 'REJECTED' });
    await module.close();
  });
});
