# Inspection and implementation plan (2026-09-19)

Inspected Prisma schema/history, payment integrity service/runtime, signed webhook route,
Express raw-body ordering, authenticated administrator checks, shutdown tracking,
Node test suites, migration preflight and release gate. There is no service/hosting
model or separate customer model. User identifies the customer. Payment and
PaymentAttempt are exclusively checkout records with idempotency, encryption,
fencing and receipt semantics; they cannot safely represent Dashboard invoices.
Existing unrelated password-policy/frontend working-tree edits will be preserved.

Reuse SquareWebhookEvent, the existing webhook URL/signature verifier, worker timer,
Prisma client, operation draining, and administrator identity checks. Add nullable
invoice identity/account fields to the event ledger; preserve payment columns and
all payment processing. No frontend, access, deployment or service logic changes.

Proposed additive schema:
- SquareBillingCustomer: explicit User to Square customer mapping, scoped by
  environment and merchant; unique provider customer within that scope.
- ServiceBillingAgreement: many agreements per mapping, unique reference, contract
  amount, monthly cadence/start, manual lifecycle and expected-invoice review date.
- ServiceInvoice: scoped unique invoice, nullable agreement, authoritative recipient,
  status/version/timezone, integer amounts, review/sync state and fenced sync lease.
- ServiceInvoiceRequest: each payment request with calendar due date and amounts.
- ServiceInvoicePayment: scoped unique payment, status/refund and timestamps only.
- ServiceBillingSync: one durable paginated full scan per location/account.

Match only exact [UW:REFERENCE] title markers plus authoritative invoice recipient,
account and location. Zero/multiple matches stay unassigned and excluded from customer
balances. Manual assignment requires the same recipient/location/account. Titles are
an official Invoice field; operators must verify inheritance on a generated invoice.
Never infer a recurring series ID or match by email/name/invoice-number format.

Read-only adapter exposes only get invoice/order/payment and list invoices. Persist
minimal data, never raw payload/card/source identifiers. Per-invoice leased fencing
prevents concurrent snapshot regression; invoice versions and payment timestamps
provide further guards. Network requests occur outside transactions. Full scans
checkpoint a page only after every item succeeds. A completed scan, not an individual
webhook, establishes location completeness. Reports derive overdue calendar dates in
the invoice timezone, retain every unpaid month, separate currencies, and expose
staleness, pending payments, refunds, failures, and missing expected invoices.

References checked: installed square 44.1.0 (default API 2026-05-20), its generated
InvoicesClient/Page/Invoice/InvoicePaymentRequest/Payment/Tender definitions;
https://developer.squareup.com/docs/invoices-api/overview
https://developer.squareup.com/docs/invoices-api/retrieve-list-search-invoices
https://developer.squareup.com/docs/invoices-api/pay-refund-invoices
https://developer.squareup.com/reference/square/objects/Invoice
https://developer.squareup.com/reference/square/webhooks/invoice.scheduled_charge_failed
https://squareup.com/help/us/en/article/7209-create-a-recurring-invoice-series-online
