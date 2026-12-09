import {
  DynamicModule,
  Module,
  type InjectionToken,
  type Type,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { AiAssetStore } from './ai-provider.js';
import { createJsonSchemaValidator } from './json-schema-validator.js';
import { OpenAiProvider } from './openai-provider.js';

/** Reject empty provider keys and embedded whitespace. */
function validateApiKey(apiKey: string): void {
  if (
    typeof apiKey !== 'string' ||
    !apiKey.trim() ||
    apiKey.length > 4096 ||
    /\s/.test(apiKey)
  )
    throw new Error('Invalid AI provider configuration');
}

@Module({})
// Nest dynamic modules use static registration methods. skipcq: JS-0327
export class AiProvidersModule {
  /** Register text generation without an image asset store. */
  static registerTextOnly(): DynamicModule {
    return {
      module: AiProvidersModule,
      imports: [ConfigModule],
      providers: [
        {
          provide: OpenAiProvider,
          inject: [ConfigService],
          useFactory: (config: ConfigService) => {
            const apiKey = config.getOrThrow<string>('OPENAI_API_KEY');
            const textModel = config.getOrThrow<string>('AI_TEXT_MODEL');
            validateApiKey(apiKey);
            return new OpenAiProvider(
              new OpenAI({ apiKey, maxRetries: 0 }),
              null,
              { textModel },
              createJsonSchemaValidator(),
            );
          },
        },
      ],
      exports: [OpenAiProvider],
    };
  }
  /** Register text and image generation with the provided asset store. */
  static register(
    assetsModule: Type<unknown> | DynamicModule,
    assetStoreToken: InjectionToken,
  ): DynamicModule {
    return {
      module: AiProvidersModule,
      imports: [ConfigModule, assetsModule],
      providers: [
        {
          provide: OpenAiProvider,
          inject: [ConfigService, assetStoreToken],
          useFactory: (config: ConfigService, assets: AiAssetStore) => {
            const apiKey = config.getOrThrow<string>('OPENAI_API_KEY');
            const textModel = config.getOrThrow<string>('AI_TEXT_MODEL');
            const imageModel = config.getOrThrow<string>('AI_IMAGE_MODEL');
            validateApiKey(apiKey);
            if (
              !assets ||
              typeof assets.load !== 'function' ||
              typeof assets.save !== 'function'
            )
              throw new Error('Invalid AI provider configuration');
            return new OpenAiProvider(
              new OpenAI({ apiKey, maxRetries: 0 }),
              assets,
              { textModel, imageModel },
              createJsonSchemaValidator(),
            );
          },
        },
      ],
      exports: [OpenAiProvider],
    };
  }
}
