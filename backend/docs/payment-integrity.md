# Commit 2: payment integrity

Scope: payment attempts, Square event processing, and payment receipt delivery.
Authentication, OTP, rate-limit algorithms, runtime upgrades, CI/lint and other
production-readiness work are unchanged. No real charges/emails or production
migrations are part of validation.

## Deployment contract

Apply the additive `20260908193000_payment_integrity` and
`20260908213000_payment_review_recovery` forward migrations before
starting this backend, and regenerate Prisma Client. Historical SQL is unchanged.
The existing migration preflight still protects the destructive historical change.
Follow the sequential deployment cutover runbook below. Old backend instances
must not overlap new payment traffic or durable webhook/receipt processing. Old browser clients
receive a reload-required response at the retired POST `/api/payment` endpoint.

Configure `PAYMENT_DATA_KEY` as 64 hex characters representing 32 cryptographically
random bytes, identical across backend replicas and restarts. Keep it in runtime
secret storage. It encrypts the short-lived Square payment token and immutable
receipt payload with AES-256-GCM; it is separate from authentication secrets.
Do not rotate/remove it while pending encrypted work exists without a controlled
reencryption procedure. No credentials or payment tokens are logged. Database
backups containing these records and the encryption key need appropriate access
controls. Sources are cleared after a Square payment is durably matched or an
explicit first-call decline; unresolved sources remain encrypted for reconciliation.

The existing `server.cjs` starts a small payment-only worker every 15 seconds. It
polls MySQL in bounded batches. At least one backend process must remain running;
verify that pending work drains and alert on safe `manual review`/worker-failure
logs and growing pending/REVIEW counts. Graceful shutdown stops this worker before
Prisma disconnects. Crashed workers leave expiring two-minute claims, not lost jobs.
No Redis ledger or external queue is needed. Network calls are outside database
transactions; replicas should have synchronized clocks for lease scheduling.

## Amount and attempt contract

The API accepts `amount` only as a canonical unsigned decimal **string** in USD,
with one or two optional fractional digits, no whitespace/leading zero variants,
exponents, signs, arrays, objects or number coercion. Minimum is $5.00; the
intentional self-service ceiling is $10,000.00. All persisted amounts are safe
integer cents. There is no invoice model or invented invoice ownership policy.
Confirm this ceiling with the business before rollout; higher amounts need a
separately reviewed contract change.

POST `/api/payment/attempts` takes `{ clientRequestId, amount }`. The browser stores
its random intent ID before the request. The server generates the attempt UUID and
Square idempotency UUID, and records the authenticated owner and immutable amount.
A unique `(userId, clientRequestId)` and nullable unique active-user slot make
repeated creation and concurrent tabs converge on the existing unresolved attempt.
Creation serializes on the existing User row. A client never supplies Square's key.

POST `/api/payment/attempts/:id/submit` verifies existing authentication and payment
reCAPTCHA, binds the first tokenized card source, and commits before calling Square.
Subsequent submissions cannot replace the source, amount or Square identity.
CreatePayment uses the same decrypted source, integer cents, USD, `autocomplete:
true`, idempotency key, and `referenceId = attempt.id` on every replay. SDK retries
are disabled at this call layer; durable retry state owns scheduling. Calls have a
30-second Square timeout. No timeout establishes failure.

GET `/api/payment/latest` restores the active (or latest final) attempt for the
owner. GET `/api/payment/attempts/:id` checks the same owned attempt and may reconcile
it when due. The worker does the same without requiring the browser to stay open.
No other user can query or submit that attempt. Only a READY, never-submitted
attempt can be canceled to change the amount. Completed/definitively failed
attempts require an explicit new browser action to create a new intent.

## Square outcomes and ordering

Only `COMPLETED` means success; `FAILED`/`CANCELED` mean final failure.
`APPROVED`/`PENDING` remain pending. Other returned states remain unknown.
An explicit allowlisted first-call HTTP 400 card decline is final. Errors without
a payment, later errors after uncertainty, malformed responses and local write
failures remain unknown; they do not unlock a new charge. Square's current SDK
exposes camelCase Payment fields, BigInt money, `payments.create/get`, and structured
SquareError `errors`/`statusCode`; webhook JSON uses snake_case.

An unknown attempt with no Square ID replays the identical request, within a
conservative 23-hour window, never a fresh key. After that it enters REVIEW and
continues blocking a new charge. Operator verification uses the stable reference
and Square key; absence of a response is not permission to release that slot.
A known payment is reconciled with GetPayment. Unique Square ID and existing
Payment idempotency constraints prevent duplicate Payment rows. Validated amount,
currency and reference/ownership must match before linking a new attempt.

Verified webhook IDs are inserted into MySQL before HTTP 200. The ledger stores
only event type and Square payment ID, not raw customer/card payloads. Missing
identities return 400; invalid signatures return 401; failed durable acceptance
returns 503 so Square retries. The existing active verifier and notification URL
are retained. Non-payment events are ignored after minimum envelope validation.

Worker states are RECEIVED, PROCESSING, PROCESSED, RETRYABLE and REVIEW. Atomic
claims and fencing tokens prevent concurrent claimants from committing the same
event twice. Payment changes, receipt enqueue and event completion share one
transaction. A duplicate delivery finds the same retryable work. Expired claims
are reclaimed after crashes. Reconciliation failures back off, capped at an hour;
20 failed processing operations or the applicable deadline moves work to visible REVIEW.
Known-ID attempts have a 24-hour observation deadline; successful polls do not
consume failure budget. Operator actions below provide audited recovery. This is
manual reconciliation, not a claim of successful processing or silent deletion.

Webhooks fetch Square's current Payment instead of applying the delivered snapshot.
Payment.updatedAt (persisted separately as squareUpdatedAt) gates writes using
current row contents returned by locking reads and a conditional timestamp/status update; older snapshots cannot overwrite newer ones. Equal timestamps with differing
states and conflicting terminal transitions fail safely for reconciliation. The
opaque versionToken is not treated as sortable. Missing/malformed card structures
are optional and cannot crash dereferences. Existing unmatched payments remain
retryable; the stable Square reference permits matching an attempt before the HTTP
request has created its Payment row. Unrelated merchant payments eventually become
visible REVIEW records rather than being silently discarded.

## Receipts and remaining distributed-system limits

One PaymentReceipt exists per completed Payment, enforced by a unique constraint
and transactional enqueue under the payment lock. Already receiptSent legacy
payments are not re-enqueued. The immutable encrypted provider request freezes from/to/subject/HTML, preventing
customer or template changes from altering retries. The outbox commits firstSendAt before calling
Resend and uses `payment-receipt/<receipt UUID>` as its stable idempotency key.
The installed SDK forwards the 30-second abort signal to fetch. Both thrown errors and resolved `{ error }`/missing-success-ID results remain
retryable. Only confirmed provider acceptance marks the outbox processed and
Payment.receiptSent in the same transaction. This means provider acceptance, not
inbox delivery; bounced email is not falsely described as confirmed delivery.

Resend deduplicates keys for 24 hours. Automatic retries stop at 23 hours from the
first send and enter REVIEW, so a crash after provider success cannot cause a blind
resend after expiration. Confirm provider delivery before any manual requeue and
preserve the same immutable payload/key within the window. Exactly-once external
email beyond the provider's retention window cannot be guaranteed. HTTP 200 after
webhook acceptance depends on the database-backed worker and operational follow-up;
it does not mean payment/receipt processing already completed.

The form uses fetch, preserves CSS, stores only non-secret intent/attempt IDs and
amount locally, disables duplicate submission, and distinguishes processing,
completed, failed and unknown/review. Network uncertainty disables a new charge
until server recovery. Reloads recover the same intent/attempt. A recovered amount
that differs from the entered amount requires another explicit submit action.

## Validation and sources

`npm run test:payment` runs amount, actual component-flow and active signature
verification tests. Set PAYMENT_TEST_DATABASE_URL to a disposable MySQL database
named `payment_integrity_test` to include transaction/concurrency tests; the tests
refuse other database names and never load DATABASE_URL from .env. Without this
explicit URL integration tests skip. Providers are always mocked.

Validation used a private socket-only MySQL 8.4 instance under /tmp, applied a
populated Commit 1 schema baseline followed by both Commit 2 migrations in order,
then exercised real Prisma transactions/unique constraints, rollback and controlled
concurrent claims. The dispatch correction rehearsal used schema.prisma from
Commit 1 `b015b363c877550ed7217df27d8efae00853db6e`, generated baseline SQL with
`prisma migrate diff --from-empty --to-schema-datamodel`, and inserted synthetic
User/Payment rows. Historical migrations were registered with `migrate resolve
--applied` as the baseline, not executed against populated rows. The existing
`npm run prisma:migrate` preflight/deploy then applied
`20260908193000_payment_integrity` followed by
`20260908213000_payment_review_recovery`. Migration-ledger order, preserved
User/Payment fields and ownership, nullable squareUpdatedAt, and new recovery
columns/table were verified; Prisma validation and the rehearsal exited 0.
No production database or provider operations were used. When these test files
share one disposable database, run Node's test runner with `--test-concurrency=1`
to avoid unrelated fixture writes contending across files. Explicit gated races
within each test still run concurrently. Also run
`npm run test:hardening`, the frontend production build, focused syntax checks and
`git diff --check`. M23 lint tooling and unavailable Docker remain separate limits.

SDK contracts were inspected in installed Square 44.1.x and Resend 6.12.x sources.
Primary references:
- https://developer.squareup.com/docs/build-basics/common-api-patterns/idempotency
- https://developer.squareup.com/reference/square/payments-api
- https://developer.squareup.com/reference/square/objects/Payment
- https://resend.com/docs/dashboard/emails/idempotency-keys

## Deployment cutover runbook (legacy implementation to Commit 2)

Use an outage for payment submission and webhook acceptance. The following gates
are sequential; do not reopen payment traffic after a failed gate. The operator
must have load-balancer/platform control, database access, Square Dashboard/API
access, and runtime-secret access. Do not put credentials in shell history, logs,
review screenshots, or this document. Commands below run from the repository root
unless a `cd` is shown. Inject credentials through the platform's secret store.

### A. Prepare artifacts, secrets, database recovery, and worker configuration

1. Record the old/new image identifiers, all backend replicas and public/direct
   origin routes, the production database identity, and the Square subscription's
   notification URL. It must remain
   `https://ultrawaveinteractive.com/api/webhooks/square` for signature verification.
   Prepare the new frontend and backend images together, without assigning them
   production traffic or starting their workers yet.
2. Generate a 32-byte random PAYMENT_DATA_KEY in the secret manager and inject its
   64-character hex encoding identically into every new backend replica. Preserve
   the existing key if any payment-integrity records already exist. In the new
   backend release environment run:
   ```sh
   cd backend
   node -e "require('./lib/paymentSecrets.cjs').validatePaymentDataKey(); console.log('Payment key encoding valid')"
   ```
   This checks configuration without printing the key. Verify replica secret
   versions match in the platform. Also verify Square and Resend credentials,
   webhook signature key, MySQL connectivity, synchronized clocks, and that at
   least one new backend will run continuously. The worker starts with the backend;
   do not start a separate worker command or an old/new mixture.
3. Take a restorable database backup and retain access to the corresponding payment
   encryption key. Rehearse restore and both additive migrations on a disposable
   copy with populated Payment data. Retain migration ledger/schema inspection
   evidence; do not export payment secrets or raw customer records into logs.
4. After gates B–D below have stopped legacy mutations, run:
   ```sh
   npm run prisma:migrate --workspace backend
   npm run prisma:generate --workspace backend
   node node_modules/prisma/build/index.js validate --schema=prisma/schema.prisma
   ```
   Use the existing migration preflight; never bypass a historical-migration
   failure. Both `20260908193000_payment_integrity` and
   `20260908213000_payment_review_recovery` must be successfully applied before
   starting the corrected backend. Client generation should normally happen in
   the image build as well. Inspect `_prisma_migrations` and table/column metadata.
   MySQL DDL is not one rollback unit: if a statement fails, keep traffic closed,
   inspect exactly which statements committed, and restore/rehearse a forward
   repair with the DBA before resolving migration bookkeeping. Never rerun or
   mark a partially applied migration successful blindly.

### B. Stop legacy payment mutations

At the ingress/load balancer, return HTTP 503 with a maintenance message for all
public `/api/payment` and `/api/payment/*` requests. Apply the same gate to every
alternate/direct origin route; disabling a frontend button is insufficient. Verify
from outside the platform that both the old POST and new attempt URLs receive
503. Pause backend automatic rollouts/restarts that could restore old replicas.
Record the UTC time of the gate. Also install the webhook 503 gate described in
D now, before draining or stopping any old process. Do not send a real token as a probe.

### C. Drain old backend payment requests

Remove old replicas from new-request routing while preserving the webhook gate in
D. Let existing connections finish, using platform connection counts and request
completion logs. Record any legacy payment request interrupted by the existing
20-second shutdown deadline, process failure, or lost response as uncertain.
Scale old replicas to zero and verify that no old backend process remains,
including workers or direct-origin deployments. A forced kill is not evidence
that Square did not take a payment. Keep submission closed through reconciliation.

### D. Cut over webhook acceptance

The webhook gate installed in B must return 503 for
`/api/webhooks/square` and its trailing-slash form on every origin. Do not return
200 maintenance pages: that would acknowledge undurable events. Verify the route
gate with a request lacking a signature (maintenance must intercept it).
Confirm C drained old in-flight webhook handlers and recorded interruptions,
particularly receipt sends. Once old replicas are zero, apply the migrations in A.
Do not start new workers until E has resolved legacy payment/receipt ambiguity. Open webhook routing only to verified new
replicas in F; it must never fall back to an old handler. Keep the outage well
inside Square's 24-hour redelivery horizon. If that is exceeded, use Square's
Events API/merchant records and provider-assisted reconciliation; do not assume
redelivery will recover everything.

### E. Reconcile legacy uncertain operations before reopening submission

1. Define a UTC investigation interval from the last known clean payment period
   through the completed drain, with margin for clock skew and provider delays.
   Use existing sanitized legacy request logs, incident records, customer reports,
   and known local Payment timestamps/user associations to identify affected
   requests. A 5xx, timeout, or missing Payment row does not prove failure.
2. With read-only database access inspect the relevant rows, for example:
   ```sql
   SELECT id, userId, squarePaymentId, idempotencyKey, amount, currency,
          status, receiptSent, createdAt, updatedAt
   FROM Payment
   WHERE createdAt >= 'REPLACE_WITH_UTC_START'
     AND createdAt <= 'REPLACE_WITH_UTC_END'
   ORDER BY createdAt;
   ```
   Use the real UTC interval; do not run the placeholder query literally. Keep
   account/contact lookup in the restricted operator console. Do not log source
   tokens, card payloads, customer email, or API credentials.
3. In Square Dashboard or authorized read-only ListPayments/GetPayment calls,
   inspect **every applicable merchant location**, page through the entire time
   interval, and compare payment IDs, amounts, currency, creation/update times,
   and available customer/card-summary evidence. Retrieve current Payment objects
   for candidates. Match local rows by Square ID first. For an old request with
   no local row, the old code supplied neither a durable attempt nor a stable
   reference; amount/time alone can be ambiguous. Ask Square support to resolve
   ambiguous transactions using provider request records and known identifiers.
   Do not invent a user association or mark an ambiguous candidate failed.
4. For confirmed successful payments, tell affected customers that payment is
   already recorded by Square and must not be repeated. Have the operator/DBA
   reconcile missing legacy ledger associations through a separately verified
   data repair or an existing matching webhook; the new REVIEW endpoint requires
   a real PaymentAttempt reference and must not be used to fabricate one for
   legacy charges. For known local rows with stale status or uncertain receipt
   sends, arrange Square event replay to the new handler and verify provider
   receipt acceptance before any resend. Confirmed legacy acceptance must be
   reflected in Payment.receiptSent through a verified data repair before allowing
   new receipt enqueue. A legacy Resend call had no new outbox key, so its unknown
   outcome must be checked first.
5. Keep the submission gate closed until each affected operation has an
   authoritative disposition and legacy records/receipt ambiguity are reconciled.
   If complete attribution is unavailable, keep payment submission closed for
   everyone rather than assume customers can safely retry. This runbook does not
   introduce a new per-customer access-control system. No-match search results,
   elapsed time, canceled browser requests, and an empty local ledger are not
   sufficient evidence to retry a possible successful charge.

### F. Start only the new backend/worker and verify

Start the new backend with the shared key and regenerated client. An invalid key
must terminate startup before HTTP or worker initialization. Check the normal
health endpoint/platform probe and absence of payment-worker/configuration errors.
Keep public submission gated. Using the restricted new origin and a signed-in
operator/customer test session, verify GET `/api/payment/latest` and admin GET
`/api/payment/review` return JSON with the expected authorization behavior.
Do not submit a card or fabricate a completed payment as a production health test.

Route webhooks to the new replicas and remove only the webhook 503 gate. Use a
Square-supported redelivery of a known, reconciled event (or observe the next
legitimate redelivery); confirm its ID is in SquareWebhookEvent before the 200,
then confirm PROCESSING progresses to PROCESSED or a visible retry/review outcome.
Inspect sanitized worker logs and queue counts:
```sql
SELECT state, COUNT(*) FROM SquareWebhookEvent GROUP BY state;
SELECT state, COUNT(*) FROM PaymentAttempt GROUP BY state;
SELECT state, COUNT(*) FROM PaymentReceipt GROUP BY state;
```
Do not replay a legacy completed event whose receipt outcome remains unknown.
Investigate unexpected growing queues before reopening submission.

### G–H. Frontend compatibility and reopening

Publish the new frontend only after all its `/api/*` rewrites/origin routes point
exclusively to the new backend. Confirm old images have zero replicas and are not
fallback targets. Old cached frontends must reach the new backend's retired POST
`/api/payment`, which returns 409 requiring reload; never route that URL back to
old code. Reloads restore new attempts by server identity. After A–F pass, remove
the payment-submission 503 gate. Observe the first legitimate operations and
receipt queues. Leave the new durable webhook routing in place.

### I. Rollback

Before new payment traffic begins, a rollback still requires draining new workers,
checking accepted webhook/outbox work, and preserving the additive schema/key.
After new traffic begins, reverting to the old payment implementation is **not** a
safe routine image rollback: old code bypasses attempts, active-user protection,
Square freshness, webhook durability and receipt idempotency. Close submission
again, retain durable webhook acceptance using the new implementation (or return
503 during a bounded outage), drain workers, and reconcile every unresolved
attempt and provider receipt send. Evaluate all accepted events, outbox states,
Square identities, new frontend routes, and migration state before deciding on a
rollback. Prefer a corrected forward release. Never drop the new tables, clear
activeUserId, regenerate payment keys, or discard the encryption key to make old
code appear compatible.

## Operator REVIEW actions

Use an existing active administrator account (`User.isAdmin`) signed in through
the normal application authentication. The route uses `requireAuth`; the service
rechecks the actor's current database admin/active flags. No new authentication
system, impersonation, or general admin platform is introduced.

In the same-origin browser console, list up to 100 oldest REVIEW attempts:
```js
const response = await fetch('/api/payment/review', { credentials: 'include', cache: 'no-store' });
if (!response.ok) throw new Error('Review access failed');
const { attempts } = await response.json();
console.table(attempts);
```
For larger queues, resolving the oldest entries reveals the next batch; read-only
SQL may also identify a specific attempt. The list excludes tokens/ciphertext.

After selecting the correct attempt, perform **one** of these actions using the
helper below. Replace `ATTEMPT_UUID` and any Square ID with inspected identifiers:
```js
async function recoverPayment(attemptId, action, squarePaymentId) {
  const response = await fetch(`/api/payment/review/${attemptId}`, {
    method: 'POST', credentials: 'include', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, squarePaymentId }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.attempt;
}
```

- **Known ID:** `await recoverPayment('ATTEMPT_UUID', 'reconcile')` fetches current
  Square state. Only COMPLETED or FAILED/CANCELED releases the active-user slot.
  COMPLETED also ensures receipt outbox work in the same transaction. A current
  nonterminal result remains protected, and a past deadline remains REVIEW.
- **Retry a transient outage:** `await recoverPayment('ATTEMPT_UUID', 'requeue')`
  resets failed-processing count and grants a new 24-hour observation deadline.
  Known IDs use GET; no-ID attempts may replay only the original encrypted source,
  key and request within the original 23-hour submission window. Requeue does not
  release the customer and never extends that CreatePayment replay window.
- **No ID, possibly dispatched:** obtain `id`, `submittedAt`, amount/currency and
  the stable reference from the attempt. Search Square's current payments across
  all applicable locations and the submission interval for exact
  `reference_id = attempt.id`, or ask Square support to locate that operation.
  An operator with restricted DB access may supply the stored idempotencyKey to
  Square support securely; do not paste it or customer data into application logs.
  Then call `await recoverPayment('ATTEMPT_UUID', 'reconcile', 'SQUARE_PAYMENT_ID')`.
  The server independently fetches it and verifies reference, amount, currency,
  owner association and existing IDs. Wrong candidates cannot release the slot.
- **Proven never dispatched:**
  `await recoverPayment('ATTEMPT_UUID', 'release-undispatched')` succeeds only if
  the durable CreatePayment dispatch count is zero and no Square ID is attached.
  The transaction fences waiting workers, clears the encrypted source, and
  releases the slot. The additive correction migration conservatively marks all
  previously submitted attempts as potentially dispatched. Operators cannot
  override this predicate or supply a claimed outcome.

An unknown operation that may have been dispatched cannot be released just
because Square searches returned no match. It remains protected pending provider
resolution; there is deliberately no "force failed" action. CancelPaymentByIdempotencyKey
success alone is not proof of no charge: Square returns success even when no
payment is found. Do not use that response as a release override.

Every successful operator action appends PaymentAttemptRecovery with attempt ID,
actor database ID, action, verified Square ID (when present), and timestamp in the
same transaction. Failed authorization/validation does not mutate payment state.
Actor IDs remain as audit metadata if accounts later change. Sanitized logs record
only operational identifiers; inspect the audit table for attribution.

`tries` now counts failed processing operations, including provider/persistence
errors, not successful claims. Successful PENDING/APPROVED polls consume no failure
budget. A separate `createCalls` is committed before each CreatePayment dispatch;
it preserves conservative first-call-decline classification after a crash.
That conditional write also renews a still-valid lease. After its acknowledgment,
the worker rereads durable state and validates PROCESSING, fencing token, lease,
active owner, absence of a Square ID, original submission window, positive
dispatch evidence, and unchanged source/key/amount/currency before CreatePayment.
There is no awaited work between final validation and invocation. Denied dispatch
does not release the customer. Arbitrary suspension at the external-call
instruction remains a distributed-system limit, as with receipt dispatch.
Attempts have a 24-hour observation deadline from submission, including successful
nonterminal GETs. This is deliberate for this autocomplete card flow: it escalates
unusually long authorizations without asserting failure or canceling a charge.
An admin can renew observation after inspection. Automatic failed work escalates
after 20 failures or its deadline; no-ID CreatePayment replays stop at 23 hours.

## Correction deployment and encryption limits

Do not rotate/delete the current PAYMENT_DATA_KEY while queued, retryable, or
REVIEW encrypted payment work remains. Key loss makes that ciphertext unrecoverable;
provider records can aid financial reconciliation but cannot reconstruct the lost
source token or exact receipt request. Safe future rotation requires draining or
controlled reencryption with both keys, or later key-versioning work. No rotation
implementation is included here. Runtime failures distinguish PAYMENT_KEY_CONFIG,
PAYMENT_CIPHERTEXT_FORMAT, and PAYMENT_CIPHERTEXT_AUTH without disclosing secrets;
a valid-length wrong key and tampering both cause authentication failure.

Processed encrypted receipt payloads remain stored with the key that encrypted
them. The current ciphertext envelope has no key-version identifier. Draining
pending/retryable work does not make retained historical processed ciphertext
readable after its old key is discarded. Do not discard PAYMENT_DATA_KEY if
retained encrypted historical records must remain decryptable. Future key
rotation/versioning is separate hardening work, not part of Commit 2.

The correction migration is additive and leaves the original migration untouched.
If the pre-correction Commit 2 code was ever run outside disposable testing, stop
all its workers before applying it. Existing receipt payloads without a stored
providerRequest enter REVIEW and are never reconstructed using a potentially
changed template. Verify provider acceptance and recover the exact old request
before any controlled requeue; do not blindly regenerate it with a new key.

New receipts encrypt the complete immutable `{from,to,subject,html}` provider
request at enqueue time. Retries do not invoke the template builder. The sender
renews a still-valid two-minute lease, then rereads current ownership/state and
checks both lease and 23-hour window immediately before dispatch with no further
awaited work. Replaced, expired, or PROCESSED claims return without sending.
Acknowledgment is still fenced. The renewal normally exceeds the 30-second
provider timeout. No database protocol can make Resend/MySQL atomic or rule out
an arbitrary process suspension at the external-call instruction; provider
idempotency remains necessary, and exactly-once email delivery is not claimed.

Worker start is idempotent in each process. Shutdown prevents subsequent claims
between jobs, drains the current operation before normal disconnect, and retains
the existing 20-second forced-exit deadline. Forced exits leave expiring durable
claims; they do not justify new payment identities or blind receipt resends.

### Browser request boundary (M12)

All unsafe payment API requests use the centralized browser Origin policy
(documented in [account management](account-management.md#browser-origin-and-cookie-contract-m12))
as well as existing cookie authentication/ownership/admin checks. Square SDK
card tokenization remains direct to Square; local attempt/review requests remain
same-origin `/api` calls. The signed Square webhook remains outside browser CSRF
and retains its raw-body parser and exact notification URL.

`GET /api/payment/attempts/:id` now only reads the owned attempt. Previously it
also invoked reconciliation, making a safe-method request capable of provider
calls and database writes. Submission still invokes the existing processing path;
subsequent reconciliation is owned by the existing background worker (`tick`).
Polling may observe the prior state until that worker runs. The worker must stay
running, as already required for durable webhook/receipt processing. Idempotency
keys, leases, dispatch fences, replay deadlines and review transitions are unchanged.

### Reconciliation without browser polling

The active Docker command is `node backend/server.cjs`; backend `npm start`
likewise starts `server.cjs`. After validated startup and successful HTTP listen,
that server unconditionally invokes `startPaymentWorker()` from
`lib/paymentRuntime.cjs`, before marking startup complete. No worker-enable flag
or separate scheduler deployment is required. The worker runs immediately and
on a 15-second interval, suppresses overlapping ticks, and drains on shutdown.
Tick failures are logged and the next interval retries durable discovery.

Each tick queries MySQL for up to ten due jobs per model, ordered by `nextRunAt`,
with no lease or an expired lease. Payment attempts in UNKNOWN, PENDING or
PROCESSING are eligible; Square webhook events and receipts in RECEIVED,
RETRYABLE or PROCESSING are also discovered. A new process reconstructs the
worker from the same database; leases expire after two minutes. No in-memory
browser queue or GET is needed to rediscover jobs. READY has not been submitted
and is deliberately excluded. REVIEW is deliberately excluded from automatic
retry: an authenticated administrator must use the audited review action.
No-ID creates are replayed only within the original 23-hour window, with the
same encrypted source, amount, reference and Square idempotency key. Retry
budgets/deadlines escalate uncertainty to REVIEW rather than proving failure.
Known Square IDs are reconciled through authoritative provider reads. Existing
lease/dispatch fences remain authoritative during restart and multi-worker races.

`tests/payment/worker-http.mysql.test.cjs` runs actual payment HTTP routes,
`startPaymentWorker`, `tick` discovery and Prisma queries in a fresh disposable
migrated MySQL database. Only authentication/provider boundaries and time/timer
scheduling are synthetic. It proves lost acknowledgement → read-only UNKNOWN
GET → independently discovered worker replay → COMPLETED GET, one provider
payment and identical replay identity. A second case instantiates a fresh runtime
and database client, respects a live PROCESSING lease, then discovers it on the
scheduled tick after expiry without intervening browser requests.

Repository startup wiring and these tests establish the supported runtime
contract, not that a live platform currently runs it. Deployment must use this
server entrypoint, keep at least one backend process running, retain the same
MySQL data and PAYMENT_DATA_KEY, supply valid SQUARE_ACCESS_TOKEN and mail
configuration, permit provider connectivity, monitor worker failures/backlogs,
and provide operator handling for REVIEW. Readiness does not independently
certify successful payment reconciliation or provider availability.
