import { GoogleGenAI } from '@google/genai';

/**
 * VARKYRO EMAIL — Server-Side Gemini Provider Adapter (@google/genai)
 *
 * Keeps GEMINI_API_KEY strictly server-side, validates prompt inputs, enforces
 * timeouts and bounded retries, and reports honest `not_configured` status
 * whenever GEMINI_API_KEY is unset (never mocks or fabricates AI responses).
 */

const DEFAULT_MODEL = 'gemini-helium';
const MAX_PROMPT_CHARS = 8000;
const REQUEST_TIMEOUT_MS = 20_000;

export function getGeminiStatus() {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return {
    provider: 'google_gemini',
    sdk: '@google/genai',
    configured,
    model: DEFAULT_MODEL,
    apiKeyExposedToClient: false,
  };
}

export async function generateEmailDraftWithGemini(params: {
  prompt: string;
  systemInstruction?: string;
  model?: string;
}): Promise<
  | { ok: true; text: string; model: string; durationMs: number }
  | { ok: false; code: 'not_configured' | 'invalid_input' | 'provider_error' | 'timeout'; error: string }
> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 'not_configured',
      error: 'GEMINI_API_KEY is not configured on the server.',
    };
  }
  const prompt = String(params.prompt || '').trim();
  if (!prompt || prompt.length > MAX_PROMPT_CHARS) {
    return {
      ok: false,
      code: 'invalid_input',
      error: `Prompt must be between 1 and ${MAX_PROMPT_CHARS} characters.`,
    };
  }

  const model = (params.model || DEFAULT_MODEL).trim();
  const started = Date.now();
  const ai = new GoogleGenAI({ apiKey });

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const work = ai.interactions.create({
        model,
        input: prompt,
        system_instruction:
          params.systemInstruction ||
          'You are an email copywriting helper inside VARKYRO EMAIL. Return clear, concise, non-spammy transactional or announcement email copy.',
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), REQUEST_TIMEOUT_MS)
      );
      const interaction = await Promise.race([work, timeoutPromise]);
      const interactionObj = interaction as unknown as {
        outputs?: Array<{ type?: string; text?: string }>;
        steps?: Array<{ output?: { text?: string }; text?: string }>;
      };
      const outputs = Array.isArray(interactionObj.outputs)
        ? interactionObj.outputs
        : Array.isArray(interactionObj.steps)
        ? interactionObj.steps.map((s) => ({ text: s.output?.text || s.text }))
        : [];
      const text = outputs
        .filter((o) => o && typeof o.text === 'string')
        .map((o) => o.text)
        .join('\n')
        .trim();
      if (!text) {
        return {
          ok: false,
          code: 'provider_error',
          error: 'Gemini returned an empty response.',
        };
      }
      return {
        ok: true,
        text,
        model,
        durationMs: Date.now() - started,
      };
    } catch (err) {
      lastError = err;
      if (err instanceof Error && err.message === 'GEMINI_TIMEOUT') {
        return {
          ok: false,
          code: 'timeout',
          error: `Gemini request timed out after ${REQUEST_TIMEOUT_MS}ms.`,
        };
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }

  return {
    ok: false,
    code: 'provider_error',
    error: lastError instanceof Error ? lastError.message.slice(0, 180) : 'Gemini provider error.',
  };
}
