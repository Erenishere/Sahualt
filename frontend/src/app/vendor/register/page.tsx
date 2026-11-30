"use client";
import { useFormErrorState } from "@/context/notification-context";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { VendorHeader } from "@/components/vendor-header";
import { backendPost, BackendRequestError } from "@/services/backend-client";
import styles from "./vendor-register.module.css";

export default function VendorRegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [contactName, setContactName] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFormErrorState();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await backendPost("/api/v1/auth/vendor-registrations", { email, password, contactName, vendorName });
      setPassword("");
      setPending(true);
    } catch (reason) {
      setPassword("");
      setError(reason instanceof BackendRequestError ? reason.message : "Registration is unavailable. Try again later.");
    } finally {
      setBusy(false);
    }
  }

  return <main className={styles.page}>
    <VendorHeader />
    <section className={styles.panel}>
      <p className={styles.eyebrow}>ATELIER STUDIO · APPLICATION</p>
      <h1>Apply to join Sahulat</h1>
      <p className={styles.intro}>Introduce your atelier and create your account. Eligible applications are reviewed before workspace access is granted.</p>
      <p className={styles.scope}>This application is available in the local development environment. Guild accreditation, document uploads and payout setup are not part of this form.</p>
      {pending ? <div className={styles.notice} role="status">
        <p className={styles.eyebrow}>APPLICATION SUBMITTED</p><h2>Thank you for applying</h2>
        <p>If eligible, your account is pending local review. You can sign in after approval.</p>
        <Link href="/vendor/assistant">Go to sign in</Link>
      </div> : <div className={styles.layout}><form className={styles.form} onSubmit={submit}>
        <div className={styles.formHeading}><p className={styles.eyebrow}>YOUR DETAILS</p><h2>Tell us about your atelier</h2><p>Use the contact details for the person managing the store.</p></div>
        <label>Contact name<input autoComplete="name" required maxLength={200} value={contactName} onChange={(event) => setContactName(event.target.value)} /></label>
        <label>Atelier / store name<input required maxLength={200} value={vendorName} onChange={(event) => setVendorName(event.target.value)} /></label>
        <label>Email<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-label="Password" aria-describedby="atelier-password-hint" value={password} onChange={(event) => setPassword(event.target.value)} /><small id="atelier-password-hint">Use 12 to 128 characters.</small></label>
        <button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit application"}</button>
        {error && <span className="sr-only">{error}</span>}
      </form><aside className={styles.guide}><p className={styles.eyebrow}>GETTING STARTED</p><h2>From application to studio</h2><ol><li><strong>Apply</strong><span>Submit your store and contact details.</span></li><li><strong>Review</strong><span>Eligible registrations are sent for local review.</span></li><li><strong>Set up your store</strong><span>After approval, sign in to manage your catalog.</span></li></ol></aside></div>}
    </section>
  </main>;
}
