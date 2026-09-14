# Production operational resilience

## Health and termination

`GET /health` is liveness: a responsive process returns 200 without touching any dependency. `GET /ready` returns 200 only after the listener has started, before draining, and after concurrent `SELECT 1` and Redis `PING` probes succeed. Each probe has a 1.5-second caller deadline; failures return 503 with only dependency categories. Responses are not cached. Configuration validation remains the existing startup prerequisite. A dependency outage does not terminate the process: readiness stays false and later probes can recover.

The backend Docker health check deliberately uses readiness. Configure deployment traffic readiness against `/ready` and process liveness against `/health` where separate probes are supported. Docker unhealthy status alone does not establish any particular Northflank routing behavior; operators must verify deployment probe/routing settings. Set the platform termination grace period to at least 50 seconds.

SIGTERM/SIGINT first mark draining (readiness 503 and new application traffic rejected), then stop the payment worker from claiming new work and close the HTTP listener. HTTP requests get up to five seconds to finish before remaining connections close. The existing payment stop contract and all in-flight payment service operations are awaited before Prisma disconnect and Redis close, even if their HTTP clients have disconnected. New payment service calls are rejected after draining starts. Each store cleanup gets two seconds; the entire shutdown gets 45 seconds. Repeated signals share one shutdown operation. If the worker hangs, forced exit does not disconnect stores underneath it first; existing durable payment attempts, fencing, and reconciliation remain responsible for uncertain external outcomes after restart. No new generic payment retry is introduced.

## Redis and dependency deadlines

`lib/redis.cjs` owns the production connection. Concurrent callers share initialization; only `isReady` clients are returned. Connect and command waits have two-second deadlines, offline queuing and automatic reconnect/replay are disabled, and timed-out connections are destroyed. A later caller may establish a fresh connection. A timed-out write may have executed, so security callers fail closed rather than assuming failure means no mutation. Shutdown closes this actual client and prevents reconnection. Older unwired client modules remain deferred cleanup.

Sessions, OTP, security-sensitive rate limits, salesbot identity and AI budgets require Redis. Their established denial/unavailability behavior is unchanged. Public blog reads bypass the security Redis gate but retain their existing distributed rate limits (`blogCreate`, plus `list` for lists) and those public policies' existing fail-open behavior on Redis outage. Only the first list page is optionally cached (one fixed key, 60-second TTL); other offsets are uncached. Cache errors fall back to MySQL and are logged by category. Security-required limiters are not relaxed.

MySQL engine connection and pool waits are three seconds; socket I/O is ten seconds. Readiness and sitemap additionally bound their callers. Existing explicit payment/capture transaction contracts remain authoritative.

reCAPTCHA uses five seconds. OTP, recovery and capture email use ten seconds; payment receipt delivery retains 30 seconds. Resend signals cover body consumption. OpenAI uses ten seconds with zero SDK retries. Square retains 30 seconds with zero retries and the existing stable idempotency/reconciliation state machine. A shared fetch boundary keeps the deadline active through full response-body consumption for SDKs that clear their timer at headers. Cancellation listeners and timers are removed on completion. There are no new automatic retries for side effects.

Server-rendered blog fetches and the public sitemap proxy use six seconds. Chat network calls use 15 seconds and component disposal aborts pending initialization/network work. Puzzle workers terminate on success, errors, message errors, cancellation or the ten-second deadline. The challenge protocol is unchanged.

## Observability and document headers

Request instrumentation runs before CORS, parsers, webhooks and routes. It generates a server UUID (inbound IDs are ignored), exposes `req.id` and `X-Request-ID`, and emits one completion record on finish/close. Async request context carries the same ID into handler/integration error logs without changing protected payment logic. Records distinguish complete, slow, failed and aborted requests. Paths use route templates, never raw queries or reset-token paths.

Logs are JSON with timestamps and configured error/warn/info/debug levels. Only classified scalar fields and a bounded validated source-location list are retained; error messages, full stacks, arbitrary nested objects, headers and provider payloads are discarded. Integration callers must use static event messages and explicitly classified identifiers. Do not interpolate secrets into log messages. Existing Square payload allowlisting is retained and emitted as metadata.

Fatal listener errors, unhandled rejections and uncaught exceptions use the same bounded drain but retain a nonzero exit status, including when an ordinary signal has already started shutdown.

Next applies CSP, DENY framing, nosniff, strict-origin referrer policy, restricted browser permissions and production HSTS (one year, no preload or includeSubDomains). The CSP permits only the current same-origin assets, reCAPTCHA, Google fonts and documented Square card integration origins. The Square Sentry origin is SDK-required traffic, not a new monitoring integration. See [Square's CSP contract](https://developer.squareup.com/docs/web-payments/content-security-policy).

Inline scripts/styles remain allowed deliberately because existing statically rendered/ISR Next documents embed hydration scripts and use inline styles. Per-request nonces would require changing that rendering architecture; that is not included here. Production does not allow unsafe-eval, unrestricted origins or framing. Sanitized blog HTML and safe JSON-LD serialization remain essential. Cloudflare is not relied upon to add these headers. Live provider/browser payment validation is separate from local fake-provider verification.

## Publishing and sitemap consistency

Apply the additive `20260914000000_blog_operations` migration through the existing guarded migration workflow before deploying. MySQL remains authoritative. Blog create/edit/delete responses remain successful when post-commit cache invalidation fails. Invalidation targets the single list key; failures are logged. A racing cache fill or failed invalidation can leave list data stale for at most its 60-second Redis TTL (Next list ISR adds its existing revalidation interval and can retain stale data during backend outage).

Create requires a UUID v4 `requestId`. `(authorId, requestId)` uniquely identifies an immutable payload and original response, atomically recorded with the article. Concurrent/lost-response retries replay that result; changed payloads conflict. The record survives article editing/deletion, so retry cannot recreate deleted content. The browser retains its pending intent in sessionStorage and restores it after reload; retry the original intent until the result is confirmed. A definite validation error permits correction. Do not delete operation records while clients may replay them.

Edit requires the integer `version` read with the article. An atomic conditional update increments it; stale/concurrent losers receive 409 and must reload. Cache invalidation follows successful writes only. Delete uses truthful committed-write semantics.

The public `/sitemap.xml` is a dynamic Next proxy to the sole backend XML generator. The disconnected public file is removed. All BlogPost rows are published in the current schema; no nonexistent published field is queried. The generator uses validated `FRONTEND_URL`, includes static public pages and current blog slugs, encodes URL segments and escapes XML. Configure `FRONTEND_URL` and `NEXT_PUBLIC_SITE_URL` to the same canonical production origin. Neither layer caches sitemap output: each successful request sees current committed database state, including publication and deletion; Redis is irrelevant. MySQL/proxy failure returns 503 with no stale XML.

## Verification

`npm run test:operations` runs the focused checks. Set `OPERATIONS_TEST_DATABASE_URL=mysql://root@localhost/operations_test?socket=/tmp/commit4-mysql/mysql.sock`, `SECURITY_TEST_REDIS_SOCKET=/tmp/commit3-security/redis.sock`, and `OPERATIONS_FRONTEND=1` to enable real disposable-store tests and the real production Next build/HTTP checks. Never point these at production. The test fixture uses synthetic provider inputs; SDK requests are replaced at the network boundary. The existing release verifier remains Docker-required and is not replaced by native testing.
