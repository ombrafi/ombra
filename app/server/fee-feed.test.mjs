// node --test server/fee-feed.test.mjs: what the Creator Fee topic says for a split and for a daily split with its burn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { _compose } from "./fee-feed.mjs";

const E = (n) => (BigInt(Math.round(n * 1e6)) * 10n ** 12n).toString();   // ETH → wei
const DAILY = "0x00000000000000000000000000000000000000d1", TEAM = "0x00000000000000000000000000000000000000aa";
const d = { ethUsd: 0, addresses: { team: TEAM, dailySplit: DAILY, funders: [] }, stats: {} };

test("a split names the 30% the daily split owes, and nothing calls it 'not a buyback'", () => {
  const t = _compose([{ kind: "split", tx: "0x1", amount: E(1), toStaking: E(0.1), toTeam: E(0.9), shareBps: 1000 }], d);
  assert.match(t, /0\.1000 ETH \(10%\) to the seat funder/);
  assert.match(t, /0\.3000 ETH \(30% of this fee\) is now due/);
  assert.match(t, /buys \$OMBRA and burns it/);
  assert.doesNotMatch(t, /not a buyback/i);
});

test("a daily split posts its three parts and the tokens it burned, once", () => {
  const group = [
    { kind: "shared", tx: "0x2", from: TEAM, amount: E(0.3), toStock: E(0.1), toGpu: E(0.1), toBuy: E(0.1), burned: (1_234_567n * 10n ** 18n).toString(), stillOwed: "0" },
    { kind: "received", source: "stockFunder", tx: "0x2", from: DAILY, amount: E(0.1) },
  ];
  const t = _compose(group, d);
  assert.match(t, /^Daily split\n0\.3000 ETH went out through OmbraDailySplit/);
  assert.match(t, /0\.1000 ETH to the stock funder/);
  assert.match(t, /0\.1000 ETH to the GPU wallet/);
  assert.match(t, /bought 1,234,567 \$OMBRA, burned at once/);
  assert.match(t, /Nothing more is due\./);
  assert.doesNotMatch(t, /sent 0\.1000 ETH to the stock funder/);   // the funder's receipt is not posted twice
});

test("what is still due after a short send is named", () => {
  const t = _compose([{ kind: "shared", tx: "0x3", from: TEAM, amount: E(0.03), toStock: E(0.01), toGpu: E(0.01), toBuy: E(0.01), burned: "0", stillOwed: E(0.27) }], d);
  assert.match(t, /Still due: 0\.2700 ETH\./);
});

test("a team send to the stock funder outside the daily split is still posted", () => {
  const t = _compose([{ kind: "received", source: "stockFunder", tx: "0x4", from: TEAM, amount: E(0.05) }], d);
  assert.match(t, /^The team sent 0\.0500 ETH to the stock funder/);
});
