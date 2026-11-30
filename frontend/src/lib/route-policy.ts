import type { AuthSession } from "@/types/marketplace";

const INTERNAL_ORIGIN = "https://sahulat.invalid";
const vendorStorefrontPath = /^\/vendor\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pathnameOf(path: string): string {
  return new URL(path, INTERNAL_ORIGIN).pathname;
}

function hasRole(session: AuthSession, role: string): boolean {
  return session.roles.some((item) => item.toLowerCase() === role);
}

export function defaultWorkspacePath(session: AuthSession): string {
  if (hasRole(session, "admin")) return "/admin";
  if (session.vendors.length > 0) return "/vendor";
  return "/";
}

export function isCustomerOnlyRoute(path: string): boolean {
  const pathname = pathnameOf(path);
  if (pathname === "/account/notifications") return false;
  return pathname === "/cart" || pathname === "/checkout" || pathname === "/profile" ||
    pathname === "/account" || pathname.startsWith("/account/") ||
    pathname === "/offers" || pathname.startsWith("/offers/") ||
    pathname === "/orders" || pathname.startsWith("/orders/") || pathname.startsWith("/reviews/");
}

export function canAccessRoute(session: AuthSession, path: string): boolean {
  const pathname = pathnameOf(path);
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return hasRole(session, "admin");
  if (pathname === "/vendor/register" || pathname === "/vendor/invitations" || vendorStorefrontPath.test(pathname)) return true;
  if (pathname === "/vendor" || pathname.startsWith("/vendor/")) return session.vendors.length > 0;
  if (isCustomerOnlyRoute(pathname)) return hasRole(session, "customer");
  return true;
}

export function safeReturnPath(candidate: string | null | undefined): string | null {
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//") ||
      candidate.includes("\\") || /[\u0000-\u001f]/.test(candidate)) return null;
  try {
    const url = new URL(candidate, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN || ["/login", "/signup", "/register", "/forgot-password", "/reset-password"].includes(url.pathname)) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function postLoginPath(session: AuthSession, requestedPath?: string | null): string {
  const target = safeReturnPath(requestedPath);
  return target && canAccessRoute(session, target) ? target : defaultWorkspacePath(session);
}

export function loginUrlFor(requestedPath: string): string {
  const target = safeReturnPath(requestedPath);
  return target ? `/login?next=${encodeURIComponent(target)}` : "/login";
}
