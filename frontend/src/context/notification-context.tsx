"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

type Errors = string | Record<string, string | undefined>;
type Notification = { source: string; messages: string[]; returnFocus: HTMLElement | null };
type Notifications = {
  showErrors: (source: string, errors: Errors) => void;
  dismiss: (source: string) => void;
};

const NotificationContext = createContext<Notifications | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const pathname = usePathname();
  const dismiss = useCallback((source: string) => {
    setNotifications(previous => previous.filter(item => item.source !== source));
  }, []);
  const showErrors = useCallback((source: string, errors: Errors) => {
    const messages = [...new Set((typeof errors === "string" ? [errors] : Object.values(errors))
      .filter((message): message is string => typeof message === "string" && !!message.trim()))];
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setNotifications(previous => {
      const remaining = previous.filter(item => item.source !== source && (!item.returnFocus || item.returnFocus.isConnected));
      return messages.length ? [...remaining, { source, messages, returnFocus }].slice(-3) : remaining;
    });
  }, []);
  const value = useMemo(() => ({ showErrors, dismiss }), [showErrors, dismiss]);

  useEffect(() => setNotifications([]), [pathname]);

  useEffect(() => {
    let active = true;
    let scheduled: number | undefined;
    const pending = new Set<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
    const invalid = (event: Event) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
      // Keep native constraint validation; replace only its browser tooltip presentation.
      event.preventDefault();
      pending.add(field);
      if (field.form) [...field.form.elements].forEach(control => {
        if ((control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)
          && control.willValidate && !control.validity.valid) pending.add(control);
      });
      if (scheduled !== undefined) return;
      scheduled = window.setTimeout(() => {
        scheduled = undefined;
        if (!active) return;
        const fields = [...pending].filter(input => input.isConnected);
        pending.clear();
        const messages: Record<string, string> = {};
        fields.forEach((input, index) => {
          const label = input.labels?.[0];
          const text = input.getAttribute("aria-label") || label?.querySelector("span")?.textContent
            || (label && [...label.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join(" ").trim())
            || input.name || "This field";
          messages[index] = `${text.trim()}: ${input.validationMessage}`;
        });
        showErrors("native-validation", messages);
        fields[0]?.focus();
      });
    };
    const submitted = () => dismiss("native-validation");
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("submit", submitted, true);
    return () => {
      active = false;
      window.clearTimeout(scheduled);
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("submit", submitted, true);
    };
  }, [showErrors, dismiss]);

  // Native modal dialogs form a separate top layer; their feedback must remain visible there.
  const target = notifications.length ? document.querySelector("dialog[open]") ?? document.body : null;
  return <NotificationContext.Provider value={value}>
    {children}
    {target && createPortal(<section className="form-feedback-stack" aria-label="Error notifications">
      {notifications.map(notification => <article key={notification.source} className="form-feedback-toast">
        <span className="form-feedback-icon" aria-hidden="true">!</span>
        <div className="form-feedback-content" role="alert" aria-atomic="true">
          <strong>Please check these details</strong>
          <ul>{notification.messages.map(message => <li key={message}>{message}</li>)}</ul>
        </div>
        <button type="button" className="form-feedback-dismiss" aria-label="Dismiss notification" onClick={() => {
          dismiss(notification.source);
          if (notification.returnFocus?.isConnected) notification.returnFocus.focus();
        }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </article>)}
    </section>, target)}
  </NotificationContext.Provider>;
}

export function useFormNotifications() {
  const context = useContext(NotificationContext);
  const source = useId();
  const active = useRef(true);
  if (!context) throw new Error("Form notifications require NotificationProvider.");
  const { showErrors: show, dismiss } = context;
  const dismissErrors = useCallback(() => dismiss(source), [dismiss, source]);
  const showErrors = useCallback((errors: Errors, form?: EventTarget | null) => {
    if (!active.current) return;
    show(source, errors);
    if (form instanceof HTMLFormElement) requestAnimationFrame(() => {
      if (active.current && form.isConnected) form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')?.focus();
    });
  }, [show, source]);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; dismissErrors(); };
  }, [dismissErrors]);
  return { showErrors, dismissErrors };
}

/** For submission-only errors; load/recovery panels keep their persistent UI. */
export function useFormErrorState() {
  const [error, setError] = useState("");
  const { showErrors, dismissErrors } = useFormNotifications();
  const reportError = useCallback((message: string) => {
    setError(message);
    if (message) showErrors(message);
    else dismissErrors();
  }, [showErrors, dismissErrors]);
  return [error, reportError] as const;
}
