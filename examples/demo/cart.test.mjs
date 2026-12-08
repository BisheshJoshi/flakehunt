// A tiny suite with a few classic flakes, so you can watch flakehunt work:
//   npx flakehunt hunt -n 15 --junit examples/demo/junit.xml -- npm run demo:test
import { test } from "node:test";
import assert from "node:assert/strict";

test("adds items to the cart", () => {
  assert.equal(1 + 1, 2);
});

test("applies the coupon before the timer fires", async () => {
  // Races a fake API against a 30ms budget. Usually wins. Usually.
  const api = new Promise((r) => setTimeout(() => r("ok"), 20 + Math.random() * 15));
  const budget = new Promise((_, rej) => setTimeout(() => rej(new Error("Timed out after 30 ms waiting for coupon API")), 30));
  assert.equal(await Promise.race([api, budget]), "ok");
});

test("shows recommended items in order", () => {
  // The "API" returns items in whatever order the cache happens to have them.
  const items = ["boots", "cloak", "sword"];
  if (Math.random() < 0.2) items.reverse();
  assert.deepEqual(items, ["boots", "cloak", "sword"], "recommendations came back in the wrong order");
});

test("checkout total is right", () => {
  assert.equal(0.1 * 3, 0.30000000000000004);
});

test("generates a unique order id", () => {
  const id = Math.floor(Math.random() * 12);
  assert.notEqual(id, 7, `random order id collided with an existing one (seed ${id})`);
});
