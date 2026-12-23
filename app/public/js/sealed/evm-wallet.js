// Opening the OMBRA wallet of a connected Robinhood Chain account, shared by the wallet and the bridge page: one
// signature of the account plus a password (vendor/evm-wallet.js). Same account + same password = same wallet, on both
// pages and on any device. Nothing secret is stored: only the wallet's code, to catch a mistyped password.
import { esc, short, copy, eyes } from "/js/sealed/common.js";
import * as L from "/js/sealed/vendor/ombra.js";
import { evmMessage, canonicalSig, passwordIssue, walletCode, MIN_PASSWORD } from "/js/sealed/vendor/evm-wallet.js";

export { walletCode };
const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const okKey = (a) => `ombra.evm.ok.${a.toLowerCase()}`, recKey = (a) => `ombra.evm.v2.${a.toLowerCase()}`;
/** Forget that this account was used in this browser. */
export const forgetEvm = (a) => { try { localStorage.removeItem(okKey(a)); localStorage.removeItem(recKey(a)); } catch {} };

// The signature is the same on every network, but the wallet window names the network it is on, and another name
// there only confuses. So the wallet moves to Robinhood Chain first when it can; if not, the signing goes on.
const ROBINHOOD = "0x1237"; // 4663
async function onRobinhood(eth, say) {
  try {
    if (String(await eth.request({ method: "eth_chainId" })).toLowerCase() === ROBINHOOD) return;
    say?.("Switching your wallet to Robinhood Chain…");
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: ROBINHOOD }] });
  } catch { /* any network can sign */ }
}

const sign = async (eth, account) => {
  const sig = String(await eth.request({ method: "personal_sign", params: ["0x" + L.bytesToHex(L.utf8(evmMessage(account))), account] }));
  return { sig, key: L.bytesToHex(canonicalSig(sig)) };
};
export const signOnce = async (eth, account) => { await onRobinhood(eth); return (await sign(eth, account)).sig; };

export const pwField = (id, label, auto) => `<div class="field"><label for="${id}">${label}</label><input class="input" type="password" id="${id}" autocomplete="${auto}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>`;

/** Six words from the 2,048-word list: 66 bits, before the cost of Argon2id. */
const suggestion = () => L.seedToWords(L.newSeed()).split(" ").slice(0, 6).join(" ");

/**
 * Asks for the signature and the password; resolves with { seed (hex), tag, old }, or null when the visitor goes back.
 *   eth, account  the connected wallet
 *   say(text)     status line while the wallet window is open
 *   call(msg)     the page's wallet worker
 *   shell(html)   puts a step on the page and returns its element
 *   allowOld      testnet only: wallets made before the password existed can still be opened
 */
export async function openEvmWallet({ eth, account, say, call, shell, allowOld = false }) {
  await onRobinhood(eth, say);
  say("Sign to open your OMBRA wallet. It sends nothing and costs nothing.");
  const first = await sign(eth, account);
  // smart and passkey accounts sign differently every time; a wallet made from such a signature could never be opened
  // again, so the first time in this browser the signature is asked for twice and compared
  const usedBefore = !!get(okKey(account));
  if (!usedBefore) {
    say("Sign once more: this checks that the wallet signs the same way every time.");
    if ((await sign(eth, account)).key !== first.key) throw new Error("This wallet signs differently each time (smart and passkey accounts do), so it cannot open an OMBRA wallet. Use MetaMask, Rabby or OKX, or create an OMBRA wallet with 24 words.");
    set(okKey(account), true);
  }
  const rec = get(recKey(account));
  const derive = (pw) => call({ type: "evm-seed", sig: first.sig, pw });
  const older = () => call({ type: "evm-seed", sig: first.sig, old: true }).then((r) => ({ seed: r.seed, tag: r.tag, old: true }));
  const user = `<input type="text" name="username" autocomplete="username" value="${esc(account.toLowerCase())}" hidden>`;
  const oldLink = allowOld ? `<button type="button" class="sl-linkbtn" id="ew-old">Open the older test wallet made without a password</button>` : "";

  return new Promise((resolve) => {
    const step = (html) => {
      const el = shell(html);
      eyes(el);
      const q = (s) => el.querySelector(s);
      q("#ew-back") && (q("#ew-back").onclick = () => resolve(null));
      q("#ew-old") && (q("#ew-old").onclick = async () => resolve(await older()));
      return q;
    };
    const err = (q, t) => { const m = q("#ew-msg"); m.textContent = t; m.className = "sl-note err"; };
    const finish = (r) => { set(recKey(account), { tag: r.tag }); resolve({ seed: r.seed, tag: r.tag, old: false }); };
    const run = async (q, pw) => {
      const b = q("#ew-go"), label = b.textContent;
      b.disabled = true; b.textContent = "Opening…"; q("#ew-msg").textContent = "";
      try { return await derive(pw); } catch (e) { err(q, e.message || String(e)); return null; } finally { b.disabled = false; b.textContent = label; }
    };

    const known = () => {
      const q = step(`<span class="sl-label acc"><i></i>Wallet ${esc(walletCode(rec.tag))}</span><h2>Your OMBRA password.</h2>
        <p class="lead">The second half of the key to this wallet, next to the signature of <b class="sl-mono">${esc(short(account, 6, 4))}</b>.</p>
        <form id="ew-f" class="fields">${user}${pwField("ew-p", "OMBRA password", "current-password")}</form>
        <p class="sl-note" id="ew-msg" role="alert"></p>
        <div class="btns"><button class="btn primary" id="ew-go" type="submit" form="ew-f">Open wallet</button><button class="btn" id="ew-back" type="button">Back</button></div>
        <div class="sl-row sl-gap"><button type="button" class="sl-linkbtn" id="ew-any" hidden>Open that other wallet instead</button>${oldLink}</div>`);
      let other = null;
      q("#ew-f").onsubmit = async (e) => {
        e.preventDefault();
        q("#ew-any").hidden = true;
        const r = await run(q, q("#ew-p").value);
        if (!r) return;
        if (r.tag === rec.tag) return finish(r);
        other = r;
        err(q, `Not the password of wallet ${walletCode(rec.tag)}. It would open another wallet, ${walletCode(r.tag)}.`);
        q("#ew-any").hidden = false;
      };
      q("#ew-any").onclick = () => finish(other);
      q("#ew-p").focus();
    };

    const fresh = () => {
      const q = step(`<span class="sl-label acc"><i></i>Second lock</span><h2>Add a password only you know.</h2>
        <p class="lead">${usedBefore && allowOld ? "Connected wallets now need a password too. " : ""}Your wallet is made from this account <b>and</b> this password. If the account key ever leaks, or is broken one day, the wallet still stays shut.</p>
        <form id="ew-f" class="fields">${user}${pwField("ew-p", `New OMBRA password · ${MIN_PASSWORD}+ characters`, "new-password")}${pwField("ew-p2", "Repeat it", "new-password")}</form>
        <div class="sl-row sl-gap"><button type="button" class="btn sm" id="ew-sg">Suggest a strong one</button><code class="sl-mono" id="ew-sv" hidden></code><button type="button" class="btn sm" id="ew-cp" hidden>Copy</button></div>
        <label class="sl-check"><input type="checkbox" id="ew-ok"><span>I saved this password somewhere safe. Nobody can reset it, and without it the coins cannot be reached.</span></label>
        <p class="sl-note" id="ew-msg" role="alert"></p>
        <div class="btns"><button class="btn primary" id="ew-go" type="submit" form="ew-f">Continue</button><button class="btn" id="ew-back" type="button">Back</button></div>
        <div class="sl-row sl-gap"><button type="button" class="sl-linkbtn" id="ew-have">I already have an OMBRA password for this account</button>${oldLink}</div>`);
      q("#ew-sg").onclick = () => { const s = suggestion(); q("#ew-p").value = q("#ew-p2").value = s; q("#ew-sv").textContent = s; q("#ew-sv").hidden = q("#ew-cp").hidden = false; q("#ew-ok").checked = false; q("#ew-msg").textContent = ""; };
      q("#ew-cp").onclick = () => copy(q("#ew-sv").textContent, "Password copied. Save it, then clear the clipboard");
      q("#ew-have").onclick = have;
      q("#ew-f").onsubmit = async (e) => {
        e.preventDefault();
        const pw = q("#ew-p").value, bad = passwordIssue(pw, account);
        if (bad) return err(q, bad);
        if (pw !== q("#ew-p2").value) return err(q, "The two passwords do not match.");
        if (!q("#ew-ok").checked) return err(q, "Confirm that you saved the password first.");
        const r = await run(q, pw);
        if (r) confirmCode(r, true);
      };
      q("#ew-p").focus();
    };

    const have = () => {
      const q = step(`<span class="sl-label acc"><i></i>New browser</span><h2>Your OMBRA password.</h2>
        <p class="lead">Type the password you chose for this account. The same account and password open the same wallet on any device.</p>
        <form id="ew-f" class="fields">${user}${pwField("ew-p", "OMBRA password", "current-password")}</form>
        <p class="sl-note" id="ew-msg" role="alert"></p>
        <div class="btns"><button class="btn primary" id="ew-go" type="submit" form="ew-f">Continue</button><button class="btn" id="ew-new" type="button">I have none yet</button></div>`);
      q("#ew-new").onclick = fresh;
      q("#ew-f").onsubmit = async (e) => { e.preventDefault(); const r = await run(q, q("#ew-p").value); if (r) confirmCode(r, false); };
      q("#ew-p").focus();
    };

    const confirmCode = (r, made) => {
      const q = step(`<span class="sl-label acc"><i></i>Wallet code</span><div class="wl-code">${esc(walletCode(r.tag))}</div>
        <p class="lead">${made ? "Keep this code next to your password. On another device the same code means the password was typed right; a different code means it was not." : "Compare it with the code on your other device (Security, in the wallet). A different code means the password was mistyped, and this would be another, empty wallet."}</p>
        <div class="btns"><button class="btn primary" id="ew-go" type="button">${made ? "Open wallet" : "Same code, open"}</button><button class="btn" id="ew-again" type="button">${made ? "Change the password" : "Try the password again"}</button></div>`);
      q("#ew-go").onclick = () => finish(r);
      q("#ew-again").onclick = made ? fresh : have;
      q("#ew-go").focus();
    };

    rec?.tag ? known() : fresh();
  });
}
