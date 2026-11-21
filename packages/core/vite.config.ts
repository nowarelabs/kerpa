import { htmlTemplates } from "@kerpa/content-mapper/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [
    htmlTemplates({
      root,
      templatesDir: "test/fixtures",
      page: "test/fixtures/index.html",
      emitHtml: false,
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
  },
});
