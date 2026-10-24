# Authentication reliability review

## Continuation review, 2026-10-24

Current verification (supersedes historical results below):

| Check | Result |
| --- | --- |
| Complete frontend suite | 78 passed; zero failures/skips. `/tmp/auth-frontend-current-full.log` |
| Complete backend suite | 952 total: 951 passed, zero failed, one Docker-only skip. `/tmp/auth-backend-current-full.log` |
| Backend/frontend lint | Both passed. `/tmp/auth-backend-lint.log`, `/tmp/auth-frontend-lint.log` |
| Frontend production fixture build | Passed. `/tmp/auth-build-current.log` |
| Git diff whitespace check | Passed. |
| Docker release gate | Attempted `npm run verify:release`; unavailable because Docker CLI is absent (`ENOENT`). `/tmp/auth-release-current.log` |

Backend execution enabled `OPERATIONS_FRONTEND=1`,
`RELEASE_TEST_DATABASE_URL` and all four integration database URLs, using fresh
MySQL 8.4.11 schemas and Redis 8.0.5 on the guarded disposable `/tmp` sockets.
This includes migration rehearsal and real production Next headers, cookie
forwarding and CSRF rejection through its rewrite. The sandbox-only initial
backend run encountered local socket restrictions; the complete run outside
those restrictions supersedes it. No production environment file or connection
was used. Docker image builds/layer checks/container smoke remain unverified.
Code is ready for staging validation; production release still requires the
Docker gate and real-provider staging authentication checks.

The previous implementation and unrelated working-tree changes were preserved.
The five blog-maintenance failures were a test harness defect: the page was
compiled with SWC, but its extensionless JSX component import was passed to
Node's CommonJS resolver. `maintenance-ui.test.cjs` now recursively compiles
actual aliased JSX dependencies in the same VM environment. No component was
stubbed, assertion changed, or test skipped. Complete frontend result: **78/78
passed**, including all five previously failing tests. Both workspace lint checks
and `git diff --check` passed. The fixture production frontend build passed.

Review found no additional authentication code correction necessary. Existing
tests cover same-tick submits, CAPTCHA readiness/execution failure and recovery,
serialized database lockout transitions and credential replacement, concurrent
distributed limiter admissions, rollback, OTP single consumption, session write
failure and lost acknowledgements. Infrastructure exceptions fail closed with
503 and do not add password failures. A request admitted before an outage may
still occupy a rate-limit slot; an uncertain Redis write may also have executed.
Thus legitimate users can temporarily receive 429 after dependency failures.
This is distinct from a database account lockout and must not be solved by
resetting counters, automatically replaying authority, or relaxing limits.

### Production diagnostic procedure (read-only)

No Northflank project ID, service ID, replica count, deployment export, or
Cloudflare ruleset exists in the repository. Exact deployed service names cannot
be honestly supplied from this checkout. Identify and record these services in
the Northflank project before collecting evidence:

1. **Frontend**: the service built with `frontend/Dockerfile`, running Next on
   port 3000 and serving the public website. Its built rewrite destination
   `BACKEND_INTERNAL_URL` identifies the backend target. Inspect deployed build
   arguments and generated `.next/routes-manifest.json` privately; record only
   a sanitized destination identity, revision and image digest. Do not export
   environment dumps. Runtime environment equality alone does not prove the
   rewrite/public key baked into each image is equal.
2. **Backend**: the service built with `backend/Dockerfile`, running
   `node backend/server.cjs` (or the image's equivalent working-directory
   command), port 8080 by default, exposing `/health` and `/ready`. Open this
   service's runtime/container logs, select **every replica**, and select the
   UTC interval five minutes either side of the observed request. Record
   service ID, replica identity, revision, digest and restart/readiness events.
3. **Redis**: follow the backend's Redis dependency/reference to the actual
   datastore/add-on. Inspect connection errors, restarts/failovers, memory,
   eviction counts and latency in that same interval. Compare endpoint identity,
   logical database, TLS setting and secret *version references* across backend
   replicas privately. Never retrieve session keys/values or use `MONITOR`,
   `KEYS`, `FLUSH*`, or production authentication payload logging.
4. **MySQL**: follow the backend database reference; inspect availability,
   connection-pool exhaustion, transaction timeouts/deadlocks and replica/primary
   topology at the same time. Do not query or modify user records for this step.

Use the Northflank dashboard's service runtime logs and deployment/build details;
no CLI installation, API token export, production shell command or mutation is
needed. Save only selected, sanitized log fields. For a locally saved JSON-lines
application-log export, this safe projection is sufficient (platform prefixes
may need removal locally):

```sh
jq -R 'fromjson? | select(.category != null) | {timestamp,requestId,method,path,statusCode,durationMs,category,operation,errorCode}' backend-runtime.jsonl
```

Relevant categories are `complete`, `failed`, `slow`, `aborted`,
`recaptcha_unavailable`, `recaptcha_rejected`, `credential_rejected`,
`account_locked`, `authentication_unavailable`, `limiter_unavailable`,
`rate_limited`, and `database_failure`. Existing Redis lifecycle messages may
have no category: inspect fixed `Redis connection unavailable` messages in the
dashboard, alongside platform connection/restart events. Do not export raw
exceptions, environment values, account identifiers or request headers/bodies.

For one naturally occurring failed attempt and a successful attempt, capture
browser Network details **without exporting a HAR**: UTC time, method/path,
status, safe response error/code, `X-Request-ID`, `Retry-After`, `CF-Ray`,
`CF-Cache-Status` and `Age` if present. Record only cookie names/flags, never
values, and note the public origin (apex or www). Correlate `X-Request-ID` with
backend logs and their platform replica identity. A request absent from backend
logs needs frontend runtime/ingress and Cloudflare event correlation instead.
Cloudflare request/ray metadata is diagnostic, never trusted authentication.

Interpret the observed **login** status before assigning a cause:

| Evidence | Boundary to investigate |
| --- | --- |
| 401 with matching backend request | Missing/inactive account, password mismatch, active lockout, or credential/email change during comparison; compare deployed revisions/database targets. No outage is proven by this status. |
| 400 verification error | Token rejection, action, hostname or score; use classified verification reason. |
| 403 | Origin/Fetch Metadata and canonical www/apex configuration. |
| 429 | Shared canonical IP bucket, email bucket, repeated submits or prior outage-admitted requests; retain `Retry-After`. |
| 503 | Verification, limiter, database, Redis, readiness/drain or persistence stage; use operation/category. |
| Edge/Next error or no matching backend request | Rewrite target, private-network reachability, ingress, Cloudflare cache/routing or mixed frontend images. |
| Password accepted, then OTP/session failure | IP/UA binding drift, replica JWT/configuration mismatch, Redis endpoint/epoch divergence, eviction/restart or acknowledged-persistence failure; distinct from password rejection. |

In Cloudflare inspect DNS proxying, redirects, cache rules, WAF events and origin
restrictions for the captured ray/time. Verify `/api/*` responses are not cached.
In Northflank inspect each routing hop's forwarding behavior. Express trusts
exactly one hop and ignores raw `CF-Connecting-IP` for identity. If Next or an
ingress is the rightmost forwarded IP, many users can share a limiter bucket;
if identity changes across requests, OTP binding can fail. Verify sanitization
and the actual rightmost trusted address privately; share only locally derived
hashes. Neither scenario has been demonstrated in production. Do not change
proxy trust speculatively. Ensure every replica uses the same intended MySQL,
Redis logical database, JWT secret version and CAPTCHA configuration.

After staging/release gates, obtain separate deployment authorization. An
authorized controlled production check should use an unlocked test account:
one password submit, OTP completion, `/api/auth/me` 200, logout, then
`/api/auth/me` 401. Preserve request IDs and sanitized replica-correlated logs.
If it fails, stop repeated attempts and inspect the evidence above. No production
root cause or resolution is claimed by this review.

The verification section below records the **previous run**, not this continuation.

Repository investigation and local verification, 2026-10-23. No production requests with credentials, production data changes, configuration changes, deployment, commit, or push were performed. The initial working tree was clean. The live incident's root cause is **not established** by the repository alone.

## Confirmed defects and evidence

- `frontend/lib/recaptcha.cjs`: initialization rejection was already evicted from the promise cache, but a failed script remained in the document. Retry selected that same element and waited for an event that would not fire again. Failed initialization now removes that element after removing listeners. The regression test requires a different script on retry and completes verification with it. Existing API readiness, single-flight initialization, 10-second initialization/execution bounds, and fresh per-submit token generation remain.
- `frontend/components/SignInForm.jsx`: React state alone does not synchronously prevent two submit events before a render. A ref now gates entry before any asynchronous work. The same-tick double-submit regression verifies one execution/request and recovery after failure.
- `backend/lib/verifyRecaptchaToken.cjs`: provider HTTP/network/JSON failures and invalid secret configuration were indistinguishable from invalid user verification. They now have a separate internal outcome; login, OTP send, and OTP verification return 503 for it, with no credential-counter updates or authority issuance. Expired/replayed/invalid tokens remain denied. Action, hostname and score validation remain mandatory.
- `backend/lib/loginAttempts.cjs`: correct passwords previously cleared an active account lockout; existing tests explicitly required this behavior. To meet the requested prohibition against bypassing lockouts, correct passwords now receive the same generic 401 during an active lockout. The row lock and database clock remain authoritative. Real MySQL tests cover threshold races, expiry, unchanged lock expiry, credential replacement and rollback. This is a security correction, **not evidence of the cause of intermittent valid-password rejection**. It intentionally means an already locked account must wait for expiry or use an existing authorized recovery process.
- Generic dependency logging lacked an operation stage. Auth routes now identify input, verification, password, ceremony consumption, account lookup and persistence stages. The existing sanitized logger carries request IDs; verification and limiter logs use fixed categories/reasons only. No credentials, hashes, cookies, tokens, account identifiers, raw exceptions or provider bodies are added to logs.

## Traced flow and failure boundaries

1. Sign-in generates a fresh `login` token using the build-time public site key and sends same-origin JSON to `/api/auth/login`. The Next rewrite uses `BACKEND_INTERNAL_URL`; cookies remain browser-host cookies. `accountApi.cjs` uses the same origin and distinguishes unauthenticated 401 from unavailable authentication.
2. Backend account ingress charges the canonical IP bucket before parsing. CORS/Origin and Fetch Metadata checks enforce the configured browser origin. Malformed JSON/inputs fail before credential verification. Redis readiness and the normalized email bucket precede the login route. Default login capacity is five requests per 300 seconds for each bucket. These count requests, including requests that later fail verification or dependencies; they are not password-failure counters.
3. Server verification checks Google success, exact action, exact allowed hostname and finite score meeting the configured threshold (at least 0.5). Google rejection of expired/duplicate tokens is never retried or bypassed. Transport failures are bounded by a five-second abort signal.
4. Prisma looks up the normalized email, then bcrypt compares exactly once (including dummy work for unknown users). A short transaction locks and re-reads the current account, password and email. Deleted/inactive/changed credentials fail. Wrong current passwords increment the database counter; dependencies and CAPTCHA failures do not. Active locks deny correct passwords without incrementing counters; valid unlocked passwords clear previous failures.
5. Only after successful password verification does Redis create a credential-bound, IP/UA-bound, ten-minute OTP ceremony. Its cookie is set only after acknowledgement. This is not an authenticated session. A later Redis failure can follow a successful password-counter reset, but cannot grant new authenticated browser authority.
6. OTP status/init/send enforce ceremony identity, nonce consumption, resend cooldown and independent rate limits. Delivery uncertainty preserves the committed cooldown. OTP verification uses a fresh `otp` CAPTCHA token; the Redis Lua transition atomically consumes correct OTP authority. Replay/concurrent verification has one winner.
7. The current account and credential fingerprint are checked again, then a seven-day Redis auth session is created under the current revocation epoch. JWT creation precedes persistence; the token cookie is sent only after successful acknowledgement. Cookie settings remain host-only, HttpOnly, Secure in production, SameSite=Lax, path `/`. Existing tests cover failed and lost persistence acknowledgements: no cookie is returned and consumed OTP authority cannot mint a second session. An unacknowledged write can leave an inaccessible TTL-bound record, not a browser session. A failure after OTP consumption requires a fresh password login; unsafe automatic replay was not added.
8. `/api/auth/me` validates JWT, Redis session/epoch, current account status and credential fingerprint. Anonymous 401 is expected. Dependency exceptions produce 503. Administrator privileges are loaded from the current account, not inferred from login or an old JWT.

The current frontend already maps generic credential copy specifically to 401. It does not map all server exceptions to that copy. Redis/MySQL errors already propagated as 503. Neither password hashing defects nor database failures being counted as wrong passwords were demonstrated. A true 401 from this repository's login route requires a rejected credential/account transition; CAPTCHA failures return 400/503, CSRF 403, throttles 429. Production status/body evidence is necessary to locate the observed incident.

## Modified files

| File | Purpose |
| --- | --- |
| `frontend/lib/recaptcha.cjs` | Remove failed script so retry can load again. |
| `frontend/components/SignInForm.jsx` | Synchronous submission guard. |
| `backend/lib/verifyRecaptchaToken.cjs` | Classify dependency/configuration failure and sanitized verification reasons. |
| `backend/lib/loginAttempts.cjs` | Enforce active lockout; sanitized locked classification. |
| `backend/lib/securityInput.cjs` | Include operation stage in dependency diagnostics. |
| `backend/middleware/securityRateLimit.cjs` | Classified limiter denial/store diagnostics; unchanged limits. |
| `backend/routes/authLogin.route.cjs` | Verification 503 mapping and login-stage diagnostics. |
| `backend/routes/authVerifyOtp.route.cjs` | Verification 503 mapping and consumption/persistence stages. |
| `backend/routes/otpSend.route.cjs` | Verification 503 mapping and send-stage diagnostics. |
| `backend/tests/account-hardening/login-reliability.test.cjs` | Route failures/recovery, admin/inactive/lockout, cookies and counters. |
| `backend/tests/account-hardening/stores.test.cjs` | Real MySQL/Redis lockout and concurrency expectations. |
| `backend/tests/frontend/account-ui.test.cjs` | Script recovery, existing API, rejected readiness/execution recovery, fresh tokens, concurrent submit regression; flush initialization microtasks before ticking existing timeout test. |
| `backend/tests/security/recaptcha.test.cjs` | Provider-outage versus invalid/expired/duplicate token classification. |
| `backend/tests/operations/deadlines.test.cjs` | Existing timeout test expects the new unavailable classification. |
| `backend/docs/authentication-reliability-review.md` | Findings, validation, production evidence and rollout plan. |

## Production evidence required

Obtain sanitized evidence from a single failed attempt and a successful attempt without repeated production probing:

- Deployed frontend/backend image digest and source revision for every replica, UTC timestamp, server request ID and replica identity. Confirm whether this repository version is actually deployed.
- Request path/method, HTTP status, safe JSON error/code, `Retry-After`, and cache disposition. Do not export request bodies, cookie values, authorization headers, email, password or CAPTCHA token. Record cookie *names and flags* only.
- Matching structured `category`, `operation`, `errorCode` and duration logs. Relevant categories include `recaptcha_unavailable`, `recaptcha_rejected`, `credential_rejected`, `account_locked`, `authentication_unavailable`, `limiter_unavailable`, `rate_limited`, and existing `database_failure`.
- Compare frontend build manifest and runtime configuration for `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_SITE_URL` and public reCAPTCHA site key. Runtime changes cannot replace an inlined client key or baked rewrite. Verify the public key and backend secret belong to the same v3 registration without disclosing the secret.
- Compare `NODE_ENV`, `FRONTEND_URL`, allowed CAPTCHA hostnames/score and effective `RL_LOGIN_*` settings across replicas. Compare secret **version references**, never values, for JWT and CAPTCHA secrets. All replicas must share the intended Redis logical database and MySQL database; report only sanitized endpoint identity/TLS/reachability properties.
- Verify the actual Cloudflare → Northflank → Next → backend forwarding chain. Express trusts one hop. Confirm the immediate trusted proxy sanitizes forwarding headers and that canonical client IP remains stable across login/OTP; compare locally derived hashes, not raw addresses. Shared proxy IPs could aggregate legitimate clients into one limiter bucket; changing client IP could invalidate OTP binding. Neither is proven here. Do not trust raw `CF-Connecting-IP` or blindly increase trust hops.
- Confirm public apex/www canonicalization agrees with the single allowed `FRONTEND_URL`; only the configured browser origin is accepted. Confirm auth/API responses bypass Cloudflare caching, Secure cookies survive the proxy, and Google CSP/script/network requests are allowed. The repository CSP already includes Google/gstatic reCAPTCHA sources.

No production environment change is established as necessary. Do not change settings, clear lockouts, reset Redis, raise limits or relax CSRF/CAPTCHA to mask a symptom.

## Safe deployment and verification procedure (not executed)

1. Review this patch, especially the intentional active-lockout enforcement, and resolve the unrelated frontend test harness failures or document them as a release blocker. Run the Docker release gate on a Docker-capable runner; no schema migration is required by this patch.
2. Compare sanitized deployment properties above. Obtain approval for any necessary production setting correction. Build a new frontend artifact with the correct public key/internal rewrite; use matching approved backend configuration on all replicas. Retain previous image digests for rollback.
3. Exercise the build in staging with real configured Google verification, disposable accounts, Redis and MySQL: valid normal/admin login plus OTP, invalid password/token, lockout expiry, session persistence, cookie flags, CSRF rejection and dependency outage/recovery. Keep all abuse controls enabled.
4. Deploy through the normal approved Northflank process with readiness gates and consistent replicas. Do not delete active sessions or reset limiter state. Existing locks/rate windows should expire normally.
5. With explicit authorization, make a small controlled production verification using an unlocked test account: password acceptance → OTP → `/api/auth/me` 200 → logout → `/api/auth/me` 401. Inspect cookie flags and request-correlated logs. Avoid repeated invalid production attempts; test brute-force scenarios in staging.
6. Monitor verification, dependency, rate-limit and 401 outcomes by replica. If valid login still fails, capture the sanitized evidence above before retrying. Roll back images if regressions appear; preserve production database and Redis state. Do not declare the incident resolved until this production check succeeds.

## Exact verification commands and results

Run from the repository root with Node v24.21.0. Test infrastructure was newly initialized under `/tmp`; no `.env` file or production connection was used. Existing migrations were applied only to disposable test databases. Socket restrictions required elevated execution for local services/integration tests.

```sh
npm run lint --workspace backend && npm run lint --workspace frontend
```

Both passed (also rerun after final code/test changes).

```sh
SECURITY_TEST_REDIS_SOCKET=/tmp/commit3-security/redis.sock ACCOUNT_TEST_DATABASE_URL='mysql://root@localhost/account_security_test?socket=/tmp/commit4-mysql/mysql.sock' PAYMENT_TEST_DATABASE_URL='mysql://root@localhost/payment_integrity_test?socket=/tmp/commit4-mysql/mysql.sock' CAPTURE_TEST_DATABASE_URL='mysql://root@localhost/capture_integrity_test?socket=/tmp/commit4-mysql/mysql.sock' OPERATIONS_TEST_DATABASE_URL='mysql://root@localhost/operations_test?socket=/tmp/commit4-mysql/mysql.sock' npm test --workspace backend > /tmp/auth-backend-tests-final.log 2>&1
```

Final result: **946 tests, 943 passed, 0 failed, 3 skipped**. This includes real MySQL/Redis account tests, authentication/OTP/session tests, rate-limit tests, dependency outages, CSRF/Origin enforcement, cookie checks and backend regression suites. Skips: Docker image-context test (Docker CLI unavailable), production document check (`OPERATIONS_FRONTEND` not enabled), migration rehearsal (`RELEASE_TEST_DATABASE_URL` not supplied). Full Docker release verification was not run. An earlier full run had one stale timeout-classification assertion; it was updated and the full suite rerun successfully.

```sh
npm test --workspace frontend > /tmp/auth-frontend-tests-final.log 2>&1
```

Final result: **78 tests, 73 passed, 5 failed**. All five failures are in untouched `backend/tests/frontend/maintenance-ui.test.cjs`; its loader cannot resolve the extensionless `frontend/components/BlogAdminControls` JSX import. The configuration-error assertion is also masked by that same module-resolution error. These are unrelated to authentication and were left unchanged. Initial sandbox execution could not complete its local HTTP fixture; the reported result is from the rerun outside the sandbox.

```sh
node --test --test-concurrency=1 backend/tests/frontend/account-ui.test.cjs backend/tests/frontend/account-hardening-ui.test.cjs > /tmp/auth-frontend-focused.log 2>&1
```

Final result: **51 passed, 0 failed, 0 skipped**, including the additional readiness/execution recovery test and concurrent login regression. Executed outside the sandbox for full per-test reporting.

```sh
node --test --test-concurrency=1 backend/tests/account-hardening/login-reliability.test.cjs backend/tests/security/recaptcha.test.cjs backend/tests/frontend/account-ui.test.cjs
```

Initial targeted run exposed the pre-existing mocked-clock scheduling issue in the execute-timeout test. The clock now advances after initialization microtasks settle. This initial run is superseded by the full backend and focused frontend runs above.

```sh
git diff --check
```

Passed. No frontend production build or Docker deployment was performed. The full frontend suite is not green; release verification and production behavior remain outstanding.
