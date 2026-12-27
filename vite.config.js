import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { NAME } from "./src/name.js";

// GitHub Pages can't send headers, so the build carries its content security policy in the page.
// A model of the owner's own can be on any https server, or on this computer.
const policy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");
const contentSecurityPolicy = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" },
  ],
};

// The name is on the screen before anything else, so its letters are asked for at once.
const lettersFirst = {
  name: "letters-first",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(_, { bundle }) {
      const file = Object.keys(bundle ?? {}).find((f) => /saira-latin-standard-normal.*\.woff2$/.test(f));
      return file
        ? [
            {
              tag: "link",
              attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: `./${file}` },
              injectTo: "head",
            },
          ]
        : [];
    },
  },
};

const pageName = {
  name: "page-name",
  transformIndexHtml: { order: "pre", handler: (html) => html.replaceAll("%NAME%", NAME) },
};

export default defineConfig({
  base: "./",
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false }, chunkSizeWarningLimit: 7000 },
  worker: { format: "es" },
  plugins: [react(), pageName, lettersFirst, contentSecurityPolicy],
  test: { include: ["tests/**/*.test.js"], testTimeout: 60000, hookTimeout: 30000 },
});
