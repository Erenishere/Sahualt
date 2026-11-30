"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "@/context/session-context";
import { SahulatBrand } from "@/components/sahulat-brand";
import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { defaultWorkspacePath, loginUrlFor } from "@/lib/route-policy";
import styles from "./admin-workspace.module.css";
import {
  adminError,
  adminSummary,
  adminUsers,
  adminVendors,
  setUserStatus,
  setVendorStatus,
  type AdminUser,
  type AdminVendor,
} from "@/services/admin-api";

function AdminNav({ path }: { path: string }) {
  const { logout } = useSession();
  const router = useRouter();
  const links = [
    ["/admin", "Dashboard"],
    ["/admin/vendors", "Vendors"],
    ["/admin/users", "Users"],
  ] as const;
  return (
    <header className="topbar vendor-topbar">
      <SahulatBrand className="brand" href="/" descriptor="ADMIN" />
      <span className="vendor-topbar-label">Platform Administration</span>
      <WorkspaceNavigation label="Admin navigation">
        {links.map(([href, label]) => (
          <Link key={href} href={href} className={path === href ? "on" : undefined} aria-current={path === href ? "page" : undefined}>
            {label}
          </Link>
        ))}
        <Link href="/">Shop</Link>
        <button
          type="button"
          className={styles.navSignOut}
          onClick={() => void logout().then(() => router.push("/login"))}
        >
          Sign out
        </button>
      </WorkspaceNavigation>
    </header>
  );
}

function useAdminGate() {
  const { session, loading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const isAdmin = session?.roles?.includes("admin") ?? false;

  useEffect(() => {
    if (!loading && !session) {
      router.replace(loginUrlFor(window.location.pathname + window.location.search));
    }
    if (!loading && session && !isAdmin) router.replace(defaultWorkspacePath(session));
  }, [loading, session, isAdmin, pathname, router]);

  return { loading, session, isAdmin };
}

export function AdminDashboard({ path = "/admin" }: { path?: string }) {
  const gate = useAdminGate();
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof adminSummary>> | null>(null);
  const [pendingVendors, setPendingVendors] = useState<AdminVendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyVendorId, setBusyVendorId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!gate.isAdmin) return;
    let active = true;
    setLoading(true);
    Promise.all([
      adminSummary(),
      adminVendors("pending").catch(() => []),
    ])
      .then(([sum, pend]) => {
        if (!active) return;
        setSummary(sum);
        setPendingVendors(pend);
      })
      .catch((reason) => {
        if (active) setError(adminError(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [gate.isAdmin]);

  async function quickApprove(vendorId: string) {
    if (busyVendorId) return;
    setBusyVendorId(vendorId);
    setError("");
    try {
      await setVendorStatus(vendorId, "active");
      const [sum, pend] = await Promise.all([adminSummary(), adminVendors("pending")]);
      setSummary(sum);
      setPendingVendors(pend);
    } catch (reason) {
      setError(adminError(reason));
    } finally {
      setBusyVendorId(null);
    }
  }

  if (gate.loading || !gate.session) return <main className="page"><p role="status">Loading…</p></main>;
  if (!gate.isAdmin) return null;

  return (
    <>
      <AdminNav path={path} />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Platform administration</p>
            <h1>Platform overview</h1>
            <p className={styles.lead}>Review vendor approvals, monitor live catalog activity, and govern platform accounts.</p>
          </div>
          <div className={styles.quickActions}>
            <Link href="/admin/vendors" className={styles.actionLink}>Manage vendors →</Link>
            <Link href="/admin/users" className={styles.actionLink}>Manage users →</Link>
          </div>
        </div>

        {loading && <p className={styles.loading} role="status">Loading platform overview…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {summary && !loading && (
          <>
            <div className={styles.metrics}>
              <article className={styles.metric}>
                <small>Vendors</small>
                <b>{summary.registeredVendors}</b>
                <Link href="/admin/vendors">Directory →</Link>
              </article>
              <article className={styles.metric}>
                <small>Active listings</small>
                <b>{summary.activeListings}</b>
                <Link href="/search">Live catalog →</Link>
              </article>
              <article className={styles.metric}>
                <small>Users</small>
                <b>{summary.registeredUsers}</b>
                <Link href="/admin/users">Accounts →</Link>
              </article>
              <article className={styles.metric}>
                <small>Pending vendors</small>
                <b>{summary.pendingVendors}</b>
                <Link href="/admin/vendors">Review queue →</Link>
              </article>
            </div>

            <div className={styles.splitGrid}>
              <section className={styles.panel}>
                <div className={styles.panelHead}>
                  <h2>Pending vendor approvals ({pendingVendors.length})</h2>
                  <Link href="/admin/vendors">All vendors →</Link>
                </div>
                {pendingVendors.length === 0 ? (
                  <p className={styles.mutedText}>No vendor applications are waiting for approval.</p>
                ) : (
                  <div className={styles.feedList}>
                    {pendingVendors.map((v) => (
                      <div key={v.vendorId} className={styles.feedItem}>
                        <div>
                          <strong>{v.displayName}</strong>
                          <small>/shop/{v.slug} · Applied {new Date(v.createdAt).toLocaleDateString("en-PK")}</small>
                        </div>
                        <button
                          type="button"
                          className={styles.approveBtn}
                          disabled={busyVendorId !== null}
                          onClick={() => void quickApprove(v.vendorId)}
                        >
                          {busyVendorId === v.vendorId ? "Approving…" : "Approve"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className={styles.panel}>
                <div className={styles.panelHead}>
                  <h2>Recent platform audit activity</h2>
                </div>
                {summary.recentActivity.length === 0 ? (
                  <p className={styles.mutedText}>No recent administrative or catalog events recorded.</p>
                ) : (
                  <div className={styles.feedList}>
                    {summary.recentActivity.map((item) => (
                      <div key={item.activityId} className={styles.feedItem}>
                        <div>
                          <strong>{item.action.replaceAll("_", " ")}</strong>
                          <small>{item.entityType} · {item.entityId.slice(0, 8)}…</small>
                        </div>
                        <span className={styles.timestamp}>
                          {new Date(item.createdAt).toLocaleString("en-PK")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}

export function AdminUsersPage() {
  const gate = useAdminGate();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!gate.isAdmin) return;
    let active = true;
    setLoading(true);
    setError("");
    adminUsers(statusFilter || undefined)
      .then((result) => {
        if (active) setUsers(result);
      })
      .catch((reason) => {
        if (active) setError(adminError(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [gate.isAdmin, statusFilter]);

  async function changeStatus(user: AdminUser) {
    if (busyUserId) return;
    setBusyUserId(user.userId);
    setError("");
    try {
      await setUserStatus(user.userId, user.status === "active" ? "suspended" : "active");
      setUsers(await adminUsers(statusFilter || undefined));
    } catch (reason) {
      setError(adminError(reason));
    } finally {
      setBusyUserId(null);
    }
  }

  if (gate.loading || !gate.session) return <main className="page"><p role="status">Loading…</p></main>;
  if (!gate.isAdmin) return null;

  const filtered = users.filter((u) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.roles.some((r) => r.toLowerCase().includes(q))
    );
  });

  const statuses = [
    ["", "All"],
    ["active", "Active"],
    ["pending", "Pending"],
    ["suspended", "Suspended"],
  ] as const;

  return (
    <>
      <AdminNav path="/admin/users" />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Platform administration</p>
            <h1>Users</h1>
            <p className={styles.lead}>Manage customer, vendor, and administrator account access across the platform.</p>
          </div>
          <div className={styles.filterBar}>
            <input
              className={styles.searchInput}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, or role…"
              aria-label="Search users"
            />
            <div className={styles.filterPills}>
              {statuses.map(([val, label]) => (
                <button
                  key={val || "all"}
                  type="button"
                  className={statusFilter === val ? styles.pillActive : styles.pill}
                  onClick={() => setStatusFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && <p className={styles.loading} role="status">Loading users…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!loading && !error && filtered.length === 0 && <p className={styles.empty}>No users found.</p>}
        {!loading && filtered.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Roles</th>
                  <th>Joined</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.userId}>
                    <td><strong>{u.email}</strong></td>
                    <td>{u.displayName}</td>
                    <td>
                      <div className={styles.roleBadges}>
                        {(u.roles.length > 0 ? u.roles : ["customer"]).map((role) => (
                          <span key={role} className={styles.roleBadge}>{role}</span>
                        ))}
                      </div>
                    </td>
                    <td>{new Date(u.createdAt).toLocaleDateString("en-PK")}</td>
                    <td>
                      <span className={`${styles.statusBadge} ${styles[`status_${u.status}`] ?? ""}`}>
                        {u.status}
                      </span>
                    </td>
                    <td>
                      <button type="button" disabled={busyUserId !== null} onClick={() => void changeStatus(u)}>
                        {busyUserId === u.userId ? "Updating…" : u.status === "active" ? "Suspend" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}

export function AdminVendorsPage() {
  const gate = useAdminGate();
  const [vendors, setVendors] = useState<AdminVendor[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyVendorId, setBusyVendorId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!gate.isAdmin) return;
    let active = true;
    setLoading(true);
    setError("");
    adminVendors(statusFilter || undefined)
      .then((result) => {
        if (active) setVendors(result);
      })
      .catch((reason) => {
        if (active) setError(adminError(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [gate.isAdmin, statusFilter]);

  async function changeStatus(vendorId: string, status: "active" | "suspended") {
    if (busyVendorId) return;
    setBusyVendorId(vendorId);
    setError("");
    try {
      await setVendorStatus(vendorId, status);
      setVendors(await adminVendors(statusFilter || undefined));
    } catch (reason) {
      setError(adminError(reason));
    } finally {
      setBusyVendorId(null);
    }
  }

  if (gate.loading || !gate.session) return <main className="page"><p role="status">Loading…</p></main>;
  if (!gate.isAdmin) return null;

  const filtered = vendors.filter((v) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return v.displayName.toLowerCase().includes(q) || v.slug.toLowerCase().includes(q);
  });

  const statuses = [
    ["", "All"],
    ["pending", "Pending"],
    ["active", "Active"],
    ["suspended", "Suspended"],
  ] as const;

  return (
    <>
      <AdminNav path="/admin/vendors" />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Platform administration</p>
            <h1>Vendors</h1>
            <p className={styles.lead}>Review vendor applications, verify catalog counts, and manage storefront access.</p>
          </div>
          <div className={styles.filterBar}>
            <input
              className={styles.searchInput}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search store name or slug…"
              aria-label="Search vendors"
            />
            <div className={styles.filterPills}>
              {statuses.map(([val, label]) => (
                <button
                  key={val || "all"}
                  type="button"
                  className={statusFilter === val ? styles.pillActive : styles.pill}
                  onClick={() => setStatusFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && <p className={styles.loading} role="status">Loading vendors…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!loading && !error && filtered.length === 0 && <p className={styles.empty}>No vendors found.</p>}
        {!loading && filtered.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Store</th>
                  <th>Slug</th>
                  <th>Members</th>
                  <th>Products</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((v) => (
                  <tr key={v.vendorId}>
                    <td><strong>{v.displayName}</strong></td>
                    <td><Link href={`/shop/${v.slug}`}>{v.slug}</Link></td>
                    <td>{v.activeMembers}</td>
                    <td>{v.productCount}</td>
                    <td>{new Date(v.createdAt).toLocaleDateString("en-PK")}</td>
                    <td>
                      <span className={`${styles.statusBadge} ${styles[`status_${v.status}`] ?? ""}`}>
                        {v.status}
                      </span>
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        {v.status === "pending" && (
                          <button
                            type="button"
                            className={styles.approveBtn}
                            disabled={busyVendorId !== null}
                            onClick={() => void changeStatus(v.vendorId, "active")}
                          >
                            {busyVendorId === v.vendorId ? "Updating…" : "Approve"}
                          </button>
                        )}
                        {v.status === "active" && (
                          <button
                            type="button"
                            disabled={busyVendorId !== null}
                            onClick={() => void changeStatus(v.vendorId, "suspended")}
                          >
                            {busyVendorId === v.vendorId ? "Updating…" : "Suspend"}
                          </button>
                        )}
                        {v.status === "suspended" && (
                          <button
                            type="button"
                            className={styles.approveBtn}
                            disabled={busyVendorId !== null}
                            onClick={() => void changeStatus(v.vendorId, "active")}
                          >
                            {busyVendorId === v.vendorId ? "Updating…" : "Reactivate"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}
