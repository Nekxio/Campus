import { recordTeacherActivity } from '../mcp/activity.js';
import type { ApprovalGuard } from '../mcp/confirmation.js';
import { reviewPublication } from '../mcp/teaching-impact.js';
import { error, isHttpError } from '@sveltejs/kit';
import { and, asc, desc, eq, isNull, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Database } from '../db/index.js';
import {
	modules,
	academicYears,
	classes,
	teachingContexts,
	resources,
	lessons,
	assessments,
	quizDrafts,
	quizRuns,
	rubricGroups,
	rubricLines,
	assessmentDeadlines,
	modulePublications,
	publicationReceipts,
	publicModuleLinks,
	publicClassLinks
} from '../db/schema.js';
import { importFingerprint } from '../../domain/module-import.js';
import { comparePublicCourses } from '../../domain/publication-differences.js';
import type { EditorData } from '../../teaching/types.js';
import { idSchema } from '../../domain/contracts.js';
import { studentContentSchema, type StudentContent } from '../../domain/pedagogy.js';
import { legacyCourseReaderSchema, moduleCourseReaderSchema } from '../../domain/course-reader-config.js';
import { projectCourseReader } from '../../components/publication/course-reader.js';
import {
	complementaryResources,
	editorPublicationDecisionSchema,
	publicationSnapshotSchema,
	publicationReceiptSchema,
	publicClassPath,
	publicModulePath,
	type PublicationContext,
	type EditorPublicationDecision,
	type PublicationSnapshot,
	type PublicationReviewData,
	type PublicClassData,
	type PublicModuleData
} from '../../domain/publication.js';
import { batches } from '../db/batches.js';
import { activeLessonFilter } from '../calendar/state.js';

type Store = Pick<Database, 'select'>;
const missing = (): never => error(404, 'Cette page de cours n’est pas disponible.');
const conflict = (): never =>
	error(
		409,
		'Les références ont changé. Votre vérification est conservée ; actualisez l’aperçu avant une nouvelle décision.'
	);
const contextChoice = (
	context: typeof teachingContexts.$inferSelect,
	annualClass: typeof classes.$inferSelect | null
): PublicationContext => ({
	id: context.id,
	classId: annualClass?.id ?? null,
	className: context.archivedAt ? context.className : (annualClass?.name ?? context.className),
	academicYear: context.archivedAt ? context.academicYear : (annualClass?.academicYear ?? context.academicYear),
	archived: !!context.archivedAt || !annualClass
});

type PublicRubricGroup = PublicationSnapshot['rubric'][number]['groups'][number];
const publicationRubricQuery = (db: Store, moduleId: string, contextId: string) => {
	return db
		.select({
			assessment: { id: assessments.id, title: assessments.title, kind: assessments.kind },
			group: { id: rubricGroups.id, title: rubricGroups.title },
			line: { label: rubricLines.label, description: rubricLines.description, maxPoints: rubricLines.maxPoints },
			quizId: quizDrafts.id,
			lesson: { id: lessons.id, startsAt: lessons.startsAt }
		})
		.from(assessments)
		.leftJoin(rubricGroups, and(eq(rubricGroups.assessmentId, assessments.id), isNull(rubricGroups.retiredAt)))
		.leftJoin(
			rubricLines,
			and(
				eq(rubricLines.assessmentId, assessments.id),
				eq(rubricLines.groupId, rubricGroups.id),
				isNull(rubricLines.retiredAt)
			)
		)
		.leftJoin(
			quizDrafts,
			and(
				eq(assessments.kind, 'quiz'),
				eq(quizDrafts.assessmentId, assessments.id),
				eq(quizDrafts.lineId, rubricLines.id),
				eq(quizDrafts.contextId, contextId)
			)
		)
		.leftJoin(lessons, and(eq(lessons.id, quizDrafts.lessonId), eq(lessons.contextId, contextId)))
		.where(
			and(
				eq(assessments.moduleId, moduleId),
				isNull(assessments.retiredAt),
				or(isNull(quizDrafts.id), eq(quizDrafts.archived, false))
			)
		)
		.orderBy(asc(assessments.position), asc(rubricGroups.position), asc(rubricLines.position), asc(rubricLines.id));
};

const projectRubric = (
	rows: Awaited<ReturnType<typeof publicationRubricQuery>>,
	dossiers: StudentContent['dossiers']
) => {
	const rubric: PublicationSnapshot['rubric'] = [];
	const evaluations = new Map<string, PublicationSnapshot['rubric'][number]>();
	const groups = new Map<string, PublicRubricGroup>();
	const groupCopy = new Map(dossiers?.flatMap(({ groups }) => (groups ?? []).map((group) => [group.groupId, group])));
	const nativeQuizzes = new Map<
		PublicRubricGroup,
		{ index: number; line: PublicRubricGroup['lines'][number]; startsAt: number; lessonId: string }[]
	>();
	for (const row of rows) {
		let assessment = evaluations.get(row.assessment.id);
		if (!assessment) {
			assessment = {
				assessmentId: row.assessment.id,
				title: row.assessment.title,
				kind: row.assessment.kind,
				groups: []
			};
			evaluations.set(row.assessment.id, assessment);
			rubric.push(assessment);
		}
		if (!row.group) continue;
		let group = groups.get(row.group.id);
		if (!group) {
			const copy = groupCopy.get(row.group.id);
			group = {
				title: copy?.publicTitle ?? row.group.title,
				...(copy?.summary ? { summary: copy.summary } : {}),
				lines: []
			};
			groups.set(row.group.id, group);
			assessment.groups.push(group);
		}
		if (!row.line) continue;
		const index = group.lines.push(row.line) - 1;
		if (row.quizId && row.lesson) {
			const quizzes = nativeQuizzes.get(group) ?? [];
			quizzes.push({
				index,
				line: row.line,
				startsAt: row.lesson.startsAt.getTime(),
				lessonId: row.lesson.id
			});
			nativeQuizzes.set(group, quizzes);
		}
	}
	for (const [group, quizzes] of nativeQuizzes) {
		// A stable sort keeps the authored order within a lesson and leaves external quiz lines in place.
		const sorted = quizzes.toSorted((a, b) => a.startsAt - b.startsAt || a.lessonId.localeCompare(b.lessonId));
		quizzes.forEach(({ index }, order) => {
			group.lines[index] = sorted[order].line;
		});
	}
	return rubric;
};

const projectCourseContent = (content: StudentContent): PublicationSnapshot['studentContent'] => {
	const draftIds = new Set(content.referenceDocuments?.filter(({ status }) => status === 'draft').map(({ id }) => id));
	return {
		instructions: content.instructions,
		projectInstructions: content.projectInstructions,
		dossiers: content.dossiers?.map(
			({
				assessmentId,
				instructions,
				resourceIds,
				semester,
				subject,
				subjectReference,
				instructionsSupplement,
				submission
			}) => ({
				assessmentId,
				instructions,
				resourceIds,
				semester,
				subject,
				subjectReference: subjectReference && !draftIds.has(subjectReference.documentId) ? subjectReference : undefined,
				instructionsSupplement,
				submission
			})
		),
		exercises: content.exercises.map(
			({ id, title, instructions, solution, code, semester, resourceIds, links, practice }) => ({
				...(practice?.length && { practice }),
				id,
				title,
				instructions,
				solution,
				code,
				semester,
				resourceIds,
				links: links?.filter(({ target }) => target.kind !== 'reference' || !draftIds.has(target.documentId))
			})
		),
		referenceDocuments: content.referenceDocuments?.filter(({ status }) => status === 'published'),
		dossierGuidance: content.dossierGuidance,
		resourceGroups: content.resourceGroups
	};
};

// Construct a fresh allowlist; never spread a private record into a publication.
async function projectDraft(
	db: Store,
	module: typeof modules.$inferSelect,
	context: typeof teachingContexts.$inferSelect,
	annualClass: typeof classes.$inferSelect,
	batch?: Database['batch']
): Promise<PublicationSnapshot> {
	const authored = studentContentSchema.safeParse(module.studentContent);
	if (!authored.success) error(422, 'Le contenu étudiant doit être corrigé dans le module avant publication.');
	const content = authored.data;
	const queries = [
		db
			.select({
				id: resources.id,
				label: resources.label,
				url: resources.url,
				kind: resources.kind
			})
			.from(resources)
			.where(eq(resources.moduleId, module.id))
			.orderBy(asc(resources.position)),
		db
			.select({
				label: assessments.title,
				assessmentId: assessments.id,
				dueAt: assessmentDeadlines.dueAt,
				submissionInstructions: assessmentDeadlines.submissionInstructions
			})
			.from(assessmentDeadlines)
			.innerJoin(assessments, eq(assessments.id, assessmentDeadlines.assessmentId))
			.where(
				and(
					eq(assessmentDeadlines.contextId, context.id),
					eq(assessmentDeadlines.moduleId, module.id),
					eq(assessments.moduleId, module.id),
					isNull(assessments.retiredAt)
				)
			)
			.orderBy(asc(assessmentDeadlines.dueAt), asc(assessments.position)),
		db
			.select({
				id: lessons.id,
				label: lessons.title,
				startsAt: lessons.startsAt,
				endsAt: lessons.endsAt,
				recap: lessons.recap,
				toDo: lessons.toDo,
				exerciseIds: lessons.exerciseIds
			})
			.from(lessons)
			.where(and(eq(lessons.contextId, context.id), activeLessonFilter))
			.orderBy(asc(lessons.startsAt), asc(lessons.id)),
		publicationRubricQuery(db, module.id, context.id)
	] as const;
	const [links, dates, notes, rubricRows] = await (batch?.(queries) ?? Promise.all(queries));
	const rubric = projectRubric(rubricRows, content.dossiers);
	const visibleAssessments = new Set(rubric.map((assessment) => assessment.assessmentId));
	const parsed = publicationSnapshotSchema.safeParse({
		version: 2,
		title: module.title,
		description: module.description,
		objectives: module.objectives,
		studentContent: projectCourseContent(content),
		rubric,
		className: annualClass.name,
		academicYear: annualClass.academicYear,
		resources: links,
		deadlines: dates
			.filter(({ assessmentId }) => visibleAssessments.has(assessmentId))
			.map(({ assessmentId, label, dueAt, submissionInstructions }) => ({
				assessmentId,
				label,
				dueAt: dueAt.toISOString(),
				submissionInstructions
			})),
		recap: '',
		toDo: '',
		lessonNotes: notes
			.filter((v) => v.recap.trim() || v.toDo.trim() || v.exerciseIds.length)
			.map((v) => ({
				id: v.id,
				label: v.label,
				startsAt: v.startsAt.toISOString(),
				endsAt: v.endsAt.toISOString(),
				recap: v.recap,
				toDo: v.toDo,
				...(content.lessonSemesters?.[v.id] ? { semester: content.lessonSemesters[v.id] } : {}),
				...(v.exerciseIds.length ? { exerciseIds: v.exerciseIds } : {})
			}))
	});
	if (!parsed.success) error(422, 'Le contenu étudiant doit être corrigé dans le module avant publication.');
	const reader = moduleCourseReaderSchema.safeParse(module.reader);
	if (!reader.success) error(422, 'Les réglages du lecteur doivent être corrigés avant publication.');
	return projectCourseReader(parsed.data, reader.data);
}

const readSavedSnapshot = (value: unknown, legacyReader: string | null | undefined, publicId: string) => {
	const saved = publicationSnapshotSchema.safeParse(value);
	if (!saved.success) return null;
	if (legacyReader == null) return saved.data;
	let metadata: unknown;
	try {
		metadata = JSON.parse(legacyReader);
	} catch {
		return null;
	}
	const legacy = legacyCourseReaderSchema.safeParse(metadata);
	if (!legacy.success) return null;
	return legacy.data.publicId === publicId ? projectCourseReader(saved.data, legacy.data.reader) : saved.data;
};

export const carryPublicCourse = (
	source: typeof modulePublications.$inferSelect,
	publicId: string,
	academicYear: string,
	className: string
) => {
	const saved = readSavedSnapshot(source.snapshot, source.legacyReader, publicId);
	if (!saved) return null;
	const next = { ...saved, academicYear, className, deadlines: [], lessonNotes: [], recap: '', toDo: '' };
	const reader = saved.reader;
	delete next.reader;
	return publicationSnapshotSchema.parse(reader ? projectCourseReader(next, reader) : next);
};

async function sourceContext(db: Store, moduleId: string, contextId: string) {
	const [module] = await db.select().from(modules).where(eq(modules.id, moduleId));
	if (!module) missing();
	const [row] = await db
		.select()
		.from(teachingContexts)
		.leftJoin(classes, eq(teachingContexts.classId, classes.id))
		.where(and(eq(teachingContexts.id, contextId), eq(teachingContexts.moduleId, moduleId)));
	if (!row) missing();
	return { module, context: row.teaching_context, annualClass: row.class };
}

export type CourseDelivery = 'authorized' | 'private' | 'deferred';

// Hold the public and authored baselines in the same transaction as the write.
// A legacy divergence or an undelegated edit can never ride a later private save into public view.
export const prepareCourseDelivery = async (
	tx: Pick<Database, 'select' | 'update'>,
	moduleId: string,
	access: CourseDelivery
) => {
	if (access === 'deferred') return;
	const destinations = await tx
		.select({ publication: modulePublications, publicId: publicModuleLinks.id })
		.from(modulePublications)
		.innerJoin(
			publicModuleLinks,
			and(
				eq(publicModuleLinks.publishedContextId, modulePublications.contextId),
				eq(publicModuleLinks.contextId, modulePublications.contextId),
				eq(publicModuleLinks.moduleId, moduleId)
			)
		)
		.where(
			and(
				eq(modulePublications.continuous, true),
				isNull(modulePublications.unpublishedAt),
				eq(publicModuleLinks.enabled, true)
			)
		);
	if (!destinations.length) return;
	const baselines = await Promise.all(
		destinations.map(async ({ publication, publicId }) => {
			const { module, context, annualClass } = await sourceContext(tx, moduleId, publication.contextId);
			if (!annualClass || context.archivedAt) return null;
			const published = readSavedSnapshot(publication.snapshot, publication.legacyReader, publicId);
			if (!published) return null;
			const before = await projectDraft(tx, module, context, annualClass);
			const hiddenResources = new Set(module.reader.hiddenResourceIds ?? []);
			const privateDocuments = new Set(
				module.studentContent.referenceDocuments?.filter(({ status }) => status === 'draft').map(({ id }) => id)
			);
			return { publication, published, before, hiddenResources, privateDocuments };
		})
	);
	return async () => {
		for (const baseline of baselines) {
			if (!baseline) continue;
			const { publication, published, before } = baseline;
			const { module, context, annualClass } = await sourceContext(tx, moduleId, publication.contextId);
			if (!annualClass || context.archivedAt) continue;
			const after = await projectDraft(tx, module, context, annualClass);
			const [savedHash, beforeHash, afterHash] = await Promise.all([published, before, after].map(importFingerprint));
			if (beforeHash === afterHash) continue;
			const widensVisibility =
				after.resources.some(({ id }) => baseline.hiddenResources.has(id)) ||
				after.studentContent.referenceDocuments?.some(({ id }) => baseline.privateDocuments.has(id));
			const direct = access === 'authorized' && beforeHash === savedHash && !widensVisibility;
			const values = direct
				? {
						snapshot: after,
						previousSnapshot: published,
						legacyReader: null,
						publishedAt: new Date(),
						sourceRevision: module.revision,
						sourceContextRevision: context.revision,
						sourceClassRevision: annualClass.revision
					}
				: { continuous: false };
			const [updated] = await tx
				.update(modulePublications)
				.set({ ...values, revision: publication.revision + 1 })
				.where(and(eq(modulePublications.id, publication.id), eq(modulePublications.revision, publication.revision)))
				.returning({ id: modulePublications.id });
			if (!updated) conflict();
		}
	};
};

export async function getPublicationReview(
	db: Store,
	moduleId: string,
	selectedContextId?: string,
	academicYear?: string
): Promise<PublicationReviewData> {
	const [module] = await db.select().from(modules).where(eq(modules.id, moduleId));
	if (!module) missing();
	const rows = await db
		.select()
		.from(teachingContexts)
		.leftJoin(classes, eq(teachingContexts.classId, classes.id))
		.where(eq(teachingContexts.moduleId, moduleId))
		.orderBy(desc(teachingContexts.academicYear), asc(teachingContexts.className));
	const contexts = rows
		.map((v) => contextChoice(v.teaching_context, v.class))
		.filter(
			(context) =>
				!academicYear ||
				(context.academicYear === academicYear && !context.archived) ||
				context.id === selectedContextId
		)
		.sort((a, b) => Number(a.archived) - Number(b.archived));
	const id = selectedContextId ?? contexts[0]?.id;
	if (selectedContextId && !contexts.some((c) => c.id === selectedContextId)) missing();
	if (!id) return { module: { id: module.id, title: module.title }, contexts, selected: null };
	const row = rows.find((v) => v.teaching_context.id === id)!;
	const context = contextChoice(row.teaching_context, row.class);
	const [publication] = await db.select().from(modulePublications).where(eq(modulePublications.contextId, id));
	const [link] = await db.select().from(publicModuleLinks).where(eq(publicModuleLinks.contextId, id));
	const [classLink] = context.classId
		? await db.select().from(publicClassLinks).where(eq(publicClassLinks.classId, context.classId))
		: [];
	const retained =
		!publication && link?.publishedContextId
			? (await db.select().from(modulePublications).where(eq(modulePublications.contextId, link.publishedContextId)))[0]
			: undefined;
	const displayed = publication ?? retained;
	const publicId = link?.id ?? id;
	const draft = !context.archived && row.class ? await projectDraft(db, module, row.teaching_context, row.class) : null;
	const published = readSavedSnapshot(displayed?.snapshot, displayed?.legacyReader, publicId);
	return {
		module: { id: module.id, title: module.title },
		contexts,
		selected: {
			context,
			moduleRevision: module.revision,
			contextRevision: row.teaching_context.revision,
			classRevision: row.class?.revision ?? 0,
			publicationRevision: publication?.revision ?? 0,
			draft,
			published,
			status: !displayed
				? 'draft'
				: displayed.unpublishedAt || link?.enabled === false
					? 'unpublished'
					: !published
						? 'legacy'
						: 'published',
			publishedAt: displayed?.publishedAt.toISOString() ?? null,
			unpublishedAt: displayed?.unpublishedAt?.toISOString() ?? null,
			continuous: !!publication?.continuous && !displayed?.unpublishedAt,
			previous: publication?.previousSnapshot ? readSavedSnapshot(publication.previousSnapshot, null, publicId) : null,
			changed: !!draft && (!published || (await importFingerprint(draft)) !== (await importFingerprint(published))),
			publicPath: publicModulePath(publicId),
			classPath: !context.archived && context.classId ? publicClassPath(classLink?.id ?? context.classId) : null
		}
	};
}

export async function decidePublication(
	db: Pick<Database, 'transaction'>,
	teacherId: string,
	moduleId: string,
	raw: EditorPublicationDecision,
	now = new Date(),
	approval?: ApprovalGuard
) {
	const input = editorPublicationDecisionSchema.parse(raw);
	const fingerprint = await importFingerprint({ moduleId, input });
	return db.transaction(async (tx) => {
		const [replay] = await tx
			.select()
			.from(publicationReceipts)
			.where(and(eq(publicationReceipts.teacherId, teacherId), eq(publicationReceipts.requestId, input.requestId)));
		if (replay) {
			if (replay.fingerprint !== fingerprint) conflict();
			await approval?.replay(tx);
			return publicationReceiptSchema.parse(replay.receipt);
		}
		const action = input.action;
		if (action === 'pause') {
			if (approval) error(403, 'Suspendez la diffusion depuis l’éditeur du cours.');
		} else await approval?.check(tx, () => reviewPublication(tx, moduleId, { ...input, action }));
		const { module, context, annualClass } = await sourceContext(tx, moduleId, input.contextId);
		let [current] = await tx.select().from(modulePublications).where(eq(modulePublications.contextId, context.id));
		if ((current?.revision ?? 0) !== input.expectedRevision) conflict();
		let publication: typeof modulePublications.$inferSelect;
		if (input.action === 'pause') {
			if (
				!annualClass ||
				context.archivedAt ||
				!current?.continuous ||
				current.unpublishedAt ||
				module.revision !== input.moduleRevision ||
				context.revision !== input.contextRevision ||
				annualClass.revision !== input.classRevision
			)
				conflict();
			const [updated] = await tx
				.update(modulePublications)
				.set({ continuous: false, revision: current.revision + 1 })
				.where(
					and(
						eq(modulePublications.id, current.id),
						eq(modulePublications.revision, input.expectedRevision),
						sql`exists(select 1 from ${publicModuleLinks} where ${publicModuleLinks.contextId}=${context.id} and ${publicModuleLinks.publishedContextId}=${context.id} and ${publicModuleLinks.enabled}=1)`
					)
				)
				.returning();
			if (!updated) conflict();
			publication = updated;
		} else if (input.action === 'publish') {
			if (!annualClass) return conflict();
			if (
				context.archivedAt ||
				module.revision !== input.moduleRevision ||
				context.revision !== input.contextRevision ||
				annualClass.revision !== input.classRevision
			)
				conflict();
			const [link] = await tx.select().from(publicModuleLinks).where(eq(publicModuleLinks.contextId, context.id));
			const snapshot = await projectDraft(tx, module, context, annualClass);
			if (link)
				await tx
					.update(publicModuleLinks)
					.set({ enabled: true, publishedContextId: context.id })
					.where(eq(publicModuleLinks.id, link.id));
			else
				await tx.insert(publicModuleLinks).values({
					id: context.id,
					moduleId,
					contextId: context.id,
					publishedContextId: context.id
				});
			await tx
				.update(modules)
				.set({ needsReview: false, agentChanges: [], pausedAt: null })
				.where(eq(modules.id, moduleId));
			const values = {
				continuous: true,
				previousSnapshot: current
					? readSavedSnapshot(current.snapshot, current.legacyReader, link?.id ?? context.id)
					: null,
				snapshot,
				legacyReader: null,
				sourceRevision: module.revision,
				sourceContextRevision: context.revision,
				sourceClassRevision: annualClass.revision,
				revision: input.expectedRevision + 1,
				publishedAt: now,
				unpublishedAt: null
			};
			if (current) {
				const [updated] = await tx
					.update(modulePublications)
					.set(values)
					.where(and(eq(modulePublications.id, current.id), eq(modulePublications.revision, input.expectedRevision)))
					.returning();
				if (!updated) conflict();
				publication = updated;
			} else {
				const [inserted] = await tx
					.insert(modulePublications)
					.values({ contextId: context.id, ...values })
					.onConflictDoNothing({ target: modulePublications.contextId })
					.returning();
				if (!inserted) conflict();
				publication = inserted;
			}
		} else {
			if (!current) {
				const [link] = await tx.select().from(publicModuleLinks).where(eq(publicModuleLinks.contextId, context.id));
				if (link?.publishedContextId)
					[current] = await tx
						.select()
						.from(modulePublications)
						.where(eq(modulePublications.contextId, link.publishedContextId));
			}
			if (!current || current.unpublishedAt) conflict();
			const [updated] = await tx
				.update(modulePublications)
				.set({ unpublishedAt: now, revision: current.revision + 1 })
				.where(and(eq(modulePublications.id, current.id), eq(modulePublications.revision, current.revision)))
				.returning();
			if (!updated) conflict();
			publication = updated;
			await tx.update(publicModuleLinks).set({ enabled: false }).where(eq(publicModuleLinks.contextId, context.id));
		}
		const [stableLink] = await tx.select().from(publicModuleLinks).where(eq(publicModuleLinks.contextId, context.id));
		const receipt = publicationReceiptSchema.parse({
			requestId: input.requestId,
			contextId: context.id,
			revision: publication.revision,
			publicPath: publicModulePath(stableLink?.id ?? context.id),
			publishedAt: publication.publishedAt.toISOString(),
			unpublishedAt: publication.unpublishedAt?.toISOString() ?? null
		});
		await tx.insert(publicationReceipts).values({
			teacherId,
			contextId: context.id,
			requestId: input.requestId,
			fingerprint,
			receipt
		});
		await recordTeacherActivity(tx, 'decide_publication', { teacherId, now });
		return receipt;
	});
}

type PublicModulePage = { published: PublicModuleData; classId: string | null };

const currentPublicContext = alias(teachingContexts, 'current_public_context');
const reservedClassLink = alias(publicClassLinks, 'reserved_class_link');
const readableSnapshot =
	sql`case when json_valid(${modulePublications.snapshot}) then ${modulePublications.snapshot} end`.mapWith(
		modulePublications.snapshot
	);

export async function getEditorPublication(
	db: Database,
	moduleId: string,
	scope: { contextId: string | null; classId: string | null; academicYear: string | null }
): Promise<EditorData['publication']> {
	const publishedContext = alias(teachingContexts, 'published_context');
	const [row] = await db
		.select({
			context: teachingContexts,
			annualClass: classes,
			module: modules,
			publicId: publicModuleLinks.id,
			publishedContextId: publicModuleLinks.publishedContextId,
			continuous: modulePublications.continuous,
			snapshot: readableSnapshot,
			legacyReader: modulePublications.legacyReader
		})
		.from(teachingContexts)
		.innerJoin(modules, eq(modules.id, teachingContexts.moduleId))
		.leftJoin(classes, eq(classes.id, teachingContexts.classId))
		.leftJoin(
			publicModuleLinks,
			and(
				eq(publicModuleLinks.contextId, teachingContexts.id),
				eq(publicModuleLinks.moduleId, modules.id),
				eq(publicModuleLinks.enabled, true),
				isNull(modules.pausedAt)
			)
		)
		.leftJoin(
			publishedContext,
			and(
				eq(publishedContext.id, publicModuleLinks.publishedContextId),
				eq(publishedContext.moduleId, publicModuleLinks.moduleId)
			)
		)
		.leftJoin(
			modulePublications,
			and(eq(modulePublications.contextId, publishedContext.id), isNull(modulePublications.unpublishedAt))
		)
		.where(
			and(
				eq(teachingContexts.moduleId, moduleId),
				scope.contextId ? eq(teachingContexts.id, scope.contextId) : isNull(teachingContexts.archivedAt),
				scope.classId ? eq(teachingContexts.classId, scope.classId) : undefined,
				scope.academicYear !== null ? eq(teachingContexts.academicYear, scope.academicYear) : undefined
			)
		)
		.orderBy(asc(teachingContexts.className))
		.limit(1);
	if (!row) return null;
	const context = contextChoice(row.context, row.annualClass);
	if (scope.academicYear !== null && scope.academicYear !== context.academicYear) return null;
	const published = row.publicId && readSavedSnapshot(row.snapshot, row.legacyReader, row.publicId);
	if (!row.publicId || !published) return { context, publicPath: null, continuous: false, changes: null };
	const publicPath = publicModulePath(row.publicId);
	if (context.archived || !row.annualClass) return { context, publicPath, continuous: false, changes: 0 };
	if (row.continuous && row.publishedContextId === context.id)
		return { context, publicPath, continuous: true, changes: 0 };

	// Compare the visible snapshot with this class's projection, never with the previous approval.
	let changes: number | null = null;
	try {
		const draft = await projectDraft(db, row.module, row.context, row.annualClass, db.batch.bind(db));
		if ((await importFingerprint(draft)) === (await importFingerprint(published))) changes = 0;
		else changes = comparePublicCourses(published, draft).length || null;
	} catch (cause) {
		if (!isHttpError(cause, 422)) throw cause;
	}
	return { context, publicPath, continuous: false, changes };
}

// Published and current contexts can differ after an annual continuation.
const readPublicModules = async (db: Store, publicIds: string[]): Promise<Map<string, PublicModulePage>> => {
	const result = new Map<string, PublicModulePage>();
	for (const ids of batches([...new Set(publicIds)], 200)) {
		const rows = await db
			.select({
				id: publicModuleLinks.id,
				snapshot: readableSnapshot,
				legacyReader: modulePublications.legacyReader,
				publishedAt: modulePublications.publishedAt,
				currentClassId: classes.id,
				currentArchivedAt: currentPublicContext.archivedAt,
				classLinkId: publicClassLinks.id,
				reservedClassId: reservedClassLink.id
			})
			.from(publicModuleLinks)
			.innerJoin(modulePublications, eq(modulePublications.contextId, publicModuleLinks.publishedContextId))
			.innerJoin(
				teachingContexts,
				and(
					eq(modulePublications.contextId, teachingContexts.id),
					eq(teachingContexts.moduleId, publicModuleLinks.moduleId)
				)
			)
			.innerJoin(modules, eq(teachingContexts.moduleId, modules.id))
			.innerJoin(
				currentPublicContext,
				and(
					eq(currentPublicContext.id, publicModuleLinks.contextId),
					eq(currentPublicContext.moduleId, publicModuleLinks.moduleId)
				)
			)
			.leftJoin(classes, eq(classes.id, currentPublicContext.classId))
			.leftJoin(publicClassLinks, eq(publicClassLinks.classId, classes.id))
			.leftJoin(reservedClassLink, and(isNull(publicClassLinks.id), eq(reservedClassLink.id, classes.id)))
			.where(
				and(
					inArray(publicModuleLinks.id, ids),
					eq(publicModuleLinks.enabled, true),
					isNull(modulePublications.unpublishedAt),
					isNull(modules.pausedAt)
				)
			);
		const rowsById = new Map(rows.map((row) => [row.id, row]));
		for (const id of ids) {
			const row = rowsById.get(id);
			if (!row) continue;
			const snapshot = readSavedSnapshot(row.snapshot, row.legacyReader, id);
			if (!snapshot) continue;
			const classId = row.classLinkId ?? row.currentClassId;
			// A raw class ID can already be claimed by a different public directory or its tombstone.
			const recoveryClassId =
				!row.currentArchivedAt && !row.reservedClassId && idSchema.safeParse(classId).success ? classId : null;
			result.set(id, {
				published: {
					contextId: id,
					snapshot,
					publishedAt: row.publishedAt.toISOString(),
					classPath: classId ? publicClassPath(classId) : null
				},
				classId: recoveryClassId
			});
		}
	}
	return result;
};

export const getPublicModulePage = async (db: Store, contextId: string): Promise<PublicModulePage> => {
	return (await readPublicModules(db, [contextId])).get(contextId) ?? missing();
};

export const getPublicModule = async (db: Store, contextId: string): Promise<PublicModuleData> =>
	(await getPublicModulePage(db, contextId)).published;

const readClassDirectoryRows = (db: Store, classIds: string[]) =>
	db
		.select({
			classId: classes.id,
			className: classes.name,
			academicYear: classes.academicYear,
			contextId: teachingContexts.id,
			snapshot: readableSnapshot,
			unpublishedAt: modulePublications.unpublishedAt,
			publicId: publicModuleLinks.id
		})
		.from(classes)
		.leftJoin(teachingContexts, and(eq(teachingContexts.classId, classes.id), isNull(teachingContexts.archivedAt)))
		.leftJoin(modulePublications, eq(modulePublications.contextId, teachingContexts.id))
		.leftJoin(
			publicModuleLinks,
			and(eq(publicModuleLinks.contextId, teachingContexts.id), eq(publicModuleLinks.enabled, true))
		)
		.leftJoin(academicYears, eq(academicYears.academicYear, classes.academicYear))
		.where(and(inArray(classes.id, classIds), isNull(academicYears.purgedAt)))
		.orderBy(desc(modulePublications.publishedAt));

const directoryModuleIds = (rows: Awaited<ReturnType<typeof readClassDirectoryRows>>) => {
	const candidates = rows.flatMap((row) =>
		row.contextId && !row.unpublishedAt && publicationSnapshotSchema.safeParse(row.snapshot).success
			? [row.publicId ?? row.contextId]
			: []
	);
	return [...new Set([...candidates, ...rows.flatMap((row) => (row.publicId ? [row.publicId] : []))])];
};

const readClassDirectories = async (db: Store, publicIds: string[]) => {
	const directories = new Map<
		string,
		{ classId: string; className: string; academicYear: string; courses: PublicModuleData[] }
	>();
	for (const ids of batches([...new Set(publicIds)], 200)) {
		const links = await db.select().from(publicClassLinks).where(inArray(publicClassLinks.id, ids));
		const classIdByLink = new Map(links.map((link) => [link.id, link.classId]));
		const resolved = ids.flatMap((id): [string, string][] => {
			const classId = classIdByLink.get(id);
			// A resolved tombstone takes precedence over a raw class ID.
			return classId === null ? [] : [[id, classId ?? id]];
		});
		if (!resolved.length) continue;
		const rows = await readClassDirectoryRows(db, [...new Set(resolved.map(([, classId]) => classId))]);
		const rowsByClass = Map.groupBy(rows, (row) => row.classId);
		const candidates = new Map(
			[...rowsByClass].map(([classId, classRows]) => [classId, directoryModuleIds(classRows)])
		);
		const modules = await readPublicModules(db, [...candidates.values()].flat());
		for (const [id, classId] of resolved) {
			const identity = rowsByClass.get(classId)?.[0];
			if (!identity) continue;
			const courses = candidates.get(classId)!.flatMap((moduleId) => {
				const course = modules.get(moduleId);
				return course ? [course.published] : [];
			});
			directories.set(id, { classId, className: identity.className, academicYear: identity.academicYear, courses });
		}
	}
	return directories;
};

export const readPublicEnrollmentClassId = async (db: Store, publicId: string) => {
	const directory = (await readClassDirectories(db, [publicId])).get(publicId);
	return directory?.courses.some(({ classPath }) => classPath === publicClassPath(publicId))
		? directory.classId
		: undefined;
};

export const readPublishedClassSummaries = async (db: Store, publicIds: string[]) => {
	const directories = await readClassDirectories(db, publicIds);
	return publicIds.flatMap((publicId) => {
		const directory = directories.get(publicId);
		if (!directory?.className || !directory.academicYear || !directory.courses.length) return [];
		return [
			{
				publicId,
				publicPath: publicClassPath(publicId),
				className: directory.className,
				academicYear: directory.academicYear,
				moduleCount: directory.courses.length,
				courses: directory.courses
					.map((course) => ({ title: course.snapshot.title, publicPath: publicModulePath(course.contextId) }))
					.sort((a, b) => a.title.localeCompare(b.title, 'fr'))
			}
		];
	});
};

const publicDirectory = async (db: Store, publicId: string) =>
	(await readClassDirectories(db, [publicId])).get(publicId) ?? missing();

const classSummary = (publicId: string, directory: Awaited<ReturnType<typeof publicDirectory>>): PublicClassData => {
	return {
		classId: publicId,
		className: directory.className,
		academicYear: directory.academicYear,
		modules: directory.courses
			.map((row) => ({
				contextId: row.contextId,
				title: row.snapshot.title,
				description: row.snapshot.description,
				publicPath: publicModulePath(row.contextId),
				publishedAt: row.publishedAt
			}))
			.sort((a, b) => a.title.localeCompare(b.title, 'fr'))
	};
};

export const getPublicClass = async (db: Store, publicId: string) =>
	classSummary(publicId, await publicDirectory(db, publicId));

// The page can use dates from approved snapshots without extending the public agent contract.
export const getPublicClassPage = async (db: Store, publicId: string, now = Date.now()) => {
	const directory = await publicDirectory(db, publicId);
	const summary = classSummary(publicId, directory);
	const courses = new Map(directory.courses.map((course) => [course.contextId, course.snapshot]));
	const deadlines = directory.courses
		.flatMap(({ contextId, snapshot }) =>
			snapshot.deadlines
				.filter(({ dueAt }) => Date.parse(dueAt) >= now)
				.map(({ dueAt, label, assessmentId }) => ({
					contextId,
					course: snapshot.title,
					dueAt,
					label,
					dossier: snapshot.studentContent.dossiers?.find((d) => d.assessmentId === assessmentId)?.assessmentId ?? null
				}))
		)
		.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
	const activities = courses.size
		? await db
				.select({
					contextId: publicModuleLinks.id,
					runId: quizRuns.id,
					title: sql<string>`json_extract(${quizDrafts.content}, '$.title')`,
					status: quizRuns.status
				})
				.from(publicModuleLinks)
				.innerJoin(teachingContexts, eq(teachingContexts.id, publicModuleLinks.contextId))
				.innerJoin(
					quizRuns,
					and(eq(quizRuns.contextId, teachingContexts.id), inArray(quizRuns.status, ['lobby', 'running']))
				)
				.innerJoin(quizDrafts, and(eq(quizDrafts.id, quizRuns.quizId), eq(quizDrafts.contextId, teachingContexts.id)))
				.innerJoin(assessments, eq(assessments.id, quizDrafts.assessmentId))
				.innerJoin(rubricLines, eq(rubricLines.id, quizDrafts.lineId))
				.innerJoin(rubricGroups, eq(rubricGroups.id, rubricLines.groupId))
				.where(
					and(
						inArray(publicModuleLinks.id, [...courses.keys()]),
						eq(teachingContexts.classId, directory.classId),
						eq(publicModuleLinks.publishedContextId, publicModuleLinks.contextId),
						isNull(teachingContexts.archivedAt),
						isNull(assessments.retiredAt),
						isNull(rubricGroups.retiredAt),
						isNull(rubricLines.retiredAt),
						eq(quizDrafts.archived, false),
						eq(quizDrafts.needsReview, false)
					)
				)
				.orderBy(desc(quizRuns.createdAt), asc(quizRuns.id))
		: [];
	return {
		...summary,
		modules: summary.modules.map((module) => {
			const snapshot = courses.get(module.contextId)!;
			return {
				...module,
				hasSupports: Boolean(
					snapshot.studentContent.exercises.length ||
					snapshot.studentContent.referenceDocuments?.some((d) => d.status === 'published') ||
					snapshot.resources.some((r) => r.kind === 'course')
				),
				hasResources: complementaryResources(snapshot).length > 0
			};
		}),
		activities: activities.map((activity) => ({ ...activity, course: courses.get(activity.contextId)!.title })),
		deadlines
	};
};
