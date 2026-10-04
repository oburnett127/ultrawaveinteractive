# Completion and verification report — 2026-09-19

Implemented backend-only recurring invoice monitoring. No commit, push, deployment,
production migration, live Square financial action, customer/service modification,
or frontend edit was performed for this task.

## Infrastructure and implementation

Inspection and proposed schema were recorded before implementation in
[recurring-billing-design.md](recurring-billing-design.md). Reused User customer
identities, Prisma/MySQL, Square SDK 44.1.0, the existing signed raw-body webhook
route, SquareWebhookEvent ledger, its lease/retry machinery, the worker timer,
operation draining, authenticated session guard and live administrator checks.
Checkout Payment/PaymentAttempt/PaymentReceipt semantics remain separate.

Six new models: SquareBillingCustomer, ServiceBillingAgreement, ServiceInvoice,
ServiceInvoiceRequest, ServiceInvoicePayment and ServiceBillingSync. Additive event
columns preserve the existing payment column. New forward-only migration:
`prisma/migrations/20260919120000_service_billing_tracking/migration.sql`.
Historical migrations were not edited. New provider identities are unique within
merchant/environment scope with case-sensitive collation and restrictive FKs.

All eight requested invoice events are supported: created, published, updated,
payment_made, scheduled_charge_failed, canceled, refunded and deleted. No
subscription events are used. Association requires a single exact `[UW:REFERENCE]`
title marker plus explicit Square recipient/account/location mapping, or a verified
manual administrator association. Ambiguous/unrelated invoices remain unassigned.

Reports derive overdue obligations from individual payment requests after each due
calendar date in the invoice timezone. Paid/canceled/deleted invoices are excluded;
pending payments are distinct; refunds and insufficient data require review.
Currencies remain separate and integer money is serialized as decimal strings.
Daily full scans use bounded pages, durable cursors, retry/backoff, rate-limit
cooldown and invoice leases/version checks. A separate lane on the existing worker
timer keeps backfills from delaying checkout processing. Reports flag stale/incomplete
sync, pending events, failed charges, unmatched invoices and missing next invoices.

Operations and remaining Dashboard setup are in
[recurring-billing.md](recurring-billing.md). The report endpoints are read-only
`GET /api/admin/service-billing` and `/api/admin/service-billing/overdue`.
The trusted-shell `billing` CLI supports agreement registration, manual association,
reconciliation, reports, expected-invoice reminders and recording manual ending.
Actual cancellation must happen in Square Dashboard first; `record-ended` only
changes the local agreement and preserves all financial history.

## Actual verification

Environment: repository-pinned **Node 24.21.0**, installed Square 44.1.0 and Prisma
6.19.3; disposable local MySQL 8.4.11 and Redis 8.0.5 (system-installed binary, isolated
Unix socket, no networking). Test data used synthetic identities and temporary
schemas only. No application `.env` database URL was used to run migrations/tests.

| Command/check | Actual result |
| --- | --- |
| `prisma validate --schema=prisma/schema.prisma` | Passed |
| `prisma generate --schema=prisma/schema.prisma` | Passed |
| Prisma `migrate diff --from-schema-datamodel … --to-schema-datamodel … --script` | Generated additive migration; new-table collation explicitly set to binary |
| Guarded migrate-deploy on isolated schemas | Passed; full history plus new migration |
| `npm run test:billing --workspace backend` with disposable MySQL | **29 passed, 0 failed, 0 skipped** |
| `npm run verify --workspace backend` with disposable MySQL/Redis | Backend lint passed; **934 passed, 0 failed, 2 skipped** (936 tests total) |
| Frontend lint and frontend tests, via `npm run verify --workspace frontend` | Lint passed; **74 passed, 0 failed** |
| Plain frontend build in that command | Rejected local production BACKEND_INTERNAL_URL configuration; the combined command did not pass |
| `OPERATIONS_FRONTEND=1 node --test backend/tests/operations/frontend.production.test.cjs` | **1 passed**; isolated production Next build and real HTTP/header/proxy smoke with synthetic production configuration |
| `npm run verify:release` | **Blocked: Docker CLI unavailable (ENOENT)** before container/image stages |
| `git diff --check` | Passed |

The full backend suite includes existing payment integrity, dispatch fencing,
webhook signatures/durability, runtime lifecycle, actual worker HTTP/MySQL recovery,
authentication/OTP/session/authorization, security, migration safety/rehearsals,
capture, operations and release tests. Billing is part of the regular backend test
command, so the release gate will run it on a Docker-capable runner too.

The two skips in the full backend run were the Docker image-context test and the
opt-in production frontend smoke. The latter subsequently passed in its own
isolated invocation; the Docker test remains unverified. Image builds, image-layer
secret exclusion and container smokes must still run on a Docker-capable runner.
The release gate is **not green**, and no deployment readiness is claimed.

Billing tests exercise real MySQL uniqueness/FKs/upserts; repeated full scans;
multiple services and unpaid months; partial/pending/late successful payments;
multiple payments and refunds; canceled/deleted/unmatched/ambiguous invoices;
failed-charge auditing; duplicate and out-of-order signed events; unavailable DB;
interrupted event recovery; provider outages; partial pagination; concurrent webhook
and scan processing; lease takeover; missing expected invoices; stale data;
administrator restrictions; SDK GET-only behavior and merchant checking; and 429
Retry-After cooldown. Safety assertions verify no user/account/permission change,
no checkout ledger/receipt/attempt change, no blog/lead mutation, and no financial,
hosting, deployment or service capability in the billing implementation.

During development, three initial integration assertions failed because the test
clock was earlier than MySQL's real default job timestamps. The fixture clock was
corrected, then the tests passed. No failing assertions were disabled.

Verification logs retained outside the repository for this session:
`/tmp/uw-billing-backend-final.log`, `/tmp/uw-billing-frontend.log`,
`/tmp/uw-billing-production-frontend.log`, `/tmp/uw-billing-release.log`.

## Files changed by this task

Existing files modified:

- `prisma/schema.prisma`
- `backend/.env.example`
- `backend/Dockerfile` (package the operator CLI; no customer deployment settings)
- `backend/app.cjs`
- `backend/lib/paymentIntegrity.cjs`
- `backend/lib/paymentRuntime.cjs`
- `backend/package.json`
- `backend/tests/payment/runtime.test.cjs` (explicit disabled-billing dependency in worker harness)

New files:

- `prisma/migrations/20260919120000_service_billing_tracking/migration.sql`
- `backend/lib/serviceBilling.cjs`
- `backend/lib/serviceBillingData.cjs`
- `backend/lib/serviceBillingRuntime.cjs`
- `backend/lib/serviceBillingSquare.cjs`
- `backend/routes/serviceBilling.route.cjs`
- `backend/scripts/service-billing.cjs`
- `backend/tests/billing/calculations.test.cjs`
- `backend/tests/billing/integration.mysql.test.cjs`
- `backend/tests/billing/security.test.cjs`
- `backend/docs/recurring-billing-design.md`
- `backend/docs/recurring-billing.md`
- `backend/docs/recurring-billing-verification.md`

Pre-existing edits were preserved and are **not** part of this implementation:
`backend/lib/passwordPolicy.cjs`, `frontend/app/page.jsx`,
`frontend/components/ChangePasswordClient.jsx`, `frontend/components/RegisterForm.jsx`,
and `frontend/components/ResetPasswordForm.jsx`.

## Security and remaining manual verification

The existing raw-body order, exact signature URL and signature key usage are unchanged.
Acknowledgement follows durable receipt. Separate read-only credentials and a
GET-only adapter limit billing capabilities; full SDK clients are not exposed to the
billing service. Merchant/environment/location and payment/order identities are
checked. No full provider payload or sensitive payment-method data is stored/logged.
Reports require an active administrator and return private/no-store responses.
CLI access requires a trusted OS shell plus a currently active administrator ID.

Before manual rollout: review/rehearse the migration; configure injected read-only
token, merchant/environment/locations; register customer mappings and agreements;
create/configure recurring series and customer authorization in Square; verify the
reference on a generated invoice; enable invoice webhook events; backfill all pages;
inspect unmatched/review records and compare Dashboard history; run the Docker
release gate and verify live delivery and a sandbox payment/refund lifecycle.

Known boundaries: Square does not expose Dashboard recurring-series state; title
inheritance must be checked on a real generated invoice; missing-next-invoice
reminders cannot prove all historical missing series installments; refunds/ambiguous
cash or tip allocation require human interpretation; imported non-card payment
completion dates may use Square update time; customer-merge mapping corrections
require reviewed local maintenance. The API report returns full tracking history
and is intended for this business's administrative workload, not an unlimited
multi-tenant analytics service. Live Square/Dashboard behavior was not exercised.
