// Tiny page builder: public/src/<name>.html holds only <main>…</main> + front-matter; this wraps the shared <head>.
// node tools/page.mjs  → writes public/<name>.html for every source page.
// Front-matter: title, desc, css, js, body (body class), bare (no site.css; site.js only with sitejs: 1),
// chrome (the shared header + footer; on by default unless bare), studio (concept A pages: the home frame with the
// studio panel; implies bare + chrome + site.js), frame (the clearing frame to preload, e.g. 001), noindex (keep it
// out of search engines), path (the public URL when it is not /<name>, e.g. /sealed/wallet).
// The shared header and footer come from public/js/chrome-markup.js and are written into the page, so they are on
// the first paint and persist through cross-page view transitions. A page may place them with <!--header--> and
// <!--footer--> markers; otherwise the header opens <body> and the footer closes it.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { headerHTML, footerHTML, frameHTML } from "../public/js/chrome-markup.js";
const SRC = new URL("../public/src/", import.meta.url).pathname, OUT = new URL("../public/", import.meta.url).pathname;
const CONF = JSON.parse(readFileSync(new URL("../config/site.json", import.meta.url), "utf8"));
// the CA is never baked into a page: /js/site.js fills every CA slot from /config.js, so a page built before the
// token exists (or with an old address in the config) can never show the wrong contract
const S = { brand: CONF.brand || "OMBRA", tokenSymbol: CONF.tokenSymbol || "OMBRA", ca: "", x: CONF.x || "", telegram: CONF.telegram || "", github: CONF.github || "", chainName: "Robinhood Chain" };
for (const f of readdirSync(SRC).filter((f) => f.endsWith(".html"))) {
  const raw = readFileSync(SRC + f, "utf8");
  const m = raw.match(/^<!--\s*([\s\S]*?)-->\n?/);
  const meta = Object.fromEntries((m ? m[1] : "").split("\n").map((l) => l.match(/^\s*(\w+):\s*(.*)$/)).filter(Boolean).map((x) => [x[1], x[2].trim()]));
  let body = (m ? raw.slice(m[0].length) : raw).trim();
  const studio = Boolean(meta.studio);
  const bare = studio || Boolean(meta.bare);
  const chrome = studio || (meta.chrome ? meta.chrome !== "0" : !bare);
  const siteJs = !bare || studio || Boolean(meta.sitejs);
  const css = (meta.css || "").split(",").map((s) => s.trim()).filter(Boolean).map((c) => `<link rel="stylesheet" href="/css/${c}.css">`).join("\n  ");
  const js = (meta.js || "").split(",").map((s) => s.trim()).filter(Boolean).map((j) => `<script type="module" src="/js/${j}.js"></script>`).join("\n  ");
  const title = meta.title || "OMBRA";
  const desc = meta.desc || "OMBRA lends USDG to ERC-8004 AI agents on Robinhood Chain. Every line stands on a backer's own money, and every repayment is a public block.";
  const path = meta.path || (f === "index.html" ? "/" : "/" + f.replace(/\.html$/, ""));
  if (chrome) {
    const hdr = headerHTML({ path, S }) + "\n" + frameHTML({ S }), ftr = footerHTML({ S });
    body = body.includes("<!--header-->") ? body.replace("<!--header-->", hdr) : `${hdr}\n${body}`;
    body = body.includes("<!--footer-->") ? body.replace("<!--footer-->", ftr) : `${body}\n${ftr}`;
  }
  const preloadHead = meta.preload ? `
  <link rel="preload" as="image" href="${meta.preload}"${meta.preloadm ? ` media="(min-aspect-ratio: 4/5)">
  <link rel="preload" as="image" href="${meta.preloadm}" media="(max-aspect-ratio: 4/5)"` : ""}>` : "";
  const studioHead = studio ? `
  <link rel="expect" href="#col-end" blocking="render">
  <script src="/js/vt-gate.js"></script>
  <script src="/vendor/gsap.min.js" defer></script>` : "";
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${desc}">${meta.noindex ? `
  <meta name="robots" content="noindex, nofollow">` : ""}${meta.feed ? `
  <link rel="alternate" type="application/rss+xml" title="OMBRA dev log" href="${meta.feed}">` : ""}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="OMBRA">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${desc}">
  <meta property="og:url" content="https://ombrafi.xyz${path}">
  <meta property="og:image" content="https://ombrafi.xyz/img/og-ombra.jpg?v=1">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@OmbraFi">
  <meta name="twitter:image" content="https://ombrafi.xyz/img/og-ombra.jpg?v=1">
  <meta name="theme-color" content="#020817">${preloadHead}
  <script>document.documentElement.dataset.theme="dark"</script>
  <link rel="icon" href="/favicon.ico?v=6" sizes="any">
  <link rel="icon" type="image/png" sizes="32x32" href="/img/fav-32.png?v=6">
  <link rel="apple-touch-icon" href="/img/fav-180.png?v=6">
  <link rel="preload" href="/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/ibm-plex-mono-400-latin.woff2" as="font" type="font/woff2" crossorigin>
  <script src="/js/vt-safe.js"></script>${chrome ? `
  <script>try{var d=document.documentElement;if(location.pathname==="/"||!sessionStorage.getItem("ombra.seen"))d.classList.add("ob-loading")}catch(e){}</script>` : ""}${studioHead}
  ${bare ? "" : '<link rel="stylesheet" href="/css/site.css">'}
  ${chrome ? '<link rel="stylesheet" href="/css/chrome.css">' : ""}
  ${css}
  <link rel="stylesheet" href="/css/skin.css">${meta.telegram ? `
  <script src="/js/tg-boot.js"></script>` : ""}
  <script src="/config.js"></script>
  <script type="importmap">{"imports":{"three":"/vendor/three.module.js","three/addons/":"/vendor/jsm/"}}</script>
  ${siteJs ? '<script type="module" src="/js/site.js"></script>' : ""}
  ${js}
</head>
<body class="${[studio ? "studio" : "", meta.body || ""].filter(Boolean).join(" ")}">
${body}
</body>
</html>
`;
  writeFileSync(OUT + f, html);
  console.log("built", f);
}
