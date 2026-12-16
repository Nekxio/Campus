# Campus design system

## Overview

Campus pairs the shadcn-svelte workspace with the art direction of Prompt Library. The teacher navigates between stable destinations in a light sidebar, then works on one course, class or assessment in context. The public course opens directly to reading. The same warm surfaces, typography and icons identify both spaces.

## Colors

| Role             | Token                | Light     | Dark      |
| ---------------- | -------------------- | --------- | --------- |
| Canvas           | `--background`       | `#f5f4f0` | `#1c1b1a` |
| Content surface  | `--card`             | `#fdfcf9` | `#252422` |
| Ink              | `--foreground`       | `#262528` | `#f4f1ed` |
| Secondary text   | `--muted-foreground` | `#5d5a58` | `#c3bfb9` |
| Action and focus | `--primary`          | `#aa391d` | `#ffa184` |
| Selected context | `--accent`           | `#f6e5db` | `#4a3128` |
| Divider          | `--border`           | `#d7d3cc` | `#4b4742` |

The theme menu presents a compact row of Coral, Blue, Green and Violet swatches below System. Coral is the default. Each palette adapts action, focus and selected-context tokens to the active appearance. The browser remembers the accent independently of Light, Dark or System.

## Typography

Instrument Sans is served locally for headings, object names and the wordmark. Inter Variable handles controls, forms and tables. Scores and times use tabular figures. Use a single main heading, 32–53 px depending on viewport, with a tighter display line height. Working headings range from 16 to 24 px. Student prose has a 68-character measure. French interface labels name the action and its object. Keep private and shared copy distinct. Preserve user-authored text, blank scores, explicit zeroes and acknowledged save states.

## Layout

- The shadcn sidebar occupies 14.5rem when expanded and 3.5rem as an icon rail. The Campus masthead and workspace toolbar share the same height and divider. The masthead, destinations and account control center on the same axis in the rail, with 44px targets. Each collapsed destination retains its name and tooltip. Below 48rem the navigation becomes a sheet. The single toolbar contains the parent destination, current location, command search and theme menu.
- On the home page, the next lesson opens its exact preparation. Upcoming work and the monthly calendar remain distinct. Courses and classes are short lists. Use a compact invitation to resume work when the calendar is empty.
- The course catalogue has an illustrated two-column grid when its actual container allows, a single column on smaller screens, a class filter and a status filter. The query and selected class survive returning from a course. Quiz cards use the same object language.
- Preparation and correction use a local index beside a single object in focus. Context travels with the destination. On narrow screens the index becomes a named selector. The reader has its own neutral masthead, local section navigation, search and reading measure.
- In the public course introduction, the class return link sits above the title at the leading edge. Dossier links and the copy-link action share a neutral, start-aligned column beside the title. On narrow screens the actions follow the course description.
- Search opens from the toolbar or Command/Ctrl K. Results are grouped by kind with their context. Arrow keys move among destinations, Enter opens the focused result and Escape restores focus.
- Use 6 px corners on controls and 12 px on cards and dialogs. Light borders outline inputs and object cards. Group plain text with spacing. Only overlays need elevation. Give form fields a visible name, contextual help and local errors. Buttons on touch surfaces have 44 px targets. Layouts wrap before a translated title or native date field loses its value.
- Use one divider at a section boundary. In plain lists, place dividers between rows and let spacing identify the beginning and end of the list.
- Use the destructive variant for the final destructive action. Keep its description, affected scope and confirmation together. Errors, focus rings, checked states and selected destinations have an additional text, shape or structural cue.
- Motion gives feedback to focus, menus and disclosure. Use the existing 140/220 ms tokens and respect reduced motion. Keep drafts mounted while an overlay opens. Progress only claims what the server has acknowledged.

## Identity and delivery

The open-book mark is shared by the shell, favicon and installed-app icons. Run `pnpm assets:identity` after changing its tokens. Open Graph uses a 1200 × 630 local illustration and generic product text. Only data in the public projection can personalize an individual public title. Keep all private metadata and exports within their current authorization boundaries.

## Course navigation and decisions

The home groups the selected day, courses and classes. The course workshop opens preparation, resources, quiz, rubric, correction and student sharing with a retained class and year. The search command is available from the shell and with Command-K or Control-K. It restores focus and supports keyboard navigation. The public module header opens the same search dialog with results drawn only from the current validated course snapshot. The class directory searches its own published courses.

In the public class directory, the module count and search sit above the cards in a centered reading column up to 58rem wide. The search uses the full column width on phones. Each card is one course link with a focus outline and a two-line description preview.

Keep progress local to the edits. Ordinary course saves debounce, with a manual retry and visible offline, pending, acknowledged and conflict states. A conflict names the field, displays each revision and keeps both choices reachable. Active public links show the most recent student-visible changes next to their preview. Calendar confirmations appear in the content flow.

The grading workstation keeps context available, supports assessment and student modes, and links to the next unresolved item. The simulator is private and uses fictional scores. Finalization, reopening, annual purge and removal each have their own confirmation and consequences. The oral desk retains the rubric, timing and individual participant context during a passage. Quiz admissions display a single private invite to the teacher for each participant.

## Components

Use the local shadcn components registered in `components.json`. The sidebar, sheet, menu, dialog, fields, buttons, tabs, cards and alerts own their interactive states. Compose them around the task. The catalogue can use one card per course. A correction criterion, a roster row or an article paragraph belongs in the work surface it describes.

### Icons and illustrations

Lucide icons identify actions. Four original three-dimensional teaching objects identify content at catalogue scale. The coral book stands for a course, indigo volumes for reference material, a teal folder for a class and a violet tile for a quiz. Render a visible text label alongside an object. The illustration has no separate accessible name. Forms, live grading and timers keep their controls text-led. The sprite and fonts are bundled with the app.

### Approved compositions

The following interaction contracts remain in force across the responsive compositions.

- **Teacher navigation and catalogue.** The sidebar collapses to a named icon rail and becomes a sheet on phones. Home resumes a specific lesson. The catalogue combines title search, class selection and working state. On compact cards, the three course shortcuts share one row in equal-width touch targets. Preserve exact URLs and focus restoration.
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
  Module destinations stay Préparer, Quiz, Barème, Notation, Publication, with desktop links/mobile
  bottom sheet, retained class/context/year/section, and existing dirty-navigation guards.
  Lesson forms group the title, start and end times, with a single-column fallback. Removal belongs to the lesson heading, not a separate empty row.
  Under Contenu étudiant, Présentation du cours uses the existing module save and Formsnap fieldsets.
  Labelled checkboxes hide resources. Each reader link has an origin, display text and destination,
  with contextual anchor and dossier fields. Link controls stack in a single column on narrow screens.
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
  roster and student name selection. In a quiz lobby, use labelled presence checkboxes on claimed
  rows and a single primary start action. Place the secondary abandon action beside start, with a
  confirmation explaining that room codes are disabled and no grades or absences are recorded.
  In an import preview, give each duplicate line its own labelled
  checkbox and keep all such lines unchecked by default.
- **Grading:** preserve rubric-table, grid-split, correction-bottom-summary, visible desktop
  context/summary and internal history scrolling. Separate roster and student summary by 24px.
  The rubric has a section index beside criterion entry from 58rem of container width. From 68rem, an adjacent calculation inspector shares the work area. Narrow screens use a labelled section selector. Index choices are 44px with a 20rem vertical scroll
  cap only for long lists; no horizontal overflow or clipped focus. Calculation and deadline destinations share the rubric toolbar. Fieldset legends sit inside
  their surface; the outer surface owns background and padding. The expanded criterion editor
  provides a collapsible, live Markdown preview of the unsaved description.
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
  Publication uses one publish command beside the class selector, without a duplicate decision
  panel in the rail. Refresh is secondary; unpublish remains a separate destructive action in the rail.
  The preparation checklist opens in a sheet with missing and present content grouped, keeping
  the student preview and publication actions in place.
- **Public reading:** neutral header, flexible main and footer fill the viewport. Class search accompanies the list of published courses. From 64rem course contents share a two-column grid with the reader. A sticky index occupies the smaller column. Compact views open the section sheet and restore focus. The teacher preview uses the same content renderer. Preview omits public returns/footer.
  Keep expanded instructions, objectives, blank-rubric disclosures, deadlines and exercise detail.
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
- **Access/applications:** compact passkey card and separate activation help. Preserve native
  profile/consent/revocation forms, grouped requested permissions, real authorization state,
  clipboard fallback and conflict recovery. Keep technical identifiers out of consent.
  Account routes share one persistent shell with two views: personal information/access, and
  connected applications (calendar and MCP). Keep existing URLs and native form actions. Protect
  unsaved profile and calendar input when changing views; retain route titles and active navigation.
  Keep granted rights and recent activity together. Place the selectable Codex and Claude Code commands in the adjacent connection panel and the calendar below. Use a native disclosure for the optional Codex
  command that requests all available rights. Clipboard feedback confirms the copy only.
- **Legal:** public shell with a desktop contents rail, a 65ch article and 58ch paragraphs,
  mobile contents disclosure with 44px links, divided definitions and readable cookie inventory.
  The footer belongs to public course, legal and error pages. Private workspaces, access and the
  fatal fallback use their established shells. Keep truthful disclosures of connected AI tools
  and data processing.
- **Quizzes:** keep visible library actions, contextual drawers, acknowledged autosaves with reconciliation, an explicit room opening and a visible frozen state,
  eligible-student selection with loading/error/empty states, and factual incident wording.
  See the [quiz email pilot workflow](#quiz-email-pilot-workflow) for signup and attendance review.
  Library actions keep their column positions across quiz states. On narrow screens, the
  room or results action sits on a second line within the same cell.
  Wide monitoring retains its nonmodal 24rem inspector below the measured header; mobile uses a
  modal sheet. Open the participation notice next to its trigger without moving the roster.
  Preserve student timer/save status, fullscreen fallback, question navigation,
  pre-submission summary and confirmed submission after acknowledged saves.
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
