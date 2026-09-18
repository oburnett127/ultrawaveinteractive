# Commit 6: salesbot, contact, and lead integrity

## Contracts and rollout

Apply the additive `20260914000000_capture_integrity` migration through the
existing guarded `npm run prisma:migrate --workspace backend` release command
before deploying these routes. Deploy the matching frontend contract. Existing
leads retain their IDs and values; new nullable identity columns leave them
unassociated. Only `Lead.projectDetails` widens (VARCHAR(191) to TEXT). No
historical migration or payment/authentication model changes are needed.

New chat authorization is a server-generated UUID plus a random 256-bit bearer
token. Redis stores a SHA-256 token key mapped to that UUID for 600 seconds,
refreshed on authorized access. A puzzle challenge never selects conversation
state. Legacy token keys and unsigned cookie conversations cannot resume under
this contract. Initialization clears the obsolete cookie; any cookie supplied
alongside authorization must match. Tokens are credentials and must not be logged.
There is no recovery by an unsigned conversation ID if the token expires or Redis
loses it. Unconfirmed operations remain stored and block silent replacement with
a new conversation; contact the team to resolve that outcome. Expired sessions
without pending work can initialize afresh; old lead associations remain durable.

## Salesbot challenge protocol (M08)

Proof of work is public anti-abuse friction, **not authentication**. New clients
POST an empty JSON object to `/api/salesbot/challenge`. The server independently
creates a 32-byte cryptographically random ID and 32-byte seed, each encoded as
64 lowercase hexadecimal characters. It returns `{ok, challengeId, version: 1,
seed, difficulty: 12, expiresIn: 60}`. Version 1 preserves SHA-256 of the UTF-8
seed concatenated with the canonical decimal solution, requiring 12 leading zero
bits (`hash[0] === 0 && hash[1] < 16`). Difficulty is a source constant, not a
request/configuration knob. The browser cannot select or override it.

Redis stores only `{version, seed, difficulty}` (under 128 bytes) at
`salesbot:challenge:v1:<id>` using SET NX EX 60. Redis expiry is authoritative;
no in-memory fallback, timestamp-only identity, or persistent challenge table
exists. Issuance never overwrites existing state. The browser solves the returned
puzzle in the existing worker and POSTs only `{challengeId, solution}` to
`/api/salesbot/init`. The ID must have the exact encoding above; the solution is
a canonical decimal string in 0–4294967295 (at most ten characters). Extra fields,
non-string scalars, arrays, signs, leading zeroes, whitespace and exponent notation
are rejected before challenge-store access or hashing. Ingress rate accounting
still occurs before parsing/validation, including for malformed JSON.

The server loads and validates the immutable version-1 state and hashes **one**
candidate. It then runs Lua comparing the exact stored bytes and deleting the
key only if they still match. Only the winning consumer creates the existing
server-controlled conversation and token. Redis expiry, concurrent redemption,
and sequential replay cannot produce another identity from the consumed key.
Unknown, expired, consumed, invalid proofs and unsupported stored versions return
the same bounded 400 challenge error. Bad JSON/schema returns bounded 400/413;
rate limits return 429; required store/session failures return bounded 503.
A failed or uncertain consume/session write never restores the challenge, and no
token is returned on failure. A lost successful response can leave an unused
conversation/token until normal token expiry; it cannot reopen the proof.

Challenge issuance has its own canonical-IP bucket, default 10/minute;
initialization/redemption (including existing-token resume) has a separate bucket,
default 20/minute. Both use the existing atomic distributed limiter and trusted
Express IP path, before parsing. `RL_SALESBOTCHALLENGE_LIMIT/WINDOW` and
`RL_SALESBOTINIT_LIMIT/WINDOW` use the existing startup-validated positive integer
bounds (limit <=10000, window <=604800 seconds). Neither bucket uses arbitrary
client challenge strings: IPs are normalized and hashed. Challenges are not bound
to IP; legitimate independent tabs share abuse capacity but receive separate
challenges and identities. At defaults, one canonical IP can make at most ten
accepted issuance requests per rolling 60-second window; each record expires
60 seconds after storage and each key and value has fixed bounded size. This
limits per-IP storage, not the number of distinct Internet clients. Deploy with the existing trusted-proxy contract and security
Redis no-eviction policy.

Both endpoints, including ingress errors, return `Cache-Control: private,
no-store`. Required Redis operations retain the authoritative two-second command
and connection deadlines and fail closed without automatic command replay.
Challenges, solutions, seeds, tokens and raw store errors are never logged.
Issuance, verification, rejected/rate-limited requests and session creation make
no AI calls or reservations. Lead idempotency and identity/token binding are
unchanged; challenge IDs are not conversation credentials.

The browser uses 15-second fetch deadlines for both steps and the existing
10-second worker deadline. Workers terminate and handlers/timers are cleaned up
on success, error, timeout or cancellation. Disposal aborts outstanding fetches
and worker work. Failed/expired initialization leaves a recoverable error; an
explicit retry requests a fresh challenge, with no automatic retry loop. Reload
with valid stored credentials still resumes the same authorized conversation.

`npm run test:challenge` includes protocol, HTTP, real Redis atomicity/concurrency,
and frontend lifecycle regressions. Set the existing disposable
`SECURITY_TEST_REDIS_SOCKET` to run real-store tests; mocks alone do not establish
one-time consumption. The full backend and frontend suites include their
respective challenge tests.

## Conversation continuity

The frontend stores the token, conversation ID, revision and pending operation
in per-tab sessionStorage. Reloads resume through token validation. Web Locks
prevents a tab with copied storage from accidentally sharing a live conversation;
that tab gets a fresh server-issued identity. Browsers without Web Locks retain reload identity; server token binding, durable
operation IDs and revision checks still protect concurrent requests. Do not pass
credentials between tabs. Failed messages stay in the input; an uncertain
operation must be retried with the same message, request ID and revision.

Every salesbot POST requires `{message, requestId, revision}`. Request IDs are
lowercase UUIDv4; revisions are nonnegative JSON integers. The server stores the
operation's fingerprint and response. The same ID with different content is 409;
a stale revision is 409 and requires reloading the current question. Replays are
looked up before revision checks and return the saved result, without advancing
fields or issuing another AI call. No client-provided lead fields or lead IDs
select stored data.

`/api/leads` retains its production API-key boundary and requires `requestId` for
idempotent submission. At least one of name/email/phone must be present. Fields
are optional by omission; supplied nulls, arrays, objects, booleans and numbers
are invalid. Budget is a descriptive **string** throughout, including amounts,
ranges and “not sure.” There is no numeric coercion. Direct-lead retries reuse the
same ID and content; a different payload is 409. This flow has no tenant/user
association and does not send a new email notification.

| Field | Maximum (JavaScript UTF-16 code units) |
| --- | ---: |
| name, email, company, estimatedBudget, timeline | 191 |
| phone | 64 |
| projectDetails, contact message, chat message | 5000 |

Email uses real syntax validation without display names or UTF-8 local parts.
Contact requires name/email/message; message minimum is 5 characters. Contact
phone can be omitted or an empty string. Other supplied strings must be nonempty.
Leading/trailing whitespace is trimmed; internal text and punctuation are kept,
not stripped or silently truncated. Invalid control characters are rejected.
The TEXT column can hold the allowed Unicode project input. Valid Unicode names,
long descriptions and descriptive answers such as “unknown”/“None” remain intact
and use local collection without AI classification. Names and budgets
are not interpreted as HTML. Every untrusted email value is escaped when rendering
HTML (`& < > " '`), with separate readable plain text and static subjects.

## Transactions and delivery

`SalesConversation` holds durable state and revision. A MySQL row lock serializes
operations across processes, and a single transaction writes the state, unique
`Lead.conversationId`, operation response, and immutable notification payloads.
A competing distinct operation at the same revision is rejected; it cannot
silently answer a different field. A rolled-back transaction reports failure and
publishes none of those changes. The optional AI classifier runs within that
transaction with a 10-second provider timeout and no SDK retries. Transaction
wait/timeout bounds are 5/20 seconds; an expired transaction cannot write stale
state. Completed conversations do not accept changes or create another lead.
Partial leads are still captured once an email is available.

Salesbot sends only one completion event (`sales:<conversation>:complete`).
The former `:initial` event sent immediately after project details, before budget
and timeline, and has been retired. Pending legacy initial events never dispatch.
`salesLeadStatus` / `completeSalesLead` in `captureInput.cjs` are authoritative:
name, email, phone, company, projectDetails, estimatedBudget and timeline are all
required. Project type/services and description share the existing projectDetails
question; there is no separate service field. Existing string/length/control
character and email-syntax validation applies. Empty values and explicit missing
placeholders (`Not provided`, `Not specified`, `undefined`, `null`, `N/A`, dashes)
are invalid. Budgets and timelines remain free text: ranges, `unknown`, `undecided`
and `flexible` are explicit customer answers, not fabricated defaults. `None` as
an explicit company response remains supported. Labeled answers such as
`Timeline: flexible` are recorded out of order and already valid fields are skipped.
Unlabeled answers retain their existing current-question interpretation.

Partial leads never enqueue mail. The final upsert result is validated and rendered
inside the transaction that records completed state, operation and notification.
Dispatch occurs after commit and rechecks the persisted lead and completion flag.
An intermediate handler's done flag cannot bypass validation. No migration is needed.
The completion event is created once with an immutable rendered payload, including sender/recipient.
No later answers, retries or configuration changes overwrite that payload or
reset SENT. Contact submissions durably store an equivalent payload under
`contact:<requestId>`, after the existing strict reCAPTCHA verification.

Delivery uses MySQL UTC time for a claim and a 60-second fenced lease, a 10-second provider
request timeout, and the durable notification ID as the Resend idempotency key.
Only a returned provider ID with no error marks SENT. Returned errors, exceptions,
unknown outcomes and database acknowledgement failures report bounded 503, never
confirmed delivery. Lost responses retry the same key and payload. Concurrent
senders cannot reset SENT; provider idempotency protects uncertain sends or an
expired lease. “Accepted for delivery” means provider acceptance, not a guarantee
that a recipient's inbox received the message.

Resend retains idempotency keys for 24 hours:
https://resend.com/docs/dashboard/emails/idempotency-keys

Automatic retries stop after 23 hours from the first attempt and transition to
REVIEW. This deliberately favors no duplicate mail over automatic eventual
redelivery. A request that died after claiming can be retried after its lease
expires. There is no new background dispatcher: retries of the same contact or
chat operation drive pending delivery. For REVIEW, inspect the provider's
acceptance history using the stored key/provider ID before any operator decision;
never reset firstSendAt or generate another key merely to retry. Do not claim
unconditional exactly-once inbox delivery across two independent services.

The contact form preserves content on every known failure and retains the same
request ID for unchanged content, including reloads via sessionStorage. Editing
content makes a different submission; customers should retry the unchanged
message after uncertain outcomes. reCAPTCHA is reverified, not bypassed by a
known request ID. Shared OTP/reset/payment email helpers are untouched. Capture
routes use a separate Prisma client without raw error/query logging so failure
diagnostics cannot leak submitted content.

## Cost and abuse controls

The canonical trusted-proxy/client-IP limiter runs before JSON parsing for these
capture endpoints, so malformed JSON also consumes the IP limit. Parser errors
return bounded 400/413 responses without submitted content. Capture policies
fail closed on Redis errors. An additional canonical conversation
bucket uses only the authorized UUID and the existing RL_SALESBOT limit/window.
The shared reCAPTCHA verifier and all authentication/account policies are preserved.

No HTTP middleware reserves money. Only the actual OpenAI classifier call boundary
checks the shared per-conversation AI count (11/minute), validates model and
request bounds, and atomically reserves all configured global/IP/conversation
buckets using Redis Lua. AI_USER_DAILY_BUDGET_CENTS applies to the authorized chat
identity; this anonymous endpoint has no authenticated user ID. Zero disables that
particular monetary cap. It does not bypass authorization, abuse limiting or
pricing validation. Model prices remain gpt-4o-mini input $0.15/output $0.60 per
million tokens. Counters use integer microcents (one million units per cent),
fixing per-call rounding of small real costs to zero. Versioned v3 keys separate
these units from the old whole-cent reservations; deploy at a UTC budget boundary
or conservatively account for pre-cutover spend operationally.

Reservation uses the full serialized text prompt's UTF-8 byte length plus framing
margin, and the explicit maximum output tokens, not just the latest user message.
Known usage settles atomically and idempotently to actual input/output token cost.
Explicit 400/401/403/404/422/429 provider rejection refunds the reservation; timeout,
network/5xx failure or missing usage retains the conservative reservation because
zero billing is not established. Reconciliation failure returns 503 and retains
capacity. A process crash may retain unused capacity until the daily bucket TTL;
automatic guessing/refunding of uncertain spend would violate the ceiling.
Lua checks all caps before changing any bucket. Malformed configuration/model,
Redis failure or inconsistent accounting state fails closed without logging
prompts, bearer tokens, provider payloads or credentials. Use durable Redis with
no eviction for security/accounting keys; data loss cannot reconstruct prior spend.
No model/dependency upgrades or changes to the configured monetary ceilings.

## Verification

`npm run test:capture --workspace backend` runs focused tests. `npm test --workspace
backend` includes them. The existing Docker-capable `npm run verify:release` gate
now also provisions and migrates `capture_integrity_test` and supplies
CAPTURE_TEST_DATABASE_URL alongside SECURITY_TEST_REDIS_SOCKET. Locally, only
explicit disposable localhost/socket fixtures are accepted. Tests use synthetic
OpenAI/Resend outcomes and real MySQL/Redis for the concurrency guarantees.
The new migration test upgrades populated pre-Commit-6 tables and verifies old
lead contents, credentials and payment rows plus final Prisma/schema agreement.

No Docker substitute is asserted to verify images/layers/container smoke. Those
remain mandatory in the existing CI release gate. Payment integrity, account
security, migration preflight and unrelated later audit work are outside this
change. Retention/cleanup of capture operation and notification records is not
introduced here: deleting idempotency records changes replay guarantees.
