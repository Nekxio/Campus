# Application operations and remote MCP coverage

The remote OAuth MCP is served at `/mcp`. The [connection commands](README.md#remote-teaching-mcp)
identify the selected environment. The endpoint exposes up to **39 tools**, filtered by the
connection's granted permissions. One tool can cover several HTTP
endpoints and form actions through the same domain service.

The local stdio MCP remains a folder-bound import/proposal adapter using API-key permissions.
Remote OAuth permissions do not widen local agent keys.

## Capabilities

| Area                  | Remote capabilities                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Home and lists        | Teaching home, class workspace, module list and import context                                                           |
| Classes and students  | Create/read/rename classes, append/rename/delete selected students, attach/recover/independently copy modules            |
| Module content        | Create, update and patch drafts, resources, lessons, exercises, reference documents, dossiers and rubrics                |
| Grading and proposals | Selected correction context, private proposals, complete grid, saved corrections/comments, proposal review and decisions |
| Final PDF exports     | Validated class and individual document data; rendering stays in the browser                                             |
| Publication           | Private review, explicit publish/unpublish, public class/module reads and quiz summaries                                 |
| Annual lifecycle      | Review, history, archive, reopen and confirmed purge with module continuation choices                                    |
| Teaching calendar     | Settings, preview, connect, sync and disconnect                                                                          |
| Native quizzes        | Read/create/patch drafts and explicitly save reviewed content; room control remains manual                               |

Account operations are excluded: profile, activation/invitations, login/logout, passkeys, sessions, OAuth consent and application revocation. Static legal/error pages do not manipulate teaching records. Browser selection preferences and PDF rendering/download remain local UI behavior.

The teacher manages quiz archiving, restoration and rooms in Campus. Room listing, reading, opening, retakes and lifecycle commands remain under manual teacher control. Student quiz joining, credentials, answers and submissions use the participant protocol. Quiz draft preparation and public quiz summaries remain available through MCP. MCP transport and OAuth discovery provide the protocol infrastructure.

There is no independent class, module or quiz DELETE operation in the application. Existing explicit module-part removals, student deletion and annual purge are covered; no new product deletion operation is invented.

`delete_student` permanently erases the selected student and their private records, including current and historical quiz-room access, answers and grades. With explicit approval, repeat the identical command after a lost response or while the receipt's `remaining` count is positive. The receipt contains only the count.

For `add_class_students`, use a fresh student UUID and set `allowHomonym: true` only for an explicitly
reviewed person who shares a roster name. The same transactional roster service applies the decision
in the class import preview. Retry the identical batch if its response is lost.

### Data selection

`get_classes` returns class counts and module summaries. Its `selected` field is `null` until you
provide an exact `classId` to read that roster. `get_import_context` omits the host `sourcePath`
in remote MCP and in the agent HTTP adapter. Local folder binding uses the existing module and
entity UUIDs. `get_correction_context` returns the exact class roster and rubric. Only a supplied
`studentId` loads that student's corrections and semester comment.

`get_grade_grid` still returns the complete legacy shape when called with only the exact
`moduleId`, `contextId` and optional `includeArchived`, for grids of up to 100 students within the
response limit. To read a larger grid, request `mode: "summary"` for identifiers, revisions,
`studentCount` and `snapshot`. Set `includeRubric: true` to include the selected context's rubric.
Request `mode: "page"` for student rows with their corrections and private comments. Pages default
to 20 students and accept a `limit` from 1 to 25. They follow roster position, then student ID.
Pass the returned `nextCursor` as `cursor` with the same selection and continue until it is `null`.
Keep pages from the same `snapshot`. On `CONFLICT`, discard the collected pages, request a fresh
summary and start again without a cursor.

## Authorization and recovery

- Existing OAuth grants do not acquire mutation powers automatically. Sensitive scopes require explicit consent; advertising or installing a tool does not grant its permissions.
- OAuth discovery and the initial unauthenticated challenge advertise every supported scope, so the copied connection commands open the complete, adjustable consent screen. Explicitly restricted requests and insufficient-scope challenges keep their selected permissions. Dynamic client registration still defaults to `modules:read`; advertising a scope never grants it.
- `roster:update` permits renaming/attachment; `roster:delete` separately permits deletion with current student/class revisions and `confirm=true`.
- `grades:read` permits full grids, comments, proposal review and final export projections. `grades:write` permits saved corrections/comments and proposal decisions.
- `publications:write` is separate from all draft scopes. Imports still never publish automatically. Explicit publication decisions reuse the review's revisions, confirmation and request receipt.
- `annual:read`, `annual:write` and the additional `annual:purge` separate review, archive/reopen and irreversible cleanup. Purge keeps the existing reviewed token, exact typed year, retained-PDF confirmation and explicit continue/pause decisions. Never invent those confirmations.
- `calendar:read` and `calendar:write` use the teacher-bound app workflow. The stored private feed URL is never returned.
- `quizzes:review` permits saving a reviewed quiz. Ordinary draft imports keep their review marker. MCP exposes no live room controls. A confirmed annual purge removes private room data. With the same purge permission, `resume_annual_quiz_cleanup` processes up to eight pending rooms for the chosen year. `get_annual_data` reports `quizCleanupPending` without room IDs. Repeat the resume tool until `remaining` reaches zero.
- Receipt-backed operations retain stable retry identities. Non-receipted writes advertise `idempotentHint=false`: reread after a conflict or lost response rather than blindly repeating a copy, rename or delete.

The local and remote `patch_module_draft` tools accept editorial fields under `patch.studentContent`. Reference documents, sections, dossiers, dossier group summaries and resource groups merge by their existing identities. Use `remove.referenceDocuments`, `remove.resourceGroups` and a document's `removeSectionIds` for explicit removal. A supplied workshop `links` array replaces that workshop's previous links. Optional dossier fields and guidance marked nullable in the tool schema use `null` to clear the value. Read exact UUIDs and current revisions with `get_import_context` before editing. The practice-session relationship and order still use the lesson's ordered `exerciseIds`. A document marked `published` is eligible for the next explicit module publication decision, and the public snapshot omits draft documents and references to them.

Reader settings use `reader` on a module draft and `patch.reader` in either MCP. Use the module's
exact UUIDs for hidden resources and link origins or targets. Omitted reader settings are retained.
Each supplied category replaces its previous value, so `hiddenResourceIds: []` clears that list
and `exerciseLinks: {}` clears exercise links. `patch.reader: null` clears all reader settings.
The publication review omits hidden resources and links that cannot resolve to public content.

Granted rights can be revoked through the connected-applications UI. Connecting a client does not
migrate or rewrite teaching records. Deployment rollback and migration decisions remain operator
procedures; they do not replace per-operation authorization.

### MCP failure codes

Tool failures keep `isError: true` and a French message in `content`. Read the machine contract from
`structuredContent.error`, which contains `code`, `recovery`, and `retryAfterSeconds` when available.
HTTP failures keep their status and expose the same fields under `failure`. OAuth challenges still
use `WWW-Authenticate`. When the request limiter provides a delay, HTTP 429 also carries that value
in `Retry-After`, expressed in seconds.

| Code                                           | Recovery                                                                                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION`, `NOT_FOUND`, `REQUEST_TOO_LARGE` | `CORRECT_INPUT` before sending a new command.                                                                                             |
| `RESPONSE_TOO_LARGE`                           | `CORRECT_INPUT` by requesting a smaller selection or using pages.                                                                         |
| `CONFLICT`                                     | `REREAD` the current state and reconcile before issuing a new command.                                                                    |
| `UNAUTHORIZED`, `FORBIDDEN`                    | `AUTHORIZE` with the appropriate connection and grant.                                                                                    |
| `RATE_LIMITED`                                 | `RETRY_IDENTICAL` after the quota permits it.                                                                                             |
| `UNAVAILABLE`                                  | `RETRY_IDENTICAL` for reads and idempotent commands after a transient failure. For other writes, `REREAD` before issuing another command. |
| `INTERNAL_ERROR`                               | `REREAD` after an uncertain non-idempotent write. `NONE` gives no automatic recovery instruction.                                         |

`RETRY_IDENTICAL` preserves every argument and the same business `requestId`, when required. An HTTP
JSON-RPC ID is separate from that business UUID. Send a safe integer or a nonempty string of up to
128 UTF-8 bytes. Invalid IDs receive an HTTP 400 JSON-RPC error with `id: null`.

Remote HTTP MCP responses are limited to 4,194,304 encoded UTF-8 bytes, including the RPC ID,
escaping and any transport framing. Local stdio responses are limited to 1,000,000 bytes including
their newline. Successful tool results include both JSON text for legacy clients and structured
content. Oversized results return `RESPONSE_TOO_LARGE` as a tool error or HTTP 413 when the final
HTTP envelope exceeds the limit. The agent HTTP adapter and local client also limit agent response
bodies to 1,000,000 bytes. After an oversized write response, reread the saved state before issuing
another command.

## Verification limits

Integration tests use real OAuth and MCP calls against isolated migrated SQLite databases. Tests verify that room tools and room-control scopes are absent, including direct tool calls, while quiz preparation remains available. Existing application tests cover manual room lifecycle operations; they do not establish production Durable Object/network behavior. PDF tools return validated document data rather than PDF bytes. Production smoke checks must not publish modules, delete students or open rooms merely to verify installation.

## Complete HTTP endpoint inventory

| Methods                    | Route                                                                                | MCP equivalent / disposition                           |
| -------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| GET                        | `/.well-known/oauth-authorization-server/api/auth`                                   | MCP/OAuth protocol infrastructure                      |
| GET                        | `/.well-known/oauth-protected-resource/mcp`                                          | MCP/OAuth protocol infrastructure                      |
| POST                       | `/api/activation`                                                                    | Account excluded                                       |
| POST                       | `/api/agent/classes`                                                                 | create_class                                           |
| GET                        | `/api/agent/context`                                                                 | get_import_context                                     |
| GET                        | `/api/agent/correction-context`                                                      | get_correction_context                                 |
| POST                       | `/api/agent/modules`                                                                 | create_module_draft                                    |
| PATCH                      | `/api/agent/modules/[moduleId]`                                                      | patch_module_draft / update_module_draft               |
| POST                       | `/api/agent/proposals`                                                               | propose_correction                                     |
| POST                       | `/api/agent/quizzes`                                                                 | create_quiz_draft                                      |
| PATCH                      | `/api/agent/quizzes/[quizId]`                                                        | patch_quiz_draft                                       |
| GET                        | `/api/agent/quizzes/context`                                                         | get_quiz_context                                       |
| GET, POST                  | `/api/agent/roster`                                                                  | get_class_roster / add_class_students                  |
| GET, POST                  | `/api/auth/[...all]`                                                                 | Account excluded                                       |
| POST                       | `/api/enseignant/compte`                                                             | Account excluded                                       |
| POST                       | `/api/mcp/applications/revoke`                                                       | Account excluded                                       |
| POST                       | `/api/mcp/consent`                                                                   | Account excluded                                       |
| GET                        | `/api/quizzes/[contextId]`                                                           | list_public_quizzes                                    |
| GET, POST                  | `/api/quizzes/[contextId]/rooms/[runId]`                                             | Participant protocol; quiz rooms excluded from MCP     |
| GET                        | `/api/session`                                                                       | Account excluded                                       |
| POST                       | `/api/teaching/calendar`                                                             | calendar_command                                       |
| POST                       | `/api/teaching/classes`                                                              | create_class                                           |
| PATCH                      | `/api/teaching/classes/[classId]`                                                    | update_class                                           |
| POST                       | `/api/teaching/classes/[classId]/modules`                                            | attach_module                                          |
| POST                       | `/api/teaching/classes/[classId]/students`                                           | add_class_students (durable parsed identities)         |
| DELETE, PATCH              | `/api/teaching/classes/[classId]/students/[studentId]`                               | update_student / delete_student                        |
| GET                        | `/api/teaching/contexts/[contextId]/export`                                          | get_class_grade_export                                 |
| PATCH                      | `/api/teaching/contexts/[contextId]/students/[studentId]/assessments/[assessmentId]` | save_correction                                        |
| PATCH                      | `/api/teaching/contexts/[contextId]/students/[studentId]/comment`                    | save_semester_comment                                  |
| GET                        | `/api/teaching/contexts/[contextId]/students/[studentId]/export`                     | get_student_grade_export                               |
| POST                       | `/api/teaching/modules`                                                              | create_module_draft                                    |
| GET, PATCH                 | `/api/teaching/modules/[moduleId]`                                                   | get_import_context / patch_module_draft                |
| GET, POST                  | `/api/teaching/modules/[moduleId]/publication`                                       | get_publication_review / decide_publication            |
| PATCH                      | `/api/teaching/modules/[moduleId]/rubric`                                            | patch_module_draft with rubric                         |
| POST                       | `/api/teaching/proposals/[proposalId]/decision`                                      | decide_correction_proposal                             |
| GET, POST                  | `/api/teaching/quiz-rooms/[runId]`                                                   | Manual teacher control; excluded from MCP              |
| GET                        | `/api/teaching/quiz-rooms/[runId]/candidates`                                        | Manual teacher control; excluded from MCP              |
| GET, POST                  | `/api/teaching/quizzes`                                                              | get_quiz_context / create_quiz_draft / save_quiz_draft |
| GET, PATCH                 | `/api/teaching/quizzes/[quizId]`                                                     | get_quiz_context / patch_quiz_draft / save_quiz_draft  |
| POST                       | `/api/teaching/quizzes/[quizId]/rooms`                                               | Manual teacher control; excluded from MCP              |
| POST                       | `/api/teaching/years/[academicYear]`                                                 | decide_annual_year                                     |
| POST                       | `/api/teaching/years/[academicYear]/quiz-cleanup`                                    | resume_annual_quiz_cleanup                             |
| GET                        | `/api/teaching/years/[academicYear]/contexts/[contextId]`                            | get_annual_history                                     |
| DELETE, GET, OPTIONS, POST | `/mcp`                                                                               | MCP/OAuth protocol infrastructure                      |

**55 method handlers across 43 route files.** The Better Auth GET/POST catch-all owns additional authentication subroutes; these are excluded account operations.

Totals: **20 GET, 23 POST, 9 PATCH, 2 DELETE and 1 OPTIONS**; no PUT or HEAD handler is explicitly exported. Page loads and named form actions are counted separately below.

## Page reads (GET / load)

| Page                                           | MCP equivalent / disposition                                         |
| ---------------------------------------------- | -------------------------------------------------------------------- |
| `/`                                            | get_teacher_home (account identity omitted)                          |
| `/activation`                                  | Account excluded                                                     |
| `/autoriser`                                   | Account excluded                                                     |
| `/classes/[classId]`                           | get_public_class                                                     |
| `/connexion`                                   | Account excluded                                                     |
| `/connexion/application`                       | Account excluded                                                     |
| `/enseignant/applications`                     | Account excluded; calendar: get_calendar_settings                    |
| `/enseignant/classes`                          | get_classes / get_class_roster                                       |
| `/enseignant/classes/annees`                   | get_annual_data                                                      |
| `/enseignant/compte`                           | Account excluded                                                     |
| `/enseignant/modules`                          | list_modules                                                         |
| `/enseignant/modules/[moduleId]`               | get_import_context                                                   |
| `/enseignant/modules/[moduleId]/bareme`        | get_import_context (includes rubric)                                 |
| `/enseignant/modules/[moduleId]/publication`   | get_publication_review                                               |
| `/enseignant/modules/[moduleId]/quiz`          | get_quiz_context; rooms controlled manually                          |
| `/enseignant/modules/nouveau`                  | get_import_context / get_classes                                     |
| `/enseignant/notation`                         | get_grade_grid (explicit IDs; browser selection preferences omitted) |
| `/enseignant/notation/[contextId]/[studentId]` | get_correction_context / get_grade_grid                              |
| `/enseignant/propositions`                     | get_proposal_review                                                  |
| `/enseignant/quiz/[runId]`                     | Manual teacher control; excluded from MCP                            |
| `/enseignant` layout                           | Account identity excluded                                            |
| `/enseignant/vue-etudiante`                    | list_published_classes / list_modules / get_public_module            |
| `/modules/[contextId]`                         | get_public_module                                                    |
| `/modules/[contextId]/quiz/[runId]`            | Participant transport; quiz rooms excluded from MCP                  |

## Named form actions (POST)

| Page                                           | Action              | MCP equivalent / disposition              |
| ---------------------------------------------- | ------------------- | ----------------------------------------- |
| `/autoriser`                                   | `decideConsent`     | Account-excluded                          |
| `/enseignant/applications`                     | `revokeApplication` | Account-excluded                          |
| `/enseignant/applications`                     | `calendarCommand`   | calendar_command                          |
| `/enseignant/classes`                          | `createClass`       | create_class                              |
| `/enseignant/classes`                          | `updateClass`       | update_class                              |
| `/enseignant/classes`                          | `addStudent`        | add_class_students                        |
| `/enseignant/classes`                          | `importStudents`    | add_class_students                        |
| `/enseignant/classes`                          | `updateStudent`     | update_student                            |
| `/enseignant/classes`                          | `removeStudent`     | delete_student                            |
| `/enseignant/classes`                          | `attachModule`      | attach_module                             |
| `/enseignant/classes/annees`                   | `decideYear`        | decide_annual_year                        |
| `/enseignant/classes/annees`                   | `resumeQuizCleanup` | resume_annual_quiz_cleanup                |
| `/enseignant/compte`                           | `updateProfile`     | Account-excluded                          |
| `/enseignant/modules/[moduleId]`               | `saveModule`        | patch_module_draft                        |
| `/enseignant/modules/[moduleId]/bareme`        | `saveRubric`        | patch_module_draft                        |
| `/enseignant/modules/[moduleId]/publication`   | `decidePublication` | decide_publication                        |
| `/enseignant/modules/[moduleId]/quiz`          | `saveQuiz`          | save_quiz_draft                           |
| `/enseignant/modules/[moduleId]/quiz`          | `setArchive`        | Manual teacher archive or restoration     |
| `/enseignant/modules/[moduleId]/quiz`          | `openRoom`          | Manual teacher control; excluded from MCP |
| `/enseignant/modules/nouveau`                  | `createModule`      | create_module_draft                       |
| `/enseignant/notation/[contextId]/[studentId]` | `saveAssessment`    | save_correction                           |
| `/enseignant/notation/[contextId]/[studentId]` | `saveComment`       | save_semester_comment                     |
| `/enseignant/propositions`                     | `decideProposal`    | decide_correction_proposal                |
| `/enseignant/quiz/[runId]`                     | `createRetake`      | Manual teacher control; excluded from MCP |

## Tool names

- `get_import_context`
- `create_module_draft`
- `update_module_draft`
- `patch_module_draft`
- `get_correction_context`
- `propose_correction`
- `get_quiz_context`
- `create_quiz_draft`
- `patch_quiz_draft`
- `get_class_roster`
- `create_class`
- `add_class_students`

- `get_teacher_home`
- `get_classes`
- `list_modules`
- `update_class`
- `update_student`
- `delete_student`
- `attach_module`
- `get_grade_grid`
- `save_correction`
- `save_semester_comment`
- `get_proposal_review`
- `decide_correction_proposal`
- `get_class_grade_export`
- `get_student_grade_export`
- `get_publication_review`
- `decide_publication`
- `list_published_classes`
- `get_public_class`
- `get_public_module`
- `list_public_quizzes`
- `get_annual_data`
- `get_annual_history`
- `decide_annual_year`
- `resume_annual_quiz_cleanup`
- `get_calendar_settings`
- `calendar_command`
- `save_quiz_draft`
