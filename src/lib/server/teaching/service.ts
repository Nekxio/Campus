import { copyCourseQuizzes } from './quiz-library.js';
import { attachQuizEmailRequest } from '../quiz-email/consent.js';
import { prepareCourseDelivery, type CourseDelivery } from './publications.js';
import { finishTeacherActivityCleanup, recordTeacherActivity, recordBrowserTeacherActivity } from '../mcp/activity.js';
import type { ApprovalGuard } from '../mcp/confirmation.js';
import { reviewStudentErasure } from '../mcp/teaching-impact.js';
import { error } from '@sveltejs/kit';
import type { z } from 'zod';
import { and, asc, desc, eq, gte, gt, lt, inArray, isNull, ne, notInArray, sql, count } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
	classes,
	quizDrafts,
	students,
	modules,
	resources,
	teachingContexts,
	lessons,
	assessmentDeadlines,
	assessments,
	rubricGroups,
	rubricLines,
	resultDefinitions,
	publicModuleLinks,
	studentErasures
} from '../db/schema.js';
import type {
	ClassSummary,
	ClassesData,
	ModuleSummary,
	ModuleDetail,
	ModuleDraft,
	HomeData
} from '../../teaching/types.js';
import { editableModule } from '../../teaching/types.js';
import { moduleCourseReaderSchema, readerIdentityMaps, remapCourseReader } from '../../domain/course-reader-config.js';
import { previewRoster, reviewRosterImport, rosterNameKey } from '../../domain/roster-import.js';
import { teachingCalendarMonth, lessonDatesInMonth } from '../../teaching/calendar.js';

import { activeClassFilter, requireActiveYear } from './annual-access.js';
import { getRubric } from './grading.js';
import { batches, jsonIdSet } from '../db/batches.js';
import { advanceQuizRoomCleanup } from '../quizzes/cleanup.js';
import { activeLessonFilter } from '../calendar/state.js';
import { guardManagedLessons } from '../calendar/lesson-ownership.js';
import { dossierGroupsMatch, emptyStudentContent, type StudentContent } from '../../domain/pedagogy.js';
import type { RubricAssessment } from '../../domain/grading.js';
import { preparationReferences } from '../../domain/contracts.js';
import { moduleDraftSchema, moduleUpdateSchema, type rosterInputSchema } from '../../domain/teaching.js';
import { currentAcademicYear } from '../../domain/academic-year.js';
import { importFingerprint } from '../../domain/module-import.js';
import {
	findPendingClassStudentErasure,
	countPendingStudentErasures,
	findStudentErasure,
	getEmptyQuizLobbyRetirement,
	recordEmptyQuizLobbyRetirement,
	requireNewStudentIds,
	stageStudentErasure,
	studentErasureTarget,
	type QuizParticipantCleanup
} from './student-erasure.js';

type Store = Pick<Database, 'select' | 'update' | 'insert' | 'delete'>;
const planQuizzesQuery = (db: Pick<Database, 'select'>, moduleId: string) =>
	db
		.select({
			id: quizDrafts.lineId,
			title: sql<string>`json_extract(${quizDrafts.content},'$.title')`,
			lessonId: quizDrafts.lessonId
		})
		.from(quizDrafts)
		.innerJoin(teachingContexts, eq(teachingContexts.id, quizDrafts.contextId))
		.where(
			and(
				eq(quizDrafts.moduleId, moduleId),
				eq(quizDrafts.archived, false),
				isNull(teachingContexts.archivedAt),
				eq(teachingContexts.academicYear, currentAcademicYear())
			)
		)
		.orderBy(asc(quizDrafts.createdAt));
const dossierFilter = (moduleId: string) =>
	and(eq(assessments.moduleId, moduleId), ne(assessments.kind, 'quiz'), isNull(assessments.retiredAt));
export const getEditorAssociations = async (db: Database, moduleId: string) => {
	const [items, quizzes] = await db.batch([
		db
			.select({
				id: assessments.id,
				title: assessments.title,
				contextId: teachingContexts.id,
				dueAt: assessmentDeadlines.dueAt
			})
			.from(assessments)
			.leftJoin(
				teachingContexts,
				and(
					eq(teachingContexts.moduleId, assessments.moduleId),
					isNull(teachingContexts.archivedAt),
					eq(teachingContexts.academicYear, currentAcademicYear())
				)
			)
			.leftJoin(
				assessmentDeadlines,
				and(
					eq(assessmentDeadlines.contextId, teachingContexts.id),
					eq(assessmentDeadlines.assessmentId, assessments.id)
				)
			)
			.where(dossierFilter(moduleId))
			.orderBy(asc(assessments.position), asc(assessments.id)),
		planQuizzesQuery(db, moduleId)
	]);
	return {
		dossierAssessments: items.map((item) => ({ ...item, dueAt: item.dueAt?.toISOString() ?? null })),
		planQuizzes: quizzes.flatMap((row) => (row.id ? [{ ...row, id: row.id }] : []))
	};
};

const missing = () => error(404, 'Cet élément n’est plus disponible.');
const conflict = () =>
	error(
		409,
		'Une autre modification a été enregistrée. Vos saisies sont conservées ; rechargez les données avant de réessayer.'
	);
const scopeLessonSemesters = (content: StudentContent, lessonIds: string[]): StudentContent => {
	if (!content.lessonSemesters) return content;
	const available = new Set(lessonIds);
	const lessonSemesters = Object.fromEntries(
		Object.entries(content.lessonSemesters).filter(([id]) => available.has(id))
	);
	return { ...content, lessonSemesters: Object.keys(lessonSemesters).length ? lessonSemesters : undefined };
};
async function claimClass(db: Store, id: string, revision: number) {
	const [current] = await db.select().from(classes).where(eq(classes.id, id));
	if (!current) missing();
	await requireActiveYear(db, current.academicYear);
	const [record] = await db
		.update(classes)
		.set({ revision: sql`${classes.revision} + 1` })
		.where(and(eq(classes.id, id), eq(classes.revision, revision)))
		.returning();
	if (!record) {
		const [exists] = await db.select({ id: classes.id }).from(classes).where(eq(classes.id, id));
		if (!exists) missing();
		conflict();
	}
	return record;
}
async function claimModule(db: Store, id: string, revision: number) {
	const [record] = await db
		.update(modules)
		.set({ revision: sql`${modules.revision} + 1` })
		.where(and(eq(modules.id, id), eq(modules.revision, revision)))
		.returning();
	if (!record) {
		const [exists] = await db.select({ id: modules.id }).from(modules).where(eq(modules.id, id));
		if (!exists) missing();
		conflict();
	}
	return record;
}
export const listClasses = async (db: Store, academicYear?: string): Promise<ClassSummary[]> => {
	const [rows, members, attached] = await Promise.all([
		db
			.select()
			.from(classes)
			.where(and(activeClassFilter(db), academicYear ? eq(classes.academicYear, academicYear) : undefined))
			.orderBy(desc(classes.academicYear), asc(classes.name)),
		db.select({ classId: students.classId, total: count() }).from(students).groupBy(students.classId),
		db
			.select({ classId: teachingContexts.classId, total: count() })
			.from(teachingContexts)
			.where(isNull(teachingContexts.archivedAt))
			.groupBy(teachingContexts.classId)
	]);
	return rows.map(({ id, name, academicYear, revision }) => ({
		id,
		name,
		academicYear,
		revision,
		studentCount: members.find((v) => v.classId === id)?.total ?? 0,
		moduleCount: attached.find((v) => v.classId === id)?.total ?? 0
	}));
};
export async function listModules(db: Store): Promise<ModuleSummary[]> {
	const [rows, links, attached] = await Promise.all([
		db
			.select({
				id: modules.id,
				title: modules.title,
				description: modules.description,
				revision: modules.revision,
				needsReview: modules.needsReview,
				agentChanges: modules.agentChanges,
				pausedAt: modules.pausedAt
			})
			.from(modules)
			.orderBy(asc(modules.title)),
		db.select({ moduleId: resources.moduleId, total: count() }).from(resources).groupBy(resources.moduleId),
		db
			.select({
				moduleId: teachingContexts.moduleId,
				id: classes.id,
				name: classes.name,
				academicYear: classes.academicYear
			})
			.from(teachingContexts)
			.innerJoin(classes, eq(classes.id, teachingContexts.classId))
			.where(isNull(teachingContexts.archivedAt))
			.orderBy(desc(classes.academicYear), asc(classes.name))
	]);
	return rows.map(({ id, title, description, revision, needsReview, agentChanges, pausedAt }) => ({
		id,
		title,
		description,
		revision,
		needsReview,
		agentChanges,
		paused: !!pausedAt,
		resourceCount: links.find((v) => v.moduleId === id)?.total ?? 0,
		classes: attached.filter((v) => v.moduleId === id).map(({ id, name, academicYear }) => ({ id, name, academicYear }))
	}));
}
export const getClassesData = async (
	db: Store,
	selectedId?: string | null,
	academicYear?: string
): Promise<ClassesData> => {
	const [allClasses, allModules] = await Promise.all([listClasses(db, academicYear), listModules(db)]);
	const selected = selectedId === undefined ? allClasses[0] : allClasses.find((v) => v.id === selectedId);
	if (selectedId && !selected) missing();
	if (!selected) return { classes: allClasses, selected: null, modules: allModules };
	const [roster, studentErasurePending] = await Promise.all([
		db
			.select({
				id: students.id,
				name: students.name,
				revision: students.revision,
				position: students.position
			})
			.from(students)
			.where(eq(students.classId, selected.id))
			.orderBy(asc(students.position), asc(students.name)),
		countPendingStudentErasures(db, selected.id)
	]);
	return {
		classes: allClasses,
		selected: {
			...selected,
			students: roster,
			studentErasurePending,
			modules: allModules.filter((v) => v.classes.some((c) => c.id === selected.id))
		},
		modules: allModules
	};
};
export const createClassRecord = async (
	tx: Store,
	input: { name: string; academicYear: string },
	id: string = crypto.randomUUID()
) => {
	await requireActiveYear(tx, input.academicYear);
	const existing = await tx.select().from(classes).where(eq(classes.academicYear, input.academicYear));
	if (existing.some((v) => v.name.toLocaleLowerCase('fr') === input.name.toLocaleLowerCase('fr')))
		error(409, 'Cette classe existe déjà pour cette année.');
	const [record] = await tx
		.insert(classes)
		.values({ ...input, id })
		.returning({ id: classes.id });
	await recordTeacherActivity(tx, 'create_class');
	return record;
};
export const createClass = (db: Database, input: { name: string; academicYear: string }) =>
	db.transaction((tx) => createClassRecord(tx, input));
export async function updateClass(
	db: Database,
	id: string,
	input: { name: string; academicYear: string; expectedRevision: number }
) {
	return db.transaction(async (tx) => {
		const record = await claimClass(tx, id, input.expectedRevision);
		if (record.academicYear !== input.academicYear)
			error(422, 'Créez une nouvelle classe pour une autre année scolaire.');
		const others = await tx.select().from(classes).where(eq(classes.academicYear, input.academicYear));
		if (others.some((v) => v.id !== id && v.name.toLocaleLowerCase('fr') === input.name.toLocaleLowerCase('fr')))
			error(409, 'Cette classe existe déjà pour cette année.');
		await tx.update(classes).set({ name: input.name }).where(eq(classes.id, id));
		await tx
			.update(teachingContexts)
			.set({ className: input.name, revision: sql`${teachingContexts.revision} + 1` })
			.where(and(eq(teachingContexts.classId, id), isNull(teachingContexts.archivedAt)));
		await recordTeacherActivity(tx, 'update_class');
		return { id };
	});
}
type RosterInput = z.infer<typeof rosterInputSchema>;
type IdentifiedStudent = { id: string; name: string; allowHomonym?: true };
type ReviewedRosterImport = Extract<RosterInput, { kind: 'import' }> & {
	review: NonNullable<Extract<RosterInput, { kind: 'import' }>['review']>;
};

export const addStudentRecords = async (
	tx: Store,
	classId: string,
	input: RosterInput | { kind: 'identified'; students: IdentifiedStudent[]; expectedRevision: number }
) => {
	await claimClass(tx, classId, input.expectedRevision);
	if (input.kind === 'identified')
		await requireNewStudentIds(
			tx,
			input.students.map(({ id }) => id)
		);
	const existing = await tx.select().from(students).where(eq(students.classId, classId));
	if (input.kind === 'identified') {
		const names = new Set(existing.map((student) => rosterNameKey(student.name)));
		for (const student of input.students) {
			const name = rosterNameKey(student.name);
			if (names.has(name) && !student.allowHomonym)
				error(409, 'Confirmez explicitement la création de cet homonyme après avoir vérifié la classe.');
			names.add(name);
		}
	}
	const preview =
		input.kind === 'import'
			? previewRoster(
					input.source,
					existing.map((v) => v.name)
				)
			: {
					names: input.kind === 'identified' ? input.students.map((student) => student.name) : [input.name],
					errors: [],
					duplicates: []
				};
	if (preview.errors.length)
		error(422, `Import interrompu : ligne ${preview.errors[0].line}, ${preview.errors[0].message}`);
	if (!preview.names.length) error(422, 'Cette liste ne contient aucun nouvel étudiant.');
	const firstPosition = Math.max(-1, ...existing.map((v) => v.position)) + 1;
	// Explicit bounds keep a large roster import within libSQL's bind-variable limit.
	for (let i = 0; i < preview.names.length; i += 100)
		await tx.insert(students).values(
			preview.names.slice(i, i + 100).map((name, offset) => ({
				id: input.kind === 'identified' ? input.students[i + offset].id : undefined,
				classId,
				name,
				position: firstPosition + i + offset
			}))
		);
	await recordTeacherActivity(tx, 'add_class_students');
	return { added: preview.names.length, skipped: preview.duplicates.length };
};
const applyReviewedRosterImport = async (tx: Store, classId: string, input: ReviewedRosterImport) => {
	const { source, expectedRevision, review } = input;
	const parsed = reviewRosterImport(source, []);
	if (parsed.errors.length) error(422, 'Corrigez les lignes signalées dans l’aperçu.');
	const lines = new Map(parsed.rows.map((row) => [row.line, row.name]));
	const approved = new Set(review.approvedHomonymLines);
	// Exact retries can recover the same identities without storing the source roster or an extra receipt row.
	const fingerprint = await importFingerprint({ classId, ...input });
	const entries = await Promise.all(
		review.selectedLines.map(async (line): Promise<IdentifiedStudent> => {
			const name = lines.get(line);
			if (!name) return conflict();
			const hash = await importFingerprint({ fingerprint, line });
			const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
			return { id, name, allowHomonym: approved.has(line) ? true : undefined };
		})
	);
	const namesById = new Map(entries.map(({ id, name }) => [id, name]));
	const previous = await tx
		.select()
		.from(students)
		.where(inArray(students.id, jsonIdSet([...namesById.keys()])));
	const result = { added: entries.length, skipped: lines.size - entries.length };
	if (previous.length) {
		if (
			previous.length !== entries.length ||
			previous.some(({ id, classId: previousClass, name }) => previousClass !== classId || namesById.get(id) !== name)
		)
			conflict();
		const [record] = await tx.select().from(classes).where(eq(classes.id, classId));
		await requireActiveYear(tx, record.academicYear);
		return result;
	}

	const current = await tx.select({ name: students.name }).from(students).where(eq(students.classId, classId));
	const checked = reviewRosterImport(
		source,
		current.map(({ name }) => name),
		review.approvedHomonymLines
	);
	if (
		checked.errors.length ||
		checked.entries.length !== review.selectedLines.length ||
		checked.entries.some(({ line }, index) => line !== review.selectedLines[index])
	)
		conflict();
	await addStudentRecords(tx, classId, { kind: 'identified', students: entries, expectedRevision });
	return result;
};

export const addStudents = (db: Database, classId: string, input: RosterInput) =>
	db.transaction((tx) =>
		input.kind === 'import' && input.review
			? applyReviewedRosterImport(tx, classId, { ...input, review: input.review })
			: addStudentRecords(tx, classId, input)
	);
const advanceStudentErasure = async (
	db: Database,
	erasure: typeof studentErasures.$inferSelect,
	cleanup?: QuizParticipantCleanup
) => {
	const participantId = erasure.pendingParticipantId;
	if (!participantId || !cleanup) return erasure.pendingRoomIds.length;
	const retiredRooms = new Set<string>();
	try {
		return await advanceQuizRoomCleanup(
			erasure.pendingRoomIds,
			async (roomId) => {
				const retirement = await getEmptyQuizLobbyRetirement(db, roomId);
				const retired = retirement
					? await cleanup(roomId, participantId, retirement)
					: await cleanup(roomId, participantId);
				if (retired) retiredRooms.add(roomId);
			},
			(roomId) =>
				db.transaction(async (tx) => {
					const current = await findStudentErasure(tx, erasure.target);
					if (!current) return [];
					if (!current.pendingRoomIds.includes(roomId)) return current.pendingRoomIds;
					if (retiredRooms.has(roomId)) await recordEmptyQuizLobbyRetirement(tx, roomId);
					const pendingRoomIds = current.pendingRoomIds.filter((id) => id !== roomId);
					await tx
						.update(studentErasures)
						.set({ pendingRoomIds, pendingParticipantId: pendingRoomIds.length ? participantId : null })
						.where(eq(studentErasures.target, erasure.target));
					if (!pendingRoomIds.length)
						await finishTeacherActivityCleanup(tx, undefined, 'delete_student', current.commandFingerprint);
					return pendingRoomIds;
				})
		);
	} catch {
		return (await findStudentErasure(db, erasure.target))?.pendingRoomIds.length ?? 0;
	}
};

export const resumeClassStudentErasure = async (db: Database, classId: string, cleanup: QuizParticipantCleanup) => {
	const erasure = await findPendingClassStudentErasure(db, classId);
	if (erasure) await advanceStudentErasure(db, erasure, cleanup);
	return { remaining: await countPendingStudentErasures(db, classId) };
};

export const changeStudent = async (
	db: Database,
	classId: string,
	studentId: string,
	input: {
		expectedRevision: number;
		classRevision: number;
		name?: string;
		confirm?: true;
		emailRequestId?: string;
	},
	cleanup?: QuizParticipantCleanup,
	approval?: ApprovalGuard
) => {
	const filter = and(
		eq(students.id, studentId),
		eq(students.classId, classId),
		eq(students.revision, input.expectedRevision)
	);
	if (input.confirm === true) {
		const [target, commandFingerprint] = await Promise.all([
			studentErasureTarget(studentId),
			importFingerprint({
				classId,
				studentId,
				classRevision: input.classRevision,
				studentRevision: input.expectedRevision
			})
		]);
		const erasure = await db.transaction(async (tx) => {
			const previous = await findStudentErasure(tx, target);
			if (previous) {
				if (previous.classId !== classId || previous.commandFingerprint !== commandFingerprint) conflict();
				await approval?.replay(tx);
				return previous;
			}
			await approval?.check(tx, () =>
				reviewStudentErasure(tx, { classId, studentId, input: { ...input, confirm: true } })
			);
			await claimClass(tx, classId, input.classRevision);
			const [student] = await tx.select({ id: students.id }).from(students).where(filter);
			if (!student) conflict();
			const staged = await stageStudentErasure(tx, classId, studentId, target, commandFingerprint);
			await tx.delete(students).where(filter);
			await recordTeacherActivity(tx, 'delete_student', {
				receiptKey: commandFingerprint,
				outcome: staged.pendingRoomIds.length ? 'cleanup_pending' : 'succeeded'
			});
			return staged;
		});
		return { remaining: await advanceStudentErasure(db, erasure, cleanup) };
	}
	return db.transaction(async (tx) => {
		await claimClass(tx, classId, input.classRevision);
		const changed = await tx
			.update(students)
			.set({ name: input.name!, revision: sql`${students.revision} + 1` })
			.where(filter)
			.returning({ id: students.id });
		if (!changed.length) conflict();
		if (input.emailRequestId) await attachQuizEmailRequest(tx, classId, studentId, input.emailRequestId);
		await recordTeacherActivity(tx, 'update_student');
		return { id: studentId };
	});
};
export async function attachModule(
	db: Database,
	classId: string,
	input: { moduleId: string; moduleRevision: number; expectedRevision: number }
) {
	return db.transaction(async (tx) => {
		const selected = await claimClass(tx, classId, input.expectedRevision);
		await claimModule(tx, input.moduleId, input.moduleRevision);
		const [existing] = await tx
			.select()
			.from(teachingContexts)
			.where(and(eq(teachingContexts.classId, classId), eq(teachingContexts.moduleId, input.moduleId)));
		if (existing) error(409, 'Ce module est déjà rattaché à cette classe.');
		const [module] = await tx.select().from(modules).where(eq(modules.id, input.moduleId));
		if (module.pausedAt) {
			const oldContexts = await tx
				.select()
				.from(teachingContexts)
				.where(eq(teachingContexts.moduleId, input.moduleId))
				.orderBy(desc(teachingContexts.academicYear), asc(teachingContexts.id));
			if (oldContexts.some((context) => context.classId && !context.archivedAt))
				error(409, 'Ce module possède encore une classe active.');
			const contextId = crypto.randomUUID();
			await tx.insert(teachingContexts).values({
				id: contextId,
				moduleId: module.id,
				classId,
				className: selected.name,
				academicYear: selected.academicYear
			});
			const [link] = await tx
				.select()
				.from(publicModuleLinks)
				.where(eq(publicModuleLinks.moduleId, module.id))
				.limit(1);
			const sourceContextId = link?.contextId ?? oldContexts[0]?.id;
			if (sourceContextId) await copyCourseQuizzes(tx, sourceContextId, { moduleId: module.id, contextId });
			if (link)
				await tx.update(publicModuleLinks).set({ contextId, enabled: false }).where(eq(publicModuleLinks.id, link.id));
			await tx
				.update(modules)
				.set({
					pausedAt: null,
					needsReview: true,
					agentChanges: ['Cours repris. Vérifiez la classe et le planning avant de réactiver le lien étudiant.']
				})
				.where(eq(modules.id, module.id));
			await recordTeacherActivity(tx, 'attach_module');
			return { id: contextId, moduleId: module.id };
		}
		const [bound] = await tx
			.select({ id: teachingContexts.id })
			.from(teachingContexts)
			.where(eq(teachingContexts.moduleId, input.moduleId))
			.limit(1);
		if (bound) {
			const copied = await copyModuleToClass(tx, input.moduleId, selected.id);
			await recordTeacherActivity(tx, 'attach_module');
			return { id: copied.contexts[0].id, moduleId: copied.id };
		}
		const [record] = await tx
			.insert(teachingContexts)
			.values({
				moduleId: input.moduleId,
				classId,
				className: selected.name,
				academicYear: selected.academicYear
			})
			.returning({ id: teachingContexts.id });
		await recordTeacherActivity(tx, 'attach_module');
		return { ...record, moduleId: input.moduleId };
	});
}
export async function getModule(db: Store & Partial<Pick<Database, 'batch'>>, id: string): Promise<ModuleDetail> {
	const queries = [
		db.select().from(modules).where(eq(modules.id, id)),
		db.select().from(resources).where(eq(resources.moduleId, id)).orderBy(asc(resources.position)),
		db
			.select()
			.from(teachingContexts)
			.innerJoin(classes, eq(teachingContexts.classId, classes.id))
			.where(and(eq(teachingContexts.moduleId, id), isNull(teachingContexts.archivedAt))),
		db
			.select()
			.from(lessons)
			.where(
				inArray(
					lessons.contextId,
					db
						.select({ id: teachingContexts.id })
						.from(teachingContexts)
						.innerJoin(classes, eq(teachingContexts.classId, classes.id))
						.where(and(eq(teachingContexts.moduleId, id), isNull(teachingContexts.archivedAt)))
				)
			)
			.orderBy(asc(lessons.startsAt))
	] as const;
	const [[record], links, contexts, schedule] = await (db.batch?.(queries) ?? Promise.all(queries));
	if (!record) missing();
	const reader = moduleCourseReaderSchema.parse(record.reader);
	const scopedReader = remapCourseReader(reader, readerIdentityMaps(record.studentContent, links, schedule));
	return {
		id: record.id,
		revision: record.revision,
		...(Object.values(scopedReader).some((value) => value !== undefined) && { reader: scopedReader }),
		needsReview: record.needsReview,
		agentChanges: record.agentChanges,
		paused: !!record.pausedAt,
		title: record.title,
		description: record.description,
		objectives: record.objectives,
		sourcePath: record.sourcePath,
		preparation: preparationReferences(record.preparation.sourceLinks, record.preparation),
		studentContent: scopeLessonSemesters(
			record.studentContent,
			schedule.map(({ id }) => id)
		),
		resources: links.map(({ id, label, url, kind }) => ({ id, label, url, kind })),
		contexts: contexts.map(({ teaching_context: context, class: annualClass }) => ({
			id: context.id,
			classId: annualClass.id,
			expectedRevision: context.revision,
			lessons: schedule
				.filter((v) => v.contextId === context.id)
				.map(({ id, title, startsAt, endsAt, recap, toDo, exerciseIds }) => ({
					id,
					title,
					startsAt: startsAt.toISOString(),
					endsAt: endsAt.toISOString(),
					recap,
					toDo,
					...(context.preparation.lessonSteps?.[id] && { stepId: context.preparation.lessonSteps[id] }),
					...(exerciseIds.length ? { exerciseIds } : {})
				}))
		}))
	};
}

export async function copyModuleToClass(db: Pick<Database, 'transaction'>, moduleId: string, classId: string) {
	return db.transaction(async (tx) => {
		const source = await getModule(tx, moduleId);
		const rubric = await getRubric(tx, moduleId, true);
		const ids = new Map<string, string>();
		const identify = (old: string) => {
			if (!ids.has(old)) ids.set(old, crypto.randomUUID());
			return ids.get(old)!;
		};
		const content = scopeLessonSemesters(source.studentContent ?? emptyStudentContent(), []);
		const copiedAssessments = rubric.assessments.map(({ id, kind, groups }) => ({
			id: identify(id),
			kind,
			groups: groups.map((group) => ({ id: identify(group.id) }))
		}));
		const copied = await createModule(
			tx,
			{
				...editableModule(source),
				preparation: {
					...source.preparation,
					workDrafts: source.preparation.workDrafts?.map((work) => ({ ...work, id: crypto.randomUUID() })),
					progression: source.preparation.progression?.map((step) => ({
						id: crypto.randomUUID(),
						title: step.title,
						exerciseIds: step.exerciseIds.map(identify),
						resourceIds: step.resourceIds.map(identify),
						quizLineIds: step.quizLineIds
							.filter((id) => rubric.assessments.some((a) => a.kind === 'quiz' && a.lines.some((l) => l.id === id)))
							.map(identify)
					}))
				},
				contexts: [{ id: crypto.randomUUID(), classId, lessons: [] }],
				...(source.reader && {
					reader: remapCourseReader(source.reader, {
						dossier: new Map(
							content.dossiers
								?.filter(({ assessmentId }) => ids.has(assessmentId))
								.map(({ assessmentId }) => [assessmentId, identify(assessmentId)])
						),
						exercise: new Map(content.exercises.map(({ id }) => [id, identify(id)])),
						document: new Map(
							content.referenceDocuments
								?.filter(({ status }) => status === 'published')
								.map(({ id }) => [id, identify(id)])
						),
						// Annual schedules do not carry over to an independent pedagogical copy.
						lesson: new Map(),
						resource: new Map(source.resources.map(({ id }) => [id, identify(id)]))
					})
				}),
				resources: source.resources.map((resource) => ({ ...resource, id: identify(resource.id) })),
				studentContent: {
					...content,
					dossiers: content.dossiers?.map((item) => ({
						...item,
						assessmentId: identify(item.assessmentId),
						resourceIds: item.resourceIds.map(identify),
						groups: item.groups?.map((group) => ({ ...group, groupId: identify(group.groupId) })),
						subjectReference: item.subjectReference && {
							...item.subjectReference,
							documentId: identify(item.subjectReference.documentId)
						}
					})),
					exercises: content.exercises.map((exercise) => ({
						...exercise,
						id: identify(exercise.id),
						...(exercise.practice && { practice: exercise.practice.map((q) => ({ ...q, id: crypto.randomUUID() })) }),
						resourceIds: exercise.resourceIds?.map(identify),
						links: exercise.links?.map(({ label, target }) => ({
							label,
							target:
								target.kind === 'reference'
									? { ...target, documentId: identify(target.documentId) }
									: { ...target, assessmentId: identify(target.assessmentId) }
						}))
					})),
					referenceDocuments: content.referenceDocuments?.map((document) => ({
						...document,
						id: identify(document.id)
					})),
					resourceGroups: content.resourceGroups?.map((group) => ({
						...group,
						resourceIds: group.resourceIds.map(identify)
					}))
				}
			},
			crypto.randomUUID(),
			copiedAssessments,
			false
		);
		for (const rows of batches(
			rubric.assessments.map((assessment, position) => ({
				id: identify(assessment.id),
				moduleId: copied.id,
				title: assessment.title,
				kind: assessment.kind,
				purpose: assessment.purpose,
				position
			}))
		))
			await tx.insert(assessments).values(rows);
		for (const rows of batches(
			rubric.assessments.flatMap((assessment) =>
				assessment.groups.map((group, position) => ({
					id: identify(group.id),
					assessmentId: identify(assessment.id),
					title: group.title,
					position
				}))
			)
		))
			await tx.insert(rubricGroups).values(rows);
		for (const rows of batches(
			rubric.assessments.flatMap((assessment) =>
				assessment.lines.map((line, position) => ({
					...line,
					id: identify(line.id),
					groupId: identify(line.groupId),
					assessmentId: identify(assessment.id),
					position
				}))
			)
		))
			await tx.insert(rubricLines).values(rows);
		for (const rows of batches(
			rubric.results.map((result, position) => ({
				id: identify(result.id),
				moduleId: copied.id,
				title: result.title,
				position,
				rule:
					result.rule.kind === 'points_ratio'
						? {
								kind: 'points_ratio' as const,
								assessmentIds: result.rule.assessmentIds.map(identify)
							}
						: {
								kind: 'weighted' as const,
								...(result.rule.sectionPoints
									? {
											sectionPoints: {
												quizMaxima: result.rule.sectionPoints.quizMaxima.map((item) => ({
													...item,
													assessmentId: identify(item.assessmentId)
												}))
											}
										}
									: {}),
								components: result.rule.components.map((component) => ({
									...component,
									assessmentIds: component.assessmentIds.map(identify)
								}))
							}
			}))
		))
			await tx.insert(resultDefinitions).values(rows);
		await tx
			.update(modules)
			.set({
				needsReview: true,
				agentChanges: ['Copie indépendante : classe, grille et publication à vérifier']
			})
			.where(eq(modules.id, copied.id));
		for (const context of source.contexts) {
			await copyCourseQuizzes(tx, context.id, {
				moduleId: copied.id,
				contextId: copied.contexts[0].id,
				rubricIds: ids
			});
		}
		return getModule(tx, copied.id);
	});
}
async function writeModuleParts(tx: Store, moduleId: string, draft: ModuleDraft) {
	if (draft.contexts.length > 1)
		error(422, 'Un module appartient à une seule classe. Créez une copie indépendante pour une autre classe.');
	// Client-supplied durable identities must not target another module or class context.
	const resourceIds = draft.resources.map((v) => v.id);
	if (resourceIds.length) {
		const existing = await tx.select().from(resources).where(inArray(resources.id, resourceIds));
		if (existing.some((v) => v.moduleId !== moduleId)) error(422, 'Identifiant de lien invalide.');
	}
	const allCurrent = await tx
		.select()
		.from(teachingContexts)
		.where(and(eq(teachingContexts.moduleId, moduleId), isNull(teachingContexts.archivedAt)));
	if (allCurrent.some((v) => v.classId && !draft.contexts.some((c) => c.id === v.id))) conflict();
	for (const context of draft.contexts) {
		const [annualClass] = await tx.select().from(classes).where(eq(classes.id, context.classId));
		if (!annualClass) missing();
		await requireActiveYear(tx, annualClass.academicYear);
		const [existing] = await tx.select().from(teachingContexts).where(eq(teachingContexts.id, context.id));
		const previous = existing?.preparation.lessonSteps ?? {};
		const lessonSteps: Record<string, string> = {};
		const changed = new Set<string>();
		for (const lesson of context.lessons) {
			if (lesson.stepId === undefined && previous[lesson.id]) lesson.stepId = previous[lesson.id];
			if (lesson.stepId) lessonSteps[lesson.id] = lesson.stepId;
			if (lessonSteps[lesson.id] !== previous[lesson.id]) {
				if (
					annualClass.academicYear !== currentAcademicYear() ||
					currentAcademicYear(new Date(lesson.startsAt)) !== annualClass.academicYear ||
					Date.parse(lesson.startsAt) <= Date.now()
				)
					error(409, 'Choisissez des créneaux à venir de l’année en cours.');
				changed.add(lesson.id);
			}
		}
		const preparation = {
			...(existing?.preparation ?? preparationReferences([])),
			lessonSteps: Object.keys(lessonSteps).length ? lessonSteps : undefined
		};
		if (existing) {
			if (existing.moduleId !== moduleId || existing.classId !== context.classId || existing.archivedAt)
				error(422, 'Rattachement invalide.');
			if (existing.revision !== context.expectedRevision) conflict();
			const updated = await tx
				.update(teachingContexts)
				.set({
					className: annualClass.name,
					academicYear: annualClass.academicYear,
					preparation,
					revision: sql`${teachingContexts.revision} + 1`
				})
				.where(and(eq(teachingContexts.id, context.id), eq(teachingContexts.revision, existing.revision)))
				.returning({ id: teachingContexts.id });
			if (!updated.length) conflict();
		} else {
			if (context.expectedRevision !== undefined) conflict();
			const [duplicate] = await tx
				.select()
				.from(teachingContexts)
				.where(and(eq(teachingContexts.moduleId, moduleId), eq(teachingContexts.classId, context.classId)));
			if (duplicate) error(409, 'Ce module est déjà rattaché à cette classe.');
			await tx.insert(teachingContexts).values({
				id: context.id,
				moduleId,
				classId: annualClass.id,
				className: annualClass.name,
				academicYear: annualClass.academicYear,
				...(changed.size && { preparation })
			});
		}
		await guardManagedLessons(tx, context, changed);
		const lessonIds = context.lessons.map((v) => v.id);
		if (lessonIds.length) {
			const existingLessons = await tx.select().from(lessons).where(inArray(lessons.id, lessonIds));
			if (existingLessons.some((v) => v.contextId !== context.id)) error(422, 'Identifiant de séance invalide.');
			if (existingLessons.some((row) => changed.has(row.id) && row.startsAt.getTime() <= Date.now()))
				error(409, 'Une séance passée ne peut pas être réaffectée.');
			const byId = new Map(existingLessons.map((item) => [item.id, item]));
			for (const lesson of context.lessons) {
				if (lesson.exerciseIds === undefined) lesson.exerciseIds = byId.get(lesson.id)?.exerciseIds;
			}
		}
		await tx
			.delete(lessons)
			.where(
				lessonIds.length
					? and(eq(lessons.contextId, context.id), notInArray(lessons.id, lessonIds))
					: eq(lessons.contextId, context.id)
			);
		for (const rows of batches(
			context.lessons.map(({ id, title, recap, toDo, exerciseIds, startsAt, endsAt }) => ({
				id,
				title,
				recap,
				toDo,
				contextId: context.id,
				startsAt: new Date(startsAt),
				endsAt: new Date(endsAt),
				exerciseIds: exerciseIds ?? []
			}))
		))
			await tx
				.insert(lessons)
				.values(rows)
				.onConflictDoUpdate({
					target: lessons.id,
					set: {
						title: sql`excluded.title`,
						startsAt: sql`excluded.starts_at`,
						endsAt: sql`excluded.ends_at`,
						recap: sql`excluded.recap`,
						toDo: sql`excluded.to_do`,
						exerciseIds: sql`excluded.exercise_ids`
					}
				});
	}
	const validated = moduleDraftSchema.safeParse(draft);
	if (!validated.success) error(422, validated.error.issues[0].message);
	await tx
		.delete(resources)
		.where(
			resourceIds.length
				? and(eq(resources.moduleId, moduleId), notInArray(resources.id, resourceIds))
				: eq(resources.moduleId, moduleId)
		);
	for (const batch of batches(draft.resources.map((resource, position) => ({ ...resource, moduleId, position }))))
		await tx
			.insert(resources)
			.values(batch)
			.onConflictDoUpdate({
				target: resources.id,
				set: {
					label: sql`excluded.label`,
					url: sql`excluded.url`,
					kind: sql`excluded.kind`,
					position: sql`excluded.position`
				}
			});
}
function creationFingerprint(draft: ModuleDraft) {
	return JSON.stringify({
		title: draft.title,
		description: draft.description,
		objectives: draft.objectives,
		sourcePath: draft.sourcePath,
		preparation: preparationReferences(draft.preparation.sourceLinks, draft.preparation),
		studentContent: draft.studentContent ?? emptyStudentContent(),
		reader: draft.reader ?? {},
		resources: draft.resources,
		contexts: [...draft.contexts]
			.sort((a, b) => a.id.localeCompare(b.id))
			.map(({ id, classId, lessons }) => ({
				id,
				classId,
				lessons: [...lessons]
					.sort((a, b) => a.id.localeCompare(b.id))
					.map(({ exerciseIds, ...v }) => ({
						...v,
						stepId: v.stepId ?? undefined,
						...(exerciseIds?.length ? { exerciseIds } : {}),
						startsAt: new Date(v.startsAt).toISOString(),
						endsAt: new Date(v.endsAt).toISOString()
					}))
			}))
	});
}
type PendingAssessment = { id: string; kind?: RubricAssessment['kind']; groups?: { id: string }[] };

const retainMaterialLinks = (content: StudentContent, previous?: StudentContent): StudentContent => {
	const oldExercises = new Map(previous?.exercises.map((item) => [item.id, item]));
	const oldDossiers = new Map(previous?.dossiers?.map((item) => [item.assessmentId, item]));
	const dossiers =
		content.dossiers?.map((dossier) => ({ ...oldDossiers.get(dossier.assessmentId), ...dossier })) ??
		previous?.dossiers;
	return {
		...previous,
		...content,
		...(dossiers ? { dossiers } : {}),
		exercises: content.exercises.map(({ semester, resourceIds, ...exercise }) => {
			const saved = oldExercises.get(exercise.id);
			const selectedSemester = semester === undefined ? saved?.semester : semester;
			const links = resourceIds ?? saved?.resourceIds;
			return {
				links: saved?.links,
				...(saved?.practice && { practice: saved.practice }),
				...exercise,
				...(selectedSemester ? { semester: selectedSemester } : {}),
				...(links ? { resourceIds: links } : {})
			};
		})
	};
};

const checkDossierAssessments = async (
	db: Store,
	moduleId: string,
	content: StudentContent,
	pending: PendingAssessment[]
) => {
	if (!content.dossiers?.length) return;
	const available = new Set(
		(await db.select({ id: assessments.id }).from(assessments).where(dossierFilter(moduleId))).map((item) => item.id)
	);
	// A combined import or copy writes its rubric in this same transaction.
	for (const item of pending) {
		if (item.kind === 'quiz') available.delete(item.id);
		else if (item.kind) available.add(item.id);
	}
	if (content.dossiers.some(({ assessmentId }) => !available.has(assessmentId))) {
		error(422, 'Rattachez chaque dossier à une évaluation active hors quiz de ce module.');
	}
	if (!content.dossiers.some(({ groups }) => groups?.length)) return;
	const existingGroups = await db
		.select({ id: rubricGroups.id, assessmentId: rubricGroups.assessmentId })
		.from(rubricGroups)
		.innerJoin(assessments, eq(assessments.id, rubricGroups.assessmentId))
		.where(and(eq(assessments.moduleId, moduleId), isNull(rubricGroups.retiredAt), isNull(assessments.retiredAt)));
	const authoredGroups = new Map(pending.map(({ id, groups }) => [id, groups ?? []]));
	for (const { id, assessmentId } of existingGroups) {
		const groups = authoredGroups.get(assessmentId) ?? [];
		authoredGroups.set(assessmentId, [...groups, { id }]);
	}
	if (
		!dossierGroupsMatch(
			content,
			[...authoredGroups].map(([id, groups]) => ({ id, groups }))
		)
	)
		error(422, 'Choisissez des groupes actifs du barème de ce dossier.');
};
const validatedDraftReader = (draft: ModuleDraft) => {
	if (!draft.reader) return;
	const ids = readerIdentityMaps(
		draft.studentContent ?? emptyStudentContent(),
		draft.resources,
		draft.contexts.flatMap(({ lessons }) => lessons)
	);
	return remapCourseReader(draft.reader, ids, () =>
		error(422, 'Les références du lecteur doivent appartenir à ce module.')
	);
};
export async function createModule(
	db: Pick<Database, 'transaction'>,
	rawDraft: ModuleDraft,
	id: string = crypto.randomUUID(),
	pendingAssessments: PendingAssessment[] = [],
	recordActivity = true
) {
	return db.transaction(async (tx) => {
		const parsed = moduleDraftSchema.safeParse(rawDraft);
		if (!parsed.success) error(422, 'Vérifiez les informations et identités du module.');
		const draft = parsed.data;
		draft.studentContent = retainMaterialLinks(draft.studentContent);
		const reader = validatedDraftReader(draft);
		const [existing] = await tx.select({ id: modules.id }).from(modules).where(eq(modules.id, id));
		if (existing) {
			const saved = await getModule(tx, id);
			if (
				saved.revision !== 1 ||
				creationFingerprint(editableModule(saved)) !== creationFingerprint({ ...draft, reader })
			)
				error(409, 'Ce brouillon a déjà été créé avec un contenu différent. Retrouvez-le dans Mes modules.');
			return saved;
		}
		await checkDossierAssessments(tx, id, draft.studentContent, pendingAssessments);
		const { title, description, objectives, sourcePath, preparation } = draft;
		await tx.insert(modules).values({
			id,
			title,
			description,
			objectives,
			sourcePath,
			preparation: preparationReferences(preparation.sourceLinks, preparation),
			studentContent: draft.studentContent,
			reader: draft.reader
		});
		await writeModuleParts(tx, id, draft);
		if (recordActivity) await recordBrowserTeacherActivity(tx, 'create_module_draft');
		return getModule(tx, id);
	});
}
export async function updateModule(
	db: Pick<Database, 'transaction'>,
	id: string,
	rawDraft: ModuleDraft & { expectedRevision: number },
	pendingAssessments: PendingAssessment[] = [],
	mode: 'form' | 'patch' = 'form',
	delivery: CourseDelivery = 'authorized'
) {
	return db.transaction(async (tx) => {
		const parsed = moduleUpdateSchema.safeParse(rawDraft);
		if (!parsed.success) error(422, 'Vérifiez les informations et identités du module.');
		const { expectedRevision, ...draft } = parsed.data;
		const saved = await claimModule(tx, id, expectedRevision);
		const finishDelivery = await prepareCourseDelivery(tx, id, delivery);
		draft.preparation.progression ??= saved.preparation.progression;
		draft.preparation.workDrafts ??= saved.preparation.workDrafts;
		const previousLines = new Set(saved.preparation.progression?.flatMap((s) => s.quizLineIds));
		const added = draft.preparation.progression?.flatMap((s) => s.quizLineIds).filter((id) => !previousLines.has(id));
		if (added?.length) {
			const available = new Set((await planQuizzesQuery(tx, id)).map((q) => q.id));
			if (added.some((line) => !available.has(line))) error(422, 'Choisissez des quiz actifs de ce module.');
		}
		if (mode === 'form') {
			const supplied = draft.studentContent;
			const currentLessonIds = draft.contexts.flatMap(({ lessons }) => lessons.map(({ id }) => id));
			const availableLessons = new Set(currentLessonIds);
			const previous = scopeLessonSemesters(saved.studentContent, currentLessonIds);
			draft.studentContent = retainMaterialLinks(supplied ?? previous, previous);
			if (supplied?.lessonSemesters) {
				const semesterEntries = Object.entries(draft.studentContent.lessonSemesters ?? {});
				const lessonSemesters = Object.fromEntries(
					semesterEntries.filter(
						([id, semester]) => availableLessons.has(id) || saved.studentContent.lessonSemesters?.[id] !== semester
					)
				);
				draft.studentContent.lessonSemesters = Object.keys(lessonSemesters).length ? lessonSemesters : undefined;
			}
		}
		draft.studentContent ??= saved.studentContent;
		validatedDraftReader(draft);
		await checkDossierAssessments(tx, id, draft.studentContent, pendingAssessments);
		const { title, description, objectives, sourcePath, preparation } = draft;
		await tx
			.update(modules)
			.set({
				title,
				description,
				objectives,
				sourcePath,
				preparation: preparationReferences(preparation.sourceLinks, preparation),
				studentContent: draft.studentContent,
				...(draft.reader && { reader: draft.reader })
			})
			.where(eq(modules.id, id));
		await writeModuleParts(tx, id, draft);
		await finishDelivery?.();
		await recordBrowserTeacherActivity(tx, 'update_module_draft');
		return getModule(tx, id);
	});
}
export async function getHomeData(
	db: Store,
	now = new Date(),
	requestedMonth?: string | null,
	includeTargets = false
): Promise<HomeData> {
	const academicYear = currentAcademicYear(now);
	const eventFields = {
		id: lessons.id,
		moduleId: modules.id,
		contextId: teachingContexts.id,
		classId: classes.id,
		moduleTitle: modules.title,
		className: classes.name,
		academicYear: classes.academicYear,
		title: lessons.title,
		startsAt: lessons.startsAt,
		endsAt: lessons.endsAt
	};
	const activeYear = and(
		isNull(teachingContexts.archivedAt),
		isNull(modules.pausedAt),
		activeClassFilter(db),
		eq(classes.academicYear, academicYear)
	);
	const courseClasses = db
		.select({ moduleId: teachingContexts.moduleId, name: sql<string>`min(${classes.name})`.as('class_name') })
		.from(teachingContexts)
		.innerJoin(classes, eq(teachingContexts.classId, classes.id))
		.where(and(isNull(teachingContexts.archivedAt), eq(classes.academicYear, academicYear), activeClassFilter(db)))
		.groupBy(teachingContexts.moduleId)
		.as('home_course_class');
	const [moduleList, activeClasses, upcoming, next] = await Promise.all([
		db
			.select({
				id: modules.id,
				title: modules.title,
				pausedAt: modules.pausedAt,
				className: courseClasses.name
			})
			.from(modules)
			.leftJoin(courseClasses, eq(courseClasses.moduleId, modules.id))
			.orderBy(sql`${modules.pausedAt} is not null`, asc(modules.title), asc(modules.id))
			.limit(5),
		db
			.select({ id: classes.id, name: classes.name })
			.from(classes)
			.where(and(activeClassFilter(db), eq(classes.academicYear, academicYear)))
			.orderBy(asc(classes.name), asc(classes.id))
			.limit(5),
		db
			.select({
				id: assessmentDeadlines.id,
				...(includeTargets && { assessmentId: assessments.id }),
				title: assessments.title,
				dueAt: assessmentDeadlines.dueAt,
				contextId: teachingContexts.id,
				moduleId: modules.id,
				moduleTitle: modules.title,
				className: classes.name,
				classId: classes.id
			})
			.from(assessmentDeadlines)
			.innerJoin(assessments, eq(assessmentDeadlines.assessmentId, assessments.id))
			.innerJoin(teachingContexts, eq(assessmentDeadlines.contextId, teachingContexts.id))
			.innerJoin(classes, eq(teachingContexts.classId, classes.id))
			.innerJoin(modules, eq(teachingContexts.moduleId, modules.id))
			.where(and(activeYear, isNull(assessments.retiredAt), gte(assessmentDeadlines.dueAt, now)))
			.orderBy(asc(assessmentDeadlines.dueAt), asc(assessmentDeadlines.id))
			.limit(5),
		db
			.select(eventFields)
			.from(lessons)
			.innerJoin(teachingContexts, eq(lessons.contextId, teachingContexts.id))
			.innerJoin(classes, eq(teachingContexts.classId, classes.id))
			.innerJoin(modules, eq(teachingContexts.moduleId, modules.id))
			.where(and(activeYear, activeLessonFilter, gt(lessons.endsAt, now)))
			.orderBy(asc(lessons.startsAt))
			.limit(1)
	]);
	const month = teachingCalendarMonth(next[0]?.startsAt ?? now, requestedMonth);
	const calendarLessons = await db
		.select(eventFields)
		.from(lessons)
		.innerJoin(teachingContexts, eq(lessons.contextId, teachingContexts.id))
		.innerJoin(classes, eq(teachingContexts.classId, classes.id))
		.innerJoin(modules, eq(teachingContexts.moduleId, modules.id))
		.where(and(activeYear, activeLessonFilter, lt(lessons.startsAt, month.endsAt), gt(lessons.endsAt, month.startsAt)))
		.orderBy(asc(lessons.startsAt));
	const lessonTimes: NonNullable<HomeData['calendar']['lessonTimes']> = {};
	for (const lesson of calendarLessons) {
		for (const date of lessonDatesInMonth(month, [lesson])) {
			(lessonTimes[date] ??= []).push({
				...lesson,
				startsAt: lesson.startsAt.toISOString(),
				endsAt: lesson.endsAt.toISOString()
			});
		}
	}
	return {
		modules: moduleList.map(({ id, title, pausedAt, className }) => ({
			id,
			title,
			paused: !!pausedAt,
			classes: className ? [{ name: className }] : []
		})),
		classes: activeClasses,
		upcomingDeadlines: upcoming.map((deadline) => ({ ...deadline, dueAt: deadline.dueAt.toISOString() })),
		calendar: {
			month: month.month,
			lessonDates: lessonDatesInMonth(month, calendarLessons),
			lessonTimes
		},
		nextLesson: next[0]
			? {
					...next[0],
					startsAt: next[0].startsAt.toISOString(),
					endsAt: next[0].endsAt.toISOString()
				}
			: null
	};
}
