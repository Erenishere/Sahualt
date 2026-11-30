"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { VendorHeader } from "@/components/vendor-header";
import { useActiveVendor } from "@/hooks/use-active-vendor";
import { useSession } from "@/context/session-context";
import { backendGet, backendPost, backendPut, BackendRequestError } from "@/services/backend-client";
import { loginUrlFor } from "@/lib/route-policy";
import styles from "./vendor-workspace.module.css";

type Member = { userId: string; displayName: string; role: string; status: string };
type Invitation = { vendorId: string; displayName: string; role: string; expiresAt: string };
const message = (error: unknown) => error instanceof BackendRequestError ? error.message : "The request could not be completed. Please retry.";

export function VendorTeamPage() {
  const { vendorId, role, session, loading: sessionLoading } = useActiveVendor();
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("staff");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setMembers([]); setError(""); setLoading(true);
    if (!vendorId || role !== "owner") { setLoading(false); return; }
    backendGet<Member[]>(`/api/v1/vendors/${vendorId}/team`)
      .then(value => { if (active) setMembers(value); })
      .catch(reason => { if (active) setError(message(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vendorId, role, revision]);
  useEffect(() => { setNotice(""); }, [vendorId]);
  async function invite(event: FormEvent) {
    event.preventDefault(); if (!vendorId || busy || role !== "owner") return;
    setBusy(true); setError("");
    try {
      await backendPost(`/api/v1/vendors/${vendorId}/team/invitations`, { email: email.trim(), role: inviteRole });
      setEmail(""); setRevision(value => value + 1);
      setNotice("If this is an active Sahulat account, an invitation is available in its Invitations page. No email has been sent.");
    } catch (reason) { setError(message(reason)); }
    finally { setBusy(false); }
  }
  async function update(member: Member, nextRole: string, revoke: boolean) {
    if (!vendorId || busy || member.role === "owner") return;
    setBusy(true); setError("");
    try {
      await backendPut(`/api/v1/vendors/${vendorId}/team/${member.userId}`, { role: nextRole, revoke });
      setRevision(value => value + 1);
    } catch (reason) { setError(message(reason)); }
    finally { setBusy(false); }
  }
  return <div className={styles.shell}><VendorHeader /><main className={styles.main}>
    <div className={styles.headerRow}>
      <div>
        <p className={styles.eyebrow}>Vendor workspace</p>
        <h1>Store team</h1>
        <p className={styles.lead}>Owners manage store access. Owner memberships are protected from removal or role changes.</p>
      </div>
    </div>
    {sessionLoading ? <p className={styles.card} role="status">Loading account...</p> : !session ? <div className={styles.card}><Link href={loginUrlFor("/vendor/team")}>Sign in</Link></div> : role !== "owner" ? <div className={styles.card}><p>Only a store owner can manage its team. <Link href="/vendor/invitations">View your invitations</Link>.</p></div> : <>
      <form className={`${styles.card} ${styles.form}`} onSubmit={invite}>
        <div>
          <h2>Invite an existing Sahulat account</h2>
          <p>Invitations expire after seven days and must be accepted by the signed-in recipient.</p>
        </div>
        <label className={styles.field}>Account email<input type="email" maxLength={254} required placeholder="colleague@example.com" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label className={styles.field}>Role<select value={inviteRole} onChange={event => setInviteRole(event.target.value)}>
          <option value="manager">Manager</option><option value="staff">Staff</option><option value="viewer">Viewer</option>
        </select></label>
        <button type="submit" disabled={busy || !email.trim()}>Invite member</button>
      </form>
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {loading ? <p className={styles.card} role="status">Loading members...</p> : <div className={styles.card}>
        <div className={styles.compactList}>
          {members.map(member => <div className={styles.compactItem} key={member.userId}>
            <div><strong>{member.displayName}</strong><p>{member.role} · {member.status}</p></div>
            {member.role !== "owner" && member.status !== "revoked" && <div className={styles.memberControls}>
              <label>Role for {member.displayName}<select aria-label={`Role for ${member.displayName}`} value={member.role} disabled={busy} onChange={event => void update(member, event.target.value, false)}>
                <option value="manager">Manager</option><option value="staff">Staff</option><option value="viewer">Viewer</option>
              </select></label>
              <button type="button" disabled={busy} onClick={() => { if (confirm(`Revoke ${member.displayName}'s store access?`)) void update(member, member.role, true); }}>Revoke access</button>
            </div>}
          </div>)}
        </div>
        <p style={{ marginTop: "16px", fontSize: "12px" }}>Showing up to 100 memberships. Contact platform support for larger teams.</p>
      </div>}
    </>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </main></div>;
}

export function VendorInvitationsPage() {
  const { session, loading: sessionLoading, refresh } = useSession();
  const router = useRouter();
  const [items, setItems] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!session) { setLoading(false); return; }
    let active = true; setLoading(true);
    backendGet<Invitation[]>("/api/v1/vendor-invitations").then(value => { if (active) setItems(value); })
      .catch(reason => { if (active) setError(message(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session]);
  async function respond(invitation: Invitation, accept: boolean) {
    if (busy) return; setBusy(true); setError("");
    try {
      await backendPost(`/api/v1/vendor-invitations/${invitation.vendorId}/response`, { accept });
      setItems(current => current.filter(item => item.vendorId !== invitation.vendorId));
      if (accept) { await refresh(); router.push("/vendor"); }
    } catch (reason) { setError(message(reason)); }
    finally { setBusy(false); }
  }
  return <div className={styles.shell}><VendorHeader /><main className={styles.main}>
    <div className={styles.headerRow}>
      <div>
        <p className={styles.eyebrow}>Vendor workspace</p>
        <h1>Store invitations</h1>
        <p className={styles.lead}>Review and respond to pending store membership invitations.</p>
      </div>
    </div>
    {sessionLoading || loading ? <p className={styles.card} role="status">Loading invitations...</p> : !session ? <div className={styles.card}><Link href={loginUrlFor("/vendor/invitations")}>Sign in to view your invitations</Link></div> : items.length ? items.map(item => <section className={styles.card} key={item.vendorId}>
      <h2>{item.displayName}</h2><p>Role: <strong>{item.role}</strong> · Expires {new Date(item.expiresAt).toLocaleDateString()}.</p>
      <div className={styles.actions}>
        <button type="button" disabled={busy} onClick={() => void respond(item, true)}>Accept invitation</button>
        <button type="button" className={styles.secondary} disabled={busy} onClick={() => void respond(item, false)}>Decline</button>
      </div>
    </section>) : !error && <p className={styles.empty}>You have no pending invitations.</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </main></div>;
}
