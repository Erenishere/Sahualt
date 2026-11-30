import type { OrderRecord } from "../types/marketplace";

export function orderPaymentLabel(order: Pick<OrderRecord,"status"|"paymentStatus"|"codCollectedAt">): string {
  if (order.paymentStatus === "paid") return order.codCollectedAt ? "COD collected" : "Payment recorded paid";
  if (order.paymentStatus === "refunded") return "Refunded";
  if (order.paymentStatus === "failed") return "Payment failed";
  if (order.status === "cancelled") return "No cash payment due";
  return order.status === "completed" ? "Delivered — COD payment outstanding" : "Cash on delivery due";
}

export function invoiceHtml(order: OrderRecord): string {
  const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
  const money = (amount: number) => escape(`${order.currency} ${amount.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const address = [order.delivery.name, order.delivery.phone, order.delivery.addressLine1, order.delivery.addressLine2,
    [order.delivery.city, order.delivery.province, order.delivery.postalCode].filter(Boolean).join(", ")].filter(Boolean).map(escape).join("<br>");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invoice ${escape(order.orderNumber)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#172f29;margin:0;padding:28px;overflow-wrap:anywhere}h1{margin:0}header{border-bottom:2px solid #073a30;padding-bottom:18px}section{margin:22px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px 6px;border-bottom:1px solid #ddd;vertical-align:top}th{font-size:12px}dl{margin-left:auto;max-width:350px}dl div{display:flex;justify-content:space-between;gap:16px;margin:8px 0}dd{margin:0}.total{font-weight:800;border-top:2px solid #073a30;padding-top:10px}@page{size:A4;margin:15mm}@media print{body{padding:0}tr{break-inside:avoid}}@media(max-width:450px){body{padding:12px;font-size:12px}th,td{padding:8px 3px}}</style></head><body>
<header><b>SAHULAT</b><h1>Order invoice</h1><p>${escape(order.orderNumber)}<br>Placed ${escape(new Date(order.placedAt).toLocaleString("en-PK"))}<br>Vendor: ${escape(order.vendorName)}</p></header>
<section><h2>Delivery recipient</h2><p>${address}</p></section>
<section><h2>Order items</h2><table><thead><tr><th>Item / variant</th><th>Qty</th><th>Unit price</th><th>Discount</th><th>Line total</th></tr></thead><tbody>${order.items.map(item => `<tr><td>${escape(item.itemName)}<br>${escape(item.variantCode)}${item.sku ? `<br>SKU: ${escape(item.sku)}` : ""}</td><td>${item.quantity}</td><td>${money(item.unitPrice)}</td><td>${money(item.discountTotal)}</td><td>${money(item.lineTotal)}</td></tr>`).join("")}</tbody></table></section>
<dl><div><dt>Subtotal</dt><dd>${money(order.subtotal)}</dd></div><div><dt>Discount</dt><dd>${money(order.discountTotal)}</dd></div><div><dt>Delivery</dt><dd>${money(order.deliveryTotal)}</dd></div><div class="total"><dt>Total</dt><dd>${money(order.total)}</dd></div></dl>
<section><h2>Payment</h2><p>Cash on delivery · ${escape(orderPaymentLabel(order))}</p></section>
<footer>Amounts and line items are the stored order snapshots.</footer></body></html>`;
}
