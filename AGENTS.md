<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## RadarRisas project rules

- Quality, stability, security, and data integrity take priority over speed. Never omit required tests or weaken controls to meet an artificial deadline.
- Preserve the existing public site and the manual approval flow for new event candidates.
- Treat each dated performance as a distinct event. Never merge different dates or times merely because they share an artist, show, venue, or ticket URL.
- Cross-source deduplication must compare canonical URLs, source identifiers, artist/title, date and time, venue aliases and commune while retaining unknown fields and date confidence. A missing venue does not rule out a match; conflicting fields and uncertain matches require an editorial warning, never an automatic merge or deletion.
- Treat the source record and the dated performance as separate identities. Prefer a verified source-specific record ID; use a canonical URL only as a weaker fallback requiring review. A shared or reused URL alone never proves that two performances are identical. Price, availability, and title changes must not alone create a new source identity. Do not treat a fixed provider label as an event ID.
- Administrative publication requires explicit editorial acknowledgement of possible matches. Confirmed duplicates must be blocked in the database, including concurrent approvals; serialize the check and publication transaction. Inferred years and unverified aliases alone never confirm a duplicate, and different performance times remain distinct.
- Interpret event dates and times in `America/Santiago`. For an announced upcoming performance without a year, use the next occurrence in the current or following year and retain its inferred provenance. An inferred year alone does not require review, a weekday, corroboration, or a 180-day limit. Respect explicit years, contradictions, existing dated identities and historical protections; never move a performance that has already started today into the next year.
- The original day/month evidence and the inferred year have separate confidence: confirming that the source explicitly states a day and month does not mean the inferred year was explicitly stated. Unknown or inferred original day/month needs sufficient evidence; it must not be silently treated as confirmed.
- Normalize ticket providers, event URLs, Chilean communes, CLP prices, dates, and times through shared helpers instead of source-specific ad hoc rules.
- Distinguish city, commune, and region using the shared catalogue of the 52 RM communes. Prefer an explicit commune in the venue address; Santiago alone can mean the city and must remain unconfirmed unless evidence identifies the commune. Record contradictory geographic evidence for manual review; never invent a location.
- Availability is one of `available`, `limited`, `sold_out`, or `unknown`. Only use `sold_out` when the complete performance is explicitly unavailable; a sold-out sector is insufficient evidence. Only use `limited` for an explicit last-tickets indication.
- HTTP errors, blocks, timeouts, parsing failures, and missing availability evidence produce `unknown`; they must not overwrite the last confirmed commercial state.
- When commercial sources contradict each other, identify the specific performance and preserve uncertainty unless stronger, explicit, performance-level evidence resolves the conflict. Incomplete or unpriced ticket options must not be used to invent a minimum price; zero is free only with explicit evidence.
- Comedy Pass stock must come from the visible primary product and the specific dated performance, never related products or a generic purchase button. A missing time leaves availability `unknown`. A missing year may be inferred (next occurrence) only when verifying a product whose URL still equals the published ticket URL, or one listed in the current city listing; record `comedypass:year_inferred` and confirm a sell-out with a second check; all grouped variants must be considered before confirming a complete sell-out. Do not apply published-event prices or stock when the performance cannot be matched.
- Keep availability evidence, source, last attempt, and last successful verification. Commercial updates to published events must not overwrite manually maintained editorial fields.
- Structured observations are immutable, timestamped assertions by a named extractor, not independent proof that the database inspected the source. Validate their shape, identity and provenance, preserve uncertainty and conflicts, and never infer editorial permission or publication eligibility from a technical user's assertion alone. Link observations from different sources only after their performance identity has been reviewed; shared URLs alone are insufficient.
- Evaluate evidence per attribute: E1 is an explicit claim from a competent official source, E2 compatible claims from independent sources for the same established performance, E3 documented inference, and E4 unknown, ambiguous or contradictory evidence. Source labels and host checks do not independently authenticate content. A verified venue may supply commune and region with provenance; a conflicting observation must remain a conflict. Technical automation must not modify source competencies or the verified venue catalogue.
- Informational simulation only: MANUAL never auto-qualifies; HYBRID and EXTENDED may accept an inferred next-occurrence year for an announced upcoming performance. A weekday, corroboration or a 180-day horizon is not required merely because the year is absent. A generic purchase button alone does not establish an upcoming performance. Both modes require future performance, comedy, identified show, venue and RM geography, official link, sufficiently established identity and no unresolved identity, history or material conflicts. Unknown price or availability alone is not disqualifying. Simulations do not authorize publication or change source permissions.
- Automatic publication remains unimplemented and must fail closed: the technical role can submit structured assertions, so an official-looking URL, an extractor-reported status or a linked observation does not independently authenticate the external evidence. Never turn the staging configuration or informational evaluator into publication authority without a server-controlled verification boundary, parity tests and transactional tests against manual approval and shutdown.
- Independent source verification must use a separate enabled principal and restricted role, direct requests to explicit source domains or specifically verified public API endpoints, pinned public DNS answers, bounded time and response size, and fresh immutable observations. Verifications expire after 24 hours initially and bind to the stored observation hash; that hash is an integrity check, not proof that an external source is truthful. An unavailable source or a contradiction remains review, never publication authority. A compromised verifier or execution environment remains a residual risk.
- Reuse HTML or JSON already downloaded during discovery. Use bounded retries with moderate backoff and respect source request limits.
- New events must enter the existing candidate review flow. Automated ingestion and updates must be idempotent and support a dry-run mode.
- A future automatic-publication policy must default to manual and fail closed. Never treat this repository's simulation, an inferred year, a source URL, or client-provided assertions as sufficient authorization to publish; enforce eligibility and historical protections in the database before enabling any automatic publication.
- Never expose secrets. Do not commit environment files, service-role keys, API tokens, scraped raw credentials, or authenticated responses.
- Do not run Supabase migrations or production writes, deploy, commit, or push without explicit authorization. Database migrations must be incremental and non-destructive, and must preserve compatibility with the existing `sold_out` field.
- Generated discovery feeds and diagnostics must not invent prices, availability, locations, dates, or shows. Retain uncertainty explicitly for manual review.
- Production automation is active as of 2026-11-26. Keep the GitHub repository
  variable `RADARRISAS_WRITE_ENABLED=true` only while validation remains
  healthy; switch it to `false` immediately for a critical ingestion,
  authorization, duplicate, editorial-data, or visual regression. Do not
  delete commercial history as part of recovery.
- The automatic publication engine migration `202612010001` is installed only
  in staging and remains unapproved for production. Keep its staging mode
  MANUAL, disabled, and with no authorized sources outside safely isolated
  tests. Synthetic staging fixtures must never be transferred to production.
- Staging recovery migrations `202612010005` and `202612010006` have been
  applied and recorded; never rerun them. Any future recovery requires new,
  locally validated compensating migrations and separate authorization. The
  successful recovery does not authorize automatic publication in production.
- Staging migrations `202612010007` and `202612010008` are applied. The latter
  uses `PT409` for stale administrative revisions; true `40001` serialization
  failures are distinct. Keep C.1 open until the authenticated non-admin access
  checks and remaining acceptance checks are verified.
- Before changing production automation, create an external `0700` backup,
  record counts and an editorial-field fingerprint, then run discovery and
  commercial workflows once with dry-run. After writes, verify pending
  candidates, no duplicate dated-performance identities, preserved editorial
  fields, and anonymous rejection of administrative RPCs.
- Operational maintenance: inspect failed GitHub Actions runs and their
  fourteen-day artifacts; review all `pending` candidates manually; investigate
  `unknown` status as missing evidence rather than availability; rotate the
  technical-user password through GitHub Secrets and disable its principal for
  emergency revocation. Never persist JWTs or signing keys.
- Current manual-review exceptions: Paloma Salas (source URL date conflicts
  with page evidence) and Luis Slimming at Patio Bulnes (URL time conflicts
  with page evidence) must remain unapproved until independently verified.
  - Resolved 2026-12-15 (owner decision, documentary only): Luis Slimming at
    Patio Bulnes (22-12-2026, 21:00). The official Ticketplus page shows
    21:00, matching RadarRisas; only the URL slug was stale. Original wording,
    history and evidence are kept in `docs/excepciones-editoriales.md`.
  - Resolved 2026-12-15 (owner decision, documentary only): Paloma Salas at
    Ruta 78 (16-12-2026, 20:00). The official Ticketplus page matches
    RadarRisas (Puente Alto, CLP 14.300); only the URL slug was stale. History
    and evidence are kept in `docs/excepciones-editoriales.md`.
- Pending hardening: update GitHub Action dependencies affected by the
  Node.js-20 runtime deprecation warning, assess leaked-password protection,
  and consolidate the two inherited overlapping candidate-update policies only
  after a separate staging validation.
- Economic directive (2026-12-07, refined 2026-12-08, permanent): target a
  monthly operating cost of USD 0 during launch, excluding the domain.
  Keep free plans only while they fit both real usage and each provider's
  current terms; never assume that having no revenue alone makes a free plan
  eligible (Vercel Hobby is limited to "personal or non-commercial use" and
  does not define commercial use, so eligibility must be confirmed). Never
  contract services, subscriptions, add-ons or domains, or move to a paid
  plan, without the owner's express authorization; keep spend caps on and
  never allow automatic upgrades. Evaluate infrastructure costs against real
  traffic and revenue. Avoid dependencies that add cost; optimize queries,
  storage, data transfer and executions; never trade security, stability or
  data recoverability for savings. A partial export is never a full backup,
  and `pg_dump` alone does not cover global roles or Supabase-managed
  services. GA4 and Search Console are part of the launch MVP (visits, page
  views, returning users, traffic sources, most-viewed shows, ticket-provider
  clicks, organic search), loaded only with consent and never on `/admin`;
  AdSense stays post-launch and must not be implemented until authorized.
  Do not activate external services, change plans or reset credentials
  without authorization. Keep inventory, limits, consumption, backup
  analysis and upgrade criteria in `docs/control-economico.md`, and the
  analytics plan in `docs/plan-analitica-monetizacion.md`; review revenue
  against costs monthly.

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, from this file's directory run `npx --no-install next internal agent-feedback-instructions` once without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->
