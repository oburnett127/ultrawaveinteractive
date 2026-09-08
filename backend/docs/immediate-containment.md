# Immediate containment: deployment and exposure verification

This change covers H01, H02, H10, H12, and the sensitive-logging portion of M17.
It does not repair payment retries/webhook reconciliation, authentication,
rate-limit algorithms, or the other audit findings. No credential rotation or
production data mutation is performed by these changes or their tests.

## Build context and JSON-LD containment

Both Dockerfiles require the repository root as their build context:

```sh
docker build -f backend/Dockerfile .
docker build -f frontend/Dockerfile .
```

Supply the existing frontend public build arguments through the deployment
platform, and backend secrets through runtime secret/environment injection.
The root `.dockerignore` excludes `.env*` recursively and permits only exact
`.env.example` examples. Examples must contain placeholders, never credentials.
Do not add Dockerfile-specific ignore files or alternate build contexts without
carrying forward and testing this policy. Do not copy secrets under alternative
filenames or use secret-valued ARG/ENV instructions; filename exclusion cannot
detect those cases.

Blog JSON-LD escapes every `<` as the JSON escape `\u003c`, including nested
strings. JSON values and ordinary React title rendering remain unchanged.
Existing article HTML sanitizers and article rendering have not been altered.
Deploy the new frontend and invalidate/revalidate cached blog HTML at Next/ISR
and the CDN so previously rendered vulnerable script elements are not served.

## Proxy trust: required infrastructure verification

All backend IP helpers now derive from Express `req.ip` (socket fallback only).
`CF-Connecting-IP` and leftmost raw XFF are not independently trusted. The
existing `trust proxy: 1` is retained because repository code does not prove a
different production topology. Protocol normalization retains its pre-containment behavior.
Cloudflare metadata attached to requests remains unverified diagnostic data.

**A directly reachable origin with `trust proxy: 1` can still trust an attacker’s
single X-Forwarded-For value. This change does not authenticate the proxy.**

Before rollout, an infrastructure operator must:

1. Identify every path: Cloudflare -> frontend/platform ingress -> Next `/api`
   rewrite -> backend ingress, plus direct backend hostnames, platform default
   domains, load-balancer addresses, IPv4/IPv6 origins, and any alternate path.
   Record which hop sets/appends/strips XFF and X-Forwarded-Proto. The repository
   does not establish that Cloudflare is the immediate backend peer.
2. From controlled external clients, verify whether the origin accepts requests
   around Cloudflare, including requests using the public Host header and TLS
   SNI. Test both frontend and backend origin/default hostnames. A proxied DNS
   record by itself is not an ingress restriction.
3. Restrict public origin ingress at the platform/firewall to the actual trusted
   path. Depending on the deployment, use private service networking, validated
   origin authentication/mTLS, or maintained source-network restrictions. Ensure
   legitimate Next-to-backend traffic still works; do not blindly apply only
   Cloudflare IP ranges if the immediate peer is Next/platform ingress.
4. Verify the immediate trusted proxy sanitizes or correctly appends forwarding
   headers. Send controlled requests with spoofed CF-Connecting-IP and with
   single/multiple XFF values. Confirm the derived backend IP is stable and
   appropriate for known clients, including IPv6, rather than the spoofed value
   or one shared platform IP for all visitors. Use a restricted staging probe or
   private platform diagnostics, not a public debug-IP endpoint.
5. If multiple/variable-length paths require a different trust policy, establish
   trusted addresses/networks and verify that change separately. Do not increase
   the hop count speculatively or set trust proxy to true.
6. Exercise login -> OTP and normal contact/chat traffic through each allowed
   production path. In-flight OTP sessions created under the old IP derivation
   may fail their fingerprint check and require signing in again. Existing rate
   buckets may change; verify clients do not collapse into a shared bucket.

The local tests intentionally demonstrate the remaining direct-origin/single-XFF
limitation as well as rejection of raw CF/leftmost XFF bypasses.

## Historical migration investigation and safeguard

`20260424164727_chg_pswd_field_name` is committed historical SQL. Later migrations
re-add the name column, remove old OTP fields, and add indexes on the resulting
schema. Current Prisma/code expect integer User/Payment user IDs and
`passwordHash`. This establishes repository chronology, **not** production
application status.

On a populated pre-migration database, the SQL drops the payment foreign key,
casts string IDs to integers without a mapping, drops password hashes/name and
other fields, and adds a required password column without copying old hashes.
Nonnumeric IDs may fail conversion or collide; old password hashes are lost if
the relevant ALTER succeeds. MySQL DDL can leave earlier steps committed when a
later step fails. The subsequent name-column addition cannot recover lost names.

The SQL and schema are unchanged. `npm run prisma:migrate --workspace backend`
now has an npm pre-hook that reads only table/column metadata and migration
bookkeeping. It permits a database with no tables, or only an empty migration
ledger. Missing history alone never establishes safety when existing tables are
present. A single finished, non-rolled-back historical migration record permits
normal future migration deployment; older explicitly rolled-back attempts do not
invalidate a subsequent success. No independent checksum comparison is imposed.
Prisma retains responsibility for its migration-history semantics.

If the historical migration is pending and predecessor User/Payment columns are
present, deployment stops with data-preservation guidance. Other existing tables
without successful historical application evidence are uncertain and also stop.
Failed, rolled-back-only, unfinished, ambiguous, or unreadable history requires
manual verification of schema provenance, actual DDL outcome, and backups. The
check never reads application rows, passwords, payment values, or ledger logs.
It neither edits history nor suggests marking a migration applied to bypass it.

Limits: direct Prisma commands and npm `--ignore-scripts` bypass npm hooks. Audit
the platform's release command and require this preflight there too. The backend
`prisma:migrate` command now resolves `../prisma/schema.prisma` from the workspace.
The pre-hook runs before every invocation of that npm script, including invocations
with CLI help arguments; it does not run on install, start, or client generation.
Metadata visibility must cover the target schema, and inspection and deployment
must target the same database without concurrent schema changes. Applied history
is trusted as Prisma bookkeeping, not proof of backup quality or data integrity.
Unrelated migrations remain Prisma's responsibility. No production database
rehearsal was run.

An operator with read-only production database access must run:

```sql
SELECT migration_name, checksum, started_at, finished_at, rolled_back_at,
       applied_steps_count
FROM _prisma_migrations
WHERE migration_name = '20260424164727_chg_pswd_field_name';
```

Also inspect column types/foreign keys and the full migration ledger. If already
applied, do not rewrite/roll back/reapply it merely to improve the SQL. Investigate
whether account hashes and relationships were preserved during the original
transition, using trusted backups and counts without exporting hashes. If pending,
failed, or uncertain, stop deployment and rehearse a data-preserving upgrade on
an isolated restored database with a verified backup. Do not mark it applied just
to pass this guard. Do not expose the ledger's `logs` column indiscriminately.

## Existing exposure checklist (manual, not executed)

- **Images and caches:** Inventory deployed and rollback backend/frontend image
  digests, registries, CI artifacts, remote/local build caches, and builder-stage
  exports. In a restricted environment inspect every saved image layer for
  `.env*` files (especially `/app/backend/.env` and frontend `.env.local`), and
  image configuration/history for embedded secret-valued environment/build
  arguments. Inspect values privately against secret inventory. A clean final
  filesystem or `docker export` alone cannot prove older layers are clean.
  Include standalone artifacts and old build logs. This repository change cannot
  remove secrets from existing images, caches, backups, or logs.
- **Credential rotation decision:** If secrets entered an artifact accessible
  outside the intended secret boundary, or access cannot be bounded, treat them
  as exposed. Plan revocation/rotation for affected JWT/session, Square access and
  webhook keys, Resend, OpenAI, Redis/MySQL, and internal lead credentials as
  applicable. Coordinate provider webhook configuration and session impact;
  rebuild/redeploy using secret injection. Restrict affected artifacts/caches
  according to incident-retention policy. No credentials are rotated automatically.
- **Historical webhook logs:** Identify retention periods, exports, backups and
  access permissions. Search privately for full Square events, customer email,
  card_details/customer_id/amount_money structures, and receipt-recipient log
  messages. Assess the actual fields exposed; do not assume full PAN was logged.
  Preserve necessary incident evidence, limit access, and plan remediation under
  the organization's retention requirements. New safe logs do not scrub history.
- **Existing blog content:** Use a read-only query to identify candidate titles
  without opening them in a browser or copying them into shared logs:

  ```sql
  SELECT id, slug FROM BlogPost
  WHERE INSTR(LOWER(title), '</script') > 0 OR INSTR(title, '<!--') > 0;
  ```

  Review candidates as inert text in a restricted tool; assess affected pages,
  publication times and visitor/admin exposure. This is triage, not proof that all
  historical content was safe. Check other previously rendered JSON-LD strings,
  retained page artifacts and CDN/ISR caches. Purge/revalidate affected pages after
  deploying the serializer. Content changes and incident response need separate
  authorization.
- **Origin reachability:** Complete the proxy verification above; record the
  actual network restrictions and forwarding behavior. Do not claim H10 fully
  resolved until the direct-origin and alternate-route checks pass.
- **Migration:** Verify the production ledger and schema as above;
  document whether the migration is applied, pending, failed, or unresolved.
  No production migration, resolution, reset, rollback, or restore is part of this
  change.

## Focused validation

From the repository root:

```sh
npm run test:hardening --workspace backend
git diff --check
```

Tests use synthetic data and mocked provider/database calls. They cover rendered
JSON-LD HTML boundaries, the actual webhook route's safe logging on success and
failure, Express trust-proxy IP derivation, and the migration preflight decision.
Docker configuration checks run without Docker. When Docker is installed, the
suite additionally builds a synthetic `FROM scratch` context with the actual
ignore file and checks its exported filesystem. It uses no real secrets or
production application context. Without Docker, that one test explicitly skips;
it must run on a Docker-enabled build host before release.

The existing application lint scripts remain broken as reported in M23. No broad
quality-gate or dependency upgrade is included here. Existing payment processing
semantics (including failure acknowledgments), authentication/session behavior,
and limiter accounting still require later remediation. New log paths omit error
messages/full stacks because SDK/Prisma messages may contain sensitive arguments;
they retain the failure stage, safe identifiers, known error class/code, and up to
five source locations. Other application/Prisma logging is outside this change.
