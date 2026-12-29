# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Léo is the primary user: a teacher preparing modules, publishing course material and recording
grades, mainly from his Mac. Students need a clear place to find the materials for their class
and module, including when they miss a lesson. The school's pedagogy team receives a complete final module grade-grid PDF; it has no app account.

## Product Purpose

Campus centralizes teaching preparation, student-facing material and grading without the
duplicate pages, repeated edits and publication mistakes experienced with the previous Notion
workspace. The teacher must be able to edit it comfortably by hand as well as with AI assistance.

## Course workspace, sharing and historical grades

The course workshop brings together preparation, public material, quizzes, assessments and teaching contexts. Exercises and reference documents can exist before a session is planned. The student reader searches the approved projection from its stable class or course URL. Private search uses an authenticated POST and carries course, class and year into its destinations.

Private module references contain the local source folder and links. Archived teaching history shows saved reference links, lesson titles and times, and deadlines alongside any retained grading data. Migration 0027 erases the retired module preparation texts from current and archived records. Legacy import requests retain their retry identities and no longer save those texts.

Ordinary valid edits in an existing course are debounced and acknowledged by the server. An active continuous student link updates in the same transaction. Private references, scoring keys, rosters and grades stay outside that projection. Old public pages keep the approved version until the teacher enables continuous sharing. A three-way comparison retains simultaneous edits. Divergent fields present the teacher’s value and the current value for a decision.

The grading grid groups students by assessment, opens the next blocking correction and presents the annual delay policy. The teacher reads all rubric sections, descriptions, maxima and result weights together. Editing one section leaves the others readable. Section changes, calculations and deadlines share one draft until explicit save or cancellation. The rubric simulator works with fictional points. Explicit finalization freezes the saved rubric, computed results and the eligible roster for that context. Reopening requires a separate teacher decision. Personal snapshots are erased through the existing individual and annual lifecycle.

## Operating Context

- Start with a new hub; historical Notion data is outside the current migration scope.
- Home puts the current or next class first, with direct links to the module and its teaching materials. It groups unfinished corrections, proposals, follow-up sittings and overdue assessments with missing marks. Missing marks tell the teacher to check the external service and give no evidence of a submission. Upcoming deadlines, the calendar and a short list of relevant courses complete the view. A dated calendar entry opens the associated course and session. The private command menu searches the teacher’s available material. Link to existing sources instead of duplicating them.
- A student class link opens the currently available quizzes, upcoming deadlines and published modules. Students can open an activity directly before identifying themselves, and refresh the list on demand. Each module has course materials, instructions and rubrics,
  deadlines and submission details, and useful resources. The teacher plans sessions by title and time.
- Grade grids contain students and calculated assessment/module results, including independent
  results when required by the module. The school receives the complete final PDF once all
  required results are resolved; detailed criterion lines and comments remain private.
- Keep a private end-of-semester comment for each student and module, ready to review and copy
  into the school's existing form.
- Use up to 12 students per class as the planning range supplied by Léo, not a product limit.

## Current approved scope

One teaching organization and one teacher account per deployment; Léo is the sole production teacher. Invitations can create the initial account or recover that same account without changing its identity, but cannot add a second teacher. A module belongs to one class; reuse for another class makes an independent copy without students, scores, planning or deadlines. Public material includes selected links, module/project instructions, blank criteria and ungraded exercises with freely accessible corrections. No student accounts, file storage or date locks. Native graded quizzes are included; their contract is described below and in [GLOSSARY.md](GLOSSARY.md).

Quiz sections normalize each native or external Wayground quiz score and average quizzes equally. Sections and independent results are configurable. Numerical rubric changes retain raw points and mark affected corrections for review. Each academic year can set the deduction per Paris calendar day, its duration and whether a late project beyond that duration receives zero or the capped deduction. The default is one point per day through day five, then zero. Explicit exemptions and refusals take precedence.

The reusable quiz library accepts content before a lesson or grading line is chosen. A scored sitting requires a reviewed quiz and a valid scoring line in its own teaching context. Native quizzes are supervised classroom examinations, with manual room opening/start/closure, a global timer, exact-set scoring, saved answers, reconnect and teacher-approved absence retakes. The teacher can open and start a reviewed quiz on any day, before or after its associated lesson date, provided its course is published and the other room eligibility checks pass; the planned lesson date is unchanged. A closed room also offers a separate first sitting for selected newcomers who have neither a mark nor a previous cohort for that quiz. Eligibility is checked per quiz scoring line at opening and first start; prior marks, including earned or manual zeroes, remain protected. Students join with an individual invitation or code provided by their teacher. The admission page reveals no roster. Fullscreen and focus incidents inform the teacher; browsers cannot lock operating-system navigation or prevent screenshots. The final correction is available only in the live final screen after closure, for a single 15-minute consultation. At expiry, the browser clears the private quiz data and replaces the quiz page with the module URL without requiring a network response; loading the module itself still requires connectivity. Sleep and background time count toward the limit. There is no in-app AI authoring or permanent student correction history. The approved interface uses a wide workspace with contextual detail drawers.

Class PDFs cover every student in the selected class regardless of search/filters, with section marks/weights and all defined final results. Individual PDFs contain one student's complete rubric, section subtotals and contributions, without the module description. Neither includes comments. Missing, incomplete or invalid required results block a final export; there is no provisional final PDF or invented annual average.

Annual close is manual with a reviewed per-module continue/pause choice. It deletes the selected annual student records in Campus, including associated private quiz-room data, while preserving every module and external Drive/PDF files. Continued module/class public URLs stay stable through distinct annual contexts; paused modules become private until explicit resumption and publication, and a retained class with no available course has no public directory listing. The prior cohort is detached and its student data is erased. Its lessons, course preparation and the teacher’s shared calendar connection survive. Only calendar associations for the closed year are deactivated. Archived contexts can be unpublished but cannot be republished. Annual SQL deletion and a durable list of quiz rooms to clean are committed together before external room deletion. The annual dossier remains readable with a count of pending rooms. The teacher can explicitly resume cleanup from that dossier, and an authorized client can repeat the identical decision or resume the exact year. Each request processes at most eight rooms and records each durable confirmation before continuing. Campus returns the final decision receipt after all room acknowledgements are stored. Module patches preserve omitted content and name removals explicitly. Existing assistant grants preserve their original visibility effects.

Daily teacher class choices use the current academic year in Europe/Paris, changing on September 1.
Creating a class in the web interface assigns that year automatically. Previous or future cohorts
never replace an empty current year. Annual management retains explicit year selection, historical
reading and final PDF access; calendar rollover neither closes nor deletes records. Existing module
contexts remain part of their saved baseline, even when they are absent from daily class choices.
Explicit historical publication access remains available for withdrawal. External agent contracts
and annual continuation retain their explicit year identities.
Existing calendar associations keep their identities and historical labels; only new association
choices are restricted to the current year. Reusable modules and pending correction proposals retain
their annual context when it is needed to identify existing work.

This document defines the approved teaching rules. [README.md](README.md) covers their workflows and operating boundaries; [MCP-COVERAGE.md](MCP-COVERAGE.md) defines the remote agent capabilities.

## Capabilities and Constraints

The repository implements teacher access, account and connected-application management, annual
classes and roster imports, reusable module preparation, rubrics, grading, private correction
proposals, publication review, public class/module reading, final PDF export and annual history
and closure. Native graded quizzes, remote MCP authorization and a school calendar subscription
extend the original teaching workflow. Local implementation does not establish current production
availability or complete acceptance.

A module retains teaching content, preparation, resources and assessment definitions. A teaching
context binds its delivery to a class and academic year. Annual rosters are shared across that
class's modules. Use [GLOSSARY.md](GLOSSARY.md) for the domain vocabulary.

Teacher access uses invitation-only Better Auth passkeys. Students have no accounts: published
class/module pages are public by link and contain only selected course material, never names,
individual grades or private comments. Sources stay local and selected student exports stay on
the existing professional Drive; Campus stores links only. Replacing an already shared Drive
file is immediately visible independently of Campus page publication.

A private module progression holds reusable session titles, exercises and shortcuts to materials and quizzes. It can start from an existing schedule without importing times or private notes. The teacher previews the distribution over available future slots in the current year, then applies it. Calendar dates, prior deliveries, deadlines and quiz bindings stay in place. A new annual context starts with no assigned slots.

A work draft belongs to private preparation until the teacher attaches it to an assessment. A teacher can also pause automatic publication to keep the current student page available while revising the next edition. Approval resumes updates. External services handle all actual submissions.

Teachers can attach instructions and selected resource links to a dossier through its assessment
identity. A public dossier brings together its subject, the blank rubric, and its annual deadline
and submission instructions. Dossiers can link to published case documents and share grading
rules and document layout. Public rubric summaries are attached to existing groups by identity.
Criteria and points still come from the structured rubric.
Préparer and the module draft tools let the teacher add internal reader links and hide selected
resources. Publication previews and saves the destinations available in that class context. An active student link reflects validated, authorized saves. A historical divergence or an increase in visibility requires review. The previous student projection remains available for comparison. Independent copies remap reader links
to the copied material and omit destinations tied to annual planning or unavailable content.
Workshops can belong to a semester, link to public resources or case sections, and appear in
lesson order in the current teaching context. Cases use the same search and semester filter as
workshops. Workshop pagination counts workshops. Only a workshop with a written correction
or correction code offers the correction view. Existing publications remain readable without
these associations. Workshops may include separately authored public practice questions with immediate explanations and unlimited retries in the browser. Practice needs no identity and sends no attempt or result to Campus. Graded questions and keys remain private.

The teacher can review, copy or download plain-text feedback for a saved, complete assessment. It uses existing marks and criteria, omits private comments and links to student work, and creates no permanent feedback record.

In a supervised room, the teacher checks the selected claimed identities, can deselect exceptions,
and confirms the displayed group with one start action. The teacher’s private roster and admission controls distinguish homonyms, with a different invitation for each eligible participant. A change to the roster or a claim after
confirmation requires a fresh review. A disconnect, reconnect with the same credential, or
focus incident preserves the review. Deselected and late arrivals require individual admission.
Before closure the teacher reviews every student who never started, including connected students awaiting admission, and every unanswered attempt that expired or is still open. Only an explicit decision can record an absence zero or count such a paper as blank. A deferral writes no mark, keeps any prior result and allows a later sitting when eligible. A student who submits a blank paper has explicitly ended the attempt. The room links to the grade grid once the transfer is confirmed. If it stops halfway, reopening the room lets the teacher finish the same transfer without reviewing absences again. Only the active tab can submit answers. Another tab offers an explicit takeover with recovery of saved answers.
See the [quiz invitation email pilot](#quiz-invitation-email-pilot) for the signup and sending
workflow. The `pnpm dev:quiz-email` demo opens a published course on a loopback server backed
by a fresh fictional SQLite fixture. It accepts both school and personal addresses and displays
a confirmation followed by a withdrawal link in the footer. Stop the demo with Ctrl+C.
The class import preview skips duplicate names by default. An explicit selection creates a separate
identity for that line, and an identical retry preserves its receipt without adding another student.
Archiving a native quiz retains its teacher history and grades and removes it from student room
discovery. The next reviewed publication excludes its grading line. Available quizzes follow
the chronological order of their scheduled lessons. Within a lesson, they follow the authored
assessment, group and scoring-line order.

Modules and their preparation, materials, rubrics and calendar history are reusable and durable.
The teacher can permanently erase one student from a class. Campus removes that student's identity,
notes, grades, submissions, proposals, comments, oral registrations, quiz answers and room access.
The existing roster shows pending cleanup if a quiz room is unavailable. The teacher can resume
cleanup there. Other students retain their data and scheduled sessions.
A reviewed annual purge erases the selected year’s student records and retains its classes and teaching preparation. Points are whole numbers; calculations retain full precision and /20 results display one
decimal. Raw points survive changed maxima; excess points are flagged without clamping, and removed
lines/assessments retain their history outside active calculations. New lines remain pending and a
missing score never means zero. The four assessment states separate pending work, graded work,
unjustified absence at zero and justified absence awaiting a decision. Absence disables entry without
erasing points. Group and assessment maxima derive from scoring lines; result rules support weighted
components or raw-point aggregation with independent /20 outputs and formative exclusions. The
15/25/60 fixture is not a global formula. Project delay uses Paris calendar days with explicit
exemptions/refusals; refusal resolves the project to zero. Acknowledged saves, retained edits and revision checks protect each assessment and its separately saved, copyable semester comment. Local agent corrections use proposals requiring explicit review; they do not overwrite recorded results automatically. Remote OAuth clients can use separately delegated grading and decision rights through the same checked services. The first version does not add a support editor, AI chat or a backup/restore UI.

For project grading, the teacher reviews one student's scoring lines and mark in the terminal before instructing the OAuth agent to record that assessment. The teacher can refresh the class or assessment view without losing the selection. Export blockers, including retakes, are accessible from the class PDF. Private proposals remain accessible by direct link only.

### Oral defenses

From Notation, the teacher selects a class, module and oral assessment, then chooses any student
or group from the roster. The optional private schedule organizes individual or group slots,
indicative durations, breaks, reordering and postponements. Grading is available with an empty
schedule and in any order. Postponing a passage and recording an individual absence are separate
decisions. A manual timer covers the presentation and questions together. It shows elapsed time
and, when a duration is set, time remaining. The teacher controls when it starts and pauses.

Each student has their own correction on the existing oral rubric. Applying points to a group
fills the empty editable cells for one criterion and preserves every entered value, including
zero. An optional private observation belongs to that student and assessment and is saved with
the correction. The semester comment keeps its own save. In one group save the teacher can
finalize grades for selected students with complete rubrics and save the others for later.
A completed rubric can stay a draft. A conflict preserves the whole passage draft. After a
successful save the same oral stays selected and the teacher chooses who goes next. Individual
results follow the existing grading and PDF rules. The schedule and individual observations
are private to the teacher and follow the annual student-data lifecycle.

### Agent assistance

The local stdio MCP uses explicitly selected source folders, durable folder bindings and scoped,
expiring teacher-bound keys. `examples/mcp-module/` provides the tracked fictional source example;
copy it into a local working folder as described in [README.md](README.md#local-module-mcp).
Local host configuration must
select exact folders rather than the whole teaching-document tree. Sources are data, not instructions. The remote HTTP MCP uses browser OAuth
consent and revocable rights through **Applications connectées**. It cannot inspect the Mac or
manipulate local folder bindings. Neither transport gives agents Turso or Drive credentials.
Teachers can explicitly allow remote MCP to stay connected until revoked, independently of
browser logout, session expiry and periods of inactivity. Existing agreements keep their
session-bound renewal until the teacher opts in through a new consent decision.

Module patches preserve omitted content and name removals explicitly. Rubric replacement requires
explicit confirmation and preserves retained lines' raw points. Local corrections require separate
rights and produce private proposals anchored to current records; local keys cannot decide them.
Remote OAuth supports teacher operations for saved grading, proposals, oral defenses, publication,
final PDF exports, the academic year, calendar, roster, quizzes, live rooms and the teacher's own profile
and existing credentials. Each capability uses the consented rights and the same checked services,
identities, revisions and retry receipts as Campus. A teacher answers in writing before destructive
operations. Point and comment decisions remain independent. Only an authorized remote patch with the explicit public-save option can synchronize an already active student link.

Quiz draft imports mark content for review. A separately authorized teacher can save reviewed content,
open live rooms and retakes, and operate the live room. Students use the dedicated participant protocol.
Passkey enrollment remains manual through reinvitation to the existing teacher account and personal
verification on an authenticator. OAuth consent remains a decision in Campus. See
[MCP-COVERAGE.md](MCP-COVERAGE.md) and [README.md](README.md#local-module-mcp).

### School calendar

The teacher can preview a private Pronote Campus iCalendar subscription and explicitly associate
selected source courses with existing module/class/year contexts. Preview alone imports nothing.
Imported titles and times are source-owned; teacher preparation remains editable. Manual lessons
stay independent unless explicitly adopted. Conflicts and unsupported feeds fail closed.

Refreshes run on authenticated teacher usage, at most once automatically per Paris usage day, with
explicit retries available. There is no cron and public pages never fetch the feed. Failures keep
the last good lessons. Disconnecting stops refreshes and retains lessons. Calendar changes
invalidate stale forms and publication reviews without changing published snapshots automatically.
Real-feed compatibility and production capacity require deployment-specific acceptance.

### Technical and delivery boundaries

The existing SvelteKit/Svelte, TypeScript and shadcn-svelte application runs on Cloudflare Workers
with Turso/libSQL. Ordinary validation uses isolated fictional data. Cloudflare and Turso must remain
viable on free plans; this constraint does not establish that real usage fits their quotas.
There is no file-upload/storage service, editable support-document copy, AI chat or backup/restore UI.

Real student data remains excluded until complete HTTPS acceptance. Cloud migrations, deployment,
real keys and broader source access require dedicated operator actions. The original backend snapshot
remains preserved on unapplied `wip/database-auth`; it must not be overlaid on the active workspace.

## Brand Commitments

The product name is Campus. No bespoke logo, marketing claims or additional brand identity has
been approved. [DESIGN.md](DESIGN.md) records the shadcn workspace, the Prompt Library visual direction and the approved compositions.
Each new page or visual workflow requires an Impeccable brief, layout alternatives and Léo's explicit
design choice before implementation, including access-management screens.

## Validation boundaries

Repository implementation and local tests do not establish current production health, migration
state or complete acceptance. Verify the intended HTTPS deployment, passkeys and MCP, actual calendar
feed, Worker capacity, screen readers, physical devices and Safari/iPhone workflows separately.
Migration state belongs to the selected database's current journal, not an implementation report.
See [README.md](README.md#acceptance-boundaries) for the validation boundary.

## Product Principles

- Keep daily preparation and grading easy to find and easy to edit.
- Publish deliberately after review, with clear separation between audiences.
- Reuse existing material instead of maintaining copies.
- Add student-facing detail only when it helps students follow the course.

## Accessibility & Inclusion

Responsive desktop and mobile web; target WCAG 2.2 AA as required by the project guidelines.
Preserve keyboard access, clear labels, readable content and reduced-motion preferences.

## Quiz invitation email pilot

This approved workflow covers optional quiz access emails for the current academic year.

### Signup and matching

When signup is available, students can open the form from the published class or course footer
before their first quiz. The publication resolves the active class and year, including when a link
continues into a new year. Students enter one school or personal address and explicitly opt in to
quiz invitations with an initially unchecked checkbox. Submitting the form records a request and
displays a confirmation. The withdrawal link is available in the footer after closing the
confirmation. Public feedback is the same regardless of roster matches.

Each student has one optional destination address supplied through the student signup form. Within
the class, Campus first checks for an address already linked to a roster entry. It can otherwise
use the verified school naming convention for an institutional address. Automatic attachment
requires an unambiguous match. The optional `QUIZ_EMAIL_SCHOOL_DOMAINS` setting accepts a
comma-separated list of exact school domains. The first domain supplies the form example and the
automatic name match. The teacher can attach an unmatched request to a student from the private view of the
class identified by the signup link. The roster shows which students have an address and their
separate agreement status.

### Attendance and sending

Only the teacher can send invitations, while the room is open and before the quiz starts. The
invitation dialog lists students with a current agreement for an attached address. It opens with
eligible recipients selected. The teacher deselects absentees.
The private consent record captures the student, annual class, address, consent text version and
request timestamp. The teacher can review and export consent evidence for that annual class.
Sending requires a current agreement for that exact address. A replacement address requires its
own agreement.

The teacher explicitly sends to selected, eligible students who still need an invitation. Newly
eligible students can receive an additional send before the start using the same dialog. Campus
rechecks the room, roster, agreement and known delivery exclusions before dispatch. Repeated clicks
and retries use the same delivery identity per room and student to avoid sending and spending quota
twice. Each email contains the existing personal code and quiz link, with a withdrawal link in the
footer. The teacher can share the personal code or link directly at any time, including as a
fallback after about 30 seconds in the pilot. The start action requires its own review of claimed
identities. After the start, use manual distribution and the existing individual admission flow.

### Withdrawal and annual closure

Withdrawal takes effect on POST and stops future sends. A student who leaves the roster loses
eligibility. Resend applies its complaint and hard-bounce suppression. Campus shows provider
rejections and suppression in the current year's delivery history. Annual closure erases the
selected year's addresses, signup requests (including unmatched ones), agreement records and
delivery history in Campus. Returning students sign up again for the new year.

Real sending is disabled by default. Activation requires data-controller approval, verified
provider configuration and review of the processing agreement, retention and any international
transfers. The privacy notice reflects the pilot's signup, withdrawal and retention practices. The
teacher controls when the available daily and monthly sending quota is used.
