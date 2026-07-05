import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropic } from "../../src/providers/anthropic.js";
import { openai } from "../../src/providers/openai.js";
import { openrouter } from "../../src/providers/openrouter.js";
import { mock } from "../../src/providers/mock.js";
import { ProviderError, type ProviderRequest } from "../../src/types.js";

const req: ProviderRequest = { model: "m", prompt: "hello", temperature: 0, maxTokens: 10 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function stubFetch(response: object, status = 200) {
  const fn = vi.fn(async () => new Response(JSON.stringify(response), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("anthropic", () => {
  it("errors without a key, before any fetch", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetchSpy = stubFetch({});
    await expect(anthropic(req)).rejects.toThrow(/ANTHROPIC_API_KEY is not set/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends the Messages API shape and reads content[0].text", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    const fetchSpy = stubFetch({ content: [{ text: "out" }] });
    const result = await anthropic(req);
    expect(result.text).toBe("out");
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(headers["x-api-key"]).toBe("k");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ model: "m", max_tokens: 10, temperature: 0 });
  });

  it("classifies 429 as retryable and 400 as not, without echoing bodies", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    stubFetch({ secret: "leak" }, 429);
    const err429 = await anthropic(req).catch((e: ProviderError) => e);
    expect(err429).toBeInstanceOf(ProviderError);
    expect((err429 as ProviderError).retryable).toBe(true);
    expect((err429 as ProviderError).message).not.toContain("leak");

    stubFetch({}, 400);
    const err400 = await anthropic(req).catch((e: ProviderError) => e);
    expect((err400 as ProviderError).retryable).toBe(false);
  });
});

describe("openai + openrouter", () => {
  it("openai reads choices[0].message.content with Bearer auth", async () => {
    vi.stubEnv("OPENAI_API_KEY", "ok");
    const fetchSpy = stubFetch({ choices: [{ message: { content: "hi" } }] });
    const result = await openai(req);
    expect(result.text).toBe("hi");
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer ok");
  });

  it("openrouter hits the openrouter endpoint", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "rk");
    const fetchSpy = stubFetch({ choices: [{ message: { content: "r" } }] });
    await openrouter(req);
    expect((fetchSpy.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
  });

  it("classifies 500 as retryable", async () => {
    vi.stubEnv("OPENAI_API_KEY", "ok");
    stubFetch({}, 500);
    const err = await openai(req).catch((e: ProviderError) => e);
    expect((err as ProviderError).retryable).toBe(true);
  });
});

describe("mock", () => {
  it("answers PASS for judge calls", async () => {
    expect((await mock({ ...req, isJudge: true })).text).toBe("PASS");
  });
  it("falls back to a fixed string without a mock file", async () => {
    expect((await mock({ ...req, caseId: "nope", mockDir: "/tmp" })).text).toContain("MOCK OUTPUT");
  });
});
