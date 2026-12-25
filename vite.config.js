import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { NAME } from "./src/name.js";

// GitHub Pages can't send headers, so the build carries its content security policy in the page.
// A model of the owner's own can be on any https server, or on this computer.
const policy = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "worker-src 'self'", "img-src 'self' data:", "font-src 'self' data:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join("; ");
const contentSecurityPolicy = { name: "content-security-policy", apply: "build", transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }] };

const pageName = { name: "page-name", transformIndexHtml: { order: "pre", handler: (html) => html.replaceAll("%NAME%", NAME) } };

export default defineConfig({
  base: "./",
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false }, chunkSizeWarningLimit: 7000 },
  worker: { format: "es" },
  plugins: [react(), pageName, contentSecurityPolicy],
  test: { include: ["tests/**/*.test.js"], testTimeout: 60000, hookTimeout: 30000 },
});
