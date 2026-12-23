// Bundle the shared crypto for the browser. Run after changing anything in lib/. The pages that use it live in the
// OMBRA app (ombrafi.xyz/sealed), so the bundles go straight into app/public/js/sealed/vendor/.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const OUT = fileURLToPath(new URL("../../app/public/js/sealed/vendor/", import.meta.url));
const common = { bundle: true, format: "esm", minify: true, target: "es2022", platform: "browser", legalComments: "none" };
await build({ ...common, entryPoints: ["lib/client.mjs"], outfile: OUT + "ombra.js" });
await build({ ...common, entryPoints: ["lib/argon-entry.mjs"], outfile: OUT + "argon2.js" });
await build({ ...common, entryPoints: ["lib/qr-entry.mjs"], outfile: OUT + "qr.js" });
await build({ ...common, entryPoints: ["lib/keccak-entry.mjs"], outfile: OUT + "keccak.js" });
await build({ ...common, entryPoints: ["lib/evm-wallet.mjs"], outfile: OUT + "evm-wallet.js" });
console.log(`built ${OUT}: ombra.js + argon2.js + qr.js + keccak.js + evm-wallet.js`);
