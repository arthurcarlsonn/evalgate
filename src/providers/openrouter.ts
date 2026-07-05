import { openaiCompat } from "./openai-compat.js";

export const openrouter = openaiCompat(
  "openrouter",
  "https://openrouter.ai/api/v1/chat/completions",
  "OPENROUTER_API_KEY",
);
