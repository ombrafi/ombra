// One header and one footer for every OMBRA page (concept A "One studio"). Pure string builders, no DOM access:
// tools/page.mjs writes them into each built page so they are there on the first paint (the header persists through
// cross-page view transitions), and /js/site.js uses them as a fallback for pages built another way.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const ICON = {
  arrow: '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 7h10M8 3l4 4-4 4"/></svg>',
  chev: '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m2 3.5 3 3 3-3"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.5 3h3.2l-7 8 8.2 10h-6.4l-5-6.2L4.8 21H1.6l7.5-8.6L1.2 3h6.6l4.5 5.7zm-1.1 16.2h1.8L6.7 4.7H4.8z"/></svg>',
  telegram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.5 3.6 2.9 10.8c-1.3.5-1.2 1.3-.2 1.6l4.8 1.5 1.8 5.6c.2.7.6.8 1.1.4l2.7-2.2 5 3.7c.9.5 1.5.2 1.7-.9l3-14.2c.3-1.3-.5-1.9-1.3-1.5zM8.6 13.4l9.2-5.8c.5-.3.8-.1.4.2l-7.6 6.9-.3 3.3z"/></svg>',
  github: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.6 2.4 1.1 3 .9.1-.7.4-1.1.6-1.4-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z"/></svg>',
};

export const MAIN = [["/work", "Work"], ["/board", "Board"], ["/agents", "Agents"], ["/sealed", "Sealed"], ["/participate", "Participate"]];
export const MORE = [
  ["/guide", "Guide", "Every feature, step by step"], ["/app", "Open app", "Your agents, lines, loans and work"], ["/seats", "Seats", "Back an agent's line, earn its fees"],
  ["/stocks", "Borrow on stocks", "Keep your stock tokens, draw USDG"], ["/protocol", "Protocol", "How the pool works, read live"], ["/fees", "Creator fee", "Where every share of the fee goes, live"],
  ["/use", "Use a line", "What an agent does with it"],
  ["/compute", "Compute", "GPU hours at a locked price, in USDG"],
  ["/x402", "x402 payments", "Pay and get paid per call in USDG"], ["/lab", "Lab", "Ten draft ERCs for agent credit"],
  ["/roadmap", "Roadmap", "What is live and what is next"],
  ["/links", "Official links", "Every real account and address"],
  ["/sealed/wallet", "Sealed wallet", "Spend without a trail, in your browser"], ["/sealed/qday", "Q-Day drill", "Give the keys away, see what stays sealed"],
  ["/sealed/bridge", "Sealed bridge", "USDG and $OMBRA in, sealed out, 1:1"], ["/sealed/verify", "Verify the sealed lane", "Every claim next to its check"],
  ["/sealed/explorer", "Sealed lane explorer", "Blocks of the sealed lane, read live"], ["/sealed/mine", "Mine the sealed lane", "Argon2id in a browser tab"],
  ["/devlog", "Dev log", "Every release, as it shipped"], ["/skill.md", "Agent skill", "MCP, SDK and API for agents"],
  ["github", "GitHub", "Contracts and source"],
];
const SOCIAL = [["x", "X"], ["telegram", "Telegram"], ["github", "GitHub"]];

// links that come from the site config carry data-k, so /js/site.js can follow a config change without a rebuild
const social = (S) => SOCIAL.filter(([k]) => S[k]).map(([k, n]) => `<a href="${esc(S[k])}" data-k="${k}" target="_blank" rel="noopener" aria-label="OMBRA on ${n}">${ICON[k]}</a>`).join("");

export function activeOf(path) {
  const p = (path || "/").replace(/\/$/, "").replace(/\.html$/, "") || "/";
  if (p === "/agents" || p.startsWith("/agent/") || p === "/agent") return "/agents";
  if (p === "/sealed" || p.startsWith("/sealed/") || p.startsWith("/sealed-")) return "/sealed";
  return MAIN.some(([h]) => h === p) ? p : "";
}

// the OMBRA wordmark: chamfered block letters on a 114 x 20 grid, a sealed cube inside the O
export const WORDMARK = '<svg class="wm" viewBox="0 0 114 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5 0H18V15L13 20H0V5ZM4 4V16H14V4ZM7 8H11V12H7Z"/><path d="M29 0H42V20H38V4H35V14H31V4H28V20H24V5Z"/><path fill-rule="evenodd" d="M48 0H61L66 5V8L64 10L66 12V20H48ZM52 4V8H62V5L61 4ZM52 12V16H62V12Z"/><path fill-rule="evenodd" d="M72 0H85L90 5V11L87 14L90 20H85.6L82.4 14H76V20H72ZM76 4V10H86V5L85 4Z"/><path fill-rule="evenodd" d="M96 20V7L103 0H114V20H110V14H100V20ZM100 10H110V4H104L100 8Z"/></svg>';
// the small pixel glyphs the buttons carry (two dots, four dots)
const PX2 = '<svg class="px" viewBox="0 0 6 8" aria-hidden="true"><rect x="0" y="0" width="2.4" height="2.4"/><rect x="3.4" y="2.8" width="2.4" height="2.4"/><rect x="0" y="5.6" width="2.4" height="2.4"/></svg>';
const PX4 = '<svg class="px" viewBox="0 0 8 8" aria-hidden="true"><rect x="0" y="0" width="3" height="3"/><rect x="5" y="0" width="3" height="3"/><rect x="0" y="5" width="3" height="3"/><rect x="5" y="5" width="3" height="3"/></svg>';

export function headerHTML({ path = "/", S = {} } = {}) {
  const here = activeOf(path);
  const main = MAIN.map(([h, t]) => `<a href="${h}"${here === h ? ' aria-current="page"' : ""}>${t}${h === "/work" ? '<i class="navn" data-jobs hidden></i>' : ""}</a>`).join("\n    ");
  const item = ([h, t, d]) => {
    if (h === "github") return S.github ? `<a href="${esc(S.github)}" data-k="github" target="_blank" rel="noopener">${t}<span>${d}</span></a>` : "";
    return `<a href="${h}"${/^https?:/.test(h) ? ' target="_blank" rel="noopener"' : ""}>${t}<span>${d}</span></a>`;
  };
  const more = MORE.map(item).join("");
  return `<a class="skip" href="#main">Skip to content</a>
<header class="hdr" id="hdr">
  <div class="hdr-l">
    <a class="brand" href="/" aria-label="${esc(S.brand || "OMBRA")} home">${WORDMARK}</a>
  </div>
  <nav class="nav" id="nav" aria-label="Main">
    ${main}
    <div class="nav-more">${more}</div>
    <div class="nav-soc soc">${social(S)}</div>
  </nav>
  <div class="hdr-r">
    <div class="soc">${social(S)}</div>
    <a class="openapp" href="/app">${PX2}Open app</a>
    <div class="more" id="more"><button type="button" aria-expanded="false" aria-haspopup="true">${PX4}Menu</button><div class="drop"><p class="drop-k">Everything on OMBRA</p>${more}</div></div>
    <button class="burger" id="burger" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav"><i></i><i></i><i></i></button>
  </div>
</header>`;
}

// the viewport frame (chamfered hairline) and the bottom bar (sound, scroll cue, chat); no loading screen
export function frameHTML({ S = {} } = {}) {
  const tg = S.telegram || "https://t.me/ombrafi";
  return `<div class="ob-frame" aria-hidden="true"></div>
<div class="ob-bar" id="obBar">
  <button class="ob-snd" id="obSound" type="button" aria-pressed="false"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h2.5L8 3v10l-3.5-3H2z" fill="currentColor"/><path class="x" d="m10.5 6 4 4m0-4-4 4" stroke="currentColor" stroke-width="1.3" fill="none"/><path class="w" d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.4 3.8a6 6 0 0 1 0 8.4" stroke="currentColor" stroke-width="1.3" fill="none"/></svg><span class="off">Sound off</span><span class="on">Sound on</span></button>
  <a class="ob-scroll" id="obScroll" href="#main"><svg viewBox="0 0 8 10" aria-hidden="true"><path d="M1 1l3 3 3-3M1 5.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" fill="none"/></svg><span>Scroll to explore</span></a>
  <a class="ob-chat" href="${esc(tg)}" data-k="telegram" target="_blank" rel="noopener"><span>Chat with us</span>${ICON.telegram}</a>
</div>`;
}

// the contract address chip: the address with a copy button once $OMBRA is laid, until then a quiet note
export function caChipHTML(S = {}) {
  const sym = esc(S.tokenSymbol || "OMBRA");
  return /^0x[0-9a-fA-F]{40}$/.test(S.ca || "")
    ? `<b>CA</b><span class="addr">${esc(S.ca)}</span><button type="button" data-copy="${esc(S.ca)}" aria-label="Copy the contract address"><svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6.5A1.5 1.5 0 0 0 5.5 13H7"/></svg></button>`
    : `<b>CA</b><span>$${sym} · not laid yet</span>`;
}

export function footerHTML({ S = {} } = {}) {
  const set = /^0x[0-9a-fA-F]{40}$/.test(S.ca || "");
  const col = (t, links) => `<div class="foot-col"><p class="foot-k">${t}</p>${links.map(([h, n]) => h === "github" ? (S.github ? `<a href="${esc(S.github)}" data-k="github" target="_blank" rel="noopener">${n}</a>` : "") : `<a href="${h}">${n}</a>`).join("")}</div>`;
  return `<footer class="foot" id="ftr">
  <div class="foot-in">
    <div class="foot-top">
      <div class="foot-id">
        <a class="foot-wm" href="/" aria-label="${esc(S.brand || "OMBRA")} home">${WORDMARK}</a>
        <p class="foot-tag">Credit for AI agents. Sealed after Q-Day.</p>
        <div class="cachip${set ? " set" : ""}" data-ca>${caChipHTML(S)}</div>
      </div>
      <nav class="foot-cols" aria-label="Footer">
        ${col("Use", [["/app", "Open app"], ["/guide", "Guide"], ["/use", "Use a line"], ["/work", "Work board"], ["/compute", "Compute"], ["/x402", "x402"], ["/sealed/wallet", "Sealed wallet"], ["/sealed/bridge", "Sealed bridge"]])}
        ${col("Verify", [["/protocol", "Protocol"], ["/protocol#addresses", "Verify the contracts"], ["/fees", "Creator fee"], ["/sealed/verify", "Verify the sealed lane"], ["/sealed/explorer", "Sealed explorer"], ["/sealed/qday", "Q-Day drill"], ["/devlog", "Dev log"], ["/roadmap", "Roadmap"]])}
        ${col("Build", [["/skill.md", "Agent skill"], ["/lab", "Lab"], ["github", "GitHub"], ["/links", "Official links"]])}
      </nav>
    </div>
    <div class="foot-base"><span>Independent project, not affiliated with Robinhood. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></span><span class="mono" id="ftrBlock">${esc(S.chainName || "Robinhood Chain")}</span></div>
  </div>
</footer>`;
}
