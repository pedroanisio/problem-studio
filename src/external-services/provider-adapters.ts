import type { CanonicalExtractorAdapter } from "./canonical-extractor-service.js";

export type CanonicalExtractorProvider = "openai" | "anthropic" | "ollama";

export interface ProviderCanonicalExtractorConfig {
  provider: CanonicalExtractorProvider;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  fetch?: typeof globalThis.fetch;
}

type ProviderRequest = {
  url: string;
  init: RequestInit;
};

const DEFAULT_MODELS: Record<CanonicalExtractorProvider, string> = {
  openai: "gpt-4.1-mini",
  anthropic: "claude-3-5-haiku-latest",
  ollama: "llama3.1",
};

const DEFAULT_BASE_URLS: Record<CanonicalExtractorProvider, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  ollama: "http://127.0.0.1:11434",
};

const RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    candidates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          subject: { type: "string" },
          predicate: { type: "string" },
          object: { type: "string" },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          rationale: { type: "string" },
          sourceSpan: { type: "string" },
        },
        required: ["subject", "predicate", "confidence", "rationale", "sourceSpan"],
      },
    },
  },
  required: ["candidates"],
};

const SYSTEM_INSTRUCTION = [
  "Extract canonical-triple candidates from the user statement.",
  "Return JSON only with a candidates array.",
  "Each candidate must include subject, predicate, optional object, confidence, rationale, and sourceSpan.",
  "Only extract relations directly supported by the statement.",
  "Return {\"candidates\":[]} when uncertain or when no explicit relation is present.",
].join(" ");

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/u, "");
}

function jsonHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { "content-type": "application/json", ...extra };
}

function parseProvider(provider: string | undefined): CanonicalExtractorProvider | undefined {
  if (provider === "openai" || provider === "anthropic" || provider === "ollama") return provider;
  return undefined;
}

export function providerCanonicalExtractorConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): ProviderCanonicalExtractorConfig | undefined {
  const provider = parseProvider(env.CANONICAL_EXTRACTOR_PROVIDER);
  if (!provider) return undefined;

  return {
    provider,
    apiKey:
      provider === "openai"
        ? env.OPENAI_API_KEY
        : provider === "anthropic"
          ? env.ANTHROPIC_API_KEY
          : env.OLLAMA_API_KEY,
    model: env.CANONICAL_EXTRACTOR_MODEL,
    baseUrl: env.CANONICAL_EXTRACTOR_BASE_URL,
  };
}

function buildPrompt(statement: string): string {
  return `${SYSTEM_INSTRUCTION}\n\nStatement:\n${statement}`;
}

function openaiRequest(config: ProviderCanonicalExtractorConfig, statement: string): ProviderRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? DEFAULT_BASE_URLS.openai);
  const headers = jsonHeaders(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {});
  return {
    url: `${baseUrl}/responses`,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: config.model ?? DEFAULT_MODELS.openai,
        input: [
          { role: "system", content: SYSTEM_INSTRUCTION },
          { role: "user", content: statement },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "canonical_extractor_candidates",
            strict: true,
            schema: RESPONSE_SCHEMA,
          },
        },
      }),
    },
  };
}

function anthropicRequest(config: ProviderCanonicalExtractorConfig, statement: string): ProviderRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? DEFAULT_BASE_URLS.anthropic);
  return {
    url: `${baseUrl}/messages`,
    init: {
      method: "POST",
      headers: jsonHeaders({
        "anthropic-version": "2023-06-01",
        ...(config.apiKey ? { "x-api-key": config.apiKey } : {}),
      }),
      body: JSON.stringify({
        model: config.model ?? DEFAULT_MODELS.anthropic,
        max_tokens: 1200,
        system: SYSTEM_INSTRUCTION,
        messages: [{ role: "user", content: statement }],
      }),
    },
  };
}

function ollamaRequest(config: ProviderCanonicalExtractorConfig, statement: string): ProviderRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? DEFAULT_BASE_URLS.ollama);
  return {
    url: `${baseUrl}/api/generate`,
    init: {
      method: "POST",
      headers: jsonHeaders(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      body: JSON.stringify({
        model: config.model ?? DEFAULT_MODELS.ollama,
        prompt: buildPrompt(statement),
        stream: false,
        format: "json",
      }),
    },
  };
}

function providerRequest(config: ProviderCanonicalExtractorConfig, statement: string): ProviderRequest {
  if (config.provider === "openai") return openaiRequest(config, statement);
  if (config.provider === "anthropic") return anthropicRequest(config, statement);
  return ollamaRequest(config, statement);
}

function contentText(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const response = value as Record<string, unknown>;

  if (typeof response.output_text === "string") return response.output_text;
  if (typeof response.response === "string") return response.response;

  const content = response.content;
  if (Array.isArray(content)) {
    const text = content
      .map((item) => (item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string" ? (item as Record<string, string>).text : undefined))
      .filter((item): item is string => item !== undefined)
      .join("");
    if (text) return text;
  }

  const output = response.output;
  if (Array.isArray(output)) {
    for (const item of output) {
      if (!item || typeof item !== "object") continue;
      const itemContent = (item as Record<string, unknown>).content;
      if (!Array.isArray(itemContent)) continue;
      const text = itemContent
        .map((part) => (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string" ? (part as Record<string, string>).text : undefined))
        .filter((part): part is string => part !== undefined)
        .join("");
      if (text) return text;
    }
  }

  const choices = response.choices;
  if (Array.isArray(choices)) {
    const first = choices[0];
    if (first && typeof first === "object") {
      const message = (first as Record<string, unknown>).message;
      if (message && typeof message === "object" && typeof (message as Record<string, unknown>).content === "string") {
        return (message as Record<string, string>).content;
      }
    }
  }

  return undefined;
}

function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/u);
  return fence ? fence[1].trim() : trimmed;
}

function parseCanonicalExtractorJson(provider: CanonicalExtractorProvider, body: unknown): unknown[] {
  const text = contentText(body);
  if (!text) throw new Error(`provider ${provider} did not return canonical extractor text`);

  const candidateJson = stripJsonFence(text);
  const start = candidateJson.indexOf("{");
  const end = candidateJson.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`provider ${provider} did not return valid canonical extractor JSON`);

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidateJson.slice(start, end + 1));
  } catch {
    throw new Error(`provider ${provider} did not return valid canonical extractor JSON`);
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as Record<string, unknown>).candidates)) {
    throw new Error(`provider ${provider} did not return a candidates array`);
  }

  return (parsed as { candidates: unknown[] }).candidates;
}

export function createProviderCanonicalExtractorAdapter(config: ProviderCanonicalExtractorConfig): CanonicalExtractorAdapter {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  if (!fetchImpl) throw new Error("fetch is required for provider canonical extractor adapters");

  return async (statement: string) => {
    const request = providerRequest(config, statement);
    const response = await fetchImpl(request.url, request.init);
    if (!response.ok) throw new Error(`provider ${config.provider} failed: ${response.status} ${await response.text()}`);
    const body = await response.json();
    return parseCanonicalExtractorJson(config.provider, body);
  };
}
