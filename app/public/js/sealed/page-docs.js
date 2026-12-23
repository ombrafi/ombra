// ombrafi.xyz/sealed/docs: the table of contents follows the reading position; the contract line fills from the config.
import { $, $$, esc, S } from "/js/sealed/common.js";

const line = $("#ca-line");
if (line && S.ca) line.innerHTML = `Contract address: <button class="ac sl-linkbtn" data-copy="${esc(S.ca)}">${esc(S.ca)}</button>`;
const br = $("#br-line");
if (br && S.sealedBridge?.contract) br.innerHTML = `The bridge contract is on Robinhood Chain at <a class="ac" href="https://robinhoodchain.blockscout.com/address/${esc(S.sealedBridge.contract)}?tab=contract" target="_blank" rel="noopener">${esc(S.sealedBridge.contract)}</a>.`;

const links = $$(".toc a");
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) links.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id));
}), { rootMargin: "-30% 0px -60% 0px" });
$$(".doc .sec[id]").forEach((s) => io.observe(s));
