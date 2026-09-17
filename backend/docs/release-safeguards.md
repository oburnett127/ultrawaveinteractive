# Production release safeguards (Commit 5)

## Supported runtime and repository topology

Use Node **24.x**, currently **24.21.0**, in development, CI, builds and production.
`.nvmrc` pins that patch; all three package engine contracts are `24.x`.
The official images are `node:24.21.0-bookworm` (builders/release job) and
`node:24.21.0-bookworm-slim` (application runtimes), preserving Debian.
Review/pin newer supported 24.x security patches deliberately. References:
[Node release](https://nodejs.org/en/blog/release/v24.21.0),
[official image variants](https://github.com/nodejs/docker-node).
No application dependency major upgrade was needed. The shared root lockfile is
canonical; there are no backend/frontend lockfiles. Install from repository root:

```sh
npm ci --no-audit --no-fund
npm run prisma:generate --workspace backend
```

Both Dockerfiles require the **repository root** as context. Backend starts with
`node backend/server.cjs`; frontend standalone starts through
`node scripts/start.cjs --standalone` in `/app/frontend`. `npm start` in backend
uses the same server; frontend `npm start` validates and invokes Next start.
Northflank is mentioned in the repository, but no exported Northflank deployment
manifest proves the live platform settings. Operators must check build context,
Dockerfile/target, injected settings and actual release/start commands there.

## Automated verification

On a fresh Linux checkout with Node 24 and Docker/BuildKit, run from root:

```sh
npm ci --no-audit --no-fund
npm run verify:release
```

This is verification, **not deployment**. It fails if Docker is missing or the
fixed disposable socket directories already exist. It creates MySQL 8.4.11 and
Redis 8.0.5 containers with no published ports on a private Docker network,
rehearses migrations, runs both linters and all suites, builds Next with a local
empty-blog fixture, and builds backend, frontend and migration images without
cache. It inspects non-root users and saved image layers/configuration for
synthetic secret markers. It migrates an empty smoke database with the migration
image, checks backend `/health`, `/ready`, anonymous `/api/auth/me`, frontend `/`,
and invalid-config process exits. Runtime containers have no external egress;
no production provider credentials, emails, payments or production databases are
used. Containers/images and temporary source/sentinel directories are cleaned in
`finally`; interrupted/killed runs may require cleanup of their `uw-release-*`
resources. Existing services are never adopted or deleted automatically.

The workflow `.github/workflows/production-quality.yml` runs this command on pull
requests and pushes to main, with `contents: read` and no persisted checkout
credentials. There are no deployment, registry push, secret-store or CD actions.
A failed lint/test/build step fails the gate; errors are not swallowed. An
operator must configure branch protection to require this check; repository YAML
alone cannot enforce that policy.

### Current verification limits (2026-09-13)

The gate is **not green**: backend lint detects two pre-existing
`passesGuardrail` declarations in `routes/salesbot.route.cjs` (lines 417 and 544).
Resolving which guardrail behavior should remain belongs to the explicitly
deferred salesbot work. The correctness rule remains enabled and CI fails on
this error. Frontend lint also reports an existing non-fatal missing
`getSalesbotToken` hook dependency in `components/SalesChatbot.jsx`.

Local verification used a clean source snapshot, Node 24.21.0, disposable MySQL
8.4.11 and Redis 8.0.5. Configuration, migration rehearsals, security/account/
payment regressions, frontend tests and the production Next build passed.
Standalone frontend homepage/API-rewrite smoke and the backend production-only
dependency import, native bcrypt and Prisma query checks passed. Docker is not
installed locally: context/image-layer tests, actual image builds and container
smokes remain unexecuted. The Docker-capable CI command requires those checks,
but it cannot reach them until the out-of-scope lint blocker is resolved. Native
checks are not evidence that either Docker image has built successfully.

Faster commands (run in the named workspace) are:

| Workspace | Commands |
| --- | --- |
| backend | `npm run lint`, `npm run test:hardening`, `npm run test:security`, `npm run test:account`, `npm run test:payment`, `npm run test:release`, `npm test`, `npm run verify` |
| frontend | `npm run lint`, `npm test`, `npm run build`, `npm run verify` |
| root | `npm run verify` composes both workspace verify scripts; integration environments must already exist |

Backend `npm test` includes hardening, security, account, payment and release
folders, serially. Frontend `npm test` runs the real React DOM/jsdom tests stored
in backend/tests/frontend. jsdom is now a locked dev dependency; tests resolve
Next SWC through the frontend workspace rather than assuming npm's hoisting.

Normal tests may explicitly skip missing disposable services; this is not a
complete release pass. The Docker gate supplies every integration setting and
requires Docker. It uses these isolated connection contracts:

```sh
export SECURITY_TEST_REDIS_SOCKET=/tmp/commit3-security/redis.sock
export ACCOUNT_TEST_DATABASE_URL='mysql://root@localhost/account_security_test?socket=/tmp/commit4-mysql/mysql.sock'
export PAYMENT_TEST_DATABASE_URL='mysql://root@localhost/payment_integrity_test?socket=/tmp/commit4-mysql/mysql.sock'
export RELEASE_TEST_DATABASE_URL='mysql://root@localhost/release_safeguards_test?socket=/tmp/commit4-mysql/mysql.sock'
```

Use fresh databases for a complete payment run: its worker tests share fixtures.
`test:payment` now explicitly serializes them. Rehearsal creates/drops only
randomly suffixed `release_safeguards_test_*` databases; it rejects other base
names, remote production hosts and unexpected sockets. Regression fixture
schemas are initialized with the guarded migration command, not production
credentials or schema changes. The local mock frontend build helper is
`node backend/scripts/build-frontend-fixture.cjs` from root, on a clean source
checkout without local env files. Its output is **test-only**, not a deployment
artifact: it bakes synthetic public IDs and a disposable blog origin.

### Lint contract

Both workspaces use committed `eslint.config.cjs` and direct `eslint .` (ESLint
10); no legacy config or `next lint` remains active. Backend checks identifiers,
assignments, duplicate declarations, unreachable code and reliable control-flow
errors without formatting/unused-code churn. Generated/vendor output is ignored;
only the unwired manual secret generator and Redis probe are excluded from source
lint. Active CJS, other JS, scripts and tests are covered. The Redis shutdown
helper's missing logger import is repaired.

Frontend uses native JS/JSX parsing with the official Next core-web-vitals rules,
React recommended/JSX-runtime rules and the full React hooks recommended rules.
It does not use TypeScript. PropTypes enforcement is omitted as in Next's preset;
there are no new blanket hook suppressions. Existing payment effect dependency
suppressions retain their documented customer-scoped contract. Narrow lint fixes
use promise completion for auth inspection, keyed blog form state, an external
store subscription for theme state, escaped JSX text, and cancelable queued
payment storage restoration plus copied intent records. Payment identities,
replay semantics, state guards and HTTP contracts are unchanged.

## Backend startup configuration

`lib/startupConfig.cjs` is a pure, independently testable validator. `server.cjs`
runs it **before importing app.cjs, constructing HTTP, or importing/starting the
payment worker**. Failure prints only the setting and sanitized reason, then
exits 1. Production never loads backend `.env`; development/test may load it.
`npm run config:check` from backend uses the same validator without providers,
background work or a listener. Validation does not prove provider connectivity,
DNS, credentials' actual validity, backup readiness or platform network policy.

Required in the current application (all relevant routes are always mounted):

| Setting | Contract / active purpose |
| --- | --- |
| NODE_ENV | Exactly production, development, or test; no implicit environment |
| DATABASE_URL | MySQL URL selecting a user and database; no production loopback/socket |
| REDIS_URL | redis:// or rediss:// URL, optional numeric DB; no query parameters/production loopback |
| JWT_SECRET | At least 32 bytes; generate independent random secret material |
| PAYMENT_DATA_KEY | Exactly 64 hex characters; retain the existing Commit 2 key, never regenerate it on rollout |
| RECAPTCHA_SECRET_KEY | Nonempty secret |
| RECAPTCHA_ALLOWED_HOSTNAMES | Comma-separated exact lowercase DNS hosts, no wildcard/scheme/port; include FRONTEND_URL host; no production local/IP hosts |
| RESEND_API_KEY | Required by OTP, recovery, receipts, contact and lead mail |
| EMAIL_FROM | Bare mailbox used by contact/lead mail |
| SALES_TEAM_EMAIL | Bare destination mailbox for contact/lead mail |
| SQUARE_ACCESS_TOKEN | Production Square token; existing SDK uses production |
| SQUARE_WEBHOOK_SIGNATURE_KEY | Signature secret for the fixed production webhook URL |
| FRONTEND_URL | Canonical recovery-link and CORS/CSRF browser origin; must equal NEXT_PUBLIC_SITE_URL. Select https://ultrawaveinteractive.com or https://www.ultrawaveinteractive.com; only the selected origin is trusted |
| OPENAI_API_KEY | Required because the salesbot route is always mounted; no conversation redesign here |
| LEADS_API_TOKEN | Required by the always-mounted leads endpoint |

There are **no new feature switches**. OPENAI_MODEL is additionally required
when any existing AI cost cap is nonzero, and must be present in the existing
pricing table (currently gpt-4o-mini); otherwise the limiter and route defaults
disagree. This validates configuration without changing accounting. Square location/application IDs are frontend public
inputs, not unused backend requirements. Resend sender-domain ownership must be
verified by the operator. OTP and immutable receipt templates still use the fixed
`no-reply@auth.ultrawaveinteractive.com` sender; the optional recovery sender is
`RESEND_FROM_EMAIL` (bare mailbox or `Display Name <mailbox>`), with that same
existing default. This commit does not alter encrypted receipt payloads.

Optional/defaulted settings:

| Setting | Default / constraints |
| --- | --- |
| PORT | 8080; integer 1–65535 |
| RECAPTCHA_MIN_SCORE | 0.5; decimal 0.5–1 |
| RESEND_FROM_EMAIL | Existing recovery sender above |
| OPENAI_MODEL | Existing route default gpt-4o-mini; nonempty if set |
| LOG_LEVEL | info; Winston error/warn/info/http/verbose/debug/silly |
| SLOW_REQUEST_MS | 1000; integer 1–300000 |
| CSP_REPORT_ONLY | true; exactly true/false (backend header behavior only) |
| AI_COST_TTL_SECONDS | 90000; integer 86400–604800 |
| AI_DAILY_BUDGET_CENTS, AI_IP_DAILY_BUDGET_CENTS, AI_USER_DAILY_BUDGET_CENTS | 0 disables the respective existing cap; integer 0–100000000; accounting redesign is deferred |
| RL_<POLICY>_LIMIT / RL_<POLICY>_WINDOW | Existing app.cjs defaults; positive integer limit ≤10000 / seconds ≤604800; unknown RL_ settings rejected |

Policies: LOGIN, LOGOUT, AUTHME, OTPSTATUS, OTPINIT, OTPSEND, OTPVERIFY, CONTACT,
LEADS, SALESBOT, SALESBOTINIT, BLOGCREATE, PAYMENT, BLOG, LIST, REGISTER,
CHANGEPASSWORD, AUTHSTATUS, FORGOTPASSWORDEMAIL, FORGOTPASSWORDIP, RESETPASSWORDIP.
BLOG and AUTHSTATUS are retained app policy declarations even where another
canonical route/policy handles traffic. APP_VERSION only belongs to the unmounted
legacy health router, not the active `/health` contract. No new readiness or
Redis lifecycle guarantees are claimed.

Redis authentication/TLS needs depend on the actual private service topology;
`redis://` is permitted on a restricted private network and `rediss://` selects
TLS. The active security Redis client consumes REDIS_URL directly. Do not deploy
plaintext/publicly reachable datastore connections. URL validation cannot prove
network isolation or trusted certificates. JWT secret/key shape checks cannot
prove randomness or that a fake example has been replaced.

The proxy contract remains **one trusted immediate hop**. Ingress must sanitize
forwarded headers and prevent direct-origin bypass, as specified in
[immediate containment](immediate-containment.md). Production CORS now excludes
localhost. M12 subsequently selects only the validated FRONTEND_URL origin
for both CORS and browser CSRF enforcement; see the browser origin and cookie
contract in [account management](account-management.md#browser-origin-and-cookie-contract-m12). TRUST_PROXY, CORS_ORIGIN, REDIS_HOST/PORT/PASSWORD/USE_TLS and
SQUARE_VERSION are rejected as obsolete knobs, rather than silently ignored.

Examples remove unused SESSION_SECRET, NEXTAUTH_*, SMTP_*, MAIL_FROM_*,
CONTACT_TO_EMAIL, CONTACT_RECEIVER_EMAIL, INTERNAL_API_TOKEN and REVALIDATE_SECRET.
Historical unused helpers remain untouched; settings for unmounted routes are
not release requirements. Local env contents were not copied into these examples.

## Frontend configuration

Build and runtime require BACKEND_INTERNAL_URL (a private HTTP(S) origin without
credentials/path/query), NEXT_PUBLIC_SITE_URL (public HTTPS origin), and the three
public IDs NEXT_PUBLIC_RECAPTCHA_SITE_KEY, NEXT_PUBLIC_SQUARE_APPLICATION_ID,
NEXT_PUBLIC_SQUARE_LOCATION_ID. No production localhost fallback is allowed.
Development has explicit localhost defaults. These public IDs are intended for
browsers; never use provider secret keys. Unknown NEXT_PUBLIC_* settings are
rejected. NEXT_PUBLIC_BACKEND_URL, NEXT_PUBLIC_API_URL, NEXT_PUBLIC_API_BASE_URL
and NEXT_PUBLIC_ENV are obsolete and rejected. Backend-only secrets have no
place in the frontend environment or build arguments.

`BACKEND_INTERNAL_URL` drives both the server-side blog reads and Next's `/api`
rewrite. The browser uses relative `/api`, not a separately configurable public
backend URL. Build validation occurs before Next compilation; the same validated
public values and origin are saved under `.next/release-config.json`. Start
checks the runtime values against that artifact because Next embeds public values
and rewrites at build time. A mismatched promoted image must be rebuilt. Supply
all five settings at runtime; do not expect build ARGs to persist into the runner.
Local env files with obsolete settings now correctly cause a failed build;
update them privately. Optional ANALYZE=true controls the existing analyzer;
NEXT_TELEMETRY_DISABLED=1 disables Next telemetry. No NextAuth/SMTP frontend
configuration is active.

## Migration guard and operator procedure (H12)

The schema remains at repository-root `prisma/schema.prisma`; **all 26 historical
migration SQL files, including both Commit 2 migrations, are unchanged**.
Canonical working directory for schema operations is backend:

```sh
cd backend
npm run prisma:generate
npm run prisma:migrate
```

The equivalent root commands use `--workspace backend`. CI uses those same npm
scripts. The migration script itself runs the guard before invoking Prisma, so
`npm --ignore-scripts` does not bypass it. The `migration` Docker target starts
that identical wrapper, retaining Prisma CLI/dev tooling separately from the
minimal application runtime. Build it from root with:

```sh
docker build --target migration -f backend/Dockerfile -t ultrawave-migration .
```

The app dependency stage omits both dev and optional dependencies: Prisma's CLI
is an optional peer of its client and otherwise survives `--omit=dev`. The
generated Prisma client/native query engine and bcrypt remain functional; the
Docker gate checks that CLI/lint/test tooling is absent from the backend runtime.

Inject only the intended DATABASE_URL into the release job. Client generation
belongs in the image build; `npm start` does not migrate. The guard reads schema
metadata and migration bookkeeping, never user rows, secrets or migration logs.

* A truly empty database (including an empty ledger with no application tables)
  may run the full historical chain. Real MySQL rehearsal proves this clean path
  reaches current schema; a second deployment is a no-op.
* Beyond the dangerous migration, require one completed non-rolled-back record,
  no unresolved active migration, integer User.id and Payment.userId, passwordHash,
  absence of hashedPassword, and the Payment→User foreign key. Older explicitly
  rolled-back attempts may precede success. Normal pending forward migrations
  remain allowed. Prisma owns checksum compatibility; there is no home-grown
  checksum comparison.
* Populated predecessor or unexplained existing schema with no successful
  evidence fails closed. There is no automatic conversion, baseline or copy of
  hashedPassword here.
* Failed, unfinished, contradictory or ambiguous state fails closed. Completed
  ledger entries alone cannot bless a partially restored predecessor schema.

Before any production schema deployment, operators must establish a restorable
backup, rehearse restoration, preserve the matching PAYMENT_DATA_KEY and verify
the exact target database/ledger. The repository cannot prove production backup
quality or migration state. Restrict schema changes to a single release operator
and prevent concurrent DDL/writes across inspection and deployment; the guard
is not a distributed schema lock.

Inspect the ledger privately, without dumping its potentially sensitive logs:

```sql
SELECT migration_name, checksum, started_at, finished_at, rolled_back_at,
       applied_steps_count
FROM _prisma_migrations ORDER BY started_at;
```

Inspect User/Payment column types, indexes and foreign keys through
information_schema. If the dangerous migration is pending, or any statement
failed, keep the release stopped and inspect which DDL statements committed.
MySQL multi-statement migration DDL is not one rollback unit: retrying blindly
can destroy more data or fail on already-applied steps. Plan and rehearse a
separate data-preserving manual procedure on an isolated restored copy, including
hash preservation and explicit ID/relationship mapping. Reconcile Prisma history
only after the operator has proved actual schema/data state. Do not mark a
migration applied merely to pass this guard. Do not edit historical SQL after
application: that creates migration-history/checksum divergence and does not
repair previously lost data.

Direct manual `prisma migrate deploy` remains technically possible. This wrapper
cannot constrain an operator with database/CLI access. Documentation, CI and the
platform release-job command must use the guarded path; verify Northflank's
actual configuration rather than assuming npm protects every possible command.

## Release order and platform prerequisites

1. Use the supported Node patch and a clean checkout; install with the root lock.
2. Pass the disposable release gate above, including both image builds/smokes.
3. Build actual deployment images using reviewed production public configuration;
   test-fixture images are not deployable artifacts.
4. Run backend `npm run config:check` with intended production secret injection;
   verify provider domains/credentials, origins, proxy behavior and datastore
   connectivity privately. Do not print the secret environment.
5. Establish backup/restore readiness and inspect the actual migration history.
6. Follow the **[Commit 2 payment cutover procedure](payment-integrity.md#deployment-cutover-runbook-legacy-implementation-to-commit-2)**
   in full: gate payment/webhook traffic, drain/stop old writers/workers, run the
   guarded migration job at its specified point, inspect history/schema, and
   release traffic only after its recovery/validation gates. Do not substitute
   a generic rolling deployment or run old/new workers together.
7. Perform controlled startup and `/health`, `/ready`, authentication and frontend
   smoke checks. Existing readiness only establishes its documented Redis check;
   it is not a complete MySQL/payment/provider readiness guarantee.

Recursive `.dockerignore` blocks .env variants at root, backend, frontend and
nested directories (only exact .env.example is allowed), .npmrc, .netrc, *.pem,
*.key and generated/vendor artifacts. The scratch-context test asks Docker to
COPY synthetic files and checks its exported filesystem. The full gate then
builds real images from a clean source snapshot containing unique synthetic env
sentinels and scans every saved image layer/configuration. No real local secrets
are used. These tests say nothing about previously published images/caches;
retain Commit 1's incident/exposure procedures for historical artifacts.

Deferred work remains salesbot/contact/lead integrity, M11 enumeration/lockout,
M12 broader CSRF/CORS, readiness/Redis lifecycle/shutdown, broad deadlines,
observability, CSP/document headers, blog concurrency/navigation and later
operational hardening. No new schema migration or deployment automation is part
of this commit.

### Paired production-origin validation (M12 final review)

Independent service startup validators cannot inspect another deployed service's
injected settings. Before production release, run `npm run config:deployment`
from backend in the full release checkout, supplying both services' **actual
intended** environment settings together (NODE_ENV=production). This performs
both existing validators and rejects contradictory FRONTEND_URL and
NEXT_PUBLIC_SITE_URL origins, including an apex/www mismatch. It also validates
BACKEND_INTERNAL_URL through the existing frontend origin contract. It loads no
local dotenv files, opens no provider connections and prints no secret values.
The command needs the frontend configuration module in the full checkout; it is
not a command for the minimal backend runtime image.

`lib/deploymentConfig.cjs` also accepts separate backend/frontend environment
objects for release automation. The Docker release verifier invokes it for its
synthetic fixture. This synthetic check does not validate the live deployment.
Use the same reviewed values for service injection and frontend build; Next's
existing build/runtime artifact comparison still rejects changed rewrite/public
settings at start. Independently verify that BACKEND_INTERNAL_URL reaches the
intended backend, alias redirects preserve the fixed Square callback contract,
proxy headers/cookies survive, and direct-origin ingress is restricted. Source
validation does not prove Cloudflare/Northflank settings, DNS, TLS or connectivity.
