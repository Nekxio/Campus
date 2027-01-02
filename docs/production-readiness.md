# Production readiness

Use one record per release. Keep tests fictional through HTTPS acceptance. Record the date, operator, origin, commit, Worker version, SQL journal and quiz-room migration version. Keep secrets, active links, student records and raw logs out of the record.

## Before merging a release

- [ ] Check the protected branch, reviewed release plan and exact commit that passed [CI](../.github/workflows/ci.yml). Preview is publicly reachable for testing. Keep its database, authentication keys and Cloudflare permissions separate from production. Use only fictional data throughout preview and verify that anonymous visitors cannot enter its teacher workspace.
- [ ] Run the [repository checks](../README.md#validation), both dependency audits and `pnpm worker:dry-run`. Inspect warnings and test the compiled Worker. Check mobile transfer size on a cold course visit. The PDF generator should load only when needed. Verify CPU, storage, request limits and cost alerts with the operator.
- [ ] Review the migration for compatibility with the serving Worker. Check the target against the independently configured database URL. CI refuses the development host and validates deployment settings before applying SQL. Only a provider check can confirm the actual permissions.
- [ ] For pending SQL, confirm the verified encrypted backup, its retention and separate access to the recovery key. Check the date of the last independent backup and rehearse a restore against isolated storage. Record acceptable data loss and recovery time for both SQL and room storage.

## On the intended HTTPS origin

- [ ] Check TLS, canonical origin, passkey relying-party ID and redirects. Confirm the deployment job actually ran. The [smoke check](../scripts/production-smoke.ts) verifies the HTTP sign-in redirect, static icon headers, SHA-bound database probe, HTTPS sign-in page, anonymous home redirect and unauthenticated session refusal. Check the Worker version separately from the release tag.
- [ ] Test a fresh invitation, sign-in, session expiry, sign-out, OAuth consent and revocation. Open the public class, course, calendar and quiz without a teacher session. Check 404 and 500 recovery, download links, expired links, cache headers, framing and cross-origin form refusal.
- [ ] Rehearse a class-sized quiz, a disconnected participant and a reconnect. Compare confirmed answers with the recovered room. Keep manual code distribution available. Distinguish blank marks from zero and confirm incomplete grading blocks the final PDF. Apply a roster filter to a complete class and verify the PDF includes every student and excludes private comments.
- [ ] Exercise keyboard focus, a screen reader, reduced motion and zoom. Try both orientations on physical phones and tablets, including with the keyboard open. Check external course links with their intended permissions.
- [ ] Confirm legal notices, data controller approval, retention, access and erasure. Follow the [separate email approval](../README.md#optional-quiz-invitation-email) before enabling real delivery. Verify sending, bounce handling and withdrawal with approved test recipients only.

## Sharing and crawling

On a configured HTTPS origin, the Worker redirects HTTP GET and HEAD requests without an `Authorization` header. It rejects other HTTP application requests with `400`. Local development on `http://localhost` can still send authenticated requests and writes. Cloudflare serves matching static assets directly on `workers.dev`, which is covered by browser HSTS preload on `.dev`. An edge redirect for static traffic outside browsers requires a managed zone or Worker-first asset routing, which counts asset requests against the Worker quota.

The [robots file](../static/robots.txt) requests no crawling, search, AI input or training. HTML includes a robots meta tag. Worker responses and [static assets](../_headers) request no indexing. Verify both at the edge, including the delivered robots file if the provider manages it. Keep authenticated content protected independently of these signals.

Class and course previews use public metadata without query parameters. Quiz previews use generic copy and omit the room URL. Regenerate the 1200 × 630 PNG files with `pnpm assets:identity` and check the initial HTML with JavaScript off. Never submit live student or invitation links to external preview validators. Some messengers respect the crawl restriction and may omit the image. A crawler blocked by robots.txt may never see noindex. An externally linked URL can still appear in search. Review available edge bot controls and test legitimate access before enforcing new rules.

## Monitoring and recovery

- [ ] Assign an incident owner and test alert delivery. Monitor availability, errors, database latency, quiz acknowledgement failures and resource consumption. Verify log access, sampling, retention and redaction at the provider. Exclude credentials, query strings, answers and student identifiers. Use operational metrics without adding student trackers.
- [ ] On failed deployment checks, pause rollout. For missing acknowledgements, suspend new quiz activity and preserve room state. For suspected disclosure, contain access and alert the responsible operator. Follow [recovery and rollback](../README.md#recovery-and-rollback), reconcile SQL and rooms, then repeat the release checks before resuming.

Adapted from [Vercel](https://vercel.com/docs/production-checklist), [Webflow](https://webflow.com/blog/the-essential-pre-launch-checklist-for-your-website) and [Netlify](https://docs.netlify.com/resources/checklists/production-checklist/). See [Cloudflare static headers](https://developers.cloudflare.com/workers/static-assets/headers/), [content signals](https://blog.cloudflare.com/content-signals-policy/), [Google on crawling and noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing) and [Open Graph](https://ogp.me/).
