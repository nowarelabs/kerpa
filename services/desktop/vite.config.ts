import { htmlTemplates } from "@kerpa/content-mapper/vite";
import { defineConfig } from "vite-plus";

// Browser bundle for the POS shell. The fixed filename is important because
// workerd embeds it as a text module.
export default defineConfig({
  plugins: [
    htmlTemplates({
      templatesDir: "src/app/lib/templates",
      page: "src/index.html",
    }),
  ],
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  build: {
    outDir: "build",
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: "src/app/client.ts",
      formats: ["es"],
      fileName: () => "client.js",
    },
  },
});
