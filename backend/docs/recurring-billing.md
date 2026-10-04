# Recurring service invoice monitoring

This backend observes invoices created in Square Dashboard. It does not create,
send, edit, cancel, refund, or collect invoices/payments. Nothing in this system
changes a customer account, authorization, website, hosting, DNS, deployment or
service availability. The existing one-time checkout remains independent.

## Model and account scope

Customers are existing `User` records. `SquareBillingCustomer` explicitly maps a
User ID to a Square customer in `environment:merchant` scope. Multiple mappings
and multiple service agreements are supported. References are globally unique.
`monthlyAmountCents` describes the contract; it is never added to receivables.
Only actual individual invoice payment requests establish balances.

New tables are `SquareBillingCustomer`, `ServiceBillingAgreement`, `ServiceInvoice`,
`ServiceInvoiceRequest`, `ServiceInvoicePayment`, and `ServiceBillingSync`.
`SquareWebhookEvent` gains nullable invoice/account/event-time fields and indexes;
its original payment identity column remains intact (empty only on invoice events).
Provider identities have scoped unique indexes; new tables use binary collation.
All customer/history foreign keys restrict deletion. Ending an agreement preserves
its invoices, payments and outstanding debts. The checkout Payment ledger cannot
safely hold these records because it requires checkout idempotency/receipt semantics.

No subscription or API-accessible recurring-series ID is assumed. Square's
[Invoices API limitations](https://developer.squareup.com/docs/invoices-api/overview)
exclude recurring-series management. Individual invoices expose a
[title and primary recipient](https://developer.squareup.com/reference/square/objects/Invoice).
A title reference is useful association metadata, not proof that Square will
continue generating future invoices. This application cannot automatically know
whether a Dashboard series was paused/ended, how long it will continue, whether a
customer authorized future charges, or the remaining obligation after a refund.

## Configuration and migration

Use Node **24.21.0**, the existing platform runtime secret store, and the existing
migration release job. Never put API keys, credentials or real customer records in
source control or shell history. Development uses the existing ignored backend
`.env`; production receives environment variables from the platform.

| Variable | Value |
| --- | --- |
| `SERVICE_BILLING_ENABLED` | `true` to enable; disabled by default |
| `SERVICE_BILLING_ENVIRONMENT` | `production` or `sandbox` |
| `SERVICE_BILLING_MERCHANT_ID` | Exact Square merchant ID |
| `SERVICE_BILLING_LOCATION_IDS` | Comma-separated location IDs to scan |
| `SERVICE_BILLING_ACCESS_TOKEN` | Separate read-only Square token, injected as a secret |
| `BILLING_OPERATOR_ID` | CLI only: active administrator User ID |

The reader uses installed `square@44.1.0`, explicitly pins `2026-05-20`, and selects
the environment independently of the existing checkout client. It verifies the
token's merchant with `GET /v2/merchants/me`. OAuth permissions needed are
`INVOICES_READ`, `ORDERS_READ`, `PAYMENTS_READ`, and `MERCHANT_PROFILE_READ`.
It needs no invoice/payment write, card, customer-write, or subscription permission.
Existing checkout credentials and permissions must remain unchanged. This phase
supports one configured billing merchant/environment per backend process.

On a reviewed release, generate Prisma and apply the forward-only migration via
the established guarded deployment script:

```sh
npm run prisma:generate --workspace backend
npm run prisma:migrate --workspace backend
```

Migration: `prisma/migrations/20260919120000_service_billing_tracking/migration.sql`.
Do not reset the database or edit historical migrations. Rehearse against a backup
using the existing migration/release safeguards. No production migration was run
as part of implementation. The operator CLI is included in the backend image. In that image, run
`node backend/scripts/service-billing.cjs COMMAND ...` from `/app`; the npm
workspace examples below are for a repository checkout.

## Register a local agreement

Use the existing registration/account process to create a local User if needed;
otherwise use the existing customer User ID. Do not grant that customer admin
rights. Obtain the Square Customer ID directly from Square's customer record or
an authorized read-only customer lookup, and verify it against the invoice's
`primary_recipient.customer_id`. Do not match by email/name. A mapping already
owned by another local user is rejected.

In a trusted operator shell with the application's injected runtime environment,
set `BILLING_OPERATOR_ID` to your own active administrator ID. This is an assertion
by a trusted OS operator, **not** an authentication credential: access to the shell,
application files and database secrets is the security boundary. Ordinary users
must never get access to it. The CLI also checks the administrator's current DB
status on every operation. Use existing SSO/platform shell auditing.

Create a private JSON input file, for example:

```json
{
  "customerId": 42,
  "squareCustomerId": "SQUARE_CUSTOMER_ID",
  "squareLocationId": "SQUARE_LOCATION_ID",
  "internalAgreementReference": "ACME_SITE_A_2026",
  "serviceName": "Website A maintenance",
  "serviceDescription": "Monthly maintenance agreement",
  "monthlyAmountCents": "20000",
  "currency": "USD",
  "billingStartDate": "2026-10-01",
  "expectationTimezone": "America/Chicago",
  "expectedInvoiceBy": "2026-10-01"
}
```

```sh
npm run billing --workspace backend -- register /private/agreement.json
```

Use another unique reference for each separate service/website. This phase records
monthly agreements. `expectedInvoiceBy` is an administrative reminder for the
first expected invoice; subsequent reminders advance monthly from the latest
observed issued invoice's creation date, using the configured day and clamping to
month end. A reminder is not debt. Set the date to the actual Dashboard generation
schedule, not necessarily the payment due date. Adjust a reminder with:

```sh
npm run billing --workspace backend -- expect AGREEMENT_ID 2026-11-01
```

The API cannot prove a missing recurring installment. This reminder detects a
missing next invoice, not every historical hole in an unseen series. When starting
tracking, verify the full historical Dashboard series against the backfill. Earlier
actual unpaid invoices always remain in the report even if a later invoice is paid.

## Configure Square Dashboard manually

Follow Square's [recurring invoice guide](https://squareup.com/help/us/en/article/7209-create-a-recurring-invoice-series-online)
and [payment methods on file guide](https://squareup.com/help/us/en/article/5797-use-card-on-file-with-square-invoices).
In Dashboard, open Invoices → Recurring series (the parent menu can be Orders &
payments / Invoices & Payments / Payments). Create a recurring series, select the
verified customer and location, add service items, and set monthly cadence, start,
due date, delivery, reminders and end conditions.

Put **exactly one** marker in the invoice title, for example:
`Website A maintenance [UW:ACME_SITE_A_2026]`.
References permit uppercase letters, digits, underscores and hyphens (1–64 chars).
Do not put the marker on unrelated one-time invoices. Do not use invoice-number
formats or guessed series IDs. The title is an official API field, but verify that
Dashboard propagated the marker to the first generated individual invoice. Run a
single-invoice sync and inspect `agreementReferences`/association in the report.
If your Dashboard configuration does not preserve it, use manual association.

Enable the Dashboard option allowing automatic payments with a card/bank on file.
Square's hosted invoice flow lets the customer enter payment details, save the
payment method and authorize future automatic payments. For an already saved and
authorized method, choose the appropriate automatic payment option in Square.
Do not collect card details in this application or input them into the CLI.
Verify Square's displayed authorization/payment settings with the customer before
relying on automatic charging. Declined scheduled charges are observed here, never
retried by this backend. Square's recurring series continues according to its own
Dashboard configuration; investigate failed invoices manually there.

## Webhooks

Keep the existing registered URL exactly:
`https://ultrawaveinteractive.com/api/webhooks/square`.
Keep its existing `SQUARE_WEBHOOK_SIGNATURE_KEY` secret. The verifier still checks
the exact URL plus original raw body before parsing/persisting. The raw route is
still mounted before JSON parsing. Do not create another endpoint or change
checkout events. Enable these additional events on the existing subscription:

- `invoice.created`
- `invoice.published`
- `invoice.updated`
- `invoice.payment_made`
- `invoice.scheduled_charge_failed`
- `invoice.canceled`
- `invoice.refunded`
- `invoice.deleted`

Enable billing configuration/migration **before** invoice delivery. Disabled invoice
tracking returns retryable 503 for these events. Invalid signatures return 401;
persistence failure returns 503. A 200 means the event is durable, not that sync
completed. Duplicate event IDs are harmless; conflicting identities are rejected.
No raw payload, payment source token, card number, expiration, CVV, or card fingerprint
is persisted. Invoice events are merchant-checked. The existing payment webhook
path still processes only locally owned checkout identities; invoice payment
webhooks cannot create checkout payment records.

Sandbox tests must use isolated credentials/data. Because this implementation
preserves the existing exact notification URL, testing signed HTTP delivery at a
different URL requires a separately reviewed webhook URL configuration change;
the signature tests use synthetic payloads at the existing URL. CLI Square reads
can use sandbox without changing the checkout environment.

## Backfill and reconciliation

The existing 15-second worker timer has an independent billing lane, so large
invoice scans cannot block the checkout retry/receipt lane. Every configured location
gets a full ListInvoices scan on startup and daily after completion. One page of
up to 20 invoices is processed per location per tick; durable cursor state survives
restarts. The SDK's `Page.response.cursor` is persisted explicitly. A page checkpoint
advances only after every listed invoice is successfully synchronized. A failed page
replays idempotently; no partial scan is reported as complete. Invalid/expired cursor
responses restart the full scan. Errors and rate limits retry with exponential delay
(up to one hour, or longer when Square supplies Retry-After), a shared reader cooldown,
20-second read timeouts, and no hidden SDK retries.

Start initial import or request immediate reconciliation:

```sh
npm run billing --workspace backend -- reconcile
npm run billing --workspace backend -- report
```

The running backend worker consumes it. In an operator environment without a running
server, `step` processes the next eligible bounded page; repeat after the displayed
`nextRunAt` until all cursors are null, `lastError` is null, and each
`lastCompletedAt` is recent. `step` returning successfully does not certify a scan.

```sh
npm run billing --workspace backend -- step
npm run billing --workspace backend -- invoice SQUARE_INVOICE_ID
```

All configured-location invoices are observed to recover missed notifications.
Only matched/manually associated invoices enter service balances. Other invoices
appear in `unmatchedInvoices` for review, never in the one-time Payment ledger.
Initial import is safe to repeat. No expected invoice is fabricated or created.

Sync fetches the current invoice, associated order and each tender's payment
(`paymentId`, otherwise tender `id`), then checks the invoice version again.
Only completed payments count as collected; pending/approved/failed states do not.
Order/payment customer IDs need not match the authoritative invoice recipient.
Per-invoice leased fencing and monotonic invoice/payment checks serialize overlapping
webhook/scan snapshots. All network requests are outside DB transactions.
Payment IDs cannot be moved between invoices. No payment history is deleted.

Interrupted event and invoice leases are reclaimable. Events use the existing
RECEIVED/PROCESSING/RETRYABLE/PROCESSED/REVIEW lifecycle. After the existing retry
budget, `reconcile` requeues billing REVIEW events, while full scans independently
recover invoice state. Failed-charge events remain in the event ledger for audit,
including after a successful payment. A signed deletion plus a 404 creates/preserves
a reviewable tombstone; it never ends the service agreement.

## Reports and discrepancies

Authenticated active administrators can read:

- `GET /api/admin/service-billing`
- `GET /api/admin/service-billing/overdue`

Existing OTP/session authentication and live administrator checks apply. Responses
are private/no-store. There are no mutation routes. Trusted-shell alternatives:

```sh
npm run billing --workspace backend -- report
npm run billing --workspace backend -- report --overdue
```

Money is encoded as decimal **integer minor-unit strings**, grouped by currency.
Never sum different currencies or parse them as floating-point dollars. Reports
include customer IDs/names, active agreements, balances, every invoice/payment
request, failed-charge history, oldest overdue date, days overdue, and latest
successful payment. Overdue customers sort by oldest date then customer ID;
invoice ties sort by local invoice ID. Ended agreements retain outstanding invoices.

For each applicable payment request, remaining amount is
`max(computed_amount_money - total_completed_amount_money, 0)`.
A request is overdue only after its due calendar date in the invoice timezone
(`today > dueDate`, not at UTC midnight). Unpaid, partially paid and payment-pending
obligations can be overdue. Pending remains a separate category; it is not proof
of collection. Scheduled invoices show upcoming payment but are not collectible
until issued. Paid/canceled/deleted invoices are not collected as overdue debt.

Categories distinguish CURRENT, UPCOMING_PAYMENT, OVERDUE, PAYMENT_PENDING,
FAILED_AUTOMATIC_CHARGE, RECONCILIATION_REQUIRED and MANUALLY_ENDED_AGREEMENT.
Failed-charge category/history is retained; `unresolvedFailedCharge` clears when
the authoritative outstanding amount clears. A failed charge before the due date
is not overdue. March and April unpaid invoices still contribute $400 even when
May's $200 invoice is paid.

Refunds never automatically recreate debt. Refunded invoices expose a null/unknown
collectible balance and REFUND_OBLIGATION review reason. Refund amounts remain in
the payment history and reduce net collected money. Missing/mismatched amounts,
unknown statuses, missing timezones, cash rounding/tip allocation discrepancies,
and unmapped recipients require review rather than guessed overdue amounts.
`incomplete` means totals are known subtotals, not a definitive current balance.
Payment completion date uses Square's card capture timestamp where available;
otherwise it uses the completed Payment's update timestamp (and preserves the first
observed one on later refunds). For older imported non-card payments this may be
later than the original completion; consult Square's transaction history.

An incomplete/error scan, pending webhook work, or invoice/scan older than 36 hours
shows synchronization warnings. A webhook refresh does not certify full history.
Monitor the full report's `reconciliation`, `pendingWebhookEvents`, review flags and
`unmatchedInvoices`, not just the overdue-only list. A successful scan cannot prove
that every Dashboard series generated an expected invoice.

To associate an unmatched invoice, verify recipient/customer mapping, location and
contract, then use the **local** invoice UUID from the report:

```sh
npm run billing --workspace backend -- associate LOCAL_INVOICE_ID AGREEMENT_ID
npm run billing --workspace backend -- invoice SQUARE_INVOICE_ID
```

Manual association records the administrator and marks reconciliation required until
refetched. It cannot cross customer/account/location boundaries. No automatic match
occurs for missing/multiple references or multiple plausible agreements. If a Square
customer was merged, investigate and correct the local mapping under a reviewed DB
maintenance procedure; this phase deliberately has no automated customer remapping.

## Manually end billing

First, personally end the **recurring series** in Square Dashboard's Recurring
series screen, using Square's end-series action. Canceling a single invoice is not
the same action. Check the series confirmation and any remaining unpaid invoices.
Then record your decision locally:

```sh
npm run billing --workspace backend -- record-ended AGREEMENT_ID 'Ended in Square Dashboard on 2026-11-01'
```

This only changes local agreement status/end time/reason/operator. It never calls
Square. It does not delete history, forgive unpaid invoices, or disconnect services.
Any decision to disconnect a website or service is a separate manual decision and
has no automated connection to this subsystem.

## Verification

Run `npm run test:billing --workspace backend`, `npm run verify --workspace backend`,
Prisma validation, migration rehearsals and `npm run verify:release`. Billing MySQL
tests reuse the release suite's disposable `PAYMENT_TEST_DATABASE_URL` and create
an isolated temporary database. Without that variable, MySQL tests explicitly skip.
See `recurring-billing-verification.md` for actual results and unresolved release
infrastructure limitations. Live Dashboard title inheritance, permissions, automatic
payment authorization and real webhook delivery still require operator verification.
