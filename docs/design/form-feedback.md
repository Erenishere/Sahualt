# In-app form feedback

Form validation and action errors use dismissible toast popups. These are in-app notifications: they do not request operating-system push permission, register a service worker or create backend notification records.

## Shared implementation

- [`NotificationProvider`](../../frontend/src/context/notification-context.tsx) owns the popup stack and is mounted by the root layout.
- `useFormNotifications()` exposes `showErrors(messageOrFieldErrors, optionalForm)` and `dismissErrors()`.
- Each form replaces its own previous popup. At most three source notifications are retained. Errors stay until dismissed, retried successfully or cleared by navigation/unmount.
- Native HTML constraint validation still blocks invalid submission. The provider replaces the browser validation tooltip with one summary of the invalid fields.
- Desktop feedback sits at the top right; narrow-screen feedback sits above the bottom safe area. Long summaries scroll within viewport bounds.
- Colors, typography, radii, focus states and motion reuse the implemented design tokens. Reduced-motion preferences suppress the entry animation.

## Accessibility

The visible summary uses `role="alert"`. Existing field validity and screen-reader descriptions are retained using visually hidden text rather than visible paragraphs below inputs. Custom validation focuses the first invalid field where applicable. The dismiss button works with the keyboard and returns focus to the triggering control when it still exists.

Feedback from a native modal dialog is portaled into its open top layer so it remains visible and interactive. Toast classes use the `form-feedback-` prefix to preserve the separate notification inbox styling.

## Scope

The integration covers authentication forms, account/profile/address validation, checkout delivery validation, cart actions/promotions, purchase reviews, buyer/vendor counter offers, vendor offer-rule validation, courier tracking, product offer dialogs and search-price validation. Native required/pattern/range constraints also use the shared presentation.

Vendor registration failures and product stock/listing/image submission errors use `useFormErrorState()`, which retains the existing error state while presenting it through the same popup system. Late responses from an unmounted form cannot create notifications on another page.

Persistent page/service failures retain their existing inline retry or recovery controls. Confirmed-order recovery warnings remain visible. Validation rules, API payloads, authorization, order state transitions and notification inbox records are unchanged.

## Verification

The focused production-browser harness is [`form-notifications.browser.cjs`](../../frontend/tests/form-notifications.browser.cjs). It uses installed Chrome, a temporary port-3010 frontend and browser-local API fixtures. It checks repeated invalid submissions, summaries, dismissal, focus, route cleanup, server rejection, native modal layering, reduced motion and viewport geometry at 1440/768/390/320px. Invalid submissions are checked for absence of business mutation requests.

Results and screenshots are written under `docs/uat/form-notifications/`. These checks establish frontend behavior with fixtures, not live database or operating-system push delivery.

Recorded verification: production build and standalone TypeScript passed; 40 unit tests, 17 focused notification scenarios and 16 authentication/recovery browser scenarios passed. The focused run recorded zero unexpected console/runtime errors, including native dialog layering, stock/image validation, notification inbox isolation and late responses after navigation. Existing palette values were preserved. Existing services were not cut over.
