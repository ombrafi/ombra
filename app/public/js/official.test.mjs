// node --test public/js/official.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { checkOfficial } from "./official.js";
const ca = "0x0123456789abcDEF0123456789AbCdEf01234567", v = (s) => checkOfficial(s, { ca })?.verdict ?? null;
const all = (want, list) => test(want, () => { for (const s of list) assert.equal(v(s), want, s); });
all("ok", ["@ombrafi/mcp", "https://www.npmjs.com/package/@ombrafi/sdk", "https://www.npmjs.com/org/ombrafi", "ombrafi.xyz", "https://ombrafi.xyz/", "http://www.ombrafi.xyz/app#start", "OMBRAFI.xyz/links", " <https://ombrafi.xyz/devlog> ", "https://x.com/OmbraFi_xyz", "x.com/OmbraFi_xyz/status/2134945081182605448", "https://x.com/ombrafi_xyz?s=21", "twitter.com/OmbraFi_xyz",
  "https://t.me/ombrafi", "t.me/ombrafi/101/1484", "https://t.me/s/ombrafi", "t.me/ombrafi_bot?start=1", "https://t.me/ombrafichat", "@ombrafichat", "github.com/ombrafi", "https://github.com/ombrafi/ombra/blob/main/README.md", "@OmbraFi_xyz", "@OmbraFi_bot", ca, ca.toLowerCase(), `"${ca}",`]);
all("right", [`https://dexscreener.com/robinhood/${ca}`, `https://ponsfamily.com/launchpad/${ca.toLowerCase()}`, `https://gmgn.ai/robinhood/token/${ca}`, `https://fomo.family/tokens/robinhood/${ca}`, `https://robinhoodchain.blockscout.com/token/${ca}?tab=holders`]);
all("care", ["0x1111111111111111111111111111111111111111", "https://dexscreener.com/robinhood/0x1111111111111111111111111111111111111111", "https://ponsfamily.com/", "hello there", "javascript:alert(1)", "ombra", "@OmbraFi", "@ombrafi", `https://dexscreener.com/robinhood/x?ca=${ca}`]);
all("no", ["https://ombrafi.xyz@evil.com/claim", "https://ombrafi.xyz.evil.com", "https://ombrafi.xyz:8443/", "https://app.ombrafi.xyz", "ombrafi.app", "https://ombrafi-xyz.com", "ombra-airdrop.xyz", "https://0mbrafi.xyz", "https://ombrаfi.xyz", "https://x.com/OmbraFi", "https://x.com/ombrafi", "https://x.com/OmbraFi_", "https://x.com/OmbraFi0", "https://x.com/OmbraFi_xyz_", "https://x.com/OmbraFixyz", "@OmbraFi_xyz_", "https://x.com/", "https://t.me/ombrafi_support", "https://t.me/+AbCdEf", "https://t.me/ombraFі", "https://t.me/ombrafi_bott",
  "https://github.com/ombrafi-labs/ombra", "https://www.npmjs.com/package/ombrafi", "https://www.npmjs.com/package/@ombra/sdk", "@ombrafi_support", "@ombra/sdk", "0x0123456789abcDEF0123456789AbCdEf0123456", ca + "00", "https://linktr.ee/ombrafi", "https://x.com.ombrafi.xyz.co/", "https://bit.ly/abc"]);
test("empty input says nothing", () => { for (const s of ["", "   ", null, undefined]) assert.equal(checkOfficial(s, { ca }), null); });
test("one changed character in the address is never ok", () => { for (let i = 2; i < 42; i++) { const c = ca[i].toLowerCase() === "0" ? "1" : "0"; assert.notEqual(v(ca.slice(0, i) + c + ca.slice(i + 1)), "ok"); } });
test("without a token address set, no address is called the token", () => assert.equal(checkOfficial(ca, {}).verdict, "care"));
test("a link that hides its host names the real one", () => { const r = checkOfficial("https://ombrafi.xyz@evil.com/x", { ca }); assert.equal(r.host, "evil.com"); assert.ok(r.text.includes("{host}")); });
test("an @ombrafi package on npm is ours", () => assert.equal(checkOfficial("@ombrafi/sdk", { ca }).verdict, "ok"));
test("the npm profile ~ombrafi is ours, other scopes are not", () => { assert.equal(checkOfficial("https://www.npmjs.com/~ombrafi", { ca }).verdict, "ok"); assert.equal(checkOfficial("https://www.npmjs.com/package/@0mbrafi/sdk", { ca }).verdict, "no"); });
