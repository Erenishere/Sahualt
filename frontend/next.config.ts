import type { NextConfig } from "next";

const preparedBuilds = [
  ["SAHULAT_COMPLETION_RELEASE", ".next-completion-release"],
  ["SAHULAT_AUTH_MAIN", ".next-auth-main"],
  ["SAHULAT_AUTH_PREVIEW", ".next-auth-preview"],
  ["SAHULAT_UI_PREVIEW", ".next-ui-preview"],
  ["SAHULAT_ACCOUNT_MAIN", ".next-account-main"],
  ["SAHULAT_ACCOUNT_PREVIEW", ".next-account-preview"],
  ["SAHULAT_OFFERS_MAIN", ".next-offers-main"],
  ["SAHULAT_OFFERS_PREVIEW", ".next-offers-preview"],
  ["SAHULAT_ORDERS_MAIN", ".next-orders-main"],
  ["SAHULAT_ORDERS_PREVIEW", ".next-orders-preview"],
  ["SAHULAT_CHECKOUT_MAIN", ".next-checkout-main"],
  ["SAHULAT_CHECKOUT_PREVIEW", ".next-checkout-preview"],
  ["SAHULAT_CART_MAIN", ".next-cart-main"],
  ["SAHULAT_CART_PREVIEW", ".next-cart-preview"],
  ["SAHULAT_FRONTEND_PREVIEW", ".next-preview"],
] as const;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  async redirects() {
    return [
      { source: "/vendor/apply", destination: "/vendor/register", permanent: false },
      { source: "/vendor/dashboard", destination: "/vendor", permanent: false },
      { source: "/vendor/settings/storefront", destination: "/vendor/settings", permanent: false },
      { source: "/atelier/:slug", destination: "/shop/:slug", permanent: false },
    ];
  },
  distDir: preparedBuilds.find(([flag]) => process.env[flag] === "1")?.[1]
    ?? (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),
};

export default nextConfig;
