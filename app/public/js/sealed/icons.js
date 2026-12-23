// Line icons for the sealed pages (1.5 px strokes on a 16 grid, square caps like the rest of OMBRA) and the wallet
// avatar: a 5 x 5 pixel mark, mirrored, drawn from a hash of the wallet or contact address.
const i = (d, extra = "") => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true"${extra}>${d}</svg>`;

export const IC = {
  overview: i('<path d="M2 2h5v5H2zM9 2h5v3H9zM9 7h5v7H9zM2 9h5v5H2z"/>'),
  send: i('<path d="M8 13V3M4 7l4-4 4 4"/>'),
  receive: i('<path d="M8 3v10M4 9l4 4 4-4"/>'),
  activity: i('<path d="M1.5 8h3l2-5 3 10 2-5h3"/>'),
  faucet: i('<path d="M8 2.5c2.6 3.1 4 5.3 4 7a4 4 0 0 1-8 0c0-1.7 1.4-3.9 4-7z"/>'),
  bridge: i('<path d="M1.5 11h13M3.5 11V7M12.5 11V7M1.5 7c2.5 0 3.8-3 6.5-3s4 3 6.5 3"/>'),
  contacts: i('<path d="M5.5 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 13.5c.6-2.4 2-3.6 4-3.6s3.4 1.2 4 3.6M11 3a2.2 2.2 0 0 1 0 4.3M12.2 9.9c1.2.5 2 1.7 2.3 3.6"/>'),
  profile: i('<path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 14.5c.8-3 2.8-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/>'),
  security: i('<path d="M8 1.5 13.5 4v4c0 3.2-2.3 5.6-5.5 6.5C4.8 13.6 2.5 11.2 2.5 8V4z"/><path d="m5.5 8 1.8 1.8L10.7 6.4"/>'),
  lock: i('<path d="M3.5 7.5h9v7h-9zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5"/>'),
  key: i('<path d="M6 10a3.5 3.5 0 1 1 2.6-1.2L14 14.2M11.5 11.7 10 13.2M12.8 13 11.3 14.5"/>'),
  restore: i('<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9L2.5 5.7M2.5 2.5v3.2h3.2"/>'),
  wallet: i('<path d="M2 4.5h11.5v9H2zM2 4.5 10.5 2v2.5M10 9h1.5"/>'),
  arrow: i('<path d="M3 8h10M9 4l4 4-4 4"/>'),
  out: i('<path d="M5 11l6-6M6 5h5v5"/>'),
  copy: i('<path d="M5 5h9v9H5zM11 5V2H2v9h3"/>'),
  down: i('<path d="M8 2v9M4.5 7.5 8 11l3.5-3.5M2.5 14h11"/>'),
  up: i('<path d="M8 11V2M4.5 5.5 8 2l3.5 3.5M2.5 14h11"/>'),
  edit: i('<path d="M10.5 2.5l3 3-8 8H2.5v-3z"/>'),
  trash: i('<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.8 10h6.4L12 4"/>'),
  plus: i('<path d="M8 3v10M3 8h10"/>'),
  search: i('<path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.6 10.6 14 14"/>'),
  camera: i('<path d="M1.5 4.5h3l1.2-2h4.6l1.2 2h3v9h-13z"/><path d="M8 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"/>'),
  eye: i('<path d="M1.8 8S4.2 3.5 8 3.5 14.2 8 14.2 8 11.8 12.5 8 12.5 1.8 8 1.8 8z"/><path d="M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>'),
  check: i('<path d="m3 8.5 3 3 7-7"/>'),
  close: i('<path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/>'),
  seal: i('<path d="M8 1.5 14 5v6l-6 3.5L2 11V5z"/><path d="M8 8.5 14 5M8 8.5 2 5M8 8.5v6"/>'),
  reward: i('<path d="M8 1.5 9.9 5.6l4.4.5-3.3 3 .9 4.4L8 11.3l-3.9 2.2.9-4.4-3.3-3 4.4-.5z"/>'),
  upload: i('<path d="M8 10V2M4.5 5.5 8 2l3.5 3.5M2.5 10v4h11v-4"/>'),
  x: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.2 2.3h3.3l-7.2 8.3 8.5 11.2h-6.7l-5.2-6.8-6 6.8H1.7l7.7-8.8L1.3 2.3h6.8l4.7 6.2zm-1.2 17.5h1.8L7.1 4.1H5.1z"/></svg>',
  tg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.3 18.6 20c-.2 1.1-.9 1.4-1.8.9l-5.1-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.4-8.5c.4-.4-.1-.6-.6-.2L5.8 13.5.8 11.9c-1.1-.3-1.1-1.1.2-1.6L20.5 2.8c.9-.3 1.7.2 1.4 1.5z"/></svg>',
};

// FNV-1a over the string, stretched to as many 32-bit words as asked for
function hashWords(s, n) {
  const out = [];
  let h = 0x811c9dc5;
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < s.length; j++) { h ^= s.charCodeAt(j); h = Math.imul(h, 0x01000193) >>> 0; }
    h ^= k + 0x9e3779b9; h = Math.imul(h, 0x01000193) >>> 0;
    out.push(h);
  }
  return out;
}
/** A 5 x 5 mirrored pixel mark in the OMBRA blues, on the night panel. */
export function avatarSvg(seed = "") {
  const [a, b] = hashWords(String(seed), 2);
  const tones = ["#4c8dff", "#2f7bff", "#6fd3ff", "#cfe0ff"];
  const fg = tones[b % tones.length], fg2 = tones[(b >>> 3) % tones.length];
  let cells = "";
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
    if (!((a >>> (y * 3 + x)) & 1)) continue;
    const c = (a >>> (15 + y)) & 1 ? fg : fg2;
    cells += `<rect x="${4 + x * 4}" y="${4 + y * 4}" width="4" height="4" fill="${c}"/>`;
    if (x < 2) cells += `<rect x="${4 + (4 - x) * 4}" y="${4 + y * 4}" width="4" height="4" fill="${c}"/>`;
  }
  return `<svg viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" fill="#06102c"/>${cells}</svg>`;
}
