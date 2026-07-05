import type { Provider, ProviderId } from "../types.js";
import { anthropic } from "./anthropic.js";
import { mock } from "./mock.js";
import { openai } from "./openai.js";
import { openrouter } from "./openrouter.js";

export const providers: Record<ProviderId, Provider> = {
  anthropic,
  openai,
  openrouter,
  mock,
};

export const KEY_ENV: Record<Exclude<ProviderId, "mock">, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};
