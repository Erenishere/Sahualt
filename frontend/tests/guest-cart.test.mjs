import assert from "node:assert/strict";
import test from "node:test";
import { parseGuestCart, setGuestItem } from "../src/lib/guest-cart.ts";
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("untrusted guest storage admits only bounded quantities and IDs, never prices or offers", () => {
  assert.deepEqual(parseGuestCart("broken"), []);
  assert.deepEqual(parseGuestCart('{}'), []);
  assert.deepEqual(parseGuestCart(JSON.stringify([
    null, { listingId: "no", quantity: 1 }, { listingId: id(1), quantity: -1 },
    { listingId: id(1), quantity: 101 }, { listingId: id(1), quantity: 1.5 },
    { listingId: id(2), quantity: 2, price: 1, acceptedOfferId: id(3) },
    { listingId: id(2), quantity: 4 }, { listingId: id(2), quantity: 1 },
  ])), [{ listingId: id(2), quantity: 4 }]);
});

test("guest limits cannot be exceeded and distinct vendors do not replace each other", () => {
  const items = Array.from({ length: 20 }, (_, n) => ({ listingId: id(n + 1), quantity: 1 }));
  assert.equal(parseGuestCart(JSON.stringify([...items, { listingId: id(21), quantity: 1 }])).length, 20);
  assert.throws(() => setGuestItem(items, { listingId: id(21), quantity: 1 }));
  assert.throws(() => setGuestItem([], { listingId: id(1), quantity: NaN }));
  const updated = setGuestItem(items, { listingId: id(1), quantity: 5 });
  assert.equal(updated.length, 20);
  assert.equal(updated.find(row => row.listingId === id(1)).quantity, 5);
  assert.equal(items[0].quantity, 1);
});
