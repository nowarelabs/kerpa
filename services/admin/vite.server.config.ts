import { defineConfig } from "vite-plus";

// workerd worker bundle. The text modules (client.js, index.html, tailwind.css)
// are injected by workerd.capnp, so Vite must leave those imports external.
export default defineConfig({
  build: {
    ssr: "src/server/index.ts",
    outDir: "build",
    emptyOutDir: false,
    target: "esnext",
    minify: false,
    rollupOptions: {
      external: ["cloudflare:workers", "client.js", "index.html", "tailwind.css"],
      output: {
        entryFileNames: "server.js",
        format: "esm",
      },
    },
  },
});
