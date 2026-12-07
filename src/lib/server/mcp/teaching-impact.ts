import { error } from '@sveltejs/kit';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { annualActionSchema, type AnnualAction } from '../../domain/annual.js';
import { calendarCommandSchema, type CalendarCommand } from '../../domain/calendar-subscription.js';
import { correctionWriteSchema, semesterCommentWriteSchema, type CorrectionWrite } from '../../domain/grading.js';
import { proposalDecisionActionSchema, type ProposalDecision } from '../../domain/proposals.js';
import { studentDeleteSchema } from '../../domain/teaching.js';
import { publicationDecisionSchema, type PublicationDecision } from '../../domain/publication.js';
import { validateCalendarUrl } from '../calendar/feed.js';
import type { Database } from '../db/index.js';
import * as t from '../db/schema.js';
import { jsonIdSet } from '../db/batches.js';
import { requireActiveYear } from '../teaching/annual-access.js';
import { getAnnualData } from '../teaching/annual.js';
import { getRubric } from '../teaching/grading.js';
import { requireRosterEntry } from '../teaching/roster.js';
import { affected, byImpactId, projectApprovalImpact, staleImpact, type ImpactStore } from './approval-impact.js';

type StudentTarget = { contextId: string; studentId: string };
type CorrectionTarget = StudentTarget & { assessmentId: string };
type CommentWrite = { expectedRevision: number; content: string };

const studentContext = async (db: ImpactStore, { contextId, studentId }: StudentTarget) => {
	const member = await requireRosterEntry(db, contextId, studentId);
	const [record] = await db
		.select({
			context: t.teachingContexts,
			studentRevision: t.students.revision,
			classRevision: t.classes.revision,
			moduleTitle: t.modules.title
		})
		.from(t.teachingContexts)
		.innerJoin(t.classes, eq(t.classes.id, t.teachingContexts.classId))
		.innerJoin(t.students, and(eq(t.students.id, studentId), eq(t.students.classId, t.classes.id)))
		.innerJoin(t.modules, eq(t.modules.id, member.moduleId))
		.where(eq(t.teachingContexts.id, contextId));
	if (!record || record.context.archivedAt) staleImpact();
	await requireActiveYear(db, record.context.academicYear);
	return {
		member,
		...record,
		subject: { id: studentId, name: `${member.name} · ${record.context.className} · ${record.context.academicYear}` }
	};
};

const readCorrection = async (db: ImpactStore, target: CorrectionTarget) => {
	const base = await studentContext(db, target);
	const rubric = await getRubric(db, base.member.moduleId, false, target.contextId);
	const assessment = rubric.assessments.find(({ id }) => id === target.assessmentId);
	if (!assessment) return staleImpact();
	const [correction] = await db
		.select()
		.from(t.corrections)
		.where(
			and(
				eq(t.corrections.contextId, target.contextId),
				eq(t.corrections.studentId, target.studentId),
				eq(t.corrections.assessmentId, target.assessmentId)
			)
		);
	const scores = correction ? await db.select().from(t.scores).where(eq(t.scores.correctionId, correction.id)) : [];
	return { ...base, assessment, rubricRevision: rubric.module.revision, correction, scores: byImpactId(scores) };
};

const correctionItems = (current: Awaited<ReturnType<typeof readCorrection>>, input: CorrectionWrite) => {
	const { assessment, correction, scores } = current;
	if ((correction?.revision ?? 0) !== input.expectedRevision || current.rubricRevision !== input.rubricRevision)
		staleImpact();
	if (
		input.scores.length !== assessment.lines.length ||
		input.scores.some(({ lineId }) => !assessment.lines.some(({ id }) => id === lineId))
	)
		error(422, 'Les critères ne correspondent plus à ce barème.');
	const cleared = input.status.startsWith('absent_')
		? []
		: input.scores.filter(
				({ lineId, points }) => points === null && scores.some((row) => row.lineId === lineId && row.points !== null)
			);
	const name = `${current.moduleTitle} · ${assessment.title}`;
	return [
		...cleared.map(({ lineId }) =>
			affected(
				'correction-points',
				lineId,
				`${name} · ${assessment.lines.find(({ id }) => id === lineId)!.label}`,
				'points enregistrés effacés'
			)
		),
		...(['submissionUrl', 'submittedAt'] as const).flatMap((key) =>
			correction?.[key] != null && input[key] === null
				? [
						affected(
							'correction-field',
							`${correction.id}/${key}`,
							`${name} · ${key === 'submissionUrl' ? 'lien de remise' : 'date de remise'}`,
							'information de remise effacée'
						)
					]
				: []
		)
	];
};

export const reviewCorrection = async (db: ImpactStore, command: CorrectionTarget & { input: CorrectionWrite }) => {
	const input = correctionWriteSchema.parse(command.input);
	const current = await readCorrection(db, command);
	return projectApprovalImpact({
		operation: 'save-correction',
		subject: current.subject,
		question: 'l’effacement de ces données de correction',
		command: { ...command, input },
		evidence: current,
		items: correctionItems(current, input)
	});
};

const readComment = async (db: ImpactStore, target: StudentTarget) => {
	const base = await studentContext(db, target);
	const [comment] = await db
		.select()
		.from(t.semesterComments)
		.where(and(eq(t.semesterComments.contextId, target.contextId), eq(t.semesterComments.studentId, target.studentId)));
	return { ...base, comment };
};

const commentItems = (current: Awaited<ReturnType<typeof readComment>>, input: CommentWrite) => {
	if ((current.comment?.revision ?? 0) !== input.expectedRevision) staleImpact();
	return current.comment?.content.trim() && !input.content.trim()
		? [
				affected(
					'semester-comment',
					current.comment.id,
					`${current.moduleTitle} · Commentaire de semestre`,
					'commentaire enregistré effacé'
				)
			]
		: [];
};

export const reviewSemesterComment = async (db: ImpactStore, command: StudentTarget & { input: CommentWrite }) => {
	const input = semesterCommentWriteSchema.parse(command.input);
	const current = await readComment(db, command);
	return projectApprovalImpact({
		operation: 'save-semester-comment',
		subject: current.subject,
		question: 'l’effacement du commentaire de semestre',
		command: { ...command, input },
		evidence: current,
		items: commentItems(current, input)
	});
};

export const reviewProposalDecision = async (
	db: ImpactStore,
	value: { proposalId: string; decision: ProposalDecision }
) => {
	const command = proposalDecisionActionSchema.parse(value);
	const { proposalId, decision } = command;
	if (decision.action === 'reject' || decision.action === 'keep_comment') return null;
	const [proposal] = await db.select().from(t.correctionProposals).where(eq(t.correctionProposals.id, proposalId));
	if (
		!proposal ||
		proposal.revision !== decision.expectedRevision ||
		!proposal.payload ||
		proposal.payload.version !== 2
	)
		return staleImpact();
	const target = {
		contextId: proposal.contextId,
		studentId: proposal.studentId,
		assessmentId: proposal.payload.assessmentId
	};
	if (proposal.payload.studentId !== target.studentId || proposal.payload.contextId !== target.contextId)
		return staleImpact();
	if (decision.action === 'accept_comment') {
		const current = await readComment(db, target);
		const correction = await readCorrection(db, target);
		if (
			proposal.commentState !== 'pending' ||
			proposal.payload.contextRevision !== current.context.revision ||
			proposal.payload.moduleId !== current.member.moduleId ||
			proposal.payload.rubricRevision !== correction.rubricRevision ||
			(proposal.appliedCorrectionRevision ?? proposal.payload.correctionRevision) !==
				(correction.correction?.revision ?? 0)
		)
			staleImpact();
		return projectApprovalImpact({
			operation: 'decide-proposal',
			subject: current.subject,
			question: 'l’effacement du commentaire de semestre par cette proposition',
			command,
			evidence: { proposal, current, correction },
			items: commentItems(current, {
				expectedRevision: proposal.payload.commentRevision ?? 0,
				content: decision.content
			})
		});
	}
	const current = await readCorrection(db, target);
	if (
		proposal.state !== 'pending' ||
		proposal.payload.contextRevision !== current.context.revision ||
		proposal.payload.moduleId !== current.member.moduleId
	)
		staleImpact();
	if (decision.status.startsWith('absent_'))
		error(422, 'Cette décision de proposition doit conserver une correction à évaluer ou notée.');
	const { correction } = current;
	return projectApprovalImpact({
		operation: 'decide-proposal',
		subject: current.subject,
		question: 'l’effacement de points par cette proposition',
		command,
		evidence: { proposal, current },
		items: correctionItems(current, {
			expectedRevision: proposal.payload.correctionRevision,
			rubricRevision: proposal.payload.rubricRevision,
			status: decision.status,
			scores: decision.scores,
			submissionUrl: correction?.submissionUrl ?? null,
			submittedAt: correction?.submittedAt?.toISOString() ?? null,
			latenessDecision: correction?.latenessDecision ?? 'automatic'
		})
	});
};

const readCalendarImpact = async (db: ImpactStore, teacherId: string, previewUrl?: string) => {
	const [source] = await db
		.select({
			revision: t.calendarSubscriptions.revision,
			active: t.calendarSubscriptions.active,
			generation: t.calendarSubscriptions.generation,
			preview: t.calendarSubscriptions.preview,
			lease: sql<number>`(${t.calendarSubscriptions.leaseUntil} is not null)`,
			sameFeed:
				previewUrl === undefined ? sql<number>`0` : sql<number>`(${t.calendarSubscriptions.url} = ${previewUrl})`
		})
		.from(t.calendarSubscriptions)
		.where(eq(t.calendarSubscriptions.teacherId, teacherId));
	const mappings = await db.select().from(t.calendarMappings).where(eq(t.calendarMappings.teacherId, teacherId));
	const lessons = await db
		.select({
			id: t.lessons.id,
			title: t.lessons.title,
			metadata: t.calendarLessons,
			contextId: t.lessons.contextId,
			year: t.teachingContexts.academicYear,
			revision: t.teachingContexts.revision,
			startsAt: t.lessons.startsAt,
			endsAt: t.lessons.endsAt
		})
		.from(t.calendarLessons)
		.innerJoin(t.calendarMappings, eq(t.calendarMappings.id, t.calendarLessons.mappingId))
		.innerJoin(t.lessons, eq(t.lessons.id, t.calendarLessons.lessonId))
		.innerJoin(t.teachingContexts, eq(t.teachingContexts.id, t.lessons.contextId))
		.where(eq(t.calendarMappings.teacherId, teacherId));
	return { source, mappings: byImpactId(mappings), lessons: byImpactId(lessons) };
};

export const reviewCalendarCommand = async (db: ImpactStore, teacherId: string, value: CalendarCommand) => {
	const command = calendarCommandSchema.parse(value);
	if (command.action === 'connect' || command.action === 'sync') return null;
	let previewUrl: string | undefined;
	if (command.action === 'preview') {
		try {
			previewUrl = validateCalendarUrl(command.url);
		} catch {
			error(422, 'Renseignez un lien iCalendar HTTPS de Pronote Campus, sans identifiant ni fragment.');
		}
	}
	const evidence = await readCalendarImpact(db, teacherId, previewUrl);
	const { source, mappings, lessons } = evidence;
	const subject = { id: 'calendrier', name: 'Calendrier de l’établissement' };
	if (command.action === 'preview') {
		if (source?.active) staleImpact();
		if (!source || source.sameFeed) return null;
		return projectApprovalImpact({
			operation: 'calendar-feed-replacement',
			subject,
			question: 'le remplacement de cette source de calendrier',
			command,
			evidence,
			items: [
				affected(
					'calendar-source',
					source.generation,
					subject.name,
					`ancienne source remplacée · ${source.preview.length} événement(s) dans l’ancien aperçu`
				)
			]
		});
	}
	if (!source || source.revision !== command.revision) return staleImpact();
	const items = [
		...mappings
			.filter(({ active }) => active)
			.map(({ id, course }) => affected('calendar-mapping', id, course, 'association de calendrier désactivée')),
		...lessons
			.filter(({ metadata }) => metadata.status !== 'cancelled' && metadata.status !== 'disconnected')
			.map(({ id, title, year }) =>
				affected('calendar-lesson', id, `${title} · ${year}`, 'séance conservée et déconnectée du calendrier')
			)
	];
	if (source.active || source.lease)
		items.push(affected('calendar-source', source.generation, subject.name, 'synchronisation désactivée'));
	return projectApprovalImpact({
		operation: 'calendar-disconnect',
		subject,
		question: 'la déconnexion de cette source de calendrier',
		command,
		evidence,
		items
	});
};

type StudentErasureCommand = {
	classId: string;
	studentId: string;
	input: ReturnType<typeof studentDeleteSchema.parse>;
};
export const reviewStudentErasure = async (db: ImpactStore, value: StudentErasureCommand) => {
	const input = studentDeleteSchema.parse(value.input);
	const { classId, studentId } = value;
	const [current] = await db
		.select({ student: t.students, roster: t.classes })
		.from(t.students)
		.innerJoin(t.classes, eq(t.classes.id, t.students.classId))
		.where(and(eq(t.students.id, studentId), eq(t.classes.id, classId)));
	if (!current) error(404, 'Étudiant indisponible dans cette classe.');
	if (current.student.revision !== input.expectedRevision || current.roster.revision !== input.classRevision)
		staleImpact();
	await requireActiveYear(db, current.roster.academicYear);
	const contextScope = db
		.select({ id: t.teachingContexts.id })
		.from(t.teachingContexts)
		.where(eq(t.teachingContexts.classId, classId));
	const correctionScope = db
		.select({ id: t.corrections.id })
		.from(t.corrections)
		.where(eq(t.corrections.studentId, studentId));
	const proposalScope = db
		.select({ id: t.correctionProposals.id })
		.from(t.correctionProposals)
		.where(eq(t.correctionProposals.studentId, studentId));
	const [
		corrections,
		scores,
		comments,
		proposals,
		decisions,
		reports,
		receipts,
		rooms,
		oralObservations,
		oralPassages,
		oralReceipts
	] = await Promise.all([
		db.select().from(t.corrections).where(eq(t.corrections.studentId, studentId)),
		db.select().from(t.scores).where(inArray(t.scores.correctionId, correctionScope)),
		db.select().from(t.semesterComments).where(eq(t.semesterComments.studentId, studentId)),
		db.select().from(t.correctionProposals).where(eq(t.correctionProposals.studentId, studentId)),
		db.select().from(t.proposalDecisions).where(inArray(t.proposalDecisions.proposalId, proposalScope)),
		db.select().from(t.quizGradeReports).where(eq(t.quizGradeReports.studentId, studentId)),
		db.select().from(t.quizGradeReceipts).where(eq(t.quizGradeReceipts.studentId, studentId)),
		db
			.select({
				id: t.quizRuns.id,
				contextId: t.quizRuns.contextId,
				status: t.quizRuns.status,
				quizRevision: t.quizRuns.quizRevision,
				title: sql<string>`json_extract(${t.quizDrafts.content}, '$.title')`,
				baseline: sql<
					string | null
				>`(select value from json_each(${t.quizRuns.gradeBaselines}) where json_extract(value, '$.studentId') = ${studentId})`
			})
			.from(t.quizRuns)
			.innerJoin(t.quizDrafts, eq(t.quizDrafts.id, t.quizRuns.quizId))
			.where(inArray(t.quizRuns.contextId, contextScope)),
		db.select().from(t.oralObservations).where(inArray(t.oralObservations.correctionId, correctionScope)),
		db
			.select({
				id: t.oralSlots.id,
				sessionId: t.oralSessions.id,
				startsAt: t.oralSessions.startsAt,
				scheduleRevision: t.oralSchedules.revision,
				contextId: t.oralSchedules.contextId,
				peers: sql<number>`(select count(*) from oral_slot_member where slot_id = ${t.oralSlots.id})`
			})
			.from(t.oralSlotMembers)
			.innerJoin(t.oralSlots, eq(t.oralSlots.id, t.oralSlotMembers.slotId))
			.innerJoin(t.oralSessions, eq(t.oralSessions.id, t.oralSlots.sessionId))
			.innerJoin(t.oralSchedules, eq(t.oralSchedules.id, t.oralSessions.scheduleId))
			.where(eq(t.oralSlotMembers.studentId, studentId)),
		db
			.select({
				id: t.oralReceipts.requestId,
				contextId: t.oralReceipts.contextId,
				fingerprint: t.oralReceipts.fingerprint
			})
			.from(t.oralReceipts)
			.where(
				and(
					inArray(t.oralReceipts.contextId, contextScope),
					sql`exists (select 1 from json_tree(${t.oralReceipts.receipt}) where type = 'text' and atom = ${studentId})`
				)
			)
	]);
	const subject = {
		id: studentId,
		name: `${current.student.name} · ${current.roster.name} · ${current.roster.academicYear}`
	};
	const items = [
		affected('student', studentId, subject.name, 'fiche et données étudiantes effacées'),
		...[
			['corrections', corrections.length, 'correction(s)'],
			['scores', scores.length, 'saisie(s) de points'],
			['comments', comments.length, 'commentaire(s) de semestre'],
			['proposals', proposals.length, 'proposition(s) privée(s)'],
			['decisions', decisions.length, 'décision(s) de proposition'],
			['quiz-grades', reports.length + receipts.length, 'rapport(s) et reçu(s) de quiz'],
			['oral-records', oralObservations.length + oralReceipts.length, 'observation(s) et reçu(s) de soutenance']
		].flatMap(([kind, count, label]) =>
			count
				? [affected(String(kind), `${studentId}/${kind}`, `${count} ${label}`, 'données de cet étudiant effacées')]
				: []
		),
		...rooms.map(({ id, title }) =>
			affected(
				'student-quiz-room',
				id,
				title,
				'effacement des réponses, données et accès de cet étudiant dans cette salle si présents'
			)
		),
		...oralPassages.map(({ id, startsAt, peers }) =>
			affected(
				'student-oral-passage',
				id,
				`Passage du ${startsAt.toISOString().slice(0, 10)}`,
				peers === 1 ? 'passage individuel retiré' : 'participation de cet étudiant retirée du passage de groupe'
			)
		)
	];
	return projectApprovalImpact({
		operation: 'student-erasure',
		subject,
		question: 'l’effacement définitif de cet étudiant et de ses données',
		command: { ...value, input },
		evidence: {
			current,
			corrections: byImpactId(corrections),
			scores: byImpactId(scores),
			comments: byImpactId(comments),
			proposals: byImpactId(proposals),
			decisions: [...decisions].sort((a, b) => a.requestId.localeCompare(b.requestId)),
			reports: byImpactId(reports),
			receipts: byImpactId(receipts),
			rooms: byImpactId(rooms),
			oralObservations: [...oralObservations].sort((a, b) => a.correctionId.localeCompare(b.correctionId)),
			oralPassages: byImpactId(oralPassages),
			oralReceipts: byImpactId(oralReceipts)
		},
		items
	});
};

export const reviewAnnualAction = async (
	db: Pick<Database, 'select' | 'transaction'>,
	teacherId: string,
	value: AnnualAction
) => {
	const command = annualActionSchema.parse(value);
	if (command.action !== 'purge') return null;
	const { academicYear, reviewToken } = command;
	const { selected } = await getAnnualData(db, teacherId, academicYear);
	if (!selected || selected.status === 'purged' || selected.reviewToken !== reviewToken) return staleImpact();
	const calendar = await readCalendarImpact(db, teacherId);
	const contextIds = selected.contexts.map(({ id }) => id);
	const [rooms, publicLinks, publications, oralSchedules] = await Promise.all([
		db
			.select({
				id: t.quizRuns.id,
				status: t.quizRuns.status,
				title: sql<string>`json_extract(${t.quizDrafts.content}, '$.title')`
			})
			.from(t.quizRuns)
			.innerJoin(t.quizDrafts, eq(t.quizDrafts.id, t.quizRuns.quizId))
			.where(inArray(t.quizRuns.contextId, jsonIdSet(contextIds))),
		db
			.select()
			.from(t.publicModuleLinks)
			.where(inArray(t.publicModuleLinks.contextId, jsonIdSet(contextIds))),
		db
			.select({
				id: t.modulePublications.id,
				contextId: t.modulePublications.contextId,
				unpublishedAt: t.modulePublications.unpublishedAt
			})
			.from(t.modulePublications)
			.where(inArray(t.modulePublications.contextId, jsonIdSet(contextIds))),
		db
			.select()
			.from(t.oralSchedules)
			.where(inArray(t.oralSchedules.contextId, jsonIdSet(contextIds)))
	]);
	if (rooms.some(({ status }) => status !== 'closed')) staleImpact();
	const choices = new Map((command.moduleChoices ?? []).map(({ moduleId, decision }) => [moduleId, decision]));
	const moduleIds = new Set(selected.contexts.map(({ moduleId }) => moduleId));
	if (
		choices.size !== (command.moduleChoices?.length ?? 0) ||
		choices.size !== moduleIds.size ||
		[...moduleIds].some((id) => !choices.has(id))
	)
		error(422, 'Choisissez explicitement Reprendre ou Mettre de côté pour chaque module.');
	const items = [
		...selected.classes.map(({ id, name, studentCount }) =>
			affected('annual-roster', id, name, `classe et données de ses ${studentCount} étudiant(s) effacées`)
		),
		...selected.contexts.map((context) => {
			const pause = choices.get(context.moduleId) === 'pause';
			const link = publicLinks.find(({ contextId }) => contextId === context.id);
			const accessible = link
				? link.enabled && link.moduleId === context.moduleId
				: publications.some(({ contextId, unpublishedAt }) => contextId === context.id && !unpublishedAt);
			return affected(
				'annual-context',
				context.id,
				`${context.moduleTitle} · ${context.className}`,
				pause
					? `ancien contexte conservé dans l’historique${accessible ? ' et lien public désactivé' : ''}`
					: `ancien contexte conservé dans l’historique, reprise en ${command.nextAcademicYear}`
			);
		}),
		...rooms.map(({ id, title }) =>
			affected('annual-quiz-room', id, title, 'salle et données des participants effacées')
		),
		...oralSchedules.map(({ id, contextId }) =>
			affected(
				'annual-oral-schedule',
				id,
				selected.contexts.find(({ id }) => id === contextId)!.moduleTitle,
				'planning et dossiers privés de soutenance effacés'
			)
		),
		...calendar.mappings.map(({ id, course }) =>
			affected('calendar-mapping', id, course, 'association du calendrier supprimée')
		),
		...calendar.lessons.map(({ id, title, year }) =>
			affected('calendar-lesson', id, `${title} · ${year}`, 'séance importée supprimée')
		)
	];
	if (calendar.source)
		items.push(
			affected(
				'calendar-source',
				calendar.source.generation,
				'Calendrier de l’établissement',
				'connexion et aperçu supprimés pour toutes les années concernées'
			)
		);
	const { corrections, scores, comments, proposals, decisions } = selected.removed;
	items.push(
		affected(
			'annual-year',
			academicYear,
			`Année ${academicYear}`,
			`dossier clôturé · ${corrections} correction(s), ${scores} saisie(s) de points, ${comments} commentaire(s), ${proposals} proposition(s) et ${decisions} décision(s) effacées`
		)
	);
	return projectApprovalImpact({
		operation: 'annual-purge',
		subject: { id: academicYear, name: `Dossier annuel ${academicYear}` },
		question: 'la clôture et l’effacement des données annuelles',
		command,
		evidence: {
			reviewToken,
			calendar,
			rooms: byImpactId(rooms),
			publicLinks: byImpactId(publicLinks),
			publications: byImpactId(publications)
		},
		items
	});
};

export const reviewPublication = async (db: ImpactStore, moduleId: string, value: PublicationDecision) => {
	const command = publicationDecisionSchema.parse(value);
	if (command.action === 'publish') return null;
	const [target] = await db
		.select({ context: t.teachingContexts, title: t.modules.title })
		.from(t.teachingContexts)
		.innerJoin(t.modules, eq(t.modules.id, t.teachingContexts.moduleId))
		.where(and(eq(t.teachingContexts.moduleId, moduleId), eq(t.teachingContexts.id, command.contextId)));
	if (!target) return staleImpact();
	const [link] = await db
		.select()
		.from(t.publicModuleLinks)
		.where(eq(t.publicModuleLinks.contextId, command.contextId));
	const columns = {
		id: t.modulePublications.id,
		revision: t.modulePublications.revision,
		unpublishedAt: t.modulePublications.unpublishedAt
	};
	const [direct] = await db
		.select(columns)
		.from(t.modulePublications)
		.where(eq(t.modulePublications.contextId, command.contextId));
	if ((direct?.revision ?? 0) !== command.expectedRevision) staleImpact();
	const [linked] =
		!direct && link?.publishedContextId
			? await db
					.select(columns)
					.from(t.modulePublications)
					.where(eq(t.modulePublications.contextId, link.publishedContextId))
			: [];
	const publication = direct ?? linked;
	if (!publication || publication.unpublishedAt) return staleImpact();
	const subject = {
		id: command.contextId,
		name: `${target.title} · ${target.context.className} · ${target.context.academicYear}`
	};
	return projectApprovalImpact({
		operation: 'unpublish',
		subject,
		question: 'la dépublication de ce cours',
		command,
		evidence: { target, link, publication },
		items: [
			affected(
				'publication',
				link?.id ?? command.contextId,
				subject.name,
				'accès au cours publié désactivé, instantané conservé'
			)
		]
	});
};

type ReviewedAccountTarget = { id: string; reviewedVersion: string };
type AccountImpactReader = (command: ReviewedAccountTarget) => Promise<ReviewedAccountTarget & { name: string }>;

export const reviewAccountRemoval = async (
	kind: 'application' | 'passkey',
	command: ReviewedAccountTarget,
	readTarget: AccountImpactReader
) => {
	const target = await readTarget(command);
	if (target.id !== command.id || target.reviewedVersion !== command.reviewedVersion) staleImpact();
	const isApp = kind === 'application';
	return projectApprovalImpact({
		operation: `account-${kind}`,
		subject: target,
		command,
		question: isApp ? 'la révocation de cette application' : 'la suppression de cette clé d’accès',
		evidence: { id: target.id, reviewedVersion: target.reviewedVersion },
		items: [
			affected(
				kind,
				target.id,
				target.name,
				isApp
					? 'autorisation retirée et jetons d’accès et de renouvellement révoqués'
					: 'clé d’accès supprimée de ce compte'
			)
		]
	});
};
