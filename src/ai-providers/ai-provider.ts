export type ProviderFailureCode =
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'TIMEOUT'
  | 'REJECTED'
  | 'INVALID_OUTPUT'
  | 'UNKNOWN_OUTCOME';
export class ProviderFailure extends Error {
  constructor(readonly code: ProviderFailureCode) {
    super(`AI provider ${code}`);
  }
}
export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  requestId?: string;
}
export interface TextRequest {
  jobId: string;
  prompt: string;
  outputSchema: Record<string, unknown>;
  timeoutMs: number;
  maxOutputTokens?: number;
  maxInputBytes?: number;
}
export interface ImageRequest {
  jobId: string;
  prompt: string;
  referenceAssetIds: string[];
  size: '1024x1024' | '1536x1024' | '1024x1536';
  quality: 'low' | 'medium' | 'high';
  format: 'png' | 'webp' | 'jpeg';
  timeoutMs: number;
}
export interface TextProvider {
  generateText(
    request: TextRequest,
  ): Promise<{ value: unknown; usage?: Usage }>;
}
export interface ImageProvider {
  generateImage(
    request: ImageRequest,
  ): Promise<{ assetId: string; usage?: Usage }>;
}
/** Implementations must authorize access and return inspected reference bytes and a ready stored asset. */
export interface AiAssetStore {
  load(input: { jobId: string; assetId: string }): Promise<{
    bytes: Buffer;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  }>;
  save(input: {
    jobId: string;
    bytes: Buffer;
    format: 'png' | 'webp' | 'jpeg';
  }): Promise<{ assetId: string }>;
}
export type OutputValidator = ((
  schema: Record<string, unknown>,
  value: unknown,
) => boolean) & { prepare?: (schema: Record<string, unknown>) => void };
