# Campus

Campus organizes reusable teaching modules, their delivery to yearly classes and the
teacher's private grading. These terms reflect the business scope agreed during planning.

## Language

**Module**:
A course (the UI’s _cours_) is a durable body of teaching content, preparation, materials and assessment definitions belonging to one class. Another class receives an independent copy. Its teaching content survives annual student-data removal.
_Avoid_: Yearly class, grade grid

**Module draft**:
The editable course data includes a private source folder, private reference links and explicitly student-facing fields. An authorized save synchronizes a continuous, active student link. Historical divergent edits remain private pending a sharing decision.
_Avoid_: Published course, student results

**Class**:
A cohort of students for a particular academic year, sharing its membership across the
modules taught to that cohort.
_Avoid_: Module, academic level

**Teaching context**:
The delivery of a module to a class in an academic year, with its lesson schedule and
assessment deadlines.
_Avoid_: New module, copied grades

**Student**:
A person whose work is assessed within a class. In the first version, a student is not a
login account.
_Avoid_: User, account

**Assessment**:
A quiz, project, oral presentation or other assessed production with defined scoring rules.
A formative assessment does not contribute to a calculated grade.
_Avoid_: Result, criterion

**Oral passage**
A presentation and questions for one student or a group chosen by the teacher for an oral assessment. Each participant receives an individual correction.

**Planned oral slot**
An indicative place in the teacher's schedule for a passage or a break. The teacher may move or postpone it and can assess students in any order.

**Rubric**:
The groups and individual scoring lines defining an assessment's maximum points and
expected work.
_Avoid_: Student scores, correction

**Correction**:
The student's recorded points on an assessment's scoring lines, with the assessment status
and applicable submission or lateness information.
_Avoid_: Rubric, general grade grid

**Correction proposal**:
Private agent-suggested scoring-line points for one student and assessment, anchored to current
rubric/context/correction revisions. It does not change recorded results until an explicit acceptance by the teacher or a remote OAuth
client with separately delegated grading rights. Local agent keys cannot decide proposals. A proposed semester comment has its own independent decision.
_Avoid_: Recorded correction, automatically accepted grade

**Retained points**:
The teacher's editable choice in proposal review, initially merging proposed lines with existing
points. Recorded points change only after explicit acceptance.
_Avoid_: Original proposed points, saved results

**Decision receipt**:
The IDs, states and revision returned for an idempotent teacher decision. It prevents retries from
reapplying scores over a newer manual correction and is purgeable with the proposal.
_Avoid_: Permanent copy of student scores or comments

**Result**:
A grade calculated from the approved assessment rules and recorded points. A module may
have multiple independent results instead of one combined grade.
_Avoid_: Raw points, automatic annual average

**Semester comment**:
A private teacher comment about one student's work in a module, prepared for review and
copying into the school's form.
_Avoid_: Criterion justification, public student feedback

**Module publication**:
The allowlisted version of a course page served at a stable student link. Continuous sharing updates this projection on an authorized valid save. Sharing
and replacing the linked Drive files remain separate actions.
_Avoid_: Grade publication, Drive file sharing

**Annual purge**:
The explicitly confirmed close of a selected year, removing its student grading data in Campus while retaining every module. Each module is continued with an empty new cohort or put aside privately.
_Avoid_: Module deletion, teacher account deletion

**Grade finalization**

The teacher’s recorded decision to freeze the rubric, calculation and results for a module and annual context. Reopening resumes editing. Individual erasure and annual closure include the private frozen rows.

**Annual lateness policy**

The selected year’s project deduction per Paris calendar day, the last penalty day and the outcome after the limit. Rubric simulations use the same calculation as saved grades.

**Quiz section**:
A set of native or external quiz scores. Each whole quiz occupies one scoring line and has the same weight after normalization, regardless of its question-count maximum.
_Avoid_: Question bank, raw-point aggregate across unequal quizzes

**Quiz draft**:
Reusable questions, correct options and duration in a course’s quiz library. The lesson and the pair of grading references are optional during authoring. A graded sitting needs a valid scoring line. Opening its first room freezes that content for the examination and its retakes.
_Avoid_: Published correction, quiz attempt

**Quiz room**:
One classroom sitting of a quiz, opened and started by the teacher and closed after students finish. Its expected cohort is fixed at the first start, including absentees.
_Avoid_: Lesson, student account

**Quiz attempt**:
One student's shuffled question order, saved answers and effective deadline in a room. Submission, expiry or teacher interruption locks its answers.
_Avoid_: Whole assessment, rubric line

**Module progression**:
An ordered set of reusable, undated teaching sessions. An annual teaching context assigns each session to at most one calendar slot.

**Work draft**:
A private assignment brief that can be prepared before the assessment exists. Attaching it to an assessment creates an editable course dossier.

**Practice quiz**:
Public exercise questions with answers and explanations. The student can retry locally as often as needed. No assessed attempt is created.

**Quiz deferral**:
A closure decision that leaves an unstarted or unanswered sitting ungraded and makes it eligible for a later room. Existing marks remain untouched.

**Quiz absence result**:
The zero the teacher explicitly confirms for an expected student who never started the quiz. Only this provenance permits an authorized retake to replace the zero automatically.
_Avoid_: Genuine scored zero, manually entered score, whole-assessment absence

**Quiz retake**:
A separate room using the frozen quiz for explicitly selected absentees or deferred participants. It can replace their untouched absence results without overwriting other students' marks. The same follow-up room may also include a first sitting for selected newcomers with no mark and no prior cohort for that quiz; those students are not taking a retake.
_Avoid_: Practice attempt, unrestricted retry

**Ephemeral quiz review**:
The final display of a student's score, selections and correct options after teacher closure. Leaving or reloading that screen ends application access to the correction.
_Avoid_: Course correction, permanent student history

**Module put aside**:
Teaching content retained privately, with its previous public link disabled until an explicit resumption and publication.
_Avoid_: Deleted module

**Public class identity**:
The stable destination students use to find a class’s published modules across explicitly confirmed annual transitions. It does not identify or carry a student cohort’s grades.
_Avoid_: Annual roster, student account
