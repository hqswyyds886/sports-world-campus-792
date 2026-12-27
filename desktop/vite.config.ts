import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "portable" ? [viteSingleFile()] : [],
  build: {
    outDir: mode === "portable" ? "../dist/portable" : "dist",
    emptyOutDir: mode !== "portable",
  },
}));
