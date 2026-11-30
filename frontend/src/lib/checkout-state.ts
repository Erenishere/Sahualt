import type { DeliveryDetails } from "../types/marketplace";
import type { CartCheckout } from "../types/cart";

export const deliveryFields = [
  { key: "name", label: "Full name", required: true, maximum: 200, minimum: 1, autoComplete: "name" },
  { key: "phone", label: "Phone", required: true, maximum: 32, minimum: 7, autoComplete: "tel" },
  { key: "addressLine1", label: "Address", required: true, maximum: 300, minimum: 1, autoComplete: "address-line1" },
  { key: "addressLine2", label: "Apartment / landmark (optional)", required: false, maximum: 300, minimum: 0, autoComplete: "address-line2" },
  { key: "city", label: "City", required: true, maximum: 100, minimum: 1, autoComplete: "address-level2" },
  { key: "province", label: "Province (optional)", required: false, maximum: 100, minimum: 0, autoComplete: "address-level1" },
  { key: "postalCode", label: "Postal code (optional)", required: false, maximum: 20, minimum: 0, autoComplete: "postal-code" },
] as const;
export type DeliveryErrors = Partial<Record<keyof DeliveryDetails, string>>;

export function validateDelivery(delivery: DeliveryDetails): DeliveryErrors {
  const errors: DeliveryErrors = {};
  for (const field of deliveryFields) {
    const raw = delivery[field.key] ?? "";
    const text = raw.trim();
    if (field.required && !text) errors[field.key] = `${field.label} is required.`;
    else if (text.length < field.minimum) errors[field.key] = `${field.label} must have at least ${field.minimum} characters.`;
    else if (text.length > field.maximum) errors[field.key] = `${field.label} must have ${field.maximum} characters or fewer.`;
    else if (/[\u0000-\u001f\u007f-\u009f]/.test(raw)) errors[field.key] = "Use a single line without control characters.";
  }
  return errors;
}

export function normalizeDelivery(delivery: DeliveryDetails): DeliveryDetails {
  return Object.fromEntries(deliveryFields.map(field => {
    const value = delivery[field.key]?.trim() ?? "";
    return [field.key, field.required ? value : value || null];
  })) as DeliveryDetails;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function parseCheckoutAttempt(raw: string | null, vendorId: string): CartCheckout | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!record(value) || value.vendorId !== vendorId || !uuid.test(vendorId) ||
        typeof value.idempotencyKey !== "string" || !uuid.test(value.idempotencyKey) ||
        typeof value.expectedQuote !== "string" || !/^[0-9a-f]{64}$/i.test(value.expectedQuote) || !record(value.delivery)) throw new Error();
    for (const field of deliveryFields) {
      const input = value.delivery[field.key];
      if (typeof input !== "string" && (field.required || input !== null)) throw new Error();
    }
    const attempt = value as unknown as CartCheckout;
    if (Object.keys(validateDelivery(attempt.delivery)).length) throw new Error();
    return attempt;
  } catch { throw new Error("Checkout recovery could not be read. Check your orders before trying again."); }
}
