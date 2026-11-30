import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessRoute,
  defaultWorkspacePath,
  isCustomerOnlyRoute,
  loginUrlFor,
  postLoginPath,
  safeReturnPath,
} from "../src/lib/route-policy.ts";

const customer = { userId: "customer", roles: ["customer"], vendors: [] };
const vendor = { userId: "vendor", roles: [], vendors: [{ vendorId: "store-1", role: "owner" }] };
const customerVendor = { ...vendor, roles: ["customer"] };
const admin = { userId: "admin", roles: ["admin"], vendors: [] };

test("role-aware defaults select the correct workspace", () => {
  assert.equal(defaultWorkspacePath(customer), "/");
  assert.equal(defaultWorkspacePath(vendor), "/vendor");
  assert.equal(defaultWorkspacePath(admin), "/admin");
  assert.equal(defaultWorkspacePath({ ...admin, vendors: vendor.vendors }), "/admin");
});

test("authorized deep links survive sign-in", () => {
  assert.equal(postLoginPath(vendor, "/vendor/catalog?status=draft"), "/vendor/catalog?status=draft");
  assert.equal(postLoginPath(admin, "/admin/users"), "/admin/users");
  assert.equal(postLoginPath(customer, "/checkout?resume=1"), "/checkout?resume=1");
});

test("an invited account can accept without existing store membership", () => {
  assert.equal(canAccessRoute(customer, "/vendor/invitations"), true);
  assert.equal(postLoginPath(customer, "/vendor/invitations"), "/vendor/invitations");
  assert.equal(canAccessRoute(customer, "/vendor/team"), false);
});

test("deep links cannot cross role boundaries", () => {
  assert.equal(postLoginPath(vendor, "/admin/users"), "/vendor");
  assert.equal(postLoginPath(customer, "/vendor/catalog"), "/");
  assert.equal(postLoginPath(admin, "/checkout"), "/admin");
});

test("customer account and checkout routes require the customer role", () => {
  for (const path of ["/cart", "/checkout", "/profile", "/account", "/account/offers", "/account/saved", "/offers", "/offers/123", "/orders", "/orders/123", "/reviews/123"]) {
    assert.equal(isCustomerOnlyRoute(path), true, `${path} should be customer-only`);
    assert.equal(canAccessRoute(customerVendor, path), true, "users with the customer capability can shop");
    assert.equal(canAccessRoute(vendor, path), false);
  }
});

test("public marketplace routes remain accessible across roles", () => {
  assert.equal(canAccessRoute(vendor, "/"), true);
  assert.equal(canAccessRoute(vendor, "/search?q=kurta"), true);
  assert.equal(canAccessRoute(vendor, "/product/00000000-0000-0000-0000-000000000001"), true);
  assert.equal(canAccessRoute(customer, "/vendor/register"), true);
});

test("return paths reject external and redirect-loop destinations", () => {
  for (const candidate of ["https://evil.example", "//evil.example", "/\\evil.example", "/login", "/signup"]) {
    assert.equal(safeReturnPath(candidate), null, `${candidate} should be rejected`);
  }
  assert.equal(loginUrlFor("/vendor/catalog"), "/login?next=%2Fvendor%2Fcatalog");
});
