import { z } from 'zod';
import { and, asc, eq, gt } from 'drizzle-orm';
import { idSchema } from '../../domain/contracts.js';
import { quizRuns } from '../db/schema.js';
import { ApprovalError } from '../../mcp/confirmation.js';
import { quizArchiveSchema } from '../../domain/quiz-content.js';
import type { McpScope } from '../../domain/remote-mcp.js';
import type { Database } from '../db/index.js';
import type { DelegatedQuizRoomResolver } from '../quizzes/delegated-room.js';
import { setQuizArchive } from '../teaching/quizzes.js';
import { accountOperations, reviewedTeacherAccountTargetSchema, teacherProfileUpdateSchema } from './account-tools.js';
import { reviewAccountRemoval } from './teaching-impact.js';
import { approvedWrite } from './approved-write.js';
import { oralOperations, oralPassageInput, oralScheduleInput, oralWorkspaceInput } from './oral-tools.js';
import {
	quizRoomCommandInput,
	quizRoomOpenSchema,
	quizRoomOperations,
	quizRoomTargetInput
} from './room-operations.js';
import {
	classGradeExportStatusSchema,
	getClassGradeExportStatus,
	getStudentGradeExportStatus,
	studentGradeExportStatusSchema
} from './grade-export-tools.js';
import type { McpPrincipal } from './principal.js';
import type { RegisterMcpTool } from './tools.js';

export const capabilityToolScopes = {
	get_oral_workspace: ['modules:read', 'oral:read'],
	save_oral_passage: ['modules:read', 'oral:read', 'oral:write'],
	save_oral_schedule: ['modules:read', 'oral:read', 'oral:write'],
	get_teacher_profile: ['modules:read', 'account:profile:read'],
	update_teacher_profile: ['modules:read', 'account:profile:read', 'account:profile:write'],
	list_teacher_passkeys: ['modules:read', 'account:passkeys:read'],
	delete_teacher_passkey: ['modules:read', 'account:passkeys:read', 'account:passkeys:delete'],
	list_teacher_applications: ['modules:read', 'account:applications:read'],
	revoke_teacher_application: ['modules:read', 'account:applications:read', 'account:applications:revoke'],
	begin_teacher_application_consent: ['modules:read', 'account:applications:read'],
	get_class_grade_export_status: ['modules:read', 'grades:read'],
	get_student_grade_export_status: ['modules:read', 'grades:read'],
	list_quiz_rooms: ['modules:read', 'quiz-rooms:read'],
	get_quiz_room: ['modules:read', 'quiz-rooms:read'],
	get_quiz_room_candidates: ['modules:read', 'quiz-rooms:read'],
	open_quiz_room: ['modules:read', 'quiz-rooms:read', 'quiz-rooms:control'],
	command_quiz_room: ['modules:read', 'quiz-rooms:read', 'quiz-rooms:control'],
	set_quiz_archive: ['modules:read', 'quizzes:read', 'quizzes:write']
} satisfies Record<string, McpScope[]>;

export const registerCapabilityTools = (
	tool: RegisterMcpTool,
	db: Database,
	principal: McpPrincipal,
	{
		origin,
		createRoomResolver
	}: {
		origin: string;
		createRoomResolver?: (db: Database, principal: McpPrincipal) => DelegatedQuizRoomResolver;
	}
) => {
	const { teacherId } = principal;
	const oral = oralOperations(db, teacherId);
	const account = accountOperations(db, teacherId, origin);
	const rooms = quizRoomOperations(db, principal, createRoomResolver?.(db, principal));
	const empty = z.strictObject({});
	tool(
		'get_oral_workspace',
		oralWorkspaceInput,
		'Read the oral assessment, schedule and roster. Supply exact studentIds to read scores and observations for those participants.',
		(input) => oral.getWorkspace(input),
		true
	);
	tool(
		'save_oral_passage',
		oralPassageInput,
		'Save the selected oral passage as a group, with separate points and observations for each participant. Reuse the exact requestId and revisions. Removing saved points or observations requires written approval.',
		oral.savePassage,
		false,
		true,
		true
	);
	tool(
		'save_oral_schedule',
		oralScheduleInput,
		'Save the schedule for the selected oral assessment using current revisions. Removing a session, slot or student assignment requires written approval.',
		oral.saveSchedule,
		false,
		true,
		true
	);
	tool(
		'get_teacher_profile',
		empty,
		'Read the authenticated teacher profile and its revision.',
		account.readProfile,
		true
	);
	tool(
		'update_teacher_profile',
		teacherProfileUpdateSchema,
		'Update the authenticated teacher’s display name using the current profile revision.',
		account.updateProfile
	);
	tool(
		'list_teacher_passkeys',
		empty,
		'List registered passkey labels and reviewed versions for the authenticated teacher.',
		account.listPasskeys,
		true
	);
	tool(
		'delete_teacher_passkey',
		reviewedTeacherAccountTargetSchema,
		'Remove one reviewed passkey after explicit approval. The teacher must retain at least one key.',
		(input, approval) =>
			approvedWrite(
				db,
				approval,
				(tx) => reviewAccountRemoval('passkey', input, accountOperations(tx, teacherId, origin).reviewPasskeyDeletion),
				(tx) => accountOperations(tx, teacherId, origin).deletePasskey(input),
				{ id: input.id, deleted: true }
			),
		false,
		true,
		true
	);
	tool(
		'list_teacher_applications',
		empty,
		'List the teacher’s connected applications and the exact reviewed versions of their grants.',
		account.listApplications,
		true
	);
	tool(
		'revoke_teacher_application',
		reviewedTeacherAccountTargetSchema,
		'Revoke one reviewed application and its credentials after explicit approval. Revoking your own grant ends access immediately.',
		(input, approval) =>
			approvedWrite(
				db,
				approval,
				(tx) =>
					reviewAccountRemoval(
						'application',
						input,
						accountOperations(tx, teacherId, origin).reviewApplicationRevocation
					),
				(tx) => accountOperations(tx, teacherId, origin).revokeApplication(input),
				{ id: input.id, revoked: true }
			),
		false,
		true,
		true
	);
	tool(
		'begin_teacher_application_consent',
		empty,
		'Open the trusted Campus applications page to start a new client authorization. The teacher selects and consents to the requested rights.',
		account.beginApplicationConsent,
		true
	);
	tool(
		'get_class_grade_export_status',
		classGradeExportStatusSchema,
		'Check whether a complete-class final PDF can be exported. If available, return the path to the exact correction to complete.',
		({ contextId }) => getClassGradeExportStatus(db, contextId),
		true
	);
	tool(
		'get_student_grade_export_status',
		studentGradeExportStatusSchema,
		'Check whether the selected student’s final PDF can be exported. If available, return the path to the exact correction to complete.',
		({ contextId, studentId }) => getStudentGradeExportStatus(db, contextId, studentId),
		true
	);
	tool(
		'list_quiz_rooms',
		z.strictObject({ contextId: idSchema, quizId: idSchema.optional(), after: idSchema.optional() }),
		'List room identifiers and status for the selected teaching context, optionally for one quiz. Continue with nextCursor. No participants or answers.',
		async ({ contextId, quizId, after }) => {
			const rows = await db
				.select({
					id: quizRuns.id,
					quizId: quizRuns.quizId,
					status: quizRuns.status,
					sourceRunId: quizRuns.sourceRunId,
					createdAt: quizRuns.createdAt
				})
				.from(quizRuns)
				.where(
					and(
						eq(quizRuns.teacherId, teacherId),
						eq(quizRuns.contextId, contextId),
						quizId ? eq(quizRuns.quizId, quizId) : undefined,
						after ? gt(quizRuns.id, after) : undefined
					)
				)
				.orderBy(asc(quizRuns.id))
				.limit(31);
			const rooms = rows.slice(0, 30);
			return { rooms, nextCursor: rows.length > 30 ? rooms[29].id : null };
		},
		true
	);
	tool(
		'get_quiz_room',
		quizRoomTargetInput,
		'Read the authoritative teacher view of the selected room, current revision, participants and progress.',
		rooms.getRoom,
		true
	);
	tool(
		'get_quiz_room_candidates',
		quizRoomTargetInput,
		'Read eligible absences and selected new students for a follow-up room. Use exact participant IDs.',
		rooms.getCandidates,
		true
	);
	tool(
		'open_quiz_room',
		quizRoomOpenSchema,
		'Open a ready quiz or a follow-up for explicitly selected eligible participants. Preserve the stable room ID and current quiz revision.',
		rooms.openRoom
	);
	tool(
		'command_quiz_room',
		quizRoomCommandInput,
		'Start from a reviewed cohort with review.revision set to view.rosterRevision from get_quiz_room. Admit a late student, extend time, remove a participant, interrupt or close the exact room. Commands that affect grades require grades:write. Reuse an identical requestId for retries.',
		async (input, approval) => {
			const replay = await rooms.replayCommand(input, approval.confirmationKey);
			if (replay) {
				await db.transaction((tx) => approval.completeExternal(tx));
				return replay;
			}
			const review = await rooms.reviewCommand(input);
			const authorized = await db.transaction((tx) => approval.claimExternal(tx, async () => review?.impact ?? null));
			if (authorized && review?.impact?.impactFingerprint !== authorized.impactFingerprint)
				throw new ApprovalError('APPROVAL_INVALID');
			const receipt = await rooms.commandRoom(input, review, authorized?.executeBefore, approval.confirmationKey);
			if (authorized) await db.transaction((tx) => approval.completeExternal(tx));
			return receipt;
		},
		false,
		true,
		true
	);
	tool(
		'set_quiz_archive',
		quizArchiveSchema,
		'Archive or restore the exact quiz with its current quiz and context revisions. Archiving withdraws visibility and requires written approval. Frozen sittings and recorded grades are retained.',
		(input, approval) => setQuizArchive(db, teacherId, input, approval),
		false,
		true,
		true
	);
};
