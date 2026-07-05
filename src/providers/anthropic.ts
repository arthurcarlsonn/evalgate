import { ProviderError, type Provider } from "../types.js";

export const anthropic: Provider = async (req) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new ProviderError("ANTHROPIC_API_KEY is not set", false);

  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: req.signal ?? null,
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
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
    throw new ProviderError("anthropic: network error", true);
  }

  if (!res.ok) {
    // Never echo the response body: it can reflect the request.
    throw new ProviderError(`anthropic: HTTP ${res.status}`, res.status === 429 || res.status >= 500, res.status);
  }
  const data = (await res.json()) as { content?: { text?: string }[] };
  const text = data.content?.[0]?.text;
  if (typeof text !== "string") throw new ProviderError("anthropic: unexpected response shape", false);
  return { text };
};
