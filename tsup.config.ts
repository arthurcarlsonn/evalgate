import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  outDir: "dist",
  dts: false,
  clean: false, // dist/index.js is the committed ncc Action bundle; never wipe it
  sourcemap: false,
  splitting: false,
  banner: { js: "#!/usr/bin/env node" },
});
