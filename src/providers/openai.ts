import { openaiCompat } from "./openai-compat.js";

export const openai = openaiCompat(
  "openai",
  "https://api.openai.com/v1/chat/completions",
  "OPENAI_API_KEY",
);
