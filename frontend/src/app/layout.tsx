import type { Metadata } from "next";
import { DM_Sans, JetBrains_Mono, Playfair_Display, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { SessionProvider } from "@/context/session-context";
import { CartProvider } from "@/context/cart-context";
import { NotificationProvider } from "@/context/notification-context";
import { LocaleProvider } from "@/context/locale-context";
import { isLocale, localeFromAcceptLanguage } from "@/lib/locale";
import "./globals.css";
import "./commerce.css";
import "./cart.css";
import "./home.css";
import "./blueprint.css";
import "./orders.css";
import "./offers.css";
import "./account.css";
import "./design-system.css";

const displayFont = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  display: "swap",
});

const bodyFont = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

const editorialBodyFont = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sahulat AI | Discover local style your way",
  description:
    "Search Pakistani fashion with text, images, or voice and manage a vendor catalog from one workspace.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieLocale = (await cookies()).get("sahulat-locale")?.value;
  const locale = isLocale(cookieLocale) ? cookieLocale : localeFromAcceptLanguage((await headers()).get("accept-language"));
  return (
    <html lang={locale} dir={locale === "en" ? "ltr" : "rtl"} className={`${displayFont.variable} ${bodyFont.variable} ${editorialBodyFont.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body
        className="antialiased"
        suppressHydrationWarning
      >
        <LocaleProvider initialLocale={locale}><NotificationProvider><SessionProvider><CartProvider>{children}</CartProvider></SessionProvider></NotificationProvider></LocaleProvider>
      </body>
    </html>
  );
}
