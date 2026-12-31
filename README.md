# Campus

Campus is a teaching workspace for one teacher per deployment. It covers course preparation, class rosters, live quizzes, grading, final PDF exports and academic-year closeout. Students open published course material and join quizzes by link without an account.

The app uses SvelteKit, Svelte, TypeScript, Tailwind CSS and shadcn-svelte. It runs on Cloudflare Workers with Turso/libSQL and Drizzle, Better Auth passkeys, and a Durable Object for each live quiz room.

## Local development

Use Node.js **26.13.0** and pnpm **12.11.2** as pinned in [`.node-version`](.node-version) and [`package.json`](package.json).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173`. The server starts without credentials and shows sign-in as unavailable until authentication is configured. To exercise complete teaching workflows without cloud credentials, run the browser tests with their isolated fictional database and virtual passkeys.

### Teacher access

1. Use [`.env.example`](.env.example) to configure a private `.env` for a dedicated development Turso database. Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `BETTER_AUTH_SECRET` and `ORIGIN=http://localhost:5173`.
2. Verify the selected database and its [migration journal](#database-commands) before applying pending migrations with `pnpm db:migrate`.
3. Run `pnpm auth:invite teacher@example.test "Teacher Demo"` and open the private HTML invitation it generates under `data/invitations/`. The single-use invitation expires after 24 hours.

Keep the origin stable. HTTPS is required outside loopback, and a hostname change requires a new passkey activation. Reinvite the same email to add a trusted device. For lost access that must be cut off, `pnpm auth:revoke <teacher-email>` revokes invitations, passkeys, sessions, agent keys and application grants while retaining the teacher identity and teaching data. Reinvite the same email to restore access.

### Database commands

| Command            | Purpose                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm db:generate` | Generate Drizzle migrations offline. Review and commit the SQL and metadata.                                                                  |
| `pnpm db:fixtures` | Create a new fictional local database at `data/foundation-demo.db`. Accepts a different `.db` path and refuses to overwrite an existing file. |
| `pnpm db:migrate`  | Apply versioned migrations to the selected Turso database as an explicit operator action.                                                     |

Before a cloud migration, compare the ordered `created_at` and `hash` pairs in `__drizzle_migrations` against `when` in [`drizzle/meta/_journal.json`](drizzle/meta/_journal.json) and the SHA-256 hash of each corresponding SQL file. Require an exact prefix and review the pending SQL. Diagnose migration state with a read-only journal check. Keep published migrations immutable.

## Validation

| Command                                      | Scope                                                         |
| -------------------------------------------- | ------------------------------------------------------------- |
| `pnpm lint`                                  | Formatting and ESLint                                         |
| `pnpm check`                                 | Application and operator-script types                         |
| `pnpm test` or `pnpm test:unit --run <file>` | Unit tests and isolated database integration tests            |
| `pnpm test:worker`                           | Local Worker runtime                                          |
| `pnpm check:browser` and `pnpm test:browser` | Browser test types and Playwright workflows                   |
| `pnpm build` then `pnpm preview`             | Build and serve the Worker locally at `http://localhost:4173` |

Use the package commands to keep test isolation active. Local Playwright uses Chrome Stable, creates a fresh fictional database per scenario and exercises real WebAuthn through virtual passkeys. The `@mobile` tag also runs a scenario in the mobile project. CI uses Playwright's pinned Chromium.

For mutation diagnostics, run `pnpm test:mutation` or target a business module with `pnpm test:mutation --mutate src/lib/domain/grade-calculation.ts`. The report is written to `reports/mutation/index.html`. Use a fresh run when comparing changes to tests or configuration.

### Dependency maintenance

Review `pnpm audit --prod` and `pnpm audit` on dependency changes. Keep the security floors in [`pnpm-workspace.yaml`](pnpm-workspace.yaml) until parent dependencies resolve patched versions. The scoped Stryker override selects minimatch 11 for its expansion limits and escaping fixes. When changing it, run the dependency distribution tests and `pnpm test:mutation --dryRunOnly --mutate src/lib/domain/grade-calculation.ts`.

## Project map

| Path                                 | Responsibility                                                         |
| ------------------------------------ | ---------------------------------------------------------------------- |
| [`src/routes/`](src/routes/)         | Teacher workspace, public course and quiz pages, and HTTP entry points |
| [`src/lib/domain/`](src/lib/domain/) | Teaching contracts, grading rules and publication projections          |
| [`src/lib/server/`](src/lib/server/) | Authentication, persistence, teaching services and integrations        |
| [`drizzle/`](drizzle/)               | Versioned database migrations                                          |
| [`scripts/`](scripts/)               | Local tooling, test fixtures and operator commands                     |

See [PRODUCT.md](PRODUCT.md) for teaching rules, [GLOSSARY.md](GLOSSARY.md) for domain terms, [DESIGN.md](DESIGN.md) for the UI, and [AGENTS.md](AGENTS.md) for implementation conventions.

## Working with Codex

Start in [AGENTS.md](AGENTS.md), then read only the [engineering contract](docs/engineering-contracts.md) for the affected workflow. The tracked Code Review Rules are for the GitHub-hosted reviewer too; personal instructions under the Codex home are not part of this repository.

The checkout's ignored `.codex/config.toml` is for optional, local project tools. Do not put database credentials, tokens, shared permission policy or an Astra default there. Keep Campus MCP connections explicit and scoped to the intended instance; an integration being configured does not grant permission to use it.

Use the current model for routine maintenance. If the task spans SvelteKit, a quiz-room Durable Object and Turso, try Astra for that session when available, starting at medium effort and increasing only if the evidence calls for it. In Plan mode, settle the user-visible outcome and checks before implementation. At a handoff, record the checkout/ref, relevant paths, decisions, checks run and next safe action. Return to this list rather than pasting the whole previous conversation.

Example brief: “Review the change to quiz grading. Keep saved zero distinct from a missing mark and leave publication, cloud databases and deployment untouched. Check the published diff if reviewing a PR; otherwise say you checked the local diff. Run the smallest isolated test that can confirm the result and list what wasn't tested.”

## Teaching workflow

Open a course's **Atelier** to prepare lessons, manage its class context, grade work and run quizzes. Use **Partage** to review and publish the student view. The grading workspace exports final results as class or individual PDFs. Academic-year closeout lets the teacher continue or pause each course while retaining its teaching material.

## Agent access

### Remote teaching MCP

Open **Compte → Applications connectées** on the target Campus instance and copy its connection command for Codex or Claude Code. For the default local origin, the Codex command below adds a user-level connection. Skip it if you want the connection limited to this checkout; configure only the intended instance in the project layer instead.

```sh
codex mcp add campus-local --url 'http://localhost:5173/mcp'
```

Review OAuth consent in Campus and verify the granted rights in **Applications autorisées**. The first connection requests basic module read access. Request additional rights through a new consent. See [MCP-COVERAGE.md](MCP-COVERAGE.md) for operations, scopes and approval requirements. Do not add a preview or localhost connection to the global configuration by default.

### Local Module MCP

Start the stdio server with `pnpm mcp` from the Campus checkout. Set `CAMPUS_MODULE_ROOTS` to the exact approved folders and `CAMPUS_AGENT_CONFIG_FILE` to the private connection file issued by `pnpm agent:key issue <teacher-email>`. Request `--corrections` explicitly for correction proposals. Local keys can prepare private drafts and proposals. Publication and proposal decisions require the teacher or explicitly delegated OAuth rights.

Copy the [fictional example](examples/mcp-module/) into a new ignored folder such as `data/mcp-demo/` and authorize that folder alone. Keep connection files and `.coursely.json` bindings private. Bind existing modules explicitly, patch with current revisions, and retry a lost response with the identical command. After HTTP 409, read the current draft and reconcile before submitting a distinct write.

## Deployment and operations

Use the [production checklist](docs/production-readiness.md) to record release evidence and decide when real student data can be used.

The [CI workflow](.github/workflows/ci.yml) builds the Worker once and reuses the tested output from the same commit and run attempt. Deployment jobs validate their own target configuration. If the seven-day build artifact has expired, rerun the full workflow.

Configuring `CAMPUS_PREVIEW_ORIGIN` enables automatic preview deployment from protected `develop` after a validated push or an exact-commit check dispatched by Gitflow. The preview uses a separate Worker, scoped credentials and a development database. Keep preview data fictional and apply its migrations through an explicit operator action.

### Releases

1. Branch `release/<version>` from `develop` and run `pnpm release:prepare <version> <next-version>-SNAPSHOT`. Commit `package.json` and `.github/release-plan.json` together.
2. Merge the release PR into `main` with a merge commit. Validated release merges trigger production deployment automatically.
3. After the production deployment passes its HTTPS smoke check, Gitflow tags the release commit and merges it back into `develop` with the selected next development version.

Keep deployment configuration in the [production](scripts/production.ts) and [preview](scripts/preview-deployment.ts) tooling and supply environment settings through CI. Preserve the production origin, passkey relying-party ID and Better Auth secret across releases.

### Production database migrations in CI

CI checks the verified production database against the exact migration prefix. With pending migrations it prepares an encrypted backup, rehearses the restore against isolated SQLite, and uploads the verified artifact for 30 days before applying SQL. A divergent journal or failed backup blocks deployment. The job verifies the complete journal and foreign keys before deploying the Worker.

Set the repository variable `CAMPUS_PRODUCTION_DATABASE_URL` to the verified database URL and the secret `CAMPUS_PRODUCTION_BACKUP_KEY` to 32 random bytes encoded as 64 hexadecimal characters. Keep matching recovery keys outside CI for retained backups. Review pending migrations for compatibility with the Worker that will continue serving traffic during migration. A failed Worker upload can leave the database migrated.

### Recovery and rollback

- **Worker.** Roll back to a known-compatible version in Cloudflare after checking the current schema, bindings and quiz protocol. Verify HTTPS sign-in and public/private access, then exercise a fictional quiz.
- **Turso.** Restore into a separate database. Use provider point-in-time recovery or decrypt the matching CI artifact with `pnpm exec tsx scripts/production-migrations.ts decrypt-backup`. Set `CAMPUS_BACKUP_INPUT`, `CAMPUS_BACKUP_OUTPUT` (a new private path) and the matching `CAMPUS_PRODUCTION_BACKUP_KEY`. Rehearse replay in isolated SQLite and verify the journal, `PRAGMA integrity_check` and `PRAGMA foreign_key_check` before authorizing a cutover.
- **Live quizzes.** Quiz-room storage and Turso have separate recovery points. Preserve the room and participant credentials. If closure succeeded but grade transfer is unconfirmed, retry the same decision and check the saved grades. Reconcile room results, SQL receipts and subsequent erasures or revocations before any cutover.

### MCP OAuth signing recovery

If `POST /api/auth/oauth2/token` returns HTTP 500 and the Worker logs `Failed to decrypt private key`, verify the deployed secret and database first. When the current secret is correct and a single active EdDSA signing key is unreadable, expire that exact `jwks` row without deleting it. Keep the maintenance write scoped to its verified `created_at`, `alg = 'EdDSA'`, `expires_at IS NULL` and a single active key. Verify exactly one row changed, repeat OAuth login, then check that a replacement key is active and the original row remains expired.

### Optional quiz invitation email

Students can open the signup dialog in the footer of a published class or course before their
first quiz, enter one school or personal address, and receive a confirmation. The footer offers a
withdrawal link after closing it. Campus matches a known address or a unique school mailbox name
in that class, including compound names. Set `QUIZ_EMAIL_SCHOOL_DOMAINS` only after verifying the
school naming rule. The first domain is used for automatic name matching. Use the envelope on
the student row to attach an unmatched request. The class offers a private proof export.

The lobby's invitation dialog lists students with a current agreement for an attached address.
Uncheck absentees and send before starting the quiz. The same dialog accepts late
signups before the start. Give students their personal code or link directly when they still
need access. The queue rechecks the class, room,
agreement and delivery exclusions. Planned dispatches expire after three minutes. The annual
purge clears the selected year's addresses, requests, proofs and delivery records in Campus.
Returning students sign up again.

1. Deploy the first release without a configured `CAMPUS_PRODUCTION_QUIZ_EMAIL_QUEUE_NAME`. Follow the [production migration
   checks](#production-database-migrations-in-ci) through `0032_quiz_email_signup_requests` and
   verify the release over HTTPS. Check an existing public link after the `0031` scope migration.
2. Obtain the data controller's approval for the matching, notices, legal basis, retention and
   provider terms. Verify the Resend sender domain in Ireland (`eu-west-1`) with SPF/DKIM/DMARC
   and disable open/click tracking. Use a sending-only key and a dedicated webhook at
   `/api/webhooks/resend` for `email.sent`, `email.delivered`, `email.bounced`, `email.complained`
   and `email.suppressed`. Publish the invitation template in the same Resend account. Set its
   subject there and declare `QUIZ_LINK`, `QUIZ_CODE`, `CAMPUS_WITHDRAWAL_LINK` and
   `SENDER_POSTAL_ADDRESS` as string variables. Check a test message with fictional values
   before activation. Use a new template ID for incompatible variable changes and let any queued
   invitations finish before switching templates.
3. Create a dedicated Cloudflare queue. Set `CAMPUS_PRODUCTION_QUIZ_EMAIL_QUEUE_NAME` and
   `QUIZ_EMAIL_SENDER_ADDRESS` (sender postal address) as GitHub repository variables. The
   production workflow supplies the verified sender and published template by default.
   Override them for a different sender or template with `QUIZ_EMAIL_FROM` and
   `QUIZ_EMAIL_TEMPLATE_ID`. Set the repository secrets `RESEND_API_KEY`,
   `RESEND_WEBHOOK_SECRET` and a stable `QUIZ_EMAIL_UNSUBSCRIBE_SECRET` of at least 32
   characters. The workflow ignores the legacy repository variable `QUIZ_EMAIL_QUEUE_NAME`.
   Copy its queue name into `CAMPUS_PRODUCTION_QUIZ_EMAIL_QUEUE_NAME` only after all settings
   are ready and production sending has been approved.
4. With operator authorization, exercise the full flow with provider-approved test recipients
   before a real class. Check remaining daily and monthly quota and receipt of signed webhook
   events. Campus flags recorded quiz invitation complaints and a bounce rate of 2% or higher
   over the last 30 days.

Preview uses the same delivery, webhook and withdrawal flows as production. Apply migration
`0032_quiz_email_signup_requests` to the preview database before testing. Use fictional classes
and addresses you control. Configure a separate sender, sending-only Resend key and webhook
pointing to the preview origin at `/api/webhooks/resend`. The Resend Free plan allows one
webhook per account. Use the available endpoint for preview while production email is inactive.
If production already uses that endpoint, use a separate Resend account for preview so each
webhook receives events for its own environment. [Resend plan limits](https://resend.com/pricing).

- Set the GitHub variables `CAMPUS_PREVIEW_QUIZ_EMAIL_QUEUE_NAME` (an existing queue named
  `campus-preview-quiz-email` or another name starting with `campus-preview-`),
  `CAMPUS_PREVIEW_QUIZ_EMAIL_FROM`, `CAMPUS_PREVIEW_QUIZ_EMAIL_TEMPLATE_ID` and
  `CAMPUS_PREVIEW_QUIZ_EMAIL_SENDER_ADDRESS`. Optionally set
  `CAMPUS_PREVIEW_QUIZ_EMAIL_SCHOOL_DOMAINS` for automatic matching.
- Set the GitHub secrets `CAMPUS_PREVIEW_RESEND_API_KEY`, `CAMPUS_PREVIEW_RESEND_WEBHOOK_SECRET`
  and a stable `CAMPUS_PREVIEW_QUIZ_EMAIL_UNSUBSCRIBE_SECRET` of at least 32 characters.
  Keep the withdrawal secret across deployments so existing links continue to work.
  Removing the queue closes hosted signups. Existing withdrawal links remain usable.
- With `pnpm dev`, the footer form is enabled on the loopback origin when using the dedicated
  development Turso database from `.env.example` with migration `0032` and the existing
  development authentication settings. Submissions use that database. Local withdrawal links
  are scoped to that origin and development authentication secret.
- To test without Turso, run `pnpm dev:quiz-email` and open the fictional course URL printed in
  the terminal. Submit an address such as `personal@example.test` using the footer form. The
  fixture starts with a fresh local database each time.

To stop sending, remove the queue setting for the relevant environment and redeploy. Keep the
withdrawal and webhook secrets available for messages already delivered.

## Acceptance boundaries

Use fictional data until the intended HTTPS deployment has passed acceptance. Verify passkey activation and sign-in, MCP consent and revocation, the calendar feed, representative concurrent quiz flows, and keyboard, screen reader and physical-device behavior. Record the deployed SHA, Worker version and database journal. Rehearse recovery and reconcile SQL and quiz-room state before a real cutover.

Before collecting student data, obtain operator approval for the public legal notices, responsible entity, legal basis, recipients and retention. Keep real quiz email disabled until the separate sending approval and provider checks are complete.

## Preserved backend snapshot

`wip/database-auth` is an unapplied GitButler source snapshot. Inspect an old file with `git show wip/database-auth:<path>`. To reopen the full snapshot, preserve pending changes, take a GitButler operation snapshot, unapply the active branches, then apply `wip/database-auth` and install its frozen dependencies. Keep it separate from the active workspace.
