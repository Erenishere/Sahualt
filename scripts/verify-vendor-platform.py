"""Opt-in HTTP smoke against the local application; creates bounded development records.

Uses the ignored runtime credential file without displaying its contents. The test
draft is archived and the test membership revoked. No real stock is changed.
"""

import argparse
import http.cookiejar
import json
import secrets
import urllib.error
import urllib.request
import uuid
from pathlib import Path


class Client:
    def __init__(self):
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )

    def call(self, method, path, body=None):
        request = urllib.request.Request(
            "http://localhost:5272" + path,
            data=None if body is None else json.dumps(body).encode(),
            method=method,
            headers={"Origin": "http://localhost:3000", "Content-Type": "application/json"},
        )
        try:
            with self.opener.open(request, timeout=30) as response:
                content = response.read()
                return response.status, json.loads(content) if content else None
        except urllib.error.HTTPError as error:
            content = error.read()
            return error.code, json.loads(content) if content else None


def expect(result, status, label):
    assert result[0] == status, f"{label}: HTTP {result[0]}, expected {status}"
    print("PASS", label)
    return result[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--demo", action="store_true", help="Use the existing private demo vendor credentials")
    args = parser.parse_args()
    if not args.apply:
        print("Plan only. --apply creates a development account, archives a draft and revokes its test membership.")
        return
    root = Path(__file__).resolve().parents[1]
    settings = json.loads((root / "backend/.local-runtime-secrets.json").read_text())
    if args.demo:
        demo = json.loads((root / "backend/.local-demo-vendor-secrets.json").read_text())["vendors"][0]
        settings["vendorEmail"], settings["vendorPassword"] = demo["email"], demo["password"]
    owner, recipient = Client(), Client()
    expect(owner.call("POST", "/api/v1/auth/login", {
        "email": settings["vendorEmail"], "password": settings["vendorPassword"],
    }), 200, "owner login")
    session = expect(owner.call("GET", "/api/v1/auth/me"), 200, "owner session")
    stores = [item for item in session["vendors"] if item["role"] == "owner"]
    if not stores:
        raise SystemExit("This account has no active owned store. Use --demo for the existing active demo account.")
    vendor = stores[0]["vendorId"]
    scope = f"/api/v1/vendors/{vendor}"
    expect(owner.call("GET", scope + "/setup"), 200, "store setup checklist")
    profile = expect(owner.call("GET", scope + "/settings"), 200, "settings independent of commerce")
    expect(owner.call("PUT", scope + "/settings", {key: profile[key] for key in (
        "displayName", "description", "allowCustomerOffers",
    )}), 204, "owner settings save")
    public = expect(owner.call("GET", "/api/v1/stores/" + profile["slug"]), 200, "public store identity")
    assert set(public) == {"vendorId", "displayName", "slug", "description", "allowCustomerOffers"}
    expect(owner.call("GET", "/api/v1/stores/nonexistent-" + uuid.uuid4().hex), 404, "unknown store")
    for resource in ("summary", "analytics", "orders", "offers"):
        expect(owner.call("GET", scope + "/commerce/" + resource), 200, "commerce " + resource)
    draft = expect(owner.call("POST", scope + "/catalog/products", {
        "name": "Vendor platform development smoke", "description": "Bounded smoke record; archived after verification.",
    }), 201, "draft creation")
    product = scope + "/catalog/products/" + draft["productId"]
    email = "vendor-platform-" + uuid.uuid4().hex + "@example.invalid"
    password = secrets.token_hex(24)
    invited_user = None
    try:
        facts = expect(owner.call("GET", product + "/readiness"), 200, "product readiness")
        assert facts["productStatus"] == "draft" and facts["eligibleListings"] == 0
        expect(owner.call("PUT", product + "/lifecycle", {"action": "pause"}), 409, "invalid lifecycle transition")
        result = recipient.call("POST", "/api/v1/auth/customer-registrations", {
            "email": email, "password": password, "displayName": "Vendor platform smoke recipient", "phone": None,
        })
        assert result[0] in (200, 201, 202), "Development registration failed"
        expect(recipient.call("POST", "/api/v1/auth/login", {"email": email, "password": password}), 200, "recipient login")
        invited_user = expect(recipient.call("GET", "/api/v1/auth/me"), 200, "recipient session")["userId"]
        expect(recipient.call("GET", product + "/readiness"), 404, "cross-store denial before invitation")
        expect(owner.call("POST", scope + "/team/invitations", {"email": email, "role": "staff"}), 202, "owner invites staff")
        invitations = expect(recipient.call("GET", "/api/v1/vendor-invitations"), 200, "recipient invitation list")
        assert any(item["vendorId"] == vendor for item in invitations)
        expect(recipient.call("POST", f"/api/v1/vendor-invitations/{vendor}/response", {"accept": True}), 204, "recipient accepts")
        expect(recipient.call("GET", product + "/readiness"), 200, "accepted staff reads catalog")
        expect(recipient.call("PUT", scope + "/settings", {key: profile[key] for key in (
            "displayName", "description", "allowCustomerOffers",
        )}), 403, "staff cannot change store settings")
        expect(recipient.call("PUT", product + "/lifecycle", {"action": "archive"}), 403, "staff cannot archive")
        expect(owner.call("PUT", scope + "/team/" + session["userId"], {"role": "viewer", "revoke": True}), 404, "owner protected")
        expect(owner.call("PUT", scope + "/team/" + invited_user, {"role": "staff", "revoke": True}), 204, "owner revokes membership")
        expect(recipient.call("GET", product + "/readiness"), 404, "revocation invalidates existing session access")
    finally:
        if invited_user:
            owner.call("PUT", scope + "/team/" + invited_user, {"role": "staff", "revoke": True})
        expect(owner.call("PUT", product + "/lifecycle", {"action": "archive"}), 204, "smoke draft archived")


if __name__ == "__main__":
    main()
