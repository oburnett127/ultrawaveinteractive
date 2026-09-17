# Account security contract

## Login enumeration and password work (M11)

Login identifiers use the shared strict email validator: strings only, at most
254 characters, trimmed and lowercased before lookup or account limiting.
Passwords retain Commit 4's byte-aware policy and bcrypt cost 12. Every valid,
rate-admitted, reCAPTCHA-approved login performs exactly one bcrypt comparison,
including unknown, inactive, and over-threshold accounts. Unknown accounts use a
fixed, purpose-generated public dummy hash at the same cost. No per-request dummy
hash, artificial delay, or timing-equality claim is involved.

Unknown accounts, wrong passwords (including over-threshold failures), and
inactive/unavailable accounts return HTTP 401 with
`{message:"Invalid email or password."}` and `Cache-Control: private, no-store`.
No account-specific 423, failure count, expiry, or remaining attempts are public.
A correct current password authorizes only the existing OTP ceremony; a JWT still
requires successful login OTP verification and current credential/epoch checks.

### Atomic failure accounting without attacker-controlled hard denial

Bcrypt runs outside the transaction. A short MySQL transaction uses `SELECT ...
FOR UPDATE` on immutable `User.id`, then checks current active state, email and
exact password hash against the credential compared. A stale result from a
replaced password or changed account is discarded without updating counts or
issuing authority. The transaction has bounded acquisition/execution deadlines.

`failedLoginAttempts` remains atomic. The existing `lockoutUntil` column is retained
without migration, but now means an **internal failure-window expiry**, not an
account authorization veto. Five failures begin a 15-minute window; further wrong
passwords increment the count without extending it. Expiry starts a new failure
cycle. Counts saturate at the signed integer limit.

A correct current password always clears this state atomically and proceeds to
normal login OTP, provided distributed request controls admit the request and the
account is active. This applies to old persisted lock values too. Attacker-generated
database failure state cannot cause a 15-minute denial of a valid password.

The row lock defines serialized outcomes: a failure reaching threshold first may
be followed by a correct-password reset; if success commits first, the following
failure begins at one. Password replacement uses the same MySQL row and resets
counts, so an old comparison cannot overwrite newer credential state. Replacement
after a successful transition invalidates its bound OTP/session authority through
existing live credential checks. No password-only full authentication is added.

### Distributed abuse controls

Login retains independent **5 per 300 seconds** canonical-IP and normalized-email
buckets. These run before bcrypt and can temporarily return 429 even for a correct
password when attackers exhaust capacity. This is a bounded distributed throttle,
not a database hard lock. Each admission expires after 300 seconds and denied
requests do not extend its expiry; continued attackers can compete for later
capacity. The existing policy is retained to bound distributed guessing without a
complex refundable limiter or a brute-force bypass.

Registration requests retain independent **5 per 3600 seconds** IP/email buckets.
Registration verification has separate **10 per 300 seconds** IP/email buckets,
so exhausted issuance capacity does not also prevent mailbox-code submission.
Each pending proof additionally permits at most five wrong code guesses.

The IP bucket is charged before JSON parsing or identifier validation. Email
accounting follows strict normalization with no existence lookup. Account-bucket
rejection still consumes IP capacity. Both stages use Commit 3's atomic Redis
sliding limiter, bounded SHA-256 identity keys, and expiring state. Express's
existing trusted-proxy path supplies canonical IP; raw Cloudflare headers cannot
override it. There is no combined IP/email bucket or local fallback.

Existing `RL_LOGIN_*`/`RL_REGISTER_*` overrides remain. New
`RL_REGISTRATIONVERIFY_LIMIT` and `RL_REGISTRATIONVERIFY_WINDOW` use the same
startup validation: limit 1–10000 and window 1–604800 seconds. Invalid values fail
configuration validation. No other configuration or dependency change is needed.

## Registration requires mailbox proof before account creation

`POST /api/register` validates input, password policy, reCAPTCHA action `register`
and distributed limits. It performs **no User lookup or creation**. For either a
new or existing email, the server generates a random 32-byte opaque identifier
and six-digit mailbox code. Redis stores the minimal normalized email/name,
bcrypt password hash (cost 12), bcrypt code hash (cost 10), protocol version and
attempt count. There is no plaintext password or code in Redis. Payloads are
bounded, keys hash the opaque identifier, and SET NX EX fixes the TTL at **300
seconds**. Pending registration is entirely separate from login OTP authority.

Both address classes receive the same registration email and HTTP **202** body:
`{ok:true,message:"Request accepted. If email delivery succeeds, enter the registration code sent to this address. No account is created until verification."}`.
Both set only the opaque HttpOnly `registration_session` cookie, with a five-minute
lifetime and the existing account-cookie Secure/SameSite/path settings. Neither
sets login OTP or authentication cookies. Cookie values are independently random;
status, body, attributes and frontend state are otherwise identical.

Email delivery has a ten-second deadline. Rejected/uncertain delivery receives the
same public pending flow, without exposing provider details. If an uncertain send
did deliver, the proof remains usable until its original expiry. Otherwise the
user explicitly requests a fresh registration; there is no automatic retry loop.
The email explains that the code belongs only in the browser where the recipient
requested registration using their own chosen password, and that verification
does not sign in or change an existing account.

The registration form submits `{emailText,code,recaptchaToken}` to
`POST /api/register/verify` with the separate HttpOnly pending cookie. The endpoint
requires reCAPTCHA action `register`, both verification rate limits, matching
normalized email and a valid code. Redis Lua compares the immutable stored payload,
atomically counts incorrect guesses, and consumes a correct proof exactly once.
Wrong guesses do not extend TTL. Five failures destroy only that pending proof;
they never change or lock an account. Expired, replayed or changed state cannot win.

Only the winning proof consumer attempts `User.create`. The existing unique email
constraint arbitrates concurrent independent proofs: at most one account is created,
and an existing account's password/profile is never changed. Both new/existing
completion outcomes return HTTP 200
`{ok:true,message:"Email verified. Continue to sign in or use password recovery if needed."}`
and clear only the pending-registration cookie. Completion issues no authentication
or login OTP authority. Normal password-then-login-OTP sign-in remains required.

Before mailbox proof, `register -> login with submitted password` returns generic
401 for both previously unused and existing addresses (when that password does not
already authenticate the existing account). New accounts have no User row and no
login-capable password until proof succeeds. Knowing an existing account's actual
password remains subject to the normal OTP requirement, not registration authority.

Redis failures fail closed with bounded 503. MySQL completion failures return bounded
503; consumed proof is never restored, including acknowledgment uncertainty. A fresh
request/proof is required. Duplicate-key errors remain internal and never update an
existing account. Login database failures remain operational 503, not credential
failures. Shared database logging emits safe categories, not raw Prisma errors,
credentials, pending payloads, codes or full account identifiers.

## Recovery and existing account architecture

Recovery is unchanged: known, unknown and inactive email requests receive the same
HTTP 200 eligibility/delivery wording. Only eligible known accounts receive reset
delivery; existing bounded delivery and token activation rules remain. No new work
was added to recovery. Reset/change revocation and credential binding, logout,
login OTP concurrency, and full-session requirements remain authoritative.

## Validation

`npm run test:account-hardening` covers password work/cost, real MySQL row-lock
races (20 simultaneous failures and both success/failure orderings), stale password
results, the combined registration/login oracle, real Redis pending-proof expiry,
code exhaustion, atomic consumption and failures, mailbox-gated MySQL uniqueness,
distributed limits, recovery regression and rendered frontend flows.
Set the existing disposable `ACCOUNT_TEST_DATABASE_URL` and
`SECURITY_TEST_REDIS_SOCKET` described below to exercise real stores. Full backend
and frontend suites include their respective tests. No schema or migration is
required; no historical migration is modified.

## Historical Commit 4 verification record

Commit 4 restores account recovery and credential replacement on the active Commit 3 authentication architecture. This is the implementation and validation report for the uncommitted work on 2026-09-09.

Starting HEAD was `8ee35207b9f99f7960c9ba8ef07604ef5049a933` and the worktree was clean. HEAD is unchanged. The observed `origin/main` also points to Commit 3 (`git rev-list --left-right --count origin/main...HEAD` reports `0 0`).

1. Exact changed and added files, relative to the repository root, are recorded in the inventory at the end of this report. There are 25 modified files and 10 added files, including this report. No files were staged.

2. Forgot-password validates the email with Commit 3's strict input helper before lookup, normalizes the validated email, checks `forgot_password` through the shared strict reCAPTCHA verifier, and retains separate IP/account limiter middleware. For an active account, it generates 32 cryptographically random bytes, encoded as 64 lowercase hexadecimal characters. After Resend confirms acceptance, Redis stores `passwordReset:v2:<SHA-256(token)>` with `{userId, credential}` using `SET NX EX 1800`. `credential` is SHA-256 of the current salted password hash. Neither the bearer token nor the email is stored in reset authority. The expiry is 30 minutes from activation. The token targets immutable `User.id`; changing an email does not move its authority to another account.

3. The only reset endpoint is `POST /api/auth/reset-password`, with JSON `{token, newPassword, recaptchaToken}`. All three inputs must be strings. The token must be exactly 64 lowercase hex characters, the password must satisfy the shared policy, and reCAPTCHA must pass action `reset_password`, minimum score, and hostname validation. There is no email/user ID authorization input. Success is HTTP 200 with `{ok:true,message:"Your password has been reset. Sign in with your new password."}`. Invalid/expired/used authority and invalid inputs return 400; a competing credential/account update returns 409; infrastructure/persistence uncertainty returns generic 503; rate limiting returns 429. Browser requests use same-origin `/api` with credentials so the response can clear the browser's existing authentication and OTP cookies. Neither token nor password is returned in JSON.

4. Resend's installed SDK returns provider failures as resolved `{data:null,error:...}` values, so promise resolution alone is insufficient. Recovery checks both absence of `error` and presence of `data.id`. Rejected, thrown, or unconfirmed delivery creates no reset authority. Account-specific delivery/activation failures return the same status/body as unknown and inactive accounts. The public message is deliberately conditional: “Request received. If the account is eligible and email delivery succeeds, you will receive a reset link. If no email arrives, try again later.” It never asserts successful delivery. Provider diagnostics and bearer tokens are not logged or returned. A mail accepted before Redis activation fails can contain an unusable link; requesting recovery again is the safe response. Activation is never attempted after rejected or uncertain mail delivery.

5. Password change remains at the existing canonical `POST /api/change-password`. It uses the live `requireAuth` guard and `req.auth.userId`, independent IP/user rate limiting, strict action `change_password`, and unmodified string `currentPassword`/`newPassword` values. It fetches that active user by ID, compares the current password, rejects an identical new password, and conditionally updates only that user. Submitted email/user ID fields confer no authority. Success returns `{ok:true,message:"Password changed. Sign in again with your new password."}` and clears both cookies. Invalid current credentials do not update or revoke anything.

6. The now-active `lib/passwordPolicy.cjs` preserves registration's composition rule: at least eight JavaScript string code units, at least one ASCII letter, one digit, and one non-ASCII-alphanumeric character (including whitespace, as before). No uppercase/lowercase requirement was added. The maximum is exactly 72 UTF-8 bytes, checked by `Buffer.byteLength(password, 'utf8')` before bcrypt. Registration, reset, and change share this new-password rule and the active bcrypt hashing helper (cost 12). Login/current-password comparison requires a nonempty string within 72 bytes but does not impose new composition requirements on historical credentials. No flow trims, normalizes, HTML-sanitizes, or truncates passwords. Frontend confirmation checks do not implement a competing composition policy; the API is authoritative. Historical passwords exceeding 72 bytes are rejected in full at login and require recovery; unsafe bcrypt truncation is not preserved.

7. Both reset and password change replace the hash with a conditional Prisma `updateMany` constrained by immutable ID, active status, and the previously observed password hash. This prevents stale credential replacement from overwriting a concurrent replacement. After a confirmed update, the existing Redis revoke-all epoch primitive runs and both browser cookies are cleared. Login copies the fingerprint of the hash it actually verified into the OTP ceremony. OTP verification checks it against the current active database user and carries it into the Redis authenticated-session record. The fingerprint never appears in JWT claims, API JSON, or frontend state.

8. The authorization guard reads the current database credential and compares it with the Redis session fingerprint on every authenticated request. After a committed password update, the old fingerprint cannot match, regardless of whether Redis epoch revocation failed before execution, succeeded with a lost acknowledgment, or was never reached because MySQL's acknowledgment was lost. A login or OTP issuance racing with replacement can at most create a record bound to the old fingerprint; that record cannot authorize a subsequent request. Store/database read failures remain fail-closed. `getAuthSession` performs Redis/JWT record validation; the live guard is the authorization boundary and adds the current-account/credential check. No distributed atomicity is claimed, and work already authorized before the credential commit is not retroactively canceled.

9. Reset consumption is a single Redis Lua GET-and-delete operation, before loading/updating the user. Two concurrent uses of one token have at most one winner. A consumed token is never restored, including after failed or uncertain MySQL results. Database rollback leaves the password unchanged and requires another recovery request. A committed update with a lost response cannot be repeated using the same token. Redis cleanup failure after a confirmed database update still permits a truthful success response because current credential checks already deny every old session. A database write with an uncertain acknowledgment returns 503 rather than claiming success; if it committed, old sessions still fail.

10. `GET /api/auth/me` remains the canonical current-authentication contract. Commit 3 already made `/api/auth/status` delegate to the same router; that delegation remains intact. Both use live session/account validation and return HTTP 200 `{authenticated:true,user:{id,email,isAdmin}}`, or HTTP 401 `{authenticated:false}` for anonymous, expired, revoked, inactive, or deleted identity. Infrastructure failure is generic 503. Role/email changes are read from the current user row, not JWT claims. OTP ceremony status is separate.

11. Account responses are `Cache-Control: private, no-store`, including errors from account limiters and Redis readiness. The shared security handler and authenticated guard also apply that header. Existing HttpOnly, Secure-in-production, SameSite, path, cookie names, and expiry behavior remain unchanged.

12. Header and SignOutConfirm use one `logout` helper, `fetch('/api/auth/logout', {method:'POST',credentials:'include',cache:'no-store'})`, through the existing Next backend rewrite. The helper awaits both HTTP success and `{success:true}`. Only then do callers change frontend auth state and redirect to sign-in. Network, 503, or malformed-success responses display “Sign out could not be confirmed. You may still be signed in. Please try again.” Existing user state is retained on failure. Header/Protected use the canonical current-user helper, treat service failure as uncertainty, and ignore stale inspection responses. Backend logout itself was not weakened or changed.

13. `/verifyotp` explicitly resumes via `GET /api/otp/status` using the existing HttpOnly ceremony cookie and original fingerprint binding. The endpoint checks live account credential and epoch; its only success fields are `{ok,codeSent,cooldownRemaining}`. It discloses no recipient, identity, code, hash, nonce, or internal ceremony data. Redis time drives the cooldown projection. Status reads never send mail, create ceremonies, or extend their absolute lifetime. The page requires an explicit Send/Resend action, so direct navigation, Strict Mode remounting, and refresh cannot automatically duplicate emails. Missing/expired ceremony provides a sign-in link. Existing 30-second backend cooldown and ten-minute absolute lifetime remain authoritative. Revoked old-credential ceremonies cannot complete authentication; stale records may remain until their bounded TTL.

14. The shared frontend reCAPTCHA helper creates or reuses the script independently on each authentication page, waits for `ready()`, and only then calls `execute()`. Script loading/readiness and token execution each have a ten-second timeout/error path. OTP buttons stay disabled until readiness and valid ceremony status. A blocked or failed script displays a refresh/retry message. Sign-in, registration, forgot, reset, and change also use this helper, without a dependency on prior SPA navigation.

15. ResetPasswordForm sends the token, unchanged new password, and action-specific reCAPTCHA token in POST JSON to the real reset endpoint. It waits for both HTTP success and `ok:true` before showing success, clearing fields, updating auth UI, and navigating to sign-in. Invalid/reused links offer a new recovery request. The compatible emailed `/reset-password/<token>` path remains; it is never copied into API query parameters, application log calls, or analytics payloads. The reset page adds no-referrer and noindex/nofollow metadata. Server-provided generic errors and network failures do not produce a success redirect.

16. Controlled barriers at Redis consumption prove exactly one successful redemption and one password write for one token. A barrier before concurrent Prisma conditional updates proves that two distinct old-credential reset links cannot both replace the password. A paused password-authenticated login resumes after reset and produces no usable authentication authority. MySQL transactions test rollback after a real write; other hooks test a committed write followed by acknowledgment loss. Tests verify copied and separate sessions, account deletion/recreation, active status, email changes, policy boundaries/multibyte input, actual rate/reCAPTCHA wiring, cookie clearing, status equivalence, provider rejection, replay, and OTP refresh/cooldown. No new race test relies on arbitrary sleeps.

17–23. Validation commands and final results are below. Commands run from `backend` unless specified. All test database URLs explicitly select disposable socket-only MySQL; Redis is the Commit 3 disposable Unix socket. No test contacted production MySQL, Redis, Google, Resend, or Square. Frontend behavior tests use real React DOM with jsdom, mock fetch/reCAPTCHA, and compile the actual components with the installed Next SWC. The production build uses a local mock blog API, never production backend data.

```sh
export SECURITY_TEST_REDIS_SOCKET=/tmp/commit3-security/redis.sock
export ACCOUNT_TEST_DATABASE_URL='mysql://root@localhost/account_security_test?socket=/tmp/commit4-mysql/mysql.sock'
export PAYMENT_TEST_DATABASE_URL='mysql://root@localhost/payment_integrity_test?socket=/tmp/commit4-mysql/mysql.sock'

node --test --test-concurrency=1 tests/account/*.test.cjs
npm run test:security
npm run test:hardening
node --test --test-concurrency=1 tests/payment/*.test.cjs

# Temporary UI-only dependency; repository package manifests/locks are unchanged.
npm install --prefix /tmp/commit4-ui-tests --no-audit --no-fund --ignore-scripts jsdom@26.1.0
export NODE_PATH=/tmp/commit4-ui-tests/node_modules
node --test --test-concurrency=1 tests/frontend/*.test.cjs
node --test --test-concurrency=1 tests/*/*.test.cjs
```

| Validation | Result |
| --- | --- |
| Focused Commit 4 account tests | 108 passed; 0 skipped |
| Commit 3 security regressions, including 2 additional malformed-credential tests | 82 passed; 0 skipped |
| Hardening | 40 passed; 1 Docker CLI-dependent test skipped |
| Payment, documented serial execution | 102 passed; 0 skipped |
| Frontend focused React DOM/helper tests | 31 passed; 0 skipped |
| Every test directory together | 363 passed; 1 Docker skip; 0 failures (364 total) |
| Backend portion of combined run | 332 passed; 1 Docker skip |
| Next production build | Passed; 26 static pages generated, dynamic reset route compiled |
| `node --check` on changed/added CJS | 24 files passed, including 22 backend files and 2 frontend helpers |
| JSX parsing | Passed through production Next compilation and actual-component SWC tests |
| Backend `npm run lint` | Could not lint: ESLint 10.4.1 cannot find `eslint.config.(js\|mjs\|cjs)` |
| Frontend `npm run lint` | Could not lint: `next lint` treats `frontend/lint` as an invalid project directory |
| `git diff --check` | Passed |

The initial default `npm run test:payment` ran test files concurrently and reported 101 passes/1 failure from shared disposable fixture interference. The existing payment runbook explicitly requires `--test-concurrency=1` when sharing one database. Fresh disposable payment data plus that documented option passed all 102 cases and the combined run. No payment implementation or test was changed. Sandbox-rejected local socket launches were rerun with socket access; they were not counted as passing tests.

The build command, run from `frontend`, was:

```sh
NEXT_TELEMETRY_DISABLED=1 \
BACKEND_INTERNAL_URL=http://127.0.0.1:43187 \
NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:43187 \
NEXT_PUBLIC_SITE_URL=https://example.test \
NEXT_PUBLIC_RECAPTCHA_SITE_KEY=synthetic \
npm run build
```

A disposable HTTP server at that loopback address returned `{posts:[]}` for build-time blog data. Build output confirmed `/reset-password/[token]`, `/verifyotp`, `/signin`, `/signout`, and `/account/change-password`; Header is included by the root layout. No inline styles or Axios were introduced. Existing stylesheets and Next rewrite configuration were preserved.

Test services used Redis 8.0.5 and MySQL 8.4.11 in `/tmp`; MySQL networking was disabled. Both empty test databases received a copy of the unchanged Prisma schema through `prisma db push --skip-generate`. No production migration/deploy command was run. For reproducibility, create fresh disposable payment data before a complete serial run, as payment worker tests share queue fixtures across files. Test logs are `/tmp/commit4-account.log`, `/tmp/commit4-security.log`, `/tmp/commit4-hardening.log`, `/tmp/commit4-payment-serial.log`, `/tmp/commit4-frontend-tests.log`, `/tmp/commit4-all-tests.log`, and `/tmp/commit4-build.log`.

24. No Prisma schema change or migration was added or modified. Historical migrations, both Commit 2 migrations, payment/receipt implementation, trusted-IP implementation, JSON-LD serializer, secret exclusions, and webhook logging are unchanged. Commit 3 OTP atomicity, absolute expiry, cooldown, independent rate limiting, strict reCAPTCHA, immutable identity, and fail-closed logout remain covered by passing regressions.

25. Final `git diff --check` passed with no output. Tracked and newly added source was reviewed for secret logging, provider error leakage, unbound credential authority, non-atomic redemption, duplicated authentication definitions, frontend success on failure, dormant-route repair, and unrelated scope. The changed source is limited to account management and its shared authorization/cache boundary.

26. Exact `git status --short` from the backend working directory is included below, alongside the complete file inventory. The index is empty (`git diff --cached --name-only` has no output).

27. Rollout and deferred findings: pre-Commit-4 sessions/OTP ceremonies lack credential binding and deliberately fail closed, requiring fresh sign-in. Old reset records are not redeemed by the new namespace; users need new links. Complete passwords over 72 UTF-8 bytes require recovery. The fingerprint invariant requires current primary database reads by every auth-serving instance; deploy the new guard everywhere before relying on credential replacement, and do not retain old guard versions handling protected traffic. Redis cleanup failure may leave unreachable records until TTL but cannot authorize old credentials. The conditional recovery response preserves status/body anti-enumeration; it is not a constant-time delivery protocol. Accepted-but-not-activated mail can be unusable and requires retry. Provider acceptance cannot guarantee inbox delivery. Provider click tracking and ingress access-log handling for the intentional token-bearing email URL remain deployment configuration concerns; no provider settings or log infrastructure were changed. Broad M11 enumeration/lockout policy, M12 CSRF/CORS design, lint/CI repair, Docker/runtime safeguards, other Commit 5+ work, payment behavior, receipt delivery, and contact-form durability remain out of scope. Tests use jsdom and mocked Google/email responses rather than a live provider or browser deployment smoke test.

28. No commit occurred. No push occurred. No staging occurred. Commit 5 was not started.

Exact file inventory and status follow.

Modified files:

```text
backend/app.cjs
backend/guards/requireOtpVerified.cjs
backend/lib/authSession.cjs
backend/lib/passwordPolicy.cjs
backend/lib/passwords.cjs
backend/lib/securityInput.cjs
backend/middleware/securityRateLimit.cjs
backend/routes/authLogin.route.cjs
backend/routes/authVerifyOtp.route.cjs
backend/routes/changePassword.route.cjs
backend/routes/forgotPassword.route.cjs
backend/routes/register.route.cjs
backend/routes/resetPassword.route.cjs
backend/tests/security/security.redis.test.cjs
backend/utils/otpSessions.cjs
frontend/app/reset-password/[token]/page.jsx
frontend/components/ChangePasswordClient.jsx
frontend/components/ForgotPasswordForm.jsx
frontend/components/Header.jsx
frontend/components/Protected.jsx
frontend/components/RegisterForm.jsx
frontend/components/ResetPasswordForm.jsx
frontend/components/SignInForm.jsx
frontend/components/SignOutConfirm.jsx
frontend/components/VerifyOTPForm.jsx
```

Added files:

```text
backend/docs/account-management.md
backend/lib/credential.cjs
backend/lib/passwordReset.cjs
backend/lib/replacePassword.cjs
backend/routes/otpStatus.route.cjs
backend/tests/account/account.integration.test.cjs
backend/tests/account/password-policy.test.cjs
backend/tests/frontend/account-ui.test.cjs
frontend/lib/accountApi.cjs
frontend/lib/recaptcha.cjs
```

`git status --short`:

```text
 M app.cjs
 M guards/requireOtpVerified.cjs
 M lib/authSession.cjs
 M lib/passwordPolicy.cjs
 M lib/passwords.cjs
 M lib/securityInput.cjs
 M middleware/securityRateLimit.cjs
 M routes/authLogin.route.cjs
 M routes/authVerifyOtp.route.cjs
 M routes/changePassword.route.cjs
 M routes/forgotPassword.route.cjs
 M routes/register.route.cjs
 M routes/resetPassword.route.cjs
 M tests/security/security.redis.test.cjs
 M utils/otpSessions.cjs
 M ../frontend/app/reset-password/[token]/page.jsx
 M ../frontend/components/ChangePasswordClient.jsx
 M ../frontend/components/ForgotPasswordForm.jsx
 M ../frontend/components/Header.jsx
 M ../frontend/components/Protected.jsx
 M ../frontend/components/RegisterForm.jsx
 M ../frontend/components/ResetPasswordForm.jsx
 M ../frontend/components/SignInForm.jsx
 M ../frontend/components/SignOutConfirm.jsx
 M ../frontend/components/VerifyOTPForm.jsx
?? docs/account-management.md
?? lib/credential.cjs
?? lib/passwordReset.cjs
?? lib/replacePassword.cjs
?? routes/otpStatus.route.cjs
?? tests/account/
?? tests/frontend/
?? ../frontend/lib/accountApi.cjs
?? ../frontend/lib/recaptcha.cjs
```

## Browser origin and cookie contract (M12)

The canonical application origin is the single validated `FRONTEND_URL`, which
**must equal** frontend `NEXT_PUBLIC_SITE_URL`. The documented/default production
example is `https://ultrawaveinteractive.com`; a deployment may instead explicitly
select `https://www.ultrawaveinteractive.com`. Selecting one does not authorize the
other. Source contains no deployment redirect manifest proving both hosts are
applications. Operators must redirect any alias to the configured application
before rendering forms. Run `npm run config:deployment` with both services'
intended production settings to reject contradictory origins before release. No wildcard,
arbitrary subdomain or additional comma-separated origins are supported.
Development/test defaults to `http://localhost:3000`; setting `FRONTEND_URL`
selects a different single validated development origin. Production requires the
configured HTTPS production origin and never inherits localhost.

Browser requests use relative `/api` paths. Next rewrites to the private
`BACKEND_INTERNAL_URL`, preserving browser Origin and cookies; responses set
cookies on the browser-visible application host. Normal API calls are same-origin
and do not require CORS. Existing `credentials: include` on relative URLs remains
compatible and does not introduce a cross-origin API URL. Square browser SDK
connections remain governed by the existing frontend CSP; no CSP changes are
needed. The backend has an HTTP listener and does not authenticate its immediate
proxy: source cannot prove that direct backend ingress is blocked. Retain the
one-hop sanitized forwarding-header/network restriction contract. Direct clients
must still satisfy endpoint authentication and the request-origin policy.

`lib/browserSecurity.cjs` owns both policies, but they serve different purposes:

* CORS grants response access only for an exact serialized approved Origin.
  Absent, `null`, malformed, credentials/path-bearing or unapproved origins get
  no allow-origin or allow-credentials headers. They are not globally blocked:
  server-to-server clients and public APIs remain usable. Every response through
  this middleware varies on Origin. OPTIONS ends with 204 before route execution;
  approved preflights advertise GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS and
  Content-Type, X-Salesbot-Session, X-Salesbot-Token. Secret lead headers are not
  made browser-CORS accessible. Rejected preflights advertise no permissions.
* CSRF enforcement defaults to **all POST/PUT/PATCH/DELETE under `/api`**, except
  the explicit public/token inventory below and the separately mounted webhook.
  This also covers future unsafe API routes unless deliberately classified and
  exempted. Exact approved Origin is mandatory, even without a cookie and even
  for non-browser callers. Missing/null Origin is denied; there is no trusted
  missing-header bypass. If Sec-Fetch-Site is supplied it must be same-origin or
  same-site; exact Origin is still required, so sibling subdomains gain no trust.
  Cross-site, none and unknown metadata values are denied. Metadata absence is
  supported because Origin is the primary check. Failure is HTTP 403 with code
  `CSRF_ORIGIN_REJECTED`, a generic message and `Cache-Control: private, no-store`.
  Hostile origins and cookies are neither reflected in errors nor logged.

No extra CSRF token is needed for the proven same-origin proxy topology with
mandatory exact Origin and Lax cookies. Spoofing Origin with a direct HTTP client
is possible; that client still needs actual authority. CORS alone cannot prevent
a mutation. Do not add a missing-Origin exception for cookie-based automation:
use a separately reviewed explicit non-cookie authentication contract instead.

### Active unsafe-route inventory

| Class | Methods and paths | Authority / policy |
| --- | --- | --- |
| A, authentication ceremony | POST `/api/auth/login`, `/api/auth/verify-otp` | Password then OTP cookie; Origin guard prevents login CSRF before a session exists |
| A, pre-auth ceremony | POST `/api/otp/init`, `/api/otp/send`, `/api/otp/resend` | `otp_session`; Origin guard before nonce/code state changes |
| A, account | POST `/api/auth/logout`, `/api/change-password` | Session/pre-auth authority; mandatory Origin, truthful revocation unchanged |
| A, registration ceremony | POST `/api/register`, `/api/register/verify` | Mailbox proof in `registration_session`; both guarded, including issuance |
| A, recovery ceremony | POST `/api/auth/forgot-password`, `/api/auth/reset-password` | Initiation is public; completion has explicit body token. Both deliberately follow browser ceremony policy; no recovery cookie |
| A, admin | POST `/api/blog/create`, PUT/DELETE `/api/blog/:id` | Cookie session plus current admin authorization; common Origin guard replaces create-only check |
| E, payment browser | POST `/api/payment/attempts`, `/api/payment/attempts/:id/submit`, `/api/payment/attempts/:id/cancel`, `/api/payment/review/:id`, `/api/payment` | Cookie session; guarded. Legacy base POST still returns its existing 409; attempt identities, retries and review authorization unchanged |
| B, public | POST `/api/contact`, `/api/salesbot/challenge`, `/api/salesbot/init`, `/api/salesbot` | Exempt: no ambient account authority; retain ingress limits, CAPTCHA, single-use challenges and explicit salesbot session/token controls. Cross-origin direct requests may reach these controls but receive no CORS permission |
| C, explicit header | POST `/api/leads` | Exempt: production `X-Leads-Api-Key`; existing development behavior unchanged |
| D, provider callback | POST `/api/webhooks/square` | Exempt, raw body before JSON/CSRF; Square SDK verifies exact bytes and fixed notification URL |

Payment status GET previously invoked reconciliation. M12 makes status read-only;
submit and the existing durable worker retain reconciliation and retry semantics.
No remaining active cookie-authorized GET initiates state changes. Auth/OTP status,
blog reads and payment status/latest/review GETs inspect state; rate-limit accounting
and read caches do not turn them into authority mutations. The obsolete unmounted
`otpStart.route.cjs` is not an active endpoint.

### Ordering and authority cookies

Actual order: instrumentation → health/readiness → draining gate → CORS/preflight
→ separately mounted raw-body Square webhook → cookie parsing → existing
capture/account ingress limits → centralized CSRF → JSON/body parsing → existing
Redis gate/route-specific limits → authentication/route handler. Early account
and capture ingress limits still account for malformed bodies. CSRF denial occurs
before body parsing, expensive auth and any ceremony consumption; it may precede
route-specific limit accounting. Public read/cache behavior is unchanged.

| Cookie | HttpOnly | Secure | SameSite | Path | Domain | Lifetime |
| --- | --- | --- | --- | --- | --- | --- |
| `token` (authenticated session) | yes | production | Lax | `/` | omitted/host-only | 7 days |
| `otp_session` (password-approved pre-auth) | yes | production | Lax | `/` | omitted/host-only | 10 minutes |
| `registration_session` (pending mailbox proof) | yes | production | Lax | `/` | omitted/host-only | 5 minutes |

Clearers use matching attributes. Cookie names and TTLs remain unchanged; existing
sessions require no migration. The shared `/` path preserves proxy routing and
existing cleanup; narrowing it would require migrating existing Path=/ cookies.
Lax supports top-level safe email/recovery navigation while withholding authority
on cross-site unsafe requests. Strict could interfere with initial email-linked
navigation; None is unnecessary. Existing pre-upgrade None cookies are still
protected immediately by mandatory Origin enforcement. Names are not changed to
`__Host-` because that would require session/ceremony migration; host-only Secure
production cookies preserve the existing contract without that disruption.
The historical `salesbot_session` cookie is only checked for identity mismatch
and cleared, not issued as account authority. Current salesbot authority is sent
explicitly in headers. Password recovery uses an emailed single-use token, not a
cookie; navigating to its page does not redeem it.

Verification: `npm run test:csrf` exercises actual app middleware/mount ordering,
HTTP CORS/preflight, raw Square SDK signatures, mutation boundary sentinels and
cookie serialization. Account, account-hardening and maintenance integration
suites additionally run real route ceremonies/publishing behind this policy with
disposable MySQL/Redis. Native HTTP tests do not emulate a browser's SameSite
engine; the production Next rewrite smoke verifies header/cookie transport and
existing frontend React tests verify UI ceremony handling. Live TLS, aliases,
network ingress and browser cookie enforcement still require deployment checks.
