# Working on Campus

Campus is a SvelteKit teaching workspace on Cloudflare Workers, with Turso, Better Auth passkeys and Durable Objects for live quizzes. Start with the requested flow, not a whole-repo scan.

## Start here

- [README.md](README.md): pinned toolchain, local startup, test commands, release and recovery. [PRODUCT.md](PRODUCT.md): teaching rules. [DESIGN.md](DESIGN.md): visual system. [GLOSSARY.md](GLOSSARY.md): domain language.
- Read the matching [engineering contracts](docs/engineering-contracts.md) section first: [architecture and forms](docs/engineering-contracts.md#architecture-and-conventions), [access, grading and quizzes](docs/engineering-contracts.md#access-and-teaching-contracts), [PDF, publication and annual lifecycle](docs/engineering-contracts.md#export-publication-and-annual-lifecycle), [local agent access](docs/engineering-contracts.md#local-module-agent-access), or [design and agent tooling](docs/engineering-contracts.md#design-and-codex-tools).
- [MCP-COVERAGE.md](MCP-COVERAGE.md) defines remote capabilities and scopes. Record approved decisions in the active docs. Do not rely on local plans or Linear for project state.

## Boundaries

- Use local fictional data and the package test commands that load the isolation harness. No cloud migrations, real student data, live email, publication or deployment as routine validation. A read or a request to investigate does not authorize an operator action.
- Keep one teacher identity per deployment. Authenticate before private reads or writes; preserve exact server-side public projections, scoped identities and transactional revisions. No quiz keys, roster or marks in course snapshots.
- Preserve blank versus zero, the entire class in the final PDF despite UI filters, persisted answers before live acknowledgement, and closeout limited to the selected year. Keep manual quiz code distribution available.
- New pages and visual workflows require Impeccable layout alternatives and Léo's explicit design choice. Keep chosen conventions in DESIGN.md.
- Use the owner's GitButler workflow. Working branches target `develop`; releases merge into `main` and `develop`. The unapplied `wip/database-auth` is a preserved snapshot; never apply it over active work. See the README for recovery.

## Verify the change

- State the outcome, affected roles and environment; name one observable acceptance check. If a scope or behavior decision would change the result, ask before implementing. On resume, inspect the current diff and rerun the next relevant check.
- Choose one focused check first: `pnpm test:unit --run src/lib/domain/grade-calculation.test.ts` for scoring, `pnpm test:worker` for room persistence, or a specific `pnpm test:browser` spec for a teacher/student flow. Widen only when the change crosses boundaries. Report the exact commands, result and what remains unverified.

## Code Review Rules

- Review the published diff. Flag new paths that bypass teacher authorization, leak private data into a public snapshot, use real data or a live provider during tests, or cross class/year boundaries.
- Flag newly introduced corruption or loss: treating an empty mark as zero, exporting only filtered rows to the final class PDF, acknowledging a quiz answer before persistence, or purging another academic year's data.
- Cite a changed line and the affected role, path and condition. Distinguish observed behavior from an unverified risk; do not treat a local correction as a fix to a published PR.
