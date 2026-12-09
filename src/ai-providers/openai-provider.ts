import { toFile } from 'openai';
import type OpenAI from 'openai';
import { ProviderFailure } from './ai-provider.js';
import type {
  AiAssetStore,
  ImageProvider,
  ImageRequest,
  OutputValidator,
  TextProvider,
  TextRequest,
  Usage,
} from './ai-provider.js';

type Client = Pick<OpenAI, 'responses' | 'images'>;
interface Config {
  textModel: string;
  imageModel?: string;
}
/** Check a non-empty string without accepting values above its size limit. */
function boundedString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}
/** Validate fields shared by text and image requests. */
function validateCommon(input: {
  jobId: string;
  prompt: string;
  timeoutMs: number;
}) {
  if (
    !input ||
    !boundedString(input.jobId, 255) ||
    !boundedString(input.prompt, 32000) ||
    !validTimeout(input.timeoutMs)
  )
    throw new ProviderFailure('REJECTED');
}

/** Limit the time spent waiting for a provider response. */
function validTimeout(timeoutMs: number): boolean {
  return Number.isInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= 600000;
}

/** Read an HTTP status without exposing the provider's error details. */
function providerStatus(error: unknown): unknown {
  return error && typeof error === 'object' && 'status' in error
    ? (error as { status: unknown }).status
    : undefined;
}

/** Map provider errors without exposing their contents to API callers. */
function fail(error: unknown): never {
  if (error instanceof ProviderFailure) throw error;
  const status = providerStatus(error);
  if (status === 429) throw new ProviderFailure('RATE_LIMITED');
  if (typeof status === 'number' && status >= 400 && status < 500)
    throw new ProviderFailure('REJECTED');
  throw new ProviderFailure('UNKNOWN_OUTCOME');
}
/** Return a provider token count only when it is a non-negative safe integer. */
function validTokenCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** Read available token counts without inventing missing usage data. */
function usage(input: unknown): Usage | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const value = input as Record<string, unknown>;
  const out: Usage = {};
  if (validTokenCount(value.input_tokens)) out.inputTokens = value.input_tokens;
  if (validTokenCount(value.output_tokens))
    out.outputTokens = value.output_tokens;
  return Object.keys(out).length ? out : undefined;
}
/** Reject prompts and schemas that exceed the request byte budget. */
function validateTextInputSize(input: TextRequest): void {
  if (input.maxInputBytes !== undefined) {
    if (
      !Number.isSafeInteger(input.maxInputBytes) ||
      input.maxInputBytes < 1 ||
      input.maxInputBytes > 1000000
    )
      throw new ProviderFailure('REJECTED');
    try {
      if (
        Buffer.byteLength(input.prompt, 'utf8') +
          Buffer.byteLength(JSON.stringify(input.outputSchema), 'utf8') >
        input.maxInputBytes
      )
        throw new Error();
    } catch {
      throw new ProviderFailure('REJECTED');
    }
  }
}

/** Check text request limits and prepare the output schema before calling OpenAI. */
function validateTextRequest(
  input: TextRequest,
  validate: OutputValidator,
): void {
  validateTextInputSize(input);
  if (
    input.maxOutputTokens !== undefined &&
    (!Number.isSafeInteger(input.maxOutputTokens) ||
      input.maxOutputTokens < 1 ||
      input.maxOutputTokens > 32768)
  )
    throw new ProviderFailure('REJECTED');
  if (
    !input.outputSchema ||
    typeof input.outputSchema !== 'object' ||
    Array.isArray(input.outputSchema)
  )
    throw new ProviderFailure('REJECTED');
  try {
    validate.prepare?.(input.outputSchema);
  } catch {
    throw new ProviderFailure('REJECTED');
  }
}
/** Validate image settings before loading references or calling OpenAI. */
function validateImageRequest(input: ImageRequest): void {
  if (
    !Array.isArray(input.referenceAssetIds) ||
    input.referenceAssetIds.length > 16 ||
    input.referenceAssetIds.some((id) => !boundedString(id, 255)) ||
    !['1024x1024', '1536x1024', '1024x1536'].includes(input.size) ||
    !['low', 'medium', 'high'].includes(input.quality) ||
    !['png', 'webp', 'jpeg'].includes(input.format)
  )
    throw new ProviderFailure('REJECTED');
}

/** Load a bounded supported reference image before submitting an edit request. */
async function loadReferenceImage(
  assets: AiAssetStore,
  jobId: string,
  assetId: string,
  index: number,
) {
  const data = await assets.load({ jobId, assetId });
  if (
    !Buffer.isBuffer(data.bytes) ||
    !data.bytes.length ||
    data.bytes.length > 20000000 ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(data.mimeType)
  )
    throw new ProviderFailure('REJECTED');
  return toFile(data.bytes, `reference-${index}`, { type: data.mimeType });
}

/** Decode exactly one bounded image returned by the provider. */
function decodeGeneratedImage(
  data: Array<{ b64_json?: string }> | undefined,
): Buffer {
  const encoded = data?.[0]?.b64_json;
  if (
    data?.length !== 1 ||
    !boundedString(encoded, 40000000) ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      encoded,
    )
  )
    throw new ProviderFailure('INVALID_OUTPUT');
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > 30000000)
    throw new ProviderFailure('INVALID_OUTPUT');
  return bytes;
}

/** Single-attempt calls: the caller owns durable state, budgets and ambiguous outcomes. */
export class OpenAiProvider implements TextProvider, ImageProvider {
  constructor(
    private readonly client: Client,
    private readonly assets: AiAssetStore | null,
    private readonly config: Config,
    private readonly validate: OutputValidator,
  ) {
    if (
      !boundedString(config?.textModel, 255) ||
      (assets !== null && !boundedString(config?.imageModel, 255)) ||
      typeof validate !== 'function'
    )
      throw new Error('Invalid AI provider configuration');
  }
  /** Run one provider request with a timeout and sanitized failure handling. */
  private async call<T>(
    timeoutMs: number,
    execute: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        execute(controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new ProviderFailure('UNKNOWN_OUTCOME'));
          }, timeoutMs);
        }),
      ]);
    } catch (error) {
      return fail(error);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  /** Request structured text and validate the provider response against its schema. */
  async generateText(input: TextRequest) {
    validateCommon(input);
    validateTextRequest(input, this.validate);
    const result = await this.call(input.timeoutMs, (signal) =>
      this.client.responses.create(
        {
          model: this.config.textModel,
          input: input.prompt,
          ...(input.maxOutputTokens === undefined
            ? {}
            : { max_output_tokens: input.maxOutputTokens }),
          store: false,
          text: {
            format: {
              type: 'json_schema',
              name: 'output',
              strict: true,
              schema: input.outputSchema,
            },
          },
        },
        { signal, maxRetries: 0, timeout: input.timeoutMs },
      ),
    );
    if (result.status !== 'completed' || !Array.isArray(result.output))
      throw new ProviderFailure('INVALID_OUTPUT');
    const content = result.output.flatMap((item) =>
      item.type === 'message' ? item.content : [],
    );
    if (content.some((item) => item.type === 'refusal'))
      throw new ProviderFailure('REJECTED');
    const texts = content.filter((item) => item.type === 'output_text');
    if (texts.length !== 1) throw new ProviderFailure('INVALID_OUTPUT');
    let value: unknown;
    try {
      value = JSON.parse(texts[0].text);
      if (!this.validate(input.outputSchema, value)) throw new Error();
    } catch {
      throw new ProviderFailure('INVALID_OUTPUT');
    }
    const used = usage(result.usage);
    return { value, ...(used ? { usage: used } : {}) };
  }
  /** Request or edit one image and persist its validated result. */
  async generateImage(input: ImageRequest) {
    validateCommon(input);
    if (!this.assets || !this.config.imageModel)
      throw new ProviderFailure('REJECTED');
    const assets = this.assets;
    validateImageRequest(input);
    const files = await Promise.all(
      input.referenceAssetIds.map((assetId, index) =>
        loadReferenceImage(assets, input.jobId, assetId, index),
      ),
    );
    const params = {
      model: this.config.imageModel,
      prompt: input.prompt,
      size: input.size,
      quality: input.quality,
      output_format: input.format,
      n: 1 as const,
    };
    const result = await this.call(input.timeoutMs, (signal) =>
      files.length
        ? this.client.images.edit(
            { ...params, image: files },
            { signal, maxRetries: 0, timeout: input.timeoutMs },
          )
        : this.client.images.generate(params, {
            signal,
            maxRetries: 0,
            timeout: input.timeoutMs,
          }),
    );
    const bytes = decodeGeneratedImage(result.data);
    const saved = await assets.save({
      jobId: input.jobId,
      bytes,
      format: input.format,
    });
    if (!boundedString(saved?.assetId, 255))
      throw new ProviderFailure('INVALID_OUTPUT');
    const used = usage(result.usage);
    return { assetId: saved.assetId, ...(used ? { usage: used } : {}) };
  }
}
