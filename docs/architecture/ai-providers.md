# Initial AI provider decision

**Issue:** US #11 / #16. **Decision date:** 2026-12-04. **Status:** selected for
initial implementation, subject to account access, cost controls and the
evaluation described below; no provider has been provisioned or tested live.

## Decision

Use OpenAI as the platform-managed provider for both initial capabilities:

- Text, planning and structured design instructions: `gpt-5.4-mini-2026-03-17`
  through the Responses API, with Structured Outputs and application-side
  schema and business-rule validation.
- Image generation and edits: `gpt-image-2.5-sunburst-2026-09-08` through the
  Images API. Request a concrete size, quality and output format, rather than
  relying on `auto`; use PNG or WebP for transparent output when needed.

The two models have different IDs and endpoints even though they share a
provider. Snapshots give predictable upgrades; an operator may configure
different approved snapshot IDs without changing API contracts. The first
implementation must validate model access and deprecation before deployment.
This selection favors one billing and operations integration and image editing
precision. It is a starting engineering choice, not a claim that it is the
cheapest or highest-quality option for this product. It must be revisited after
cost and quality measurements on representative PostPilotR tasks.

Sources: [text model](https://developers.openai.com/api/docs/models/gpt-5.4-mini),
[image model](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst),
[image generation guide](https://developers.openai.com/api/docs/guides/image-generation),
[Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).

## Comparison

| Criterion                | Selected: OpenAI                                                                                                                                                                                                                                         | Alternative: Google Gemini Developer API                                                                                                                                                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capabilities             | The text model supports structured output and image input; the separate image model generates and edits images with reference inputs.                                                                                                                    | Gemini 2.5 Flash supports text and multimodal inputs; Gemini 3.1 Flash Image supports generation and image editing. These are separate models too.                                                                                                                                    |
| Output                   | Text returns schema-constrained JSON; image API returns image bytes encoded in its response, with selectable PNG, JPEG or WebP. Structured output is not a substitute for validation of refusals, incomplete output or business rules.                   | Google documents structured JSON and generated image responses. Its generated images include SynthID; evaluate reference-image consistency for the exact model used.                                                                                                                  |
| Standard list price, USD | Text: $0.75 per million input tokens, $4.50 per million output tokens. Image: $5 per million text input tokens, $8 per million image input tokens, $30 per million image output tokens. Input, output, resolution and quality all affect the final cost. | Gemini 2.5 Flash: $0.30 per million text/image/video input tokens and $2.50 per million output tokens, including thinking tokens. Gemini 3.1 Flash Image: $0.50 per million text/image input tokens and an estimated $0.067 for a 1K output image, excluding input and other charges. |
| Data handling            | OpenAI says API data is not used to train models unless the customer opts in. Default abuse-monitoring retention can be up to 30 days; Responses application state has separate retention rules.                                                         | Google states its paid Gemini API tier does not use customer content to improve products; its free tier differs. Check the applicable agreement and endpoint before sending client material.                                                                                          |
| Rate limits              | Project and organization limits vary by model and tier. The image model page lists Build-tier 20 images/minute and 250,000 tokens/minute as an example, not a guarantee for this account.                                                                | Limits vary by model, project and usage tier; check the provider console. Do not assume free-tier limits or terms apply to paid production.                                                                                                                                           |
| Latency                  | No provider latency SLA is assumed. Image generation is asynchronous in our product; size, quality and complexity affect latency. Measure observed p50/p95 for both models.                                                                              | Google describes its Flash Image model as optimized for speed; this is not a comparable PostPilotR latency benchmark or SLA.                                                                                                                                                          |
| Account and setup        | One platform-owned OpenAI API project, funded billing, server-side secret and model access. Image model use may require organization verification.                                                                                                       | Separate Google project, billing, API enablement, key and operational monitoring if adopted.                                                                                                                                                                                          |

Prices are documented list prices at the decision date, are not contractual
quotes and can change. Compare the same prompt, reference assets, resolution,
quality, retry rate and workload before choosing based on cost. Illustratively,
10,000 text input tokens and 2,000 output tokens on the selected text model
cost about $0.0165 at the cited standard token rates, excluding all image,
storage, networking, tax and retry costs. The selected image model's rates do
not determine a fixed per-image cost without measured token usage.

Sources: [OpenAI pricing](https://developers.openai.com/api/docs/pricing),
[OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data),
[OpenAI rate limits](https://developers.openai.com/api/docs/guides/rate-limits),
[Gemini pricing and paid-tier data use](https://ai.google.dev/gemini-api/docs/pricing),
[Gemini image generation](https://ai.google.dev/gemini-api/docs/image-generation),
[Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output),
[Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).

## Configuration and data handling

Inject `OPENAI_API_KEY` through deployment secrets and validate its presence
when AI processing is enabled. Set `AI_TEXT_MODEL` and `AI_IMAGE_MODEL` to the
approved snapshots above; allow explicit environment overrides for reviewed
upgrades. Use separate provider projects or credentials per environment,
restricted access and spend alerts/limits. Never commit secrets, log them,
send them to the browser or put them into job payloads. Users do not supply
provider keys in v1.

Use `store: false` on text Responses requests unless a separately reviewed
feature needs provider-side state. This reduces application-state retention; it
does **not** turn off default abuse-monitoring retention or imply eligibility
for Zero Data Retention. Send only brand context and asset references necessary
for the requested job. Obtain input bytes from the authorized Assets service;
do not put file bytes in queue payloads. Store generated outputs through Assets
and return asset identifiers, not provider credentials or raw provider URLs.
Privacy, region, retention and permitted use of client assets require review
against the actual account agreement before production.

## Provider-neutral boundary

These TypeScript interfaces describe the boundary for US #13 and US #17; they
are a design contract, not a claim that an adapter already exists:

```ts
type ProviderFailureCode =
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'TIMEOUT'
  | 'REJECTED'
  | 'INVALID_OUTPUT'
  | 'UNKNOWN_OUTCOME';

type TextRequest = {
  jobId: string;
  prompt: string;
  outputSchema: Record<string, unknown>;
  timeoutMs: number;
};
type ImageRequest = {
  jobId: string;
  prompt: string;
  referenceAssetIds: string[];
  size: '1024x1024' | '1536x1024' | '1024x1536';
  quality: 'low' | 'medium' | 'high';
  format: 'png' | 'webp' | 'jpeg';
  timeoutMs: number;
};
interface TextProvider {
  generate(request: TextRequest): Promise<{ value: unknown; usage?: Usage }>;
}
interface ImageProvider {
  generate(request: ImageRequest): Promise<{ assetId: string; usage?: Usage }>;
}
type Usage = {
  inputTokens?: number;
  outputTokens?: number;
  requestId?: string;
};
```

Implementations may use an internal asset-loading/storage collaborator, but
`assetId` in the image result must name a ready asset after storage succeeds.
The queue carries `jobId` and record/asset IDs only. Provider-specific response
shapes, request identifiers and billing details stay inside the adapter and
restricted operational records. Validate the structured value against its
versioned schema and the domain's authorization and business rules before
accepting it. Tests use fake providers with successful, refused, malformed and
failed responses; no paid request is required in CI.

## Failure and rollout policy

- Bound concurrency and budgets per provider, respect `Retry-After`, and apply
  exponential backoff with jitter for documented transient errors and 429s.
  The job record stores attempts, status and a sanitized error for polling.
- Use provisional, configurable timeouts of 90 seconds for text and 180
  seconds for image generation, then adjust from measurements; these are
  application timeouts, not provider latency promises.
- Treat invalid inputs, invalid credentials, policy refusals and schema or
  business-rule failures as non-retryable until corrected. An ambiguous timeout
  after submission is `UNKNOWN_OUTCOME`: reconcile if supported or surface it
  for an explicit retry. Do not promise provider-side exactly-once generation
  or blindly repeat a request that may already have been billed.
- On a provider outage, keep existing drafts and successful assets intact,
  persist the failure and make recovery visible. Do not silently switch models
  or vendors or publish partial output. No automatic alternate provider is
  configured for v1; a deliberate adapter/configuration change plus evaluation
  is required to activate one.
- Before enabling paid jobs, verify account eligibility and credentials, record
  actual limits, configure budgets and run a small approved live smoke test.
  Benchmark representative multilingual copy, planning JSON, visual reference
  fidelity, quality, latency and cost; retain the measurements without storing
  unnecessary client content. Provider access, costs and model availability
  are unverified for this project until that test succeeds.
