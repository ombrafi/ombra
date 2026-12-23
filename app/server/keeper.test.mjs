// node --test server/keeper.test.mjs: which open loans the keeper hands to AutoRepay.run on a tick.
import test from "node:test";
import assert from "node:assert/strict";
import { autoRepayDue } from "./keeper.mjs";

const H = 3600, NOW = 1_800_000_000, GRACE = 3 * 24 * H, WIN = 6 * H;
const loan = (id, dueIn) => ({ id, dueAt: NOW + dueIn, status: "open" });
const ids = (loans, win = WIN) => autoRepayDue(loans, NOW, GRACE, win).map((l) => l.id);

test("only loans inside the window, up to the end of the grace, are tried", () => {
  const loans = [loan(1, 7 * H), loan(2, WIN), loan(3, 2 * H), loan(4, 0), loan(5, -GRACE), loan(6, -GRACE - 1), loan(7, 30 * 24 * H)];
  assert.deepEqual(ids(loans), [5, 4, 3, 2]);
});

test("soonest due first, so the oldest debt is repaid before a newer one", () => {
  assert.deepEqual(ids([loan(9, 5 * H), loan(8, H), loan(7, 3 * H)]), [8, 7, 9]);
});

test("no window read (AutoRepay not deployed or not answering) means nothing is tried", () => {
  assert.deepEqual(ids([loan(1, H)], 0), []);
  assert.deepEqual(ids([loan(1, H)], NaN), []);
});
