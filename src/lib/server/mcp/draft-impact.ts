import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { canonicalJson, updateModuleImportSchema } from '../../domain/module-import.js';
import { patchModuleImportSchema, type ModulePatchImport } from '../../domain/module-patch.js';
import { patchAgentQuizSchema, type AgentQuizPatch } from '../../domain/quiz-agent.js';
import { emptyStudentContent } from '../../domain/pedagogy.js';
import {
	mergeQuizContentPatch,
	quizArchiveSchema,
	quizDraftPatchSchema,
	quizDraftWriteSchema,
	type QuizArchive,
	type QuizDraftPatch,
	type QuizDraftWrite
} from '../../domain/quiz-content.js';
import type { CourseReaderReferences } from '../../domain/course-reader-config.js';
import type { RubricData } from '../../domain/grading.js';
import type { ModuleDetail } from '../../teaching/types.js';
import {
	assessmentDeadlines,
	assessments as assessmentTable,
	corrections,
	modules,
	quizDrafts,
	quizRuns,
	scores,
	teachingContexts
} from '../db/schema.js';
import { jsonIdSet } from '../db/batches.js';
import { getManagedLessons } from '../calendar/lesson-ownership.js';
import { getRubric } from '../teaching/grading.js';
import { getQuizDraft } from '../teaching/quizzes.js';
import { getModule } from '../teaching/service.js';
import {
	affected,
	byImpactId,
	projectApprovalImpact,
	staleImpact,
	type ApprovalImpactItem,
	type ImpactStore
} from './approval-impact.js';

const scopedRemoval = <T>(before: T[], next: readonly T[] | undefined, identity: (value: T) => string) => {
	if (!next) return [];
	const remaining = new Map<string, number>();
	for (const value of next) {
		const key = identity(value);
		remaining.set(key, (remaining.get(key) ?? 0) + 1);
	}
	return before.filter((value) => {
		const key = identity(value);
		const count = remaining.get(key) ?? 0;
		if (count) remaining.set(key, count - 1);
		return count === 0;
	});
};
const identical = (value: string) => value;
const hasContent = (value: unknown) =>
	Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? !!value.trim() : value != null;

type Target = { id: string; name: string };
const clearedFields = (
	target: Target,
	before: Record<string, unknown> | undefined,
	after: Record<string, unknown> | null | undefined,
	fields: Record<string, string>,
	kind = 'module-field'
) =>
	Object.entries(fields).flatMap(([key, name]) =>
		hasContent(before?.[key]) && (after === null || (after?.[key] !== undefined && !hasContent(after[key])))
			? [affected(kind, `${target.id}/${key}`, `${target.name} · ${name}`, 'contenu effacé')]
			: []
	);

const checkRemovedIds = <T>(ids: string[] | undefined, before: T[], key: (value: T) => string) => {
	const known = new Set(before.map(key));
	if (ids?.some((id) => !known.has(id))) error(422, 'Un élément à retirer ne correspond plus à ce module.');
	return new Set(ids ?? []);
};

const readerRemovals = (
	target: Target,
	before: CourseReaderReferences = {},
	patch: CourseReaderReferences | null | undefined
) => {
	const items: ApprovalImpactItem[] = [];
	if (patch === undefined) return items;
	const labels = {
		moduleHeadings: 'Ancres de titres du module',
		pdfTemplate: 'Modèle de PDF',
		assessmentNote: 'Note d’évaluation',
		watchResources: 'Accès aux ressources à consulter',
		resourceDescriptions: 'Descriptions des ressources',
		dossiers: 'Présentation des dossiers',
		exerciseLinks: 'Liens des exercices',
		lessonLinks: 'Liens des séances',
		hiddenResourceIds: 'Ressources masquées',
		headings: 'Ancres de titres',
		introLinks: 'Liens d’introduction',
		sectionLinks: 'Liens de section',
		sectionDownloads: 'Téléchargements de section',
		semester: 'Semestre'
	} as Record<string, string>;
	const walk = (old: unknown, next: unknown, path: string[], name: string) => {
		if (!hasContent(old)) return;
		if (Array.isArray(old)) {
			const links = old.map((entry, index) => ({ entry, index }));
			const identity = (value: unknown) =>
				canonicalJson(typeof value === 'object' && value !== null && 'target' in value ? value.target : value);
			for (const { entry, index } of scopedRemoval(
				links,
				(Array.isArray(next) ? next : []).map((entry, index) => ({ entry, index })),
				({ entry }) => identity(entry)
			)) {
				const label = typeof entry === 'string' ? entry : entry?.label;
				items.push(
					affected(
						'reader-item',
						[target.id, 'reader', ...path, String(index)].join('/'),
						`${name} · ${label ?? 'élément'}`,
						'entrée de présentation retirée'
					)
				);
			}
		} else if (typeof old === 'object' && old !== null && !['assessmentNote', 'watchResources'].includes(path[0])) {
			const entries = next && typeof next === 'object' ? (next as Record<string, unknown>) : {};
			for (const [key, value] of Object.entries(old))
				walk(value, entries[key], [...path, key], `${name} · ${labels[key] ?? key}`);
		} else if (next === undefined) {
			items.push(
				affected('reader-item', [target.id, 'reader', ...path].join('/'), name, 'entrée de présentation retirée')
			);
		}
	};
	// The patch merges only the top-level reader keys. A supplied nested map replaces the old map.
	for (const [key, old] of Object.entries(before)) {
		const field = key as keyof CourseReaderReferences;
		if (patch === null || patch[field] !== undefined) walk(old, patch?.[field], [key], labels[key]);
	}
	return items;
};

const studentContentImpact = (module: ModuleDetail, rubric: RubricData | undefined, command: ModulePatchImport) => {
	const old = module.studentContent ?? emptyStudentContent();
	const next = command.patch.studentContent;
	const remove = command.remove ?? {};
	const existingLessons = module.contexts.flatMap(({ lessons }) => lessons);
	const moduleTarget = { id: module.id, name: module.title };
	const titleOf = (assessmentId: string) =>
		rubric?.assessments.find(({ id }) => id === assessmentId)?.title ?? 'Dossier';
	const resourceLabels = new Map(module.resources.map(({ id, label }) => [id, label]));
	const items = clearedFields(moduleTarget, old, next, {
		instructions: 'Consignes',
		projectInstructions: 'Consignes du projet'
	});
	const links = (kind: string, target: Target, previous: string[] | undefined, changed: string[] | undefined) =>
		scopedRemoval(previous ?? [], changed, identical).map((id) =>
			affected(
				kind,
				`${target.id}/${id}`,
				`${target.name} · ${resourceLabels.get(id) ?? id}`,
				'lien dans cette section retiré'
			)
		);
	const retiredExercises = checkRemovedIds(remove.exercises, old.exercises, ({ id }) => id);
	for (const { id, title, ...exercise } of old.exercises) {
		const target = { id, name: title };
		if (retiredExercises.has(id)) {
			items.push(affected('exercise', id, title, 'exercice, correction et liens associés supprimés'));
			continue;
		}
		const change = next?.exercises?.find((item) => item.id === id);
		items.push(
			...clearedFields(target, exercise, change, {
				instructions: 'Consignes',
				solution: 'Correction',
				code: 'Code',
				semester: 'Semestre'
			})
		);
		items.push(...links('exercise-link', target, exercise.resourceIds, change?.resourceIds));
		for (const [index, link] of scopedRemoval(exercise.links ?? [], change?.links, ({ target }) =>
			canonicalJson(target)
		).entries()) {
			const identity =
				link.target.kind === 'reference'
					? `${link.target.documentId}/${link.target.sectionId ?? ''}`
					: `${link.target.assessmentId}/${link.target.section ?? ''}`;
			items.push(
				affected('exercise-link', `${id}/${identity}/${index}`, `${title} · ${link.label}`, 'lien d’atelier retiré')
			);
		}
	}
	const documents = old.referenceDocuments ?? [];
	const retiredDocuments = checkRemovedIds(remove.referenceDocuments, documents, ({ id }) => id);
	for (const { id, title, status, sections } of documents) {
		if (retiredDocuments.has(id)) {
			items.push(affected('reference-document', id, title, 'document et sections supprimés du brouillon'));
			continue;
		}
		const change = next?.referenceDocuments?.find((item) => item.id === id);
		if (status === 'published' && change?.status === 'draft')
			items.push(affected('reference-document', id, title, 'support remis en brouillon pour la prochaine publication'));
		const retiredSections = checkRemovedIds(change?.removeSectionIds, sections, ({ id }) => id);
		for (const section of sections) {
			const heading = /^#+\s+(.+)$/u.exec(section.markdown.split(/\r?\n/, 1)[0])?.[1] ?? section.id;
			if (retiredSections.has(section.id)) {
				items.push(
					affected('reference-section', `${id}/${section.id}`, `${title} · ${heading}`, 'section du support supprimée')
				);
				continue;
			}
			const sectionChange = change?.sections?.find((item) => item.id === section.id);
			for (const anchor of scopedRemoval(section.legacyAnchors ?? [], sectionChange?.legacyAnchors, identical))
				items.push(
					affected(
						'reference-anchor',
						`${id}/${section.id}/${anchor}`,
						`${title} · ${anchor}`,
						'ancienne ancre retirée'
					)
				);
		}
	}
	const dossiers = old.dossiers ?? [];
	const retiredDossiers = checkRemovedIds(remove.dossiers, dossiers, ({ assessmentId }) => assessmentId);
	for (const { assessmentId: id, ...dossier } of dossiers) {
		const name = titleOf(id);
		const target = { id, name };
		if (retiredDossiers.has(id)) {
			items.push(affected('dossier', id, name, 'dossier, présentations et consignes de remise supprimés du brouillon'));
			continue;
		}
		const change = next?.dossiers?.find(({ assessmentId }) => assessmentId === id);
		items.push(
			...clearedFields(target, dossier, change, {
				instructions: 'Consignes',
				semester: 'Semestre',
				subject: 'Sujet',
				subjectReference: 'Référence du sujet',
				instructionsSupplement: 'Consignes complémentaires'
			})
		);
		items.push(...links('dossier-link', target, dossier.resourceIds, change?.resourceIds));
		items.push(
			...clearedFields({ id: `${id}/submission`, name }, dossier.submission, change?.submission, {
				body: 'Consignes de remise',
				platform: 'Plateforme',
				assignmentLabel: 'Libellé de remise',
				assignmentUrl: 'Lien de remise'
			})
		);
		for (const group of dossier.groups ?? []) {
			const groupTarget = { id: `${id}/${group.groupId}`, name: `${name} · ${group.publicTitle ?? 'Groupe'}` };
			if (change?.groups === null)
				items.push(affected('dossier-group', groupTarget.id, groupTarget.name, 'présentation du groupe retirée'));
			else
				items.push(
					...clearedFields(
						groupTarget,
						group,
						change?.groups?.find(({ groupId }) => groupId === group.groupId),
						{ publicTitle: 'Titre', summary: 'Résumé' }
					)
				);
		}
	}
	items.push(
		...clearedFields(
			{ id: `${module.id}/dossier-guidance`, name: module.title },
			old.dossierGuidance,
			next?.dossierGuidance,
			{
				gradingRules: 'Règles de notation du dossier',
				pdfLayout: 'Présentation du PDF',
				templateUrl: 'Lien du modèle'
			}
		)
	);
	const resourceGroups = old.resourceGroups ?? [];
	const retiredGroups = checkRemovedIds(remove.resourceGroups, resourceGroups, ({ id }) => id);
	for (const { id, label, resourceIds } of resourceGroups) {
		if (retiredGroups.has(id))
			items.push(affected('resource-group', id, label, 'groupe et rattachements de liens supprimés'));
		else
			items.push(
				...links(
					'resource-group-link',
					{ id, name: label },
					resourceIds,
					next?.resourceGroups?.find((item) => item.id === id)?.resourceIds
				)
			);
	}
	for (const [id, semester] of Object.entries(next?.lessonSemesters ?? {})) {
		const lesson = existingLessons.find((item) => item.id === id);
		if (lesson && semester === null && old.lessonSemesters?.[id] && !remove.lessons?.includes(id))
			items.push(affected('lesson-semester', id, lesson.title, 'rattachement au semestre retiré'));
	}
	return items;
};

const modulePartsImpact = (module: ModuleDetail, command: ModulePatchImport) => {
	const { patch, remove = {} } = command;
	const target = { id: module.id, name: module.title };
	const items = clearedFields(target, module, patch, { description: 'Description', sourcePath: 'Chemin source' });
	items.push(
		...clearedFields({ ...target, id: `${target.id}/preparation` }, module.preparation, patch.preparation, {
			framing: 'Cadrage pédagogique',
			nextSteps: 'Prochaines étapes'
		})
	);
	const objectiveEntry = (objective: string, index: number) => ({ objective, index });
	for (const { objective, index } of scopedRemoval(
		module.objectives.map(objectiveEntry),
		patch.objectives?.map(objectiveEntry),
		({ objective }) => objective
	))
		items.push(affected('module-objective', `${module.id}/objectives/${index}`, objective, 'objectif supprimé'));
	const resourceIds = checkRemovedIds(remove.resources, module.resources, ({ id }) => id);
	for (const { id, label, url } of module.resources) {
		const replacement = patch.resources?.find((resource) => resource.id === id)?.url;
		if (resourceIds.has(id)) items.push(affected('resource', id, label, 'lien étudiant supprimé du brouillon'));
		else if (replacement !== undefined && replacement !== url)
			items.push(affected('resource-url', id, label, 'destination du lien remplacée'));
	}
	const lessons = module.contexts.flatMap(({ lessons }) => lessons);
	const removedLessons = checkRemovedIds(remove.lessons, lessons, ({ id }) => id);
	const lessonIndex = new Map((module.studentContent?.exercises ?? []).map(({ id, title }) => [id, title]));
	for (const context of module.contexts) {
		const contextPatch = patch.contexts?.find(({ id }) => id === context.id);
		if (contextPatch?.expectedRevision !== undefined && contextPatch.expectedRevision !== context.expectedRevision)
			staleImpact();
		for (const lesson of context.lessons) {
			if (removedLessons.has(lesson.id)) {
				items.push(affected('lesson', lesson.id, lesson.title, 'séance et contenu de suivi retirés du planning'));
				continue;
			}
			const change = contextPatch?.lessons?.find(({ id }) => id === lesson.id);
			items.push(
				...clearedFields(
					{ id: lesson.id, name: lesson.title },
					lesson,
					change,
					{ recap: 'Récapitulatif', toDo: 'À faire' },
					'lesson-field'
				)
			);
			for (const id of scopedRemoval(lesson.exerciseIds ?? [], change?.exerciseIds, identical))
				items.push(
					affected(
						'lesson-exercise',
						`${lesson.id}/${id}`,
						`${lesson.title} · ${lessonIndex.get(id) ?? id}`,
						'rattachement de l’exercice retiré du planning'
					)
				);
		}
	}
	for (const [index, link] of scopedRemoval(
		module.preparation.sourceLinks,
		patch.preparation?.sourceLinks,
		({ url }) => url
	).entries())
		items.push(
			affected('preparation-link', `${module.id}/preparation/${index}`, link.label, 'lien de préparation retiré')
		);
	return { items, removedLessons };
};

const rubricImpact = async (db: ImpactStore, rubric: RubricData, command: ModulePatchImport) => {
	const { remove = {}, rubric: changes } = command;
	const assessments = checkRemovedIds(remove.assessments, rubric.assessments, ({ id }) => id);
	const groups = checkRemovedIds(
		remove.groups,
		rubric.assessments.flatMap(({ groups }) => groups),
		({ id }) => id
	);
	const lines = checkRemovedIds(
		remove.lines,
		rubric.assessments.flatMap(({ lines }) => lines),
		({ id }) => id
	);
	const results = checkRemovedIds(remove.results, rubric.results, ({ id }) => id);
	const deadlineIds = checkRemovedIds(
		remove.deadlineAssessments,
		rubric.contexts.flatMap(({ deadlines }) => deadlines),
		({ assessmentId }) => assessmentId
	);
	const items: ApprovalImpactItem[] = [];
	const lowerMaxima = new Map<string, number>();
	const noLongerGraded = new Set<string>();
	for (const assessment of rubric.assessments) {
		const change = changes?.assessments?.find(({ id }) => id === assessment.id);
		if (assessment.purpose === 'graded' && change?.purpose === 'formative') noLongerGraded.add(assessment.id);
		for (const line of assessment.lines) {
			const maximum = change?.lines?.find(({ id }) => id === line.id)?.maxPoints;
			if (maximum !== undefined && maximum < line.maxPoints) lowerMaxima.set(line.id, maximum);
		}
	}
	const affectedLines = rubric.assessments.flatMap((assessment) =>
		assessment.lines.filter(({ id }) => lines.has(id) || assessments.has(assessment.id) || lowerMaxima.has(id))
	);
	const affectedAssessmentIds = [...new Set([...assessments, ...noLongerGraded])];
	const raw =
		affectedLines.length || affectedAssessmentIds.length
			? await db
					.select({
						id: scores.id,
						correctionId: scores.correctionId,
						contextId: corrections.contextId,
						correctionRevision: corrections.revision,
						lineId: scores.lineId,
						points: scores.points,
						assessmentId: scores.assessmentId
					})
					.from(scores)
					.innerJoin(corrections, eq(corrections.id, scores.correctionId))
					.where(
						and(
							eq(corrections.moduleId, rubric.module.id),
							or(
								inArray(scores.lineId, jsonIdSet(affectedLines.map(({ id }) => id))),
								inArray(scores.assessmentId, jsonIdSet(affectedAssessmentIds))
							)
						)
					)
			: [];
	const retainedCorrections = affectedAssessmentIds.length
		? await db
				.select()
				.from(corrections)
				.where(
					and(
						eq(corrections.moduleId, rubric.module.id),
						inArray(corrections.assessmentId, jsonIdSet(affectedAssessmentIds))
					)
				)
		: [];
	for (const assessment of rubric.assessments) {
		const retired = assessments.has(assessment.id);
		if (retired)
			items.push(
				affected(
					'rubric-assessment',
					assessment.id,
					assessment.title,
					`évaluation désactivée et retirée des calculs actifs · ${retainedCorrections.filter(({ assessmentId }) => assessmentId === assessment.id).length} correction(s) conservée(s)`
				)
			);
		else if (noLongerGraded.has(assessment.id))
			items.push(
				affected(
					'rubric-assessment',
					assessment.id,
					assessment.title,
					'évaluation rendue formative, points conservés et retirés des résultats notés'
				)
			);
		for (const group of assessment.groups.filter(({ id }) => retired || groups.has(id)))
			items.push(
				affected('rubric-group', group.id, `${assessment.title} · ${group.title}`, 'groupe retiré du barème actif')
			);
		for (const line of assessment.lines.filter(({ id }) => retired || lines.has(id))) {
			const count = raw.filter(({ lineId, points }) => lineId === line.id && points !== null).length;
			items.push(
				affected(
					'rubric-line',
					line.id,
					`${assessment.title} · ${line.label}`,
					`critère retiré du calcul actif · ${count} saisie(s) de points bruts conservée(s)`
				)
			);
		}
		for (const line of assessment.lines) {
			const maximum = lowerMaxima.get(line.id);
			if (maximum === undefined || retired || lines.has(line.id)) continue;
			const count = raw.filter(
				({ lineId, points }) => lineId === line.id && points !== null && points > maximum && points <= line.maxPoints
			).length;
			if (count)
				items.push(
					affected(
						'rubric-maximum',
						line.id,
						`${assessment.title} · ${line.label}`,
						`maximum abaissé à ${maximum} · ${count} saisie(s) conservée(s) dépasseront ce maximum`
					)
				);
		}
	}
	for (const result of rubric.results) {
		if (results.has(result.id))
			items.push(affected('rubric-result', result.id, result.title, 'définition du résultat supprimée'));
		else {
			const replacement = changes?.results?.find(({ id }) => id === result.id)?.rule;
			if (replacement && canonicalJson(replacement) !== canonicalJson(result.rule))
				items.push(affected('rubric-result', result.id, result.title, 'ancienne règle de calcul remplacée'));
		}
	}
	if (
		changes?.contexts?.some(
			({ id }) =>
				!rubric.contexts.some((context) => context.id === id) &&
				!command.patch.contexts?.some((context) => context.id === id)
		)
	)
		error(422, 'Un contexte du barème ne correspond plus au module.');
	// The rubric reader omits retired assessments, but deadline replacement rewrites all rows in active contexts.
	const retiredDeadlines = rubric.contexts.length
		? await db
				.select({
					deadline: assessmentDeadlines,
					title: assessmentTable.title,
					retiredAt: assessmentTable.retiredAt
				})
				.from(assessmentDeadlines)
				.innerJoin(assessmentTable, eq(assessmentTable.id, assessmentDeadlines.assessmentId))
				.where(
					and(
						eq(assessmentDeadlines.moduleId, rubric.module.id),
						inArray(assessmentDeadlines.contextId, jsonIdSet(rubric.contexts.map(({ id }) => id))),
						isNotNull(assessmentTable.retiredAt)
					)
				)
		: [];
	for (const context of rubric.contexts) {
		const changed = changes?.contexts?.find(({ id }) => id === context.id)?.deadlines;
		const deadlines = [
			...context.deadlines.map((deadline) => ({
				...deadline,
				retired: false,
				title: rubric.assessments.find(({ id }) => id === deadline.assessmentId)?.title ?? 'Évaluation'
			})),
			...retiredDeadlines
				.filter(({ deadline }) => deadline.contextId === context.id)
				.map(({ deadline, title }) => ({ ...deadline, title, retired: true, dueAt: deadline.dueAt.toISOString() }))
		];
		for (const deadline of deadlines) {
			const id = `${context.id}/${deadline.assessmentId}`;
			const name = `${context.className} · ${deadline.title}`;
			const replacement = changed?.find(({ assessmentId }) => assessmentId === deadline.assessmentId);
			if (!replacement && (deadline.retired || deadlineIds.has(deadline.assessmentId)))
				items.push(affected('rubric-deadline', id, name, 'échéance et consignes de remise supprimées'));
			else if (
				replacement &&
				(Date.parse(replacement.dueAt) !== Date.parse(deadline.dueAt) ||
					(deadline.submissionInstructions.trim() && !replacement.submissionInstructions.trim()))
			)
				items.push(affected('rubric-deadline', id, name, 'échéance ou consignes de remise remplacées'));
		}
	}
	return {
		items,
		raw: byImpactId(raw),
		corrections: byImpactId(retainedCorrections),
		retiredDeadlines: byImpactId(retiredDeadlines.map(({ deadline, ...row }) => ({ ...deadline, ...row })))
	};
};

type ModuleImpactStore = Parameters<typeof getModule>[0];

export const reviewModulePatch = async (db: ModuleImpactStore, value: ModulePatchImport) => {
	const command = patchModuleImportSchema.parse(value);
	const module = await getModule(db, command.moduleId);
	if (module.revision !== command.expectedRevision) staleImpact();
	const { items, removedLessons } = modulePartsImpact(module, command);
	const hasRubric =
		command.rubric ||
		command.remove?.assessments ||
		command.remove?.groups ||
		command.remove?.lines ||
		command.remove?.results ||
		command.remove?.deadlineAssessments;
	const rubric =
		hasRubric || command.patch.studentContent?.dossiers || command.remove?.dossiers
			? await getRubric(db, module.id)
			: undefined;
	const rubricReview = rubric && hasRubric ? await rubricImpact(db, rubric, command) : undefined;
	items.push(...studentContentImpact(module, rubric, command), ...(rubricReview?.items ?? []));
	const [stored] =
		command.patch.reader !== undefined
			? await db.select({ reader: modules.reader }).from(modules).where(eq(modules.id, module.id))
			: [];
	items.push(
		...readerRemovals({ id: module.id, name: module.title }, stored?.reader ?? module.reader, command.patch.reader)
	);
	const managed = removedLessons.size ? await getManagedLessons(db, module.id) : [];
	if (managed.some(({ id }) => removedLessons.has(id))) staleImpact();
	const detached = removedLessons.size
		? await db
				.select({
					id: quizDrafts.id,
					title: sql<string>`json_extract(${quizDrafts.content}, '$.title')`,
					lessonId: quizDrafts.lessonId,
					revision: quizDrafts.revision
				})
				.from(quizDrafts)
				.where(and(eq(quizDrafts.moduleId, module.id), inArray(quizDrafts.lessonId, jsonIdSet([...removedLessons]))))
		: [];
	for (const quiz of detached)
		items.push(affected('quiz-lesson', quiz.id, quiz.title, 'quiz conservé et détaché de la séance supprimée'));
	return projectApprovalImpact({
		operation: 'module-patch',
		subject: { id: module.id, name: module.title },
		question: 'ce retrait ou remplacement dans le brouillon',
		command,
		evidence: {
			module,
			reader: stored?.reader,
			rubric,
			raw: rubricReview?.raw,
			corrections: rubricReview?.corrections,
			retiredDeadlines: rubricReview?.retiredDeadlines,
			detached: byImpactId(detached)
		},
		items
	});
};

export const reviewLegacyModuleUpdate = (
	db: ModuleImpactStore,
	value: ReturnType<typeof updateModuleImportSchema.parse>
) => {
	const { draft, expectedRevision, moduleId, requestId, rubric } = updateModuleImportSchema.parse(value);
	return reviewModulePatch(db, { version: 2, requestId, moduleId, expectedRevision, patch: draft, rubric });
};

export type QuizImpactCommand =
	{ kind: 'patch'; input: QuizDraftPatch; moduleId?: string } | { kind: 'save'; input: QuizDraftWrite };

export const reviewQuizDraft = async (db: ImpactStore, value: QuizImpactCommand) => {
	const patch = value.kind === 'patch' ? quizDraftPatchSchema.parse(value.input) : undefined;
	const input = value.kind === 'save' ? quizDraftWriteSchema.parse(value.input) : undefined;
	const command = patch ?? input!;
	if (input?.expectedRevision === 0) {
		const [existing] = await db.select({ id: quizDrafts.id }).from(quizDrafts).where(eq(quizDrafts.id, input.id));
		if (existing) staleImpact();
		return null;
	}
	const current = await getQuizDraft(db, command.id);
	if (value.kind === 'patch' && value.moduleId !== undefined && current.moduleId !== value.moduleId)
		error(404, 'Ce quiz est indisponible.');
	if (current.revision !== command.expectedRevision || current.archived || (patch && !current.lessonId)) staleImpact();
	const [run] = await db.select({ id: quizRuns.id }).from(quizRuns).where(eq(quizRuns.quizId, current.id)).limit(1);
	if (run) staleImpact();
	const next =
		input?.content ??
		(() => {
			try {
				return mergeQuizContentPatch(current.content, patch!.patch, patch!.removeQuestionIds, patch!.removeOptionIds);
			} catch {
				error(422, 'La modification doit conserver un quiz valide et nommer précisément les suppressions.');
			}
		})();
	const items: ApprovalImpactItem[] = [];
	for (const [index, question] of current.content.questions.entries()) {
		const replacement = next.questions.find(({ id }) => id === question.id);
		const name = `Question ${index + 1} · ${question.prompt}`;
		if (!replacement) {
			items.push(
				affected('quiz-question', question.id, name, `question et ses ${question.options.length} options supprimées`)
			);
			continue;
		}
		for (const option of scopedRemoval(question.options, replacement.options, ({ id }) => id))
			items.push(affected('quiz-option', option.id, `${name} · ${option.text}`, 'option supprimée de la question'));
		if (question.correctOptionIds.some((id) => !replacement.correctOptionIds.includes(id)))
			items.push(affected('quiz-answer-key', question.id, name, 'anciennes bonnes réponses remplacées'));
	}
	for (const key of ['moduleId', 'contextId', 'lessonId', 'assessmentId', 'lineId'] as const) {
		if (input && current[key] && input[key] !== current[key])
			items.push(
				affected(
					'quiz-binding',
					`${key}/${current[key]}`,
					current.content.title,
					'ancien rattachement du quiz remplacé'
				)
			);
	}
	return projectApprovalImpact({
		operation: `quiz-${value.kind}`,
		subject: { id: current.id, name: current.content.title },
		question: 'ce retrait ou remplacement dans le quiz',
		command,
		evidence: current,
		items
	});
};

export const reviewAgentQuizPatch = (db: ImpactStore, value: AgentQuizPatch) => {
	const { moduleId, ...input } = patchAgentQuizSchema.parse(value);
	return reviewQuizDraft(db, { kind: 'patch', input, moduleId });
};

export const reviewQuizArchive = async (db: ImpactStore, value: QuizArchive) => {
	const command = quizArchiveSchema.parse(value);
	if (!command.archived) return null;
	const quiz = await getQuizDraft(db, command.id);
	if (quiz.moduleId !== command.moduleId || quiz.contextId !== command.contextId)
		error(404, 'Ce quiz est indisponible.');
	const [context] = await db.select().from(teachingContexts).where(eq(teachingContexts.id, command.contextId));
	if (
		!context ||
		context.archivedAt ||
		!context.classId ||
		context.revision !== command.expectedContextRevision ||
		quiz.revision !== command.expectedRevision ||
		quiz.archived
	)
		return staleImpact();
	const [open] = await db
		.select({ id: quizRuns.id })
		.from(quizRuns)
		.where(and(eq(quizRuns.quizId, quiz.id), ne(quizRuns.status, 'closed')))
		.limit(1);
	if (open) return staleImpact();
	return projectApprovalImpact({
		operation: 'quiz-archive',
		subject: { id: quiz.id, name: quiz.content.title },
		question: 'l’archivage de ce quiz',
		command,
		evidence: { quiz, context },
		items: [
			affected(
				'quiz-archive',
				quiz.id,
				quiz.content.title,
				'quiz retiré des accès actifs, contenu et résultats conservés'
			)
		]
	});
};
