// Is this link, handle or address one of OMBRA's? A pure function, used by /links and by its test
// (public/js/official.test.mjs). It only knows the list below: anything else is "not one of ours".
// verdicts: "ok" (ours), "right" (run by others, but it opens the right token), "care" (cannot say yes), "no" (not ours).
const lc = (s) => String(s || "").toLowerCase();
const PAIR = "0x33ed158a14b74af6c7ee7581a27ab55f29299747cbfe776fbcb9291f7b7ab5e6"; // the $OMBRA pool on DEX Screener (Pons v4 pool id, 23 Dec 2026)
const X = new Set(["ombrafi_xyz"]), TG = new Set(["ombrafi", "ombrafichat", "ombrafi_bot"]);
const NPM = /^@ombrafi\/[a-z0-9._-]+$/;
const NPM_LIVE = true; // the @ombrafi packages are on npm (user ombrafi, 23 Dec 2026)
const npmVerdict = (ours) => !ours ? r("no", "This is not our package", "Our package names start with @ombrafi/.")
  : NPM_LIVE ? r("ok", "This package is ours", "Everything we publish on npm starts with @ombrafi/.")
  : r("care", "Not published by us yet", "The name is ours, but we have published nothing on npm yet. An @ombrafi/ package there today is not from us. Our packages are source on GitHub, under github.com/ombrafi.");
const VENUES = new Set(["dexscreener.com", "ponsfamily.com", "gmgn.ai", "fomo.family", "robinhoodchain.blockscout.com"]);
const r = (verdict, title, text, host = "") => ({ verdict, title, text, host }); // {host} in a text is the link's own host

export function checkOfficial(input, { ca = "" } = {}) {
  const raw = String(input || "").trim().replace(/^[<("'\s]+|[>)"'\s,;]+$/g, "");
  if (!raw) return null;
  const token = lc(ca);

  // an address on its own
  if (/^0x/i.test(raw) && !raw.includes("/")) {
    if (!/^0x[0-9a-f]{40}$/i.test(raw)) return r("no", "This is not a full address", "A contract or wallet address has 42 characters and starts with 0x. Copy the $OMBRA address from this page.");
    if (token && lc(raw) === token) return r("ok", "This is the $OMBRA token", "It matches the only $OMBRA address, character by character.");
    return r("care", "This is not the $OMBRA token", "OMBRA's other contracts are listed on the Protocol page. If this address is not there, it is not ours.");
  }
  // a handle or an npm package name
  if (raw.startsWith("@")) {
    const h = lc(raw);
    if (h === "@ombrafi_xyz") return r("ok", "This is our X account", "@OmbraFi_xyz is the only OMBRA account on X.");
    if (h === "@ombrafi") return r("care", "Ours on Telegram, not on X", "On Telegram this is our channel, t.me/ombrafi. On X it is not ours: our only account there is @OmbraFi_xyz.");
    if (h === "@ombrafichat") return r("ok", "This is our Telegram chat", "It is the only OMBRA group. Open it from this page to be sure.");
    if (h === "@ombrafi_bot") return r("ok", "This is our Telegram bot", "It is the only OMBRA bot.");
    if (NPM.test(h)) return npmVerdict(true);
    return r("no", "This is not our account", "Our names are @OmbraFi_xyz on X, t.me/ombrafi and t.me/ombrafichat on Telegram, and @ombrafi_bot for the bot.");
  }
  // a link
  let u; const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]*\.[^/]*:\d/.test(raw) ? raw : "https://" + raw.replace(/^\/\//, "");
  try { u = new URL(withScheme); } catch { return r("care", "We could not read that", "Paste a full link, a handle such as @OmbraFi_xyz, or an address that starts with 0x."); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return r("care", "We could not read that", "Paste a full link, a handle such as @OmbraFi_xyz, or an address that starts with 0x.");
  const host = lc(u.hostname).replace(/\.$/, "").replace(/^www\./, "");
  if (u.username || u.password) return r("no", "This link hides where it goes", "It really opens {host}. Do not use it.", host);
  const parts = u.pathname.split("/").filter(Boolean).map(lc), first = parts[0] || "";
  const plain = !u.port;
  if (plain && host === "ombrafi.xyz") return r("ok", "This is our site", "ombrafi.xyz is the only OMBRA website.");
  if (plain && ["x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com"].includes(host)) return X.has(first) ? r("ok", "This is our X account", "@OmbraFi_xyz is the only OMBRA account on X.") : r("no", "This is not our X account", "Our only account on X is @OmbraFi_xyz.");
  if (plain && ["t.me", "telegram.me"].includes(host)) { const n = first === "s" ? parts[1] || "" : first; return TG.has(n) ? r("ok", n === "ombrafi" ? "This is our Telegram channel" : n === "ombrafichat" ? "This is our Telegram group" : "This is our Telegram bot", "The channel is t.me/ombrafi, the group is t.me/ombrafichat and the bot is @ombrafi_bot. We have no others.") : r("no", "This is not our Telegram", "The channel is t.me/ombrafi, the group is t.me/ombrafichat and the bot is @ombrafi_bot. We have no others."); }
  if (plain && host === "github.com") return first === "ombrafi" ? r("ok", "This is our GitHub", "All our public code is under github.com/ombrafi.") : r("no", "This is not our GitHub", "All our public code is under github.com/ombrafi.");
  if (plain && host === "npmjs.com") { const n = parts[0] === "package" ? parts.slice(1, 3).join("/") : ""; return npmVerdict(NPM.test(n) || (parts[0] === "org" && parts[1] === "ombrafi") || parts[0] === "~ombrafi"); }
  if (plain && VENUES.has(host)) {
    const hit = (token && parts.includes(token)) || (host === "dexscreener.com" && PAIR && parts.includes(PAIR));
    return hit ? r("right", "It opens the right token", "{host} is run by others, not by OMBRA. The $OMBRA address in this link is correct.", host) : r("care", "It does not point to $OMBRA", "{host} is run by others, and the $OMBRA address is not in this link.", host);
  }
  if (/[o0]mbr[a4]/.test(host) || host.includes("xn--")) return r("no", "This is not our site", "{host} looks like our name, but our only site is ombrafi.xyz. Do not connect a wallet there.", host);
  return r("no", "This is not one of ours", "It is not on our list. Treat it as unofficial, whoever sent it.");
}
