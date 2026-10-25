# Blog availability investigation and correction

The historical production incident remains unexplained. No incident-time logs,
response headers, replica identifiers or Cloudflare rules were supplied. A phone
and laptop seeing different results does not establish a caching root cause.
No production requests, deployment, environment changes, database changes or
Redis resets were performed during this investigation.

## Confirmed defects

- The index caught retrieval exceptions and returned ordinary successful UI.
  Such a render is eligible for the Full Route Cache, including its unavailable
  message. Invalid list structures were also silently converted into empty lists.
- The index read BACKEND_INTERNAL_URL directly; post reads validated centralized
  configuration. The index did not log retrieval exceptions.
- Raw HTTP 200 fetch bodies could enter Next's Data Cache before JSON parsing or
  schema validation. Invalid JSON/objects must not displace valid cached data.
- Public GETs consumed the blogCreate policy (100/hour), shared with administrator
  writes, in addition to the list policy. They now use the already configured
  blog read policy (120/minute); lists also retain their 300/minute policy. Write
  limits, required-store gates, authentication and authorization are unchanged.
- Backend route log calls supplied raw error arguments to a logger that only
  accepts allowlisted structured metadata. Useful Prisma categories were lost.

These are demonstrated code defects, not proof of the original outage's cause.
Network failures, deployment skew, rate limits, backend timeouts and caches remain
possible historical explanations.

## Caching contract (installed Next.js 16.2.9)

Both routes render at request time. createBlogReader uses unstable_cache with a
60-second TTL and versioned keys containing the validated backend origin. Only
validated list/post values are cached. Its inner fetch uses no-store to prevent
raw HTTP bodies from being cached before validation; the validated Data Cache
remains enabled. React cache shares a post lookup between page
and metadata within a render.

During stale refresh, Next keeps the validated last successful value if retrieval
throws. Refresh is demand driven, with retries on later stale requests. Recovery
becomes visible after a successful data refresh, not necessarily on the first
request following recovery. The Redis first-page cache's existing 60-second TTL
can add staleness. There is no new Redis cache or process-local fallback cache.

A confirmed post HTTP 404 becomes a cacheable null tombstone and notFound() in
both page and metadata. This allows deleted posts to disappear instead of being
served stale indefinitely. A list-endpoint 404 is an error, never an empty list or
page 404. A legitimate {posts: []} is valid and renders the existing empty state.
An uncached transient failure throws; HTTP 500 is not a successful cached page.
Framework error UI remains generic.

### Runtime rendering and offline builds (October 2026)

Previously /blog was prerendered during `next build`. generateStaticParams also
requested the list and discovered posts were prerendered through both metadata
and page reads. Catching discovery errors did not protect the index or discovered
post renders from backend outages.

Both routes now call the supported `connection()` API before reading blog data.
The post's request-memoized getPost includes this boundary, covering metadata and
page independently. There is no generateStaticParams export and no build-time
slug discovery. Index metadata is static and needs no backend. Configuration is
still centrally validated at build and startup; no URLs, environment variables,
Docker bypasses, or validation exceptions were introduced.

This deliberately trades Full Route Cache/route ISR for runtime HTML rendering.
Each request renders HTML, but unstable_cache still shares validated list and
per-slug data with revalidate: 60. Unlike globally disabling caching, connection
leaves these explicit Data Cache entries intact. Raw HTTP requests stay no-store
so invalid HTTP 200 payloads cannot enter a lower-level fetch cache. Successful
values (including authoritative post 404 tombstones) are cached; thrown retrieval
errors are not. A failed background refresh keeps the last valid value. Cache
entries are local to each instance unless hosting provides shared cache storage;
cold instances or replacement containers have no stale fallback. Cloudflare must
respect the runtime private/no-store response headers rather than force-cache HTML.

`backend/tests/frontend/blog-production.test.cjs` runs the actual production build
with an unreachable synthetic backend, checks the prerender manifest, then starts
Next in production with a disposable API at the same configured origin. It checks
runtime list/post reads, canonical/Open Graph/JSON-LD, cold failures and recovery,
cache hits, failed refresh retention, and deleted-post 404 tombstones using the
unchanged real 60-second interval. It writes the normal frontend/.next output and
must run serially with other builds. Existing UI tests cover administrator controls
and authorization. No test contacts production services.

Supported APIs evaluated: connection (stable since Next 15) excludes subsequent
work from prerendering without invalidating explicit data caches. force-dynamic
or revalidate: 0 route settings also opt out of static output but have broader
fetch defaults; neither is needed. Cache Components/use cache would require a
larger configuration migration and are unnecessary for this fix.
https://nextjs.org/docs/app/api-reference/functions/connection
https://nextjs.org/docs/app/api-reference/functions/unstable_cache

Next implementation inspected: dist/server/lib/patch-fetch.js (raw fetch cache
writes on HTTP 200), dist/server/web/spec-extension/unstable-cache.js (cache writes
only after callback success; stale callback failure returns cachedResponse), and
route response-cache regeneration behavior. Official background:
https://nextjs.org/docs/app/guides/incremental-static-regeneration and
https://nextjs.org/docs/app/guides/self-hosting.

## Failures and diagnostics

404, 401/403, 429, other HTTP failures, 5xx, network errors, timeouts, invalid JSON
and invalid response structures have separate classifications. Only post 404 is
an expected missing lookup. All other failures throw a fixed, safe error. There
are no retries inside one retrieval. Six seconds bounds both headers and body.
A body transport failure is a network error; a JSON syntax error is invalid_json.
Lists require an array of at most 200 valid summaries. Posts require renderable
identity, title, slug, content and dates. No malformed object becomes an empty
successful page, false 404, or invalid metadata/structured data.

Failure-only frontend JSON logs contain event blog_retrieval_failed, layer
frontend, route template, category, status, timeout flag, fixed safe message,
validated-data cache context and revalidation interval. Backend X-Request-ID is
accepted only in UUID form; no slug, URL, request header dump, body, cookie,
credential, arbitrary exception text or stack is explicitly logged. Backend route
logs use category blog_api_failure and allowlisted Prisma error codes; existing
request instrumentation adds its own request ID and response status. This permits
matching frontend API failures to backend request logs. If no response arrived,
requestId is null. Rendering failures outside retrieval remain Next runtime errors.
Normal successful reads add no new logs.

## Backend review

Public GET routes run before the required Redis/authentication gates. Post reads
use a unique slug query and explicit selected fields; missing posts return 404.
The list bounds take to 1–200 and skip to 0–10000, sorts by createdAt/id, caches
first pages only and falls back to MySQL on Redis failure. Existing database
indexes/pagination, write invalidation, SQL pool/connect/socket deadlines and
optional Redis command deadlines remain intact. Frontend cancellation does not
cancel an already running Prisma query; existing backend deadlines bound it.
There is no demonstrated query defect requiring a database or schema change.

## Northflank and Cloudflare

The Docker build uses standalone output. Startup checks enforce the existing
build/runtime configuration contract. Internal backend HTTP remains supported;
public origins retain the existing production HTTPS requirements. No environment
variable or topology change is required. No custom Next cache handler is configured:
Next's memory/disk caches are per container, not shared across replicas. Existing
build-generated content is copied into the image; later refreshes can differ by
replica, and caches may be lost on replacement. Healthy stale data is available
only where that replica has it. There is no cross-replica availability guarantee.

No deployed replica count, ingress timeout, Cloudflare rules export or cache key
configuration exists in the repository. Cloudflare does not cache HTML/JSON by
default, but Cache Rules/Workers can override that:
https://developers.cloudflare.com/cache/concepts/default-cache-behavior/ .
During controlled deployment review, inspect actual rules and preserve Next's
Cache-Control/Vary/RSC behavior; do not force-cache error responses. Correlate
future failures with timestamps, backend request IDs, frontend/backend replica
and image identity, status, Age, CF-Cache-Status, CF-Ray and x-nextjs-cache. Do not
infer a mobile-specific cache rule without evidence.

## Review, rollout and rollback

The code is suitable for review. Complete the Docker-dependent release gate and
any gated database checks in an equipped runner before production deployment.
Use a controlled rollout and verify index, a known post, a missing slug, metadata,
admin controls and sanitized logs on every frontend replica and mobile/desktop.
No deployment or production cache operation was performed here. Existing bad HTML
in an independently configured CDN cache would require a targeted cache operation
during an authorized rollout; a code change alone cannot evict such entries.

Rollback by restoring the previous known-good frontend/backend image revisions,
with matching frontend build/runtime values. Alternatively revert only this
change's files and rebuild using the existing release process. No schema, data,
Redis reset or environment rollback is needed. Reverting the frontend restores
the original caught-error caching risk; capture failure evidence first and avoid
reusing contaminated route/CDN artifacts. Never reset shared Redis for rollback.

## Changed-file inventory

| File | Purpose |
| --- | --- |
| frontend/lib/blogData.cjs | Central validated retrieval, categorized errors, sanitized diagnostics and validated-value cache |
| frontend/app/blog/page.jsx | Use shared reader; propagate failures; preserve list layout and empty state |
| frontend/app/blog/[slug]/page.jsx | Use shared reader for runtime page/metadata, request memoization and genuine not-found handling |
| backend/app.cjs | Separate public blog reads from administrator write rate allowance |
| backend/routes/blog.route.cjs | Structured post failure logs with safe Prisma code and correct status |
| backend/routes/list.route.cjs | Structured list failure logs with safe Prisma code |
| backend/tests/frontend/blog-reliability.test.cjs | Retrieval successes, failures, deadlines, structures, origins and log sanitization |
| backend/tests/frontend/maintenance-ui.test.cjs | Update cache test boundary; require failure propagation; preserve canonical and existing controls checks |
| backend/tests/frontend/account-ui.test.cjs | Support shared cache reader in the existing post/admin-controls test without removing assertions |
| backend/tests/operations/blog-read.test.cjs | Public API query/status/error-log regressions with mocked stores |
| backend/tests/operations/http.test.cjs | Require the dedicated public read policy while retaining denial/readiness assertions |
| backend/tests/operations/frontend.production.test.cjs | Actual Next production cache/control-route/recovery/SEO/deletion verification |
| backend/docs/blog-reliability.md | Investigation, cache contract, operational observations, verification and rollback record |

## Verification performed

Commands below ran from the repository root. Final results supersede initial
sandbox socket/subprocess failures, which were rerun outside the sandbox.
Dependencies were installed with npm ci --ignore-scripts; Prisma client generation
used npm run prisma:generate --workspace backend. No dependency manifest or lock
file was changed. The install reported 19 existing dependency advisories; no
unrelated dependency updates or audit fixes were attempted.

| Exact command | Final result |
| --- | --- |
| node --test --test-isolation=none backend/tests/frontend/blog-reliability.test.cjs backend/tests/frontend/maintenance-ui.test.cjs | 28 passed, 0 failed, 0 skipped |
| npm test --workspace frontend | 106 passed, 0 failed, 0 skipped |
| node --test --test-concurrency=1 backend/tests/operations/blog-read.test.cjs backend/tests/operations/http.test.cjs backend/tests/security/blog-authorization.test.cjs backend/tests/maintenance/pagination.test.cjs | 55 passed, 0 failed, 0 skipped |
| npm test --workspace backend | 627 passed, 0 failed, 20 skipped |
| OPERATIONS_FRONTEND=1 node --test --test-isolation=none backend/tests/operations/frontend.production.test.cjs | 1 production integration scenario passed, 0 failed, 0 skipped |
| npm run lint --workspace frontend | Passed |
| npm run lint --workspace backend | Passed |
| node /tmp/uw-blog-build.cjs | Passed: executes npm run build --workspace frontend in a clean temporary source copy with disposable local API and synthetic production inputs, original 60-second intervals |
| npm run test:release --workspace backend | 125 passed, 0 failed, 1 skipped (disposable database migration rehearsal) |
| npm run verify:release | Blocked: Docker CLI unavailable (ENOENT); image build, container startup, layer scan and Docker-backed migration checks not performed |
| git diff --check | Passed |

The temporary build wrapper uses existing cleanContext/startBlogFixture/run
helpers, copies installed dependencies into the clean context, runs the build with
fixture.env, and removes its own temporary context/API afterward. It excludes
local .env files and cannot query production blog data. The integration similarly
uses isolated source, synthetic backend data and actual installed Next.js.

The full backend suite's 20 skips include gated MySQL/Redis account, payment,
billing, publishing/pagination, migration, Redis lifecycle and security checks,
one Docker check, and the opt-in production frontend check. The last was run
separately and passed. Actual MySQL/Redis integration was not run; route/query
contracts were verified using mocked stores and real disposable HTTP servers.
Docker release verification remains required before deployment approval.

### Offline-build regression verification

On Node 24.21.0 with installed Next 16.2.9:

- `npm test --workspace frontend`: 107 passed, zero failures/skips. Includes the
  actual `scripts/build.cjs` production build with the backend port closed and
  production Next HTTP tests with unchanged 60-second caching. Browser and bot
  requests both return HTTP 404 after deletion; never-existing browser requests
  also return HTTP 404.
- `npm run verify --workspace backend`: lint passed; 627 tests passed, 20 skipped
  because disposable MySQL/Redis services or optional integration flags were absent.
- `npm run lint --workspace frontend` and `npm run lint --workspace backend`: passed.
- `git diff --check`: passed.
- `npm run verify:release`: unavailable at its Docker prerequisite (`ENOENT`);
  no Docker image build or container smoke test was possible on this runner.

Northflank still needs the existing valid build arguments and matching runtime
configuration. Blog backend reachability is required only at runtime for cold
reads/refreshes. The Docker build's `npm run build` no longer requires blog API
availability. No deployment, production environment/database changes, Redis
resets, commits, or pushes were performed.
