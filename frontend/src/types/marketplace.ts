export type CatalogCategory = {
  categoryId: string;
  parentId: string | null;
  name: string;
  slug: string;
};

export type PublicProductSummary = {
  productId: string;
  name: string;
  vendorId: string;
  vendorName: string;
  vendorSlug: string;
  category: string | null;
  startingPrice: number;
  currency: string;
  availability: string;
  availableStock: number | null;
  allowsOffers: boolean;
  primaryImageId: string | null;
  matchedListingId?: string | null;
  matchedVariantId?: string | null;
  matchedColor?: string | null;
  matchedSize?: string | null;
};

export type CatalogSort = "relevance" | "price_asc" | "price_desc" | "newest";

export type PublicProductPage = {
  searchId?: string | null;
  items: PublicProductSummary[];
  nextAfter: string | null;
  totalCount?: number | null;
  appliedSort?: CatalogSort | null;
};

export type FashionClipCatalogPage = {
  searchId?: string | null;
  nextCursor?: string | null;
  totalCount?: number | null;
  transcript?: string | null;
  modalities?: string[];
  language?: string;
  model: "fashionclip";
  embeddingVersion: string;
  query: string | null;
  results: { product: PublicProductSummary; matchedImageId: string; similarity: number }[];
};

export type PublicListing = {
  listingId: string;
  variantId: string;
  variantCode: string;
  sku: string | null;
  color: string | null;
  size: string | null;
  price: number;
  currency: string;
  availability: string;
  availableStock: number | null;
  allowsOffers: boolean;
};

export type PublicProductDetails = {
  productId: string;
  name: string;
  description: string;
  vendorId: string;
  vendorName: string;
  vendorSlug: string;
  vendorDescription: string | null;
  category: string | null;
  primaryImageId: string | null;
  listings: PublicListing[];
  images?: { imageId: string }[] | null;
  specifications?: PublicProductSpecification[] | null;
};

export type PublicProductSpecification = {
  key: string;
  name: string;
  value: string;
  variantId: string | null;
};

export type AuthSession = {
  userId: string;
  roles: string[];
  vendors: { vendorId: string; displayName?: string; role: string }[];
};

export type AccountProfile = {
  userId: string;
  email: string;
  displayName: string;
  phone: string | null;
  addresses: CustomerAddress[];
  emailVerifiedAt?: string | null;
};

export type CustomerAddress = {
  addressId: string;
  label: string;
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  province: string | null;
  postalCode: string | null;
  isDefault: boolean;
  updatedAt?: string | null;
};

export type OfferEvent = { eventId: string; actor: "buyer" | "vendor" | "system"; action: string; previousStatus: string | null; status: string; amount: number; roundNo: number; occurredAt: string; source: "live" | "snapshot" };
export type VendorOfferRules = { ruleId: string | null; version: number; floorPrice: number | null; autoAcceptPrice: number | null; currency: string; validFrom: string | null; maxRounds: number };

export type OfferRecord = {
  offerId: string;
  offerNumber: string;
  listingId: string;
  productId: string;
  productName: string;
  vendorId: string;
  vendorName: string;
  listedPrice: number;
  offeredPrice: number;
  counterPrice: number | null;
  currency: string;
  status: string;
  customerMessage: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  roundNo?: number;
  maxRounds?: number;
  ruleId?: string | null;
  ruleVersion?: number | null;
  events?: OfferEvent[];
};

export type OrderItemRecord = {
  orderItemId: string;
  listingId: string;
  productId: string;
  variantId: string;
  itemName: string;
  variantCode: string;
  sku: string | null;
  unitPrice: number;
  currency: string;
  quantity: number;
  discountTotal: number;
  lineTotal: number;
};

export type DeliveryDetails = {
  name: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  province: string | null;
  postalCode: string | null;
};

export type OrderRecord = {
  orderId: string;
  orderNumber: string;
  customerUserId: string;
  vendorId: string;
  vendorName: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  deliveryTotal: number;
  total: number;
  delivery: DeliveryDetails;
  placedAt: string;
  updatedAt: string;
  items: OrderItemRecord[];
  events?: { eventId: string; status: string; occurredAt: string; source: "live" | "audit" | "snapshot" }[] | null;
  shipment?: { courier: string; trackingNumber: string; updatedAt: string } | null;
  reviews?: { reviewId: string; productId: string; rating: number; body: string; createdAt: string }[] | null;
  codCollectedAt?: string | null;
};

export type CheckoutDraft = {
  listingId: string;
  productId: string;
  productName: string;
  vendorName: string;
  unitPrice: number;
  currency: string;
  quantity: number;
  imageUrl?: string;
  acceptedOfferId?: string;
  variantId?: string;
  variantLabel?: string;
  maxStock?: number;
};

export type FollowedStore = { vendorId: string; displayName: string; slug: string; available: boolean; followedAt: string };
export type AccountNotification = { notificationId: string; type: string; title: string; body: string; targetPath: string; occurredAt: string; readAt: string | null };
export type NotificationPage = { items: AccountNotification[]; nextCursor: string | null; unreadCount: number };
export type NotificationPreference = { eventType: string; channel: "in_app"; enabled: boolean };
export type NotificationPreferences = { preferences: NotificationPreference[]; channels: string[] };
