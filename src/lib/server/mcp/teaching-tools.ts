import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { RegisterMcpTool } from './tools.js';
import { approvedWrite } from './approved-write.js';
import { reviewCorrection, reviewSemesterComment } from './teaching-impact.js';
import { reviewQuizDraft } from './draft-impact.js';
import type { DelegatedQuizRoomResolver } from '../quizzes/delegated-room.js';
import { academicYearSchema, idSchema } from '../../domain/contracts.js';
import {
	classUpdateSchema,
	studentUpdateSchema,
	studentDeleteSchema,
	attachModuleSchema
} from '../../domain/teaching.js';
import { correctionWriteSchema, semesterCommentWriteSchema } from '../../domain/grading.js';
import { proposalDecisionActionSchema } from '../../domain/proposals.js';
import { publicationDecisionSchema } from '../../domain/publication.js';
import { annualActionSchema, annualQuizCleanupSchema } from '../../domain/annual.js';
import { calendarCommandSchema } from '../../domain/calendar-subscription.js';
import { quizDraftWriteSchema } from '../../domain/quiz-content.js';
import type { McpScope } from '../../domain/remote-mcp.js';
import { createDatabase, withReadTransactions, type Database } from '../db/index.js';
import type { McpPrincipal } from './principal.js';
import {
	getHomeData,
	getClassesData,
	listModules,
	updateClass,
	changeStudent,
	resumeClassStudentErasure,
	attachModule
} from '../teaching/service.js';
import { getMcpGradeGrid, gradeGridPageMax, saveCorrection, saveSemesterComment } from '../teaching/grading.js';
import { getProposalReview, decideCorrectionProposal } from '../teaching/proposals.js';
import { getFinalGradeExport, getStudentGradeExport } from '../teaching/grade-export.js';
import { getPublicationReview, decidePublication, getPublicClass, getPublicModule } from '../teaching/publications.js';
import { listPublishedClasses } from '../teaching/student-views.js';
import { getAnnualData, getAnnualHistory, decideAnnualYear, resumeAnnualQuizCleanup } from '../teaching/annual.js';
import { getCalendarSettings } from '../calendar/state.js';
import { delegatedCalendarCommand, syncCalendarIfDue } from '../calendar/service.js';
import { saveQuizDraft } from '../teaching/quizzes.js';
import type { QuizRoomCleanup } from '../quizzes/cleanup.js';
import type { QuizParticipantCleanup } from '../teaching/student-erasure.js';
import { listPublicQuizzes } from '../teaching/quiz-public.js';

export const teachingToolScopes = {
	get_teacher_home: ['modules:read'],
	get_classes: ['modules:read', 'roster:manage'],
	list_modules: ['modules:read'],
	update_class: ['modules:read', 'roster:update'],
	update_student: ['modules:read', 'roster:update'],
	delete_student: ['modules:read', 'roster:delete'],
	resume_student_erasure: ['modules:read', 'roster:delete'],
	attach_module: ['modules:read', 'modules:create', 'modules:update', 'roster:update'],
	get_grade_grid: ['modules:read', 'grades:read'],
	save_correction: ['modules:read', 'grades:read', 'grades:write'],
	save_semester_comment: ['modules:read', 'grades:read', 'grades:write'],
	get_proposal_review: ['modules:read', 'grades:read'],
	decide_correction_proposal: ['modules:read', 'grades:read', 'grades:write'],
	get_class_grade_export: ['modules:read', 'grades:read'],
	get_student_grade_export: ['modules:read', 'grades:read'],
	get_publication_review: ['modules:read'],
	decide_publication: ['modules:read', 'publications:write'],
	list_published_classes: ['modules:read'],
	get_public_class: ['modules:read'],
	get_public_module: ['modules:read'],
	list_public_quizzes: ['modules:read'],
	get_annual_data: ['modules:read', 'annual:read'],
	get_annual_history: ['modules:read', 'annual:read', 'grades:read'],
	decide_annual_year: ['modules:read', 'annual:read', 'annual:write'],
	resume_annual_quiz_cleanup: ['modules:read', 'annual:read', 'annual:write', 'annual:purge'],
	get_calendar_settings: ['modules:read', 'calendar:read'],
	calendar_command: ['modules:read', 'calendar:read', 'calendar:write'],
	save_quiz_draft: ['modules:read', 'quizzes:read', 'quizzes:write', 'quizzes:review']
} satisfies Record<string, McpScope[]>;

export type TeachingToolDependencies = {
	purgeQuizRun?: QuizRoomCleanup;
	eraseQuizParticipant?: QuizParticipantCleanup;
	createRoomResolver?: (db: Database, principal: McpPrincipal) => DelegatedQuizRoomResolver;
};

export const registerTeachingTools = (
	tool: RegisterMcpTool,
	db: Database,
	principal: McpPrincipal,
	dependencies: TeachingToolDependencies
) => {
	const { teacherId } = principal;
	tool(
		'get_teacher_home',
		z.strictObject({
			month: z
				.string()
				.regex(/^\d{4}-(0[1-9]|1[0-2])$/)
				.optional()
		}),
		'Read the teaching home, upcoming lesson and calendar month. Excludes the teacher account.',
		({ month }) => getHomeData(db, new Date(), month),
		true
	);
	tool(
		'get_classes',
		z.strictObject({ classId: idSchema.optional() }),
		'List annual class and module summaries. Supply an exact classId to include that roster. No grades.',
		({ classId }) => getClassesData(db, classId ?? null),
		true
	);
	tool(
		'list_modules',
		z.strictObject({}),
		'List module summaries and class associations without student identities or grades.',
		async () => ({ modules: await listModules(db) }),
		true
	);
	tool(
		'update_class',
		classUpdateSchema.extend({ classId: idSchema }),
		'Rename an exact class using its current revision and existing academic year. Reread after a conflict or lost response before another write.',
		({ classId, ...input }) => updateClass(db, classId, input),
		false,
		false
	);
	tool(
		'update_student',
		studentUpdateSchema.extend({ classId: idSchema, studentId: idSchema }),
		'Rename an exact student using current student and class revisions. No account changes. Reread after a conflict or lost response.',
		({ classId, studentId, ...input }) => changeStudent(db, classId, studentId, input),
		false,
		false
	);
	tool(
		'delete_student',
		studentDeleteSchema.extend({ classId: idSchema, studentId: idSchema }),
		'Permanently erase one student, their annual data, and their quiz answers and access in current and historical rooms. Requires explicit approval, confirm=true and current student/class revisions. Retry identical input if cleanup is pending or the response is lost.',
		({ classId, studentId, ...input }, approval) =>
			changeStudent(db, classId, studentId, input, dependencies.eraseQuizParticipant, approval),
		false,
		true,
		true
	);
	tool(
		'resume_student_erasure',
		z.strictObject({ classId: idSchema }),
		'Continue one recorded student erasure for the selected class. No new student is erased. Repeat while remaining is positive.',
		({ classId }) => {
			if (!dependencies.eraseQuizParticipant) error(503, 'Le nettoyage des salles est indisponible.');
			return resumeClassStudentErasure(db, classId, dependencies.eraseQuizParticipant);
		}
	);
	tool(
		'attach_module',
		attachModuleSchema.extend({ classId: idSchema }),
		'Attach or recover a module for the exact class. An already assigned module produces an independent teaching copy without students or grades. Requires current module/class revisions. Reread after a lost response; never blindly repeat a copy.',
		({ classId, ...input }) => attachModule(db, classId, input),
		false,
		false
	);
	tool(
		'get_grade_grid',
		z
			.strictObject({
				moduleId: idSchema,
				contextId: idSchema,
				includeArchived: z.boolean().default(false),
				mode: z.enum(['summary', 'page']).optional(),
				includeRubric: z.boolean().optional(),
				limit: z.int().min(1).max(gradeGridPageMax).optional(),
				cursor: z
					.string()
					.max(130)
					.regex(/^[a-f0-9]{64}\.-?\d+\.[a-f0-9-]{36}$/i)
					.optional()
			})
			.refine(
				({ mode, limit, cursor, includeRubric }) =>
					(mode === 'page' || (limit === undefined && cursor === undefined)) && (!!mode || includeRubric === undefined)
			),
		'Read an exact private grading grid. Use summary for the roster count and page for bounded student rows. Request the rubric separately with includeRubric on summary. Continue with nextCursor; after conflict restart with a fresh summary and first page.',
		(input) => createDatabase(withReadTransactions(db.$client)).transaction((tx) => getMcpGradeGrid(tx, input)),
		true
	);
	tool(
		'save_correction',
		correctionWriteSchema.safeExtend({ contextId: idSchema, studentId: idSchema, assessmentId: idSchema }),
		'For project grading, show the selected student, scoring lines, delay and mark and wait for explicit teacher approval before writing. Save one assessment with current rubric/correction revisions. Preserve submission and delay decisions unless explicitly changed. Reread after saving, conflict or lost response.',
		({ contextId, studentId, assessmentId, ...input }, approval) =>
			approvedWrite(
				db,
				approval,
				(tx) => reviewCorrection(tx, { contextId, studentId, assessmentId, input }),
				(tx) => saveCorrection(tx, contextId, studentId, assessmentId, input),
				{ approved: true, revision: input.expectedRevision + 1 }
			),
		false,
		true,
		true
	);
	tool(
		'save_semester_comment',
		semesterCommentWriteSchema.extend({ contextId: idSchema, studentId: idSchema }),
		'Save one private semester comment separately from scores using its current revision. Reread after conflict or lost response.',
		({ contextId, studentId, ...input }, approval) =>
			approvedWrite(
				db,
				approval,
				(tx) => reviewSemesterComment(tx, { contextId, studentId, input }),
				(tx) => saveSemesterComment(tx, contextId, studentId, input),
				{ approved: true, revision: input.expectedRevision + 1 }
			),
		false,
		true,
		true
	);
	tool(
		'get_proposal_review',
		z.strictObject({ proposalId: idSchema.optional(), contextId: idSchema.optional() }),
		'Read the private proposal queue and selected saved/proposed comparison before deciding it.',
		({ proposalId, contextId }) => db.transaction((tx) => getProposalReview(tx, proposalId, contextId)),
		true
	);
	tool(
		'decide_correction_proposal',
		proposalDecisionActionSchema,
		'Apply explicit points and comment decisions from a reviewed private correction proposal. Preserve exact revisions and retry request ID.',
		({ proposalId, decision }, approval) => decideCorrectionProposal(db, proposalId, decision, approval),
		false,
		true,
		true
	);
	tool(
		'get_class_grade_export',
		z.strictObject({ contextId: idSchema }),
		'Read the validated complete-class final PDF data projection. Incomplete results are refused. Returns document data. Render the same Campus PDF locally with node --import=tsx scripts/campus-grade-pdf.ts class OUTPUT.pdf, passing structuredContent as JSON to stdin.',
		async ({ contextId }) => ({ document: await getFinalGradeExport(db, contextId) }),
		true
	);
	tool(
		'get_student_grade_export',
		z.strictObject({ contextId: idSchema, studentId: idSchema }),
		'Read the validated selected student final PDF projection, without private comments. Incomplete results are refused. Render the same Campus PDF locally with node --import=tsx scripts/campus-grade-pdf.ts student OUTPUT.pdf, passing structuredContent as JSON to stdin.',
		async ({ contextId, studentId }) => ({ document: await getStudentGradeExport(db, contextId, studentId) }),
		true
	);
	tool(
		'get_publication_review',
		z.strictObject({ moduleId: idSchema, contextId: idSchema.optional() }),
		'Read the exact private draft/public snapshot comparison and all revisions required for an explicit publication decision.',
		({ moduleId, contextId }) => db.transaction((tx) => getPublicationReview(tx, moduleId, contextId)),
		true
	);
	tool(
		'decide_publication',
		publicationDecisionSchema.extend({ moduleId: idSchema }),
		'Publish or unpublish only after explicit user instruction and review of get_publication_review. Requires all current revisions, confirm=true and stable requestId. Draft imports never call this operation automatically.',
		({ moduleId, ...input }, approval) => decidePublication(db, teacherId, moduleId, input, new Date(), approval),
		false,
		true,
		true
	);
	tool(
		'list_published_classes',
		z.strictObject({}),
		'List validated public class directories without grades or private student records.',
		async () => ({ classes: await listPublishedClasses(db) }),
		true
	);
	tool(
		'get_public_class',
		z.strictObject({ publicClassId: idSchema }),
		'Read the validated public class directory using its public identity.',
		({ publicClassId }) => getPublicClass(db, publicClassId),
		true
	);
	tool(
		'get_public_module',
		z.strictObject({ publicContextId: idSchema }),
		'Read only the validated published module snapshot using its public identity. Never falls back to private drafts.',
		({ publicContextId }) => getPublicModule(db, publicContextId),
		true
	);
	tool(
		'list_public_quizzes',
		z.strictObject({ publicContextId: idSchema }),
		'List the student-facing published quiz summaries and room availability, without answer keys or private roster.',
		async ({ publicContextId }) => ({ quizzes: await listPublicQuizzes(db, publicContextId) }),
		true
	);
	tool(
		'get_annual_data',
		z.strictObject({ academicYear: academicYearSchema.optional() }),
		'List years and read the selected annual lifecycle review, counts, pending quiz room cleanup and reviewToken before any archive, reopen or purge.',
		({ academicYear }) => getAnnualData(db, teacherId, academicYear),
		true
	);
	tool(
		'get_annual_history',
		z.strictObject({ academicYear: academicYearSchema, contextId: idSchema }),
		'Read the exact year/context teaching history and retained private grading grid.',
		({ academicYear, contextId }) => getAnnualHistory(db, academicYear, contextId),
		true
	);
	tool(
		'decide_annual_year',
		z.strictObject({ command: annualActionSchema }),
		'Archive, reopen or purge an explicitly selected annual dossier after user approval. Keep the reviewed token and retry requestId. Purge additionally requires annual:purge, exact typedYear, confirmation that PDFs were kept, and a continue/pause choice for every module. Never invent these confirmations.',
		({ command }, approval) =>
			decideAnnualYear(db, teacherId, command, { purgeQuizRun: dependencies.purgeQuizRun }, approval),
		false,
		true,
		true
	);
	tool(
		'resume_annual_quiz_cleanup',
		annualQuizCleanupSchema,
		'Continue a previously authorized annual purge for the exact year. Processes a bounded batch of pending rooms and returns the remaining count. Repeat until the count is zero.',
		({ academicYear }) =>
			resumeAnnualQuizCleanup(db, teacherId, academicYear, { purgeQuizRun: dependencies.purgeQuizRun }),
		false,
		true
	);
	tool(
		'get_calendar_settings',
		z.strictObject({}),
		'Read teaching calendar events, mappings and sync state without revealing the private feed URL.',
		() => getCalendarSettings(db, teacherId),
		true
	);
	tool(
		'calendar_command',
		z.strictObject({ command: calendarCommandSchema }),
		'Preview, connect, synchronize or disconnect the teaching calendar through the same checked app workflow. Feed URL is input only and never returned. Read current calendar settings first. Reread after a lost response.',
		async ({ command }, approval) => {
			if (command.action === 'sync' && !command.manual) {
				if (approval.confirmationKey) await approval.inspect(db, async () => null);
				return { changed: await syncCalendarIfDue(db, teacherId, false) };
			}
			return delegatedCalendarCommand(db, teacherId, command, approval);
		},
		false,
		true,
		true
	);
	tool(
		'save_quiz_draft',
		z.strictObject({ quiz: quizDraftWriteSchema, confirmReview: z.literal(true) }),
		'Explicitly save the full reviewed quiz and clear its review marker using current revision and stable requestId. Requires quizzes:review; ordinary agent draft imports remain marked for review. Frozen quizzes cannot change.',
		({ quiz }, guard) =>
			saveQuizDraft(db, teacherId, quiz, {
				approval: { guard, project: (tx) => reviewQuizDraft(tx, { kind: 'save', input: quiz }) }
			}),
		false,
		true,
		true
	);
};
