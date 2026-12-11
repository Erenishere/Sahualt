const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { withRateLimit } = require("./support/live-rate-limit.cjs");

const web = "http://127.0.0.1:3023";
const api = "http://127.0.0.1:5283";
const run = randomUUID().slice(0, 8);
const preview = path.resolve(__dirname, "../../backend/obj/sahulat-completion-preview");
const output = path.join(preview, "evidence", `shells-${run}`);
const results = [];

function readPreviewJson(file) {
  return JSON.parse(fs.readFileSync(path.join(preview, file), "utf8"));
}

async function request(context, method, endpoint, data, expected = 200) {
  const result = await withRateLimit(() => context.request.fetch(api + endpoint, {
    method, headers: { Origin: web }, data,
  }));
  assert.equal(result.status(), expected, `${method} ${endpoint}`);
  const body = await result.text();
  return body ? JSON.parse(body) : undefined;
}

async function open(page, route, heading) {
  const response = await page.goto(web + route);
  assert.equal(response?.status(), 200, route);
  await page.getByRole("main").getByRole("heading", { level: 1, name: heading }).waitFor();
  assert.equal(new URL(page.url()).pathname, route.split("?")[0]);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function dimensions(page) {
  return page.evaluate(() => {
    const main = document.querySelector("main").getBoundingClientRect();
    const sidebar = document.querySelector(".vendor-topbar-nav");
    const fixed = sidebar && getComputedStyle(sidebar).position === "fixed" ? sidebar.getBoundingClientRect() : null;
    return {
      viewport: innerWidth, document: document.documentElement.scrollWidth,
      dir: document.documentElement.dir, main: [main.left, main.right],
      sidebar: fixed && [fixed.left, fixed.right],
    };
  });
}

async function layout(page, width, locale) {
  await page.setViewportSize({ width, height: 900 });
  const size = await dimensions(page);
  const rtl = locale !== "en";
  assert.equal(await page.locator("html").getAttribute("lang"), locale);
  assert.equal(size.dir, rtl ? "rtl" : "ltr");
  assert(size.document <= width + 1 && size.main[0] >= -1 && size.main[1] <= width + 1, `Horizontal overflow ${JSON.stringify(size)}`);
  if (size.sidebar) {
    const [start, end] = size.sidebar;
    assert(rtl ? end === width && size.main[1] <= start : start === 0 && size.main[0] >= end,
      `Workspace navigation overlaps page content ${JSON.stringify(size)}`);
  }
}

async function keyboardMenu(page, role) {
  const marketplace = role === "customer";
  const toggle = page.locator(marketplace ? ".marketplace-nav .mobile-menu" : ".workspace-menu-toggle");
  const menu = page.locator(marketplace ? "#marketplace-menu" : ".vendor-topbar-nav");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert(await menu.isHidden());
  await toggle.press("Enter");
  await menu.waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  if (!marketplace) await page.keyboard.press("Tab");
  const first = menu.locator("a, button").first();
  await page.locator(`${marketplace ? "#marketplace-menu" : ".vendor-topbar-nav"} :focus`).waitFor();
  assert(await first.evaluate(element => element === document.activeElement));
  await page.keyboard.press("Tab");
  assert(await menu.locator("a, button").nth(1).evaluate(element => element === document.activeElement));
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert(await toggle.evaluate(element => element === document.activeElement));
}

async function main() {
  const scratch = readPreviewJson("scratch.private.json");
  assert.equal(scratch.host, "127.0.0.1");
  assert.equal(scratch.port, 55437);
  assert.equal(scratch.database, "sahulat_completion_preview");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const customer = await browser.newContext();
    const vendor = await browser.newContext();
    const admin = await browser.newContext();
    const adminAccount = readPreviewJson("admin.private.json");
    assert.equal(adminAccount.email, "completion-preview-admin@example.invalid");
    await request(admin, "POST", "/api/v1/auth/login", { email: adminAccount.email, password: adminAccount.password });
    assert((await request(admin, "GET", "/api/v1/auth/me")).roles.includes("admin"));

    const account = role => ({ email: `shells-${run}-${role}@example.invalid`, password: randomUUID() });
    const shopper = account("buyer");
    await request(customer, "POST", "/api/v1/auth/customer-registrations", { ...shopper, displayName: "Preview Buyer" }, 202);
    await request(customer, "POST", "/api/v1/auth/login", shopper);
    const owner = account("owner");
    const storeName = `Workspace Preview ${run}`;
    await request(vendor, "POST", "/api/v1/auth/vendor-registrations", { ...owner, vendorName: storeName, contactName: "Preview Owner" }, 202);
    const pending = await request(admin, "GET", "/api/v1/admin/vendors?status=pending");
    const store = pending.find(row => row.displayName === storeName);
    assert(store, "New preview store is waiting for approval");
    await request(admin, "PUT", `/api/v1/admin/vendors/${store.vendorId}/status`, { status: "active" }, 204);
    await request(vendor, "POST", "/api/v1/auth/login", owner);
    assert((await request(vendor, "GET", "/api/v1/auth/me")).vendors.some(row => row.vendorId === store.vendorId && row.role === "owner"));

    const workspaces = [
      [customer, "customer", [["/", /Shop Pakistani style/], ["/search", "Explore the collection"],
        ["/cart", "Your cart"], ["/checkout", "Review your cart"], ["/orders", "My orders"],
        ["/account", "My account"], ["/account/offers", "My Offers"], ["/account/saved", "Saved for later"],
        ["/account/notifications", "Notifications"]]],
      [vendor, "vendor", [["/vendor", new RegExp(`${storeName}|Vendor overview`)], ["/vendor/catalog", "Your catalog"],
        ["/vendor/products/new", "Add a product"], ["/vendor/inventory", "Inventory"], ["/vendor/orders", "Orders"],
        ["/vendor/offers", "Customer offers"], ["/vendor/analytics", "Analytics"], ["/vendor/assistant", "Ask Sahulat Assistant"],
        ["/vendor/settings", "Store settings"], ["/vendor/team", "Store team"], ["/vendor/invitations", "Store invitations"]]],
      [admin, "admin", [["/admin", "Platform overview"], ["/admin/vendors", "Vendors"], ["/admin/users", "Users"]]],
    ];

    for (const [context, role, routes] of workspaces) {
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("response", response => {
        if (response.url().startsWith(api + "/api/") && response.status() >= 500) {
          errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
        }
      });
      for (const [route, heading] of routes) {
        for (const locale of route === routes[0][0] ? ["en", "ur", "sd", "ps"] : ["en", "ur"]) {
          const result = { role, route, locale, status: "PASS" };
          const name = `${role}-${locale}-${route.replaceAll("/", "-")}`;
          try {
            await context.addCookies([{ name: "sahulat-locale", value: locale, url: web }]);
            errors.length = 0;
            await open(page, route, route === "/" ? { en: heading, ur: "پاکستانی ملبوسات خریدیں", sd: "پاڪستاني لباس خريد ڪريو", ps: "پاکستاني جامې واخلئ" }[locale] : heading);
            if (role === "customer") await page.locator(".marketplace-nav .nav-user").waitFor({ state: "attached" });
            for (const width of [320, 390, 1440]) await layout(page, width, locale);
            if (role === "admin" && route === "/admin" && locale === "en") {
              await page.getByRole("link", { name: "Review applications" }).click();
              await page.getByRole("button", { name: "Pending", pressed: true }).waitFor();
              await page.reload();
              await page.getByRole("button", { name: "Pending", pressed: true }).waitFor();
              await open(page, route, heading);
            }
            if (role === "vendor" && route === "/vendor" && locale === "en") {
              await page.getByRole("link", { name: "Check inventory" }).click();
              await page.getByRole("heading", { name: "Inventory", exact: true }).waitFor();
              await open(page, route, heading);
            }
            if (route === routes[0][0]) {
              await page.screenshot({ path: path.join(output, `${name}-desktop.png`) });
              await page.setViewportSize({ width: 320, height: 780 });
              await keyboardMenu(page, role);
              await page.screenshot({ path: path.join(output, `${name}-320.png`) });
            }
            assert.deepEqual(errors, [], "Browser or API error during screen check");
          } catch (error) {
            result.status = "FAIL";
            result.error = error.message.split("Call log:")[0].trim();
            await page.screenshot({ path: path.join(output, `${name}-failure.png`) }).catch(() => {});
          }
          results.push(result);
          console.log(`${result.status} ${role} ${locale} ${route}${result.error ? ` — ${result.error}` : ""}`);
        }
      }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
    console.log(`Evidence: ${path.relative(process.cwd(), output)}`);
  }
  if (results.some(result => result.status === "FAIL")) process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
