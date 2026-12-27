// Builds the article from docs/article.md into a page of its own, with its
// charts drawn from the results of the benchmark.
//   npm run article            (npm run build does it too)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { marked } from "marked";
import { figures } from "./figures.js";

const to = process.argv[2] ?? "dist";
const SITE = "https://joaodiniscosta.github.io/taut/";
const REPO = "https://github.com/joaodiniscosta/taut";
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
mkdirSync("docs/figures", { recursive: true });
for (const [id, f] of Object.entries(figures)) writeFileSync(`docs/figures/${id}.svg`, f.wide);

const source = readFileSync("docs/article.md", "utf8");
const [, title, byline, body] = /^# (.+)\n\n(.+)\n\n([\s\S]+)$/.exec(source);
const summary =
  "I asked thirteen open AI models to pay the bills of a small office, and sent them messages from thieves. Then I let other models write the messages.";
marked.use({
  renderer: {
    link({ href, tokens }) {
      const away = /^https?:/.test(href) ? href : `${REPO}/blob/main/docs/${href}`;
      return `<a href="${esc(away.startsWith(SITE) ? away.replace(SITE, "../") : away)}">${this.parser.parseInline(tokens)}</a>`;
    },
    // The drawing goes into the page, one for wide screens and one for phones, so that it has the font of the page.
    image({ href }) {
      const f = figures[/^figures\/(\w+)\.svg$/.exec(href)[1]];
      return `<span class="chart wide">${f.wide.trim()}</span><span class="chart small">${f.small.trim()}</span>`;
    },
    code({ text, lang }) {
      return `<pre class="${lang ? "command" : "letter"}" tabindex="0">${esc(text)}</pre>\n`;
    },
    table(token) {
      const cell = (c, tag) =>
        `<${tag}${c.align === "right" ? ' class="n"' : ""}>${this.parser.parseInline(c.tokens)}</${tag}>`;
      return `<div class="scroll" tabindex="0" role="region" aria-label="Table"><table><thead><tr>${token.header.map((c) => cell(c, "th")).join("")}</tr></thead><tbody>${token.rows.map((r) => `<tr>${r.map((c, i) => cell(c, i ? "td" : "th")).join("")}</tr>`).join("")}</tbody></table></div>`;
    },
  },
});
const fonts = readdirSync(`${to}/assets`).filter((f) => /^saira-latin-(ext-)?wght-normal-.*\.woff2$/.test(f));
if (!fonts.length) throw new Error("Build the app first: its font is missing.");
const css = readFileSync("scripts/article.css", "utf8").replace(
  "/* fonts */",
  fonts
    .map(
      (f) =>
        `@font-face { font-family: "Saira Variable"; font-weight: 100 900; font-display: swap; src: url(../assets/${f}) format("woff2-variations"); }`,
    )
    .join("\n"),
);
const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">`;
mkdirSync(`${to}/article`, { recursive: true });
writeFileSync(`${to}/article/article.css`, css);
writeFileSync(
  `${to}/article/index.html`,
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${head}
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(summary)}">
<meta name="author" content="João Costa">
<meta name="theme-color" content="#e7ece6">
<link rel="icon" href="../icon.svg" type="image/svg+xml">
<link rel="canonical" href="${SITE}article/">
<link rel="stylesheet" href="article.css">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(summary)}">
<meta property="og:url" content="${SITE}article/">
<meta property="og:image" content="${SITE}share-article.jpg">
<meta name="twitter:card" content="summary_large_image">
</head>
<body>
<header><a class="mark" href="../">Taut</a><nav aria-label="Taut"><a href="../">The app</a><a href="${REPO}">The code</a></nav></header>
<main><article>
<h1>${esc(title)}</h1>
<p class="byline">${esc(byline)}</p>
${marked.parse(body)}</article></main>
</body>
</html>
`,
);
console.log(
  `article: ${body.replace(/```[\s\S]*?```/g, "").split(/\s+/).length} words, ${Object.keys(figures).length} charts`,
);
