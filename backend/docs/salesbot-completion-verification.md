# Salesbot completion correction — verification report

Implemented and verified on September 18, 2026, using Node 24.18.0, disposable MySQL 8.4.11 and Redis 8.0.5. All email delivery in tests was mocked; no real customer email was sent. No commit or push was created.

1. **Root cause and workflow trace**

The frontend `SalesChatbot.jsx` displays server messages; `salesChatClient.cjs` retains the server-issued identity, revision and pending request ID across retries/reloads. It does not decide completion. Challenge redemption and authorization protect the identity; capture ingress and conversation rate limits run before capture. The backend assigns each answer to the current question, applies local validation and abuse checks, and chooses the next missing question. AI is used only for ambiguous topic classification, not extraction or completion.

The original `acceptSalesOperation` upserted a partial lead when email became available and enqueued `sales:<conversation>:initial` as soon as name and projectDetails existed. The route dispatched that event immediately after commit, before steps 6 (budget) and 7 (timeline). Its immutable payload consequently rendered those missing fields as “Not provided.” A separate `:complete` event later sent another email. Existing tests explicitly expected two emails. This was an incorrect early notification trigger, not an asynchronous database-write race or frontend sequencing bug.

Two weaker gates also needed correction: conversation completion accepted any nonblank string, and the store trusted the handler's done flag while using the permissive draft-lead validator.

2. **Files changed**

| File | Purpose |
| --- | --- |
| `lib/captureInput.cjs` | Shared required-field validation and explicit labeled out-of-order answers. |
| `services/runSalesbotConversation.cjs` | Uses shared validity rules to select missing questions; handles precollected complete leads and clears the last question on completion. |
| `routes/salesbot.route.cjs` | Validates and records answers through the shared salesbot input rules. |
| `lib/captureStore.cjs` | Removes initial enqueue/dispatch, validates completion independently, renders persisted values transactionally, and checks persisted eligibility at delivery. |
| `lib/mailerlead.cjs` | Requires a complete lead for rendering; removes the unused direct-send helper that bypassed the outbox. |
| `tests/capture/completion.test.cjs` | Field-by-field missing/invalid/placeholder regression coverage and accepted answer semantics. |
| `tests/capture/http.test.cjs` | Full HTTP flow, per-answer absence of notifications, email contents, out-of-order answers, concurrent final submissions and refresh. |
| `tests/capture/integration.test.cjs` | One notification expectation, bypass prevention, rollback, uncommitted-write visibility, legacy event suppression and sales delivery retries. |
| `docs/capture-integrity.md` | Documents the corrected completion contract and retired initial event. |
| `docs/salesbot-completion-verification.md` | This report and actual sanitized test email. |

Existing user changes in frontend page, security headers and image files were left untouched. No dependencies, schema, historical migrations, payment/Square code, provider configuration or security middleware changed.

3. **Completion requirements**

`salesLeadStatus`, backed by `salesLeadField`, is authoritative; `completeSalesLead` is its throwing wrapper for persistence/rendering boundaries. All seven existing question fields are required: name, email, phone, company, projectDetails, estimatedBudget, timeline. The existing schema combines service/project type and project description in projectDetails; it has no separate service field.

The original seven-question order remains. Existing length, string, control-character and email-syntax rules apply. Missing/null/undefined/blank values and explicit missing placeholders are invalid. Budget and timeline remain free text: ranges, unknown, undecided and flexible remain valid explicit answers. An explicit company answer of None remains supported. No numeric budget requirement or fabricated answer was introduced.

Explicit labels such as `Timeline: flexible` allow out-of-order capture; valid stored fields are skipped. Unlabeled prose retains the existing current-question interpretation. Invalid submissions leave the question pending and return a validation error. A premature done flag or stale completed state instead yields the next missing question and cannot authorize mail.

4. **Persistence guarantees**

A MySQL row lock serializes operations for each conversation. The final lead upsert, completed state, immutable outbox record, revision and replayable operation response share one transaction. Rendering uses the validated lead returned by the upsert. The route waits for commit before dispatch or returning success. Failure anywhere in that transaction rolls everything back, including notification eligibility. The paused-transaction test confirms an external read still sees a missing timeline before commit and no provider call occurs.

Delivery additionally checks the committed completion flag, required persisted fields and agreement between persisted lead text and the immutable outbox payload. Legacy `:initial` events are never dispatched, even through the generic delivery function. The direct-lead API remains a draft-capable persistence endpoint and does not send salesbot mail.

5. **Notification contents and duplicate prevention**

The existing Resend provider and outbox architecture are retained. HTML and plain text contain all seven collected fields with their existing clear labels. Existing contextual HTML escaping and fixed configured email headers remain intact; internal conversation metadata is excluded.

The unique `sales:<conversation>:complete` key creates one logical notification. Operation IDs replay saved responses; revision checks reject distinct stale requests. The unique conversation lead association and notification key prevent duplicate records. Existing fenced delivery leases, provider idempotency keys, SENT tracking and 23-hour review cutoff remain. Actual delivery failures retain the immutable payload and key for retry. Concurrent delivery may return a retryable 503 while another request owns the lease; it does not create a second logical event.

6. **Commands and results**

Disposable test environment (never production):

```sh
export SECURITY_TEST_REDIS_SOCKET=/tmp/commit3-security/redis.sock
export CAPTURE_TEST_DATABASE_URL='mysql://root@localhost/capture_integrity_test?socket=/tmp/commit4-mysql/mysql.sock'
export ACCOUNT_TEST_DATABASE_URL='mysql://root@localhost/account_security_test?socket=/tmp/commit4-mysql/mysql.sock'
export PAYMENT_TEST_DATABASE_URL='mysql://root@localhost/payment_integrity_test?socket=/tmp/commit4-mysql/mysql.sock'
export OPERATIONS_TEST_DATABASE_URL='mysql://root@localhost/operations_test?socket=/tmp/commit4-mysql/mysql.sock'
export RELEASE_TEST_DATABASE_URL='mysql://root@localhost/release_safeguards_test?socket=/tmp/commit4-mysql/mysql.sock'
```

Existing migrations were applied to the four application test databases with:

```sh
for salesbot_test_db in capture_integrity_test account_security_test payment_integrity_test operations_test; do
  DATABASE_URL="mysql://root@localhost/$salesbot_test_db?socket=/tmp/commit4-mysql/mysql.sock" NODE_ENV=production node scripts/migrate-deploy.cjs || exit 1
done
```

| Command, from backend | Result |
| --- | --- |
| `SALESBOT_EVIDENCE_FILE=/tmp/salesbot-evidence.json npm run test:capture` | 195 passed; 0 failed; 0 skipped. |
| `npm test` | 903 passed; 0 failed; 2 skipped (905 total). Includes security, challenge, abuse/rate-limit, browser-security, account, payment and capture regressions. |
| `node --test --test-concurrency=1 tests/frontend/capture-ui.test.cjs tests/frontend/challenge-ui.test.cjs` | 18 passed; 0 failed; 0 skipped. |
| `npm run lint` | Passed. |
| `npm --prefix ../frontend run lint` | Passed. |
| `git diff --check` | Passed. |

The full-suite run preceded addition of the last two focused tests (uncommitted visibility and sales-specific failed-delivery retry); both passed in the final 195-test capture run. Tests were executed outside the sandbox after it blocked local sockets and suppressed individual Node test reporting. Preliminary sandbox file-level results were not used as evidence.

All requested scenarios A–J are covered: contact-only, project-only, missing timeline, missing budget, complete persisted email, final persistence failure, duplicate submission, concurrent final requests, invalid/placeholders, and existing security/client behavior.

7. **End-to-end evidence**

The mounted HTTP route simulation used real disposable MySQL and Redis and the real email renderer, with the provider boundary mocked. After initial interest and each answer through budget, notification count and provider-call count were zero. After timeline committed, the lead was complete and exactly one notification existed. Replaying the final request did not send again. Both HTML and text were checked for every persisted field and absence of “Not provided.” A separate HTTP test supplied timeline before budget, confirmed the budget question remained active, then submitted the final budget concurrently and observed one email.

Actual persisted customer/project fields:

```json
{
  "name": "Alice",
  "email": "alice@example.com",
  "phone": "5551234567",
  "company": "Acme",
  "projectDetails": "A website project with multiple sentences. It needs booking.",
  "estimatedBudget": "$5000",
  "timeline": "Next month"
}
```

Actual rendered plain-text email (synthetic sender `sender@example.test`, recipient `sales@example.test`):

```text
New Lead from Ultrawave Salesbot

Name: Alice
Email: alice@example.com
Phone: 5551234567
Company: Acme
Project Details: A website project with multiple sentences. It needs booking.
Estimated Budget: $5000
Timeline: Next month
```

Actual rendered HTML:

```html
<h2>New Lead from Ultrawave Salesbot</h2><p><strong>Name:</strong> Alice</p><p><strong>Email:</strong> alice@example.com</p><p><strong>Phone:</strong> 5551234567</p><p><strong>Company:</strong> Acme</p><p><strong>Project Details:</strong> A website project with multiple sentences. It needs booking.</p><p><strong>Estimated Budget:</strong> $5000</p><p><strong>Timeline:</strong> Next month</p>
```

8. **Remaining limitations and manual verification**

No unresolved failure was found in the relevant capture or security checks. The Docker image-content test could not execute because the Docker CLI is unavailable; its configuration contract tests passed. The unrelated production frontend document/build check was not enabled (`OPERATIONS_FRONTEND=1` is opt-in); frontend lint and the salesbot/challenge client tests passed. No live-provider delivery or deployment was performed.

Already-sent historical initial emails cannot be recalled. Legacy pending initial events are retained but suppressed; no historical records are deleted. Existing completion payloads that disagree with the persisted lead fail closed for delivery review instead of silently changing an attempted provider payload. Production rollout should use the corrected backend consistently across instances; old running instances still contain the retired trigger.
