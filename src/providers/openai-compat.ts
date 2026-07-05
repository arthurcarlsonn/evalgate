import { ProviderError, type Provider } from "../types.js";

/** OpenAI Chat Completions shape, shared by openai and openrouter. */
export function openaiCompat(label: string, url: string, keyEnv: string): Provider {
  return async (req) => {
    const key = process.env[keyEnv];
    if (!key) throw new ProviderError(`${keyEnv} is not set`, false);

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        signal: req.signal ?? null,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: req.model,
          max_tokens: req.maxTokens,
          temperature: req.temperature,
          messages: [{ role: "user", content: req.prompt }],
        }),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") throw err;
      throw new ProviderError(`${label}: network error`, true);
    }

    if (!res.ok) {
      throw new ProviderError(`${label}: HTTP ${res.status}`, res.status === 429 || res.status >= 500, res.status);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new ProviderError(`${label}: unexpected response shape`, false);
    return { text };
  };
}
