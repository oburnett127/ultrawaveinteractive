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

Both routes retain 60-second ISR. createBlogReader uses unstable_cache with a
60-second TTL and versioned keys containing the validated backend origin. Only
validated list/post values are cached. Its inner fetch uses no-store to prevent
raw HTTP bodies from being cached before validation; this does not disable page
ISR or the validated Data Cache. React cache shares a post lookup between page
and metadata within a render.

During stale refresh, Next keeps the validated last successful value if retrieval
throws; its unstable_cache implementation returns that value on failed refresh.
Next can regenerate healthy HTML using that stale value. Full Route Cache
revalidation also retains existing HTML if rendering throws. Refresh is demand
driven, with retries on later stale requests. Recovery becomes visible after a
successful data and route regeneration, not necessarily on the first request
following recovery. The Redis first-page cache's existing 60-second TTL can add
staleness. There is no new Redis cache or process-local fallback cache.

A confirmed post HTTP 404 becomes a cacheable null tombstone and notFound() in
both page and metadata. This allows deleted posts to disappear instead of being
served stale indefinitely. A list-endpoint 404 is an error, never an empty list or
page 404. A legitimate {posts: []} is valid and renders the existing empty state.
An uncached transient failure throws; the production integration verifies HTTP
500 without s-maxage and subsequent recovery. Framework error UI remains generic.
A build without healthy blog data can fail at index prerendering, preventing a
bad successful build; optional static slug discovery may return [] after logging,
since dynamicParams still permits runtime generation.

The production integration builds a clean disposable copy with one-second cache
intervals, leaving production's 60 seconds unchanged. It exercises successful
listing/posts, canonical/Open Graph/JSON-LD output, HTTP 503, invalid JSON,
malformed objects, stale retention, cold failures, recovery, deletion and empty
lists. A temporary control route reproduces the old caught-error behavior and
checks that its unavailable HTML becomes a cache HIT with HTTP 200.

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
| frontend/app/blog/[slug]/page.jsx | Use shared reader for page/metadata/discovery, request memoization and genuine not-found handling |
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
