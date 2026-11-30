import assert from "node:assert/strict";
import test from "node:test";
import { normalizeDelivery, parseCheckoutAttempt, validateDelivery } from "../src/lib/checkout-state.ts";
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const delivery = { name: "  عائشہ  ", phone: "03001234567", addressLine1: "  Test street  ", addressLine2: " ", city: "Lahore", province: null, postalCode: "" };

test("delivery errors are field-specific and match server length/control-character boundaries", () => {
  assert.deepEqual(validateDelivery(delivery), {});
  const invalid = validateDelivery({ ...delivery, name: " ", phone: "123", city: "Lahore\nPunjab", addressLine1: "x".repeat(301) });
  assert.deepEqual(Object.keys(invalid).sort(), ["addressLine1", "city", "name", "phone"]);
  assert.match(invalid.name, /required/); assert.match(invalid.phone, /7/);
  assert.deepEqual(validateDelivery({ ...delivery, phone: "1".repeat(32), name: "x".repeat(200), addressLine1: "x".repeat(300) }), {});
});

test("new checkout requests trim delivery fields and normalize empty optional values", () => {
  assert.deepEqual(normalizeDelivery(delivery), { ...delivery, name: "عائشہ", addressLine1: "Test street", addressLine2: null, postalCode: null });
  assert.equal(delivery.addressLine1, "  Test street  ");
});

test("a valid recovery request retains the original key, quote and exact payload", () => {
  const original = { vendorId: id(1), idempotencyKey: id(2), expectedQuote: "a".repeat(64), delivery };
  assert.deepEqual(parseCheckoutAttempt(JSON.stringify(original), id(1)), original);
  assert.equal(parseCheckoutAttempt(null, id(1)), null);
});

test("corrupted or mismatched recovery cannot be mistaken for a new checkout", () => {
  const valid = { vendorId: id(1), idempotencyKey: id(2), expectedQuote: "a".repeat(64), delivery };
  for (const value of ["broken", "null", "[]", JSON.stringify({ ...valid, vendorId: id(3) }),
    JSON.stringify({ ...valid, idempotencyKey: "invalid" }), JSON.stringify({ ...valid, expectedQuote: "short" }),
    JSON.stringify({ ...valid, delivery: { ...delivery, phone: 1234567 } }),
    JSON.stringify({ ...valid, delivery: { ...delivery, city: "" } })]) assert.throws(() => parseCheckoutAttempt(value, id(1)), /Check your orders/);
});
