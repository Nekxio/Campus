# Campus design system

## Overview

Campus pairs an midnight blue teacher workspace with an editorial reading space. Teachers move between a stable set of destinations, then work on one course, class or assessment in context. Students can open a course directly. Warm paper, the open-book mark and the same controls connect the two spaces.

## Colors

| Role             | Token                | Light     | Dark      |
| ---------------- | -------------------- | --------- | --------- |
| Canvas           | `--background`       | `#f6f8fd` | `#101525` |
| Content surface  | `--card`             | `#ffffff` | `#191f35` |
| Ink              | `--foreground`       | `#121b34` | `#eff4ff` |
| Secondary text   | `--muted-foreground` | `#505d78` | `#b7c5e1` |
| Action and focus | `--primary`          | `#314bee` | `#a2b7ff` |
| Selected context | `--accent`           | `#e6ecff` | `#253568` |
| Divider          | `--border`           | `#d5ddec` | `#344262` |

The navigation surface uses `--sidebar` (#101b3c in light mode and #0b1125 in dark mode). Its selected destination uses the paper surface, accent icon and heavier label. The theme menu presents a compact row of Indigo, Azure, Fuchsia and Violet swatches below System. Indigo is the default. Retain the stored accent keys for existing browser preferences. Each palette adapts action, focus and selected-context tokens to the active appearance. The browser remembers the accent independently of Light, Dark or System.

## Typography

Instrument Sans is served locally for headings, object names and the wordmark. Public course, class and policy titles use the system serif stack in `--font-editorial`. Inter Variable handles body copy, controls, forms and tables. Scores and times use tabular figures. Use a single main heading, 28–36 px in the workspace depending on viewport, with a tighter display line height. Working headings range from 16 to 24 px. Student prose has a 68-character measure. French interface labels name the action and its object. Keep private and shared copy distinct. Preserve user-authored text, blank scores, explicit zeroes and acknowledged save states.

## Layout

- The shadcn sidebar occupies 14.5rem when expanded and 3.5rem as an icon rail. The Campus masthead and workspace toolbar share the same height and divider. The masthead, destinations and account control center on the same axis in the rail, with 44px targets. Each collapsed destination retains its name and tooltip. Use a navigation sheet below 48rem and on coarse pointers in windows up to 60rem wide and 31rem high. Align the close button inside the masthead. A temporary confirmation must leave the toolbar usable and recede when the sheet opens. At increased text sizes the desktop frame folds to the rail when less than 42 root em fit. Preserve the manual preference across pages and reloads. Closing the sheet or changing width must release the scroll lock and restore focus. The single toolbar contains the parent destination, current location, command search and theme menu.
- On the home page, the next lesson opens its exact preparation. Upcoming work and the monthly calendar remain distinct. Courses and classes are short lists. When no lesson is scheduled, offer a direct course link. Give the seven days equal widths. Use a marker per lesson up to three, then the actual count. Distinguish courses by shape, color and name, with a key for two to four courses. The date opens a list of the relevant times, classes and preparations.
- The course and quiz catalogues use full-width rows. Group the object, name and context at the start. Keep actions on the same axis across rows and move them below the identity when the container narrows. Preserve the course query and class on return.
- Preparation and correction use a local index beside a single object in focus. Context travels with the destination. On narrow screens the index becomes a named selector. The reader has its own neutral masthead, local section navigation, search and reading measure.
- In the public course introduction, return and copy actions align with the index. The title and summary align with the reading column. Compact views group the two utilities before the title, keeping dossier links beside the introduction. On the assignments tab, put standalone grids and deadlines ahead of long instructions.
- Search opens from the toolbar or Command/Ctrl K. Results are grouped by kind with their context. Arrow keys move among destinations, Enter opens the focused result and Escape restores focus.
- Use 8 px corners on controls and 14 px on cards and dialogs. On compact screens dialogs open against the lower edge with a safe inset. Search stays at the upper edge with a close button alongside the field. Light borders outline inputs and object cards. Group plain text with spacing. Only overlays need elevation. Give form fields a visible name, contextual help and local errors. Buttons on touch surfaces have 44 px targets. Layouts wrap before a translated title or native date field loses its value.
- Use one divider at a section boundary. In plain lists, place dividers between rows and let spacing identify the beginning and end of the list.
- Use the destructive variant for the final destructive action. Keep its description, affected scope and confirmation together. Errors, focus rings, checked states and selected destinations have an additional text, shape or structural cue.
- Use 120 ms for a control state, 160 ms for a menu, 200 ms for a sheet or dialog and 120 ms for closing. Use `--ease-work` and remove nonessential transitions with reduced motion. Keep drafts mounted while an overlay opens. Never gate input or persistence on an animation.
- Confirm clipboard writes in the original button for two seconds or until focus leaves. Reserve the label and icon width. On refusal, keep the explanation beside the action and offer selectable text. Never announce success before the write resolves.
- Show a filter result or an immediate selection in place. Keep recoverable errors and retry controls beside the failed task. Reserve Sonner for events that would otherwise be missed, such as a completed action across navigation. Coalesce identical messages. Default to five seconds for information and eight for warnings and errors.
- Preserve the context of a list when returning from an item. A pending form protects its draft. A confirmation names the affected object and the consequence before an irreversible change. A score of zero remains distinct from an empty mark.

## Identity and delivery

The open-book mark is shared by the shell, favicon and installed-app icons. Run `pnpm assets:identity` after changing its tokens. Open Graph uses a 1200 × 630 local illustration and generic product text. Only data in the public projection can personalize an individual public title. Keep all private metadata and exports within their current authorization boundaries.

## Course navigation and decisions

The home page puts the next lesson, upcoming deadlines and courses next to the calendar and classes. On phones the next task and teaching materials come first. On compact screens the month opens on demand. A selected lesson has an explicit planning link in the workshop heading. List its materials once, above the rest of the course. Associated external resources open directly in a new tab. Keep the usual editing links elsewhere. The course workshop opens preparation, resources, quiz, rubric, correction and student sharing with a retained class and year. The search command is available from the shell and with Command-K or Control-K. It restores focus and supports keyboard navigation. The public module header opens the same search dialog with results drawn only from the current validated course snapshot. The class directory searches its own published courses.

The public directory puts the class and year above a single column of courses. Search spans the available width on phones. Each course row has a primary course link and a description preview. Place any available shortcuts outside that link.

Keep progress local to the edits. Ordinary course saves debounce, with a manual retry and visible offline, pending, acknowledged and conflict states. A conflict names the field, displays each revision and keeps both choices reachable. Active public links show the most recent student-visible changes next to their preview. Calendar confirmations appear in the content flow.

The grading workstation keeps context available, supports assessment and student modes, and links to the next unresolved item. The simulator is private and uses fictional scores. Finalization, reopening, annual purge and removal each have their own confirmation and consequences. The oral desk retains the rubric, timing and individual participant context during a passage. Quiz admissions display a single private invite to the teacher for each participant.

## Components

Use the local shadcn components registered in `components.json`. The sidebar, sheet, menu, dialog, fields, buttons, tabs, cards and alerts own their interactive states. Compose them around the task. Use one ruled row per course in the catalogue. A correction criterion, a roster row or an article paragraph belongs in the work surface it describes.

### Icons and illustrations

Lucide icons identify actions. Four original three-dimensional teaching objects identify content at catalogue scale. The blue book stands for a course, indigo volumes for reference material, a blue folder for a class and a violet tile for a quiz. Render a visible text label alongside an object. The illustration has no separate accessible name. Forms, live grading and timers keep their controls text-led. The sprite and fonts are bundled with the app.

### Approved compositions

The following interaction contracts remain in force across the responsive compositions.

- **Teacher navigation and catalogue.** The sidebar collapses to a named icon rail and becomes a sheet on phones. Home resumes a specific lesson. The catalogue combines title search, class selection and working state. In compact rows, the three course shortcuts share one row in equal-width touch targets. Preserve exact URLs and focus restoration.
- **Daily overview.** Keep the lesson and its preparation links first. Group pending corrections, proposals, follow-up sittings and missing marks under “À traiter” with counts and compact disclosures. Omit empty groups. Keep deadlines beside the existing calendar and favour modules relevant to the next actions.
- **Class link.** Put open quizzes before deadlines and the searchable course list. Keep the primary action reachable on a phone, let students refresh explicitly and show the first five deadlines with access to the rest. Offer materials and resources from the same course row.
- **Empty states:** distinguish first use from an empty search or missing selection. Name the
  missing content and the next available action; do not offer a selection from an empty list.
  Keep one primary creation action, and hide empty selectors and section indexes until they are
  useful. When a directory is absent, its content spans the available work area. Reuse the shared
  Empty composition. Empty states align with the logical start of the surrounding reading area,
  never as centered welcome panels. Keep the title, explanation and action together in a compact
  vertical group, with a prose-width text measure and natural line wrapping. They do not expand
  to fill spare height. Standalone empty workspaces use `Empty.Root` with `variant="surface"`,
  matching the first-class panel: card background, shared radius, `--surface-padding` and a
  relevant Lucide icon in `Empty.Media`. Keep text and actions aligned to the logical start.
  The default plain variant has no fill or padding and serves messages inside existing surfaces.
  The surface's outer edge follows the page reading edge. Empty content nested inside a padded
  work surface uses a compact 16px inset when it has its own fill. Existing filled work surfaces
  own their padding and radius; avoid duplicated padding and decorative dashed borders.
  Keep an empty state's explanation and next action 16px apart; empty validation containers
  must not introduce an extra layout gap.
- **Preparation/navigation:** the workbench pairs a material index with one active item. The editor uses a task rail from 64rem and a labelled native selector below. Preserve
  the four preparation sections, the _Références privées_ disclosure for the local source folder and private links, and manual tab activation.
  Underline the active destination among the six course pages. Below 48rem, “Pages du cours” opens the mobile sheet and names the current page for assistive technology. Preserve class, context, year, section and draft guards. Keep optional course fields before submission. The short form places a wide action below short content on a tall phone and beside the fields on short landscape screens. Expanded fields and actions scroll together. Keep the active field visible after a change of orientation or viewport height. On cancellation, return to the originating class or filtered course list. Keep the form data and title focus on a round trip through the advanced editor. Show privacy before creation and unsaved state after edits. Retain the accessible 200-character name limit, showing the normalized count from 180. Focus an invalid name directly when it is the sole short-form error. The workshop uses a left-aligned search and one row per material.
  Lesson forms group the title, start and end times, with a single-column fallback. Removal belongs to the lesson heading, not a separate empty row.
  Under Contenu étudiant, Présentation du cours uses the existing module save and Formsnap fieldsets.
  Labelled checkboxes hide resources. Each reader link has an origin, display text and destination,
  with contextual anchor and dossier fields. Link controls stack in a single column on narrow screens.
- **Reusable sessions.** Keep the private progression in the planning section. Pair each title with content choices and a date selector. Show changed assignments and unplaced sessions together before applying them. Keep the original calendar labels.
- **Work and practice.** Put private assignment drafts next to the dossier editor and public practice inside the exercise. Reveal the choice, expected answer and explanation in place. Keep feedback in the correction summary with a selectable preview, copy and download. Keep the publication pause next to the active link decision and explain what students still see.
- **Classes/annual:** daily class choices contain only the current Paris academic year, starting
  on September 1. Creation assigns that year automatically; labels say “Classe”, without a year
  selector or repeated year suffix. A sole module class is static context, not a selection control.
  Keep the year explicit in annual management, historical reading and export/purge confirmation.
  Open the selected module history in a read-only sheet with its own scrolling area. Keep the
  annual dossier and its decisions in place, and return focus to the history action on close.
  Show successful exports beside their controls and the purge receipt in the dossier so these
  confirmations leave the mobile history action available.
  Historical module baselines remain intact when reusable teaching content is edited.
  Keep reviewed annual choices, actual counts and receipts. In a closed dossier with cleanup
  pending, show the remaining room count and a keyboard-accessible resume action beside the year
  summary. Keep the teaching history visible and distinguish pending cleanup from completion.
  The annual-management entry stays neutral; preparing permanent closure and confirming deletion
  use destructive treatment. Roster rows expose edit and delete directly, with deletion confirmation.
  Place the short identity marker beside the student name. The same marker accompanies the room
  roster and student name selection. In a quiz lobby, reserve response progress and time remaining for the running quiz. Use labelled presence checkboxes on claimed
  rows and a single primary start action. Place the secondary abandon action beside start, with a
  confirmation explaining that room codes are disabled and no grades or absences are recorded.
  In an import preview, give each duplicate line its own labelled
  checkbox and keep all such lines unchecked by default.
- **Grading:** preserve rubric-table, grid-split, correction-bottom-summary, visible desktop
  context/summary and internal history scrolling. At 67rem of workspace width, move class, course, export and finalization into a separate column. Keep the roster and student summary 20px apart on wide screens. Link an incomplete finalization back to the scoped correction queue when available.
  Read the teacher's rubric as one continuous grid. Use a short anchor index beside the grid on wide screens, switching to a labelled jump selector at 40rem or below and for more than six sections. Keep descriptions visible, align tabular maxima at the trailing edge and show the contribution to each independent result. Show one editable section in place. Hide group selection for a single group. Keep Markdown preview in the editor, calculation and deadlines in disclosures, and one save and cancel bar for the entire draft.
  Keep pdf-inline before filters with manual refresh and a link to outstanding export blockers, including retakes. Export the whole class. Keep only student and assessment modes in the register. Proposal review remains available by direct link.
  On mobile, the grading modes share one row with wrapping labels. The filter trigger sits beside the student-list heading.
- **Oral defenses.** The Notation workspace opens a passage
  from the class roster, with optional shortcuts from the indicative schedule. On a wide screen,
  show one rubric criterion per row and one student per column. Use an individual sheet for a
  solo passage or a narrow screen. Keep the active names, criteria and individual observations
  together. During an active passage, place the roster in a scrollable sheet so opening it
  keeps the scoring area in place. On narrow screens, put the passage switch beside the active
  names and the timer directly below. Switching views
  preserves every draft value and field error. Keep the timer and « Appliquer au groupe »
  secondary to saving. The save summary identifies whose grades will be finalized
  and whose corrections will stay « À évaluer ». One explicit submission saves those choices together
  and returns focus to the free chooser for the same oral assessment.
- **Publication:** preserve publish-sections, shared reviewed preview, scope/decision rail from
  64rem, internal desktop preview scrolling and mobile section sheet. Keep conflict drafts intact.
  Publication aligns class, current state and the single publish command in three columns from 80rem. Put copy actions beside the published links. Refresh is secondary; unpublish remains a separate destructive action in the rail.
  The preparation checklist opens in a sheet with missing and present content grouped, keeping
  the student preview and publication actions in place. Compact views have a return link from the preview to the single decision control.
- **Public reading:** neutral header, flexible main and footer fill the viewport. Class search accompanies the list of published courses. From 64rem course contents share a two-column grid with the reader. A sticky index occupies the smaller column. Compact views open the section sheet and restore focus. The teacher preview uses the same content renderer. Preview omits public returns/footer.
  Highlight only the next deadline. Keep expanded instructions, objectives, blank-rubric disclosures, deadlines and exercise detail.
  ContentCard retains neutral/learning/practice roles; external links announce a new tab.
  Dossier cards share a height, with titles wrapping at the top and criteria counts, totals and
  deadlines at the bottom. Filled cards expose hover, active and full-card keyboard focus.
  CodeBlock remains keyboard-scrollable; revealing a correction is an ordinary action.
  Course materials keep case documents beside the workshop catalogue where the reading surface
  fits two columns. At narrow widths the two blocks stack. They share search and filters. Only
  workshops count toward the six-row page size and page counter. Rows have 48px minimum targets and
  shared dividers. Workshops follow scheduled lesson time and the order within each lesson, with the
  lesson title and date under each title when linked. Unscheduled workshops remain available.
  Search matches titles and lesson names regardless of case or accents and combines with a native
  scope for available types, semesters and lessons. Search and scope reset pagination. Course links
  address the tab, persistent detail ID and section in the URL. Workshops and case documents open
  in a right-hand sheet over the catalogue. The sheet fills the viewport on phones, and direct
  links render inline before hydration. Closing the sheet restores the query, scope, page and focus.
  Following a detail link focuses its target heading.
  The introduction preserves paragraph breaks and links to the available dossiers. The Dossiers
  et remises tab lists the dossier cards in semester order and restores focus to the card on return.
  Each dossier puts its section shortcuts immediately after the title, then shows Sujet, À rendre
  et notation and Remise in sequence. Group names, summaries and totals stay visible in a single
  column. Each group has its own initially closed disclosure with a distinct accessible name.
  The complementary resource index also
  lists each associated instruction, rubric and resource link once. An exercise with a correction
  uses horizontally aligned Énoncé and Corrigé tabs. An exercise with only a statement opens
  directly in reading mode. The exercise title sits above the reading surface. In the inline
  fallback, the return link aligns with the inner reading edge.
  Instructions, exercise statements and corrections, session notes and submission instructions
  share a Markdown reader with a 75ch reading measure, semantic headings and tables, HTTPS links,
  lists, bold text and inline code. The dossier shows its Paris deadline and submission instructions.
  The deadline reminder links to the matching dossier’s submission section. Put common grading
  and PDF formatting, with the template download, in individual keyboard-accessible disclosures.
  Reference-document complements use the same disclosure behavior.
  Blank rubric criteria use compact spacing. Wider tables scroll within
  their own keyboard-accessible region. Fenced code retains
  its whitespace, language label and syntax colors; HTML remains literal text. Supplemental
  correction code uses the same labelled block with a separate 16px gap.
  Exercise code blocks place the language on the left and an always-visible, icon-only copy
  button on the right, with a 44px target and an accessible French name. Copy preserves the raw
  source, including whitespace, without the language label. A check icon and polite announcement
  confirm success for two seconds; failure selects the code and explains how to copy it manually.
  HTML that embeds CSS or JavaScript has language tabs for the available parts and a
  Fichier complet tab that copies the original file. Adjacent fenced examples with explicit
  paths (for example `svelte src/routes/+page.svelte` and `ts src/routes/+page.ts`) use one tab
  per file. A named file stays intact even when it contains several languages. Unnamed,
  standalone examples keep their existing labelled block.
  Partial text selection and horizontal keyboard scrolling remain available. Bash, sh and shell
  blocks highlight commands, strings, comments and variables; Svelte blocks also highlight runes.
- **Access/applications:** an illustrated passkey spread that stacks on phones and separate activation help. Link to the connection controls and keep activity after configuration. Preserve native
  profile/consent/revocation forms, grouped requested permissions, real authorization state,
  clipboard fallback and conflict recovery. Keep technical identifiers out of consent.
  Account routes share one persistent shell with two views: personal information/access, and
  connected applications (calendar and MCP). Keep existing URLs and native form actions. Protect
  unsaved profile and calendar input when changing views; retain route titles and active navigation.
  Keep the two account destinations together in the page header. Group profile actions with the name
  field and separate read-only sign-in information. Keep the permission list and the connection
  commands side by side when space allows. With no grants, show the empty state above the commands.
  Keep a direct link to each section and place the school calendar before recent activity.
  Show the subscription action beside or below its field. Put the final connection action after the mappings.
  Use native disclosures for the optional Codex command that requests all available rights, the
  granted permissions and each activity receipt. Clipboard feedback confirms the copy only.
- **Legal:** public shell with a desktop contents rail, a 65ch article and 58ch paragraphs,
  mobile contents disclosure with 44px links, divided definitions and readable cookie inventory.
  The footer belongs to public course, legal and error pages. Private workspaces, access and the
  fatal fallback use their established shells. Keep truthful disclosures of connected AI tools
  and data processing.
- **Quizzes:** keep visible library actions, contextual drawers, acknowledged autosaves with reconciliation, an explicit room opening and a visible frozen state,
  eligible-student selection with loading/error/empty states, and factual incident wording.
  Use the course syntax highlighting for quiz source, fenced snippets and inline code in
  prompts and choices. Preserve whitespace and keep exam code free of copy actions.
  See the [quiz email pilot workflow](#quiz-email-pilot-workflow) for signup and attendance review.
  Library actions keep their column positions across quiz states. On narrow screens, the
  room or results action sits on a second line within the same cell.
  Wide monitoring retains its nonmodal 24rem inspector below the measured header; mobile uses a
  modal sheet. Open the participation notice next to its trigger without moving the roster.
  Preserve student timer/save status, fullscreen fallback, question navigation,
  pre-submission summary and confirmed submission after acknowledged saves.
- **Quiz closure.** Use the existing confirmation dialog. Keep a summary and final action around a scrollable list of unresolved cases, with a named choice per student and no default zero. Show the remaining decision count. Offer the grouped absence action only for unclaimed, disconnected entries. Announce the grade transfer separately and keep the grid link disabled until confirmation. A displaced student tab has one explicit resume action. A conflicting draft shows both the local choices and the saved ones before replacement.
- **Personal review:** retain 15-minute expiry, one open correction, two-column option order,
  mobile icon placement, text/icon feedback, focus/visibility/print hiding and clearing private
  state before full-page return. Never claim screenshot prevention.
- **Forms/time:** preserve Formsnap/Superforms, integer entry, blank versus zero, acknowledged draft saves and explicit consequential decisions,
  independent comments, HTTP 409 drafts, field-error focus and action toasts. Save bars stay in
  flow on narrow/coarse-pointer layouts; keep safe areas. Preserve French/Paris dates, seconds
  through 60 seconds and existing quiz-duration steps/bounds.

## Quiz email pilot workflow

The published class and course footers open one compact signup dialog with one email field, an
initially unchecked consent checkbox and one submit action. The confirmation shows the form title,
a check icon and a neutral receipt. Return focus to the footer trigger when the dialog closes and
show the withdrawal link alongside it. Keep the withdrawal link in each email's footer discreet
and legible, with a clear action on the withdrawal page.

In the private class roster, show the student's attached address or a missing-address label.
Show withdrawn and suspended states where applicable. Show the identity marker beside the name
only for homonyms. The envelope icon beside the edit action opens a picker of unmatched requests
from the class. The add and edit forms collect the student's name.

Group student access actions in one row of labelled icon buttons in the room sidebar. Email
invitations and individual codes appear in the lobby beside the copy and open actions for the
student link. Keep attendance labels on the selection controls. The email action opens a dialog
listing students whose attached addresses have current agreements. Preselect the participants
eligible for an invitation and let the teacher uncheck absentees. Show the
recipient count and close or submit the review with Cancel and Send invitations. Keep the
personal codes accessible from the lobby for direct sharing. The teacher can reopen the dialog to
invite late signups before the start.

The invitation uses a warm neutral card with one coral button to open the quiz. Show the
personal code below the button and place the withdrawal link and sender address in the footer.

## Verification

Use fictional fixtures to check both themes, 320px/mobile/desktop, long content, keyboard focus,
reduced motion and loading/empty/error states. Text/placeholders target 4.5:1; large text and
essential control boundaries 3:1. No private records in captures or assets. Production HTTPS,
passkeys and external resources require separate acceptance; local checks do not certify them.
