import test from "node:test";
import assert from "node:assert/strict";
import { invoiceHtml, orderPaymentLabel } from "../src/lib/order-presentation.ts";

test("delivery and COD collection remain distinct, including legacy recorded payments", () => {
  assert.match(orderPaymentLabel({ status: 'completed', paymentStatus: 'cod_due' }), /outstanding/);
  assert.equal(orderPaymentLabel({ status: 'completed', paymentStatus: 'paid', codCollectedAt: '2026-11-13T00:00:00Z' }), 'COD collected');
  assert.equal(orderPaymentLabel({ status: 'completed', paymentStatus: 'paid' }), 'Payment recorded paid');
  assert.equal(orderPaymentLabel({ status: 'cancelled', paymentStatus: 'cod_due' }), 'No cash payment due');
});

test("invoice uses immutable money/line snapshots and escapes every text field", () => {
  const order = { orderNumber: 'ORD-1<script>bad</script>', placedAt: '2026-11-13T00:00:00Z', vendorName: '<img src=x onerror=bad()>',
    currency: 'PKR', status: 'completed', paymentStatus: 'cod_due', subtotal: 4000, discountTotal: 300, deliveryTotal: 150, total: 3850,
    delivery: { name: '<script>buyer</script>', phone: '03001234567', addressLine1: 'A&B', city: 'Lahore' },
    items: [{ itemName: '<svg onload=bad()>', variantCode: 'Old variant', sku: 'OLD-SKU', quantity: 2, unitPrice: 2000, discountTotal: 300, lineTotal: 3700 }] };
  const html = invoiceHtml(order);
  assert(!html.includes('<script>')); assert(!html.includes('<svg ')); assert(!html.includes('<img '));
  assert(html.includes('A&amp;B')); assert(html.includes('PKR 3,850.00')); assert(html.includes('OLD-SKU')); assert(html.includes('outstanding'));
  assert(!html.includes('tax number')); assert(!html.includes('gateway'));
});
