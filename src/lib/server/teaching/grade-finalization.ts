import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import {
	defaultGradePolicy,
	annualPolicyWriteSchema,
	gradeDecisionSchema,
	type GradeDecisionReceipt
} from '../../domain/grade-policy.js';
import type { GradeGridData } from '../../domain/grading.js';
import { gradeExportStatus } from '../../domain/grade-export.js';
import { importFingerprint } from '../../domain/module-import.js';
import type { Database } from '../db/index.js';
import { batches } from '../db/batches.js';
import {
	annualGradePolicies,
	gradeFinalizations,
	gradeDecisionReceipts,
	finalizedStudentGrades
} from '../db/grading-finalization.schema.js';
import { academicYears, teachingContexts } from '../db/schema.js';
import { readGradeExportContext } from './grade-export.js';
import { getGradeGrid } from './grading.js';

export const gradeReviewToken = (grid: GradeGridData) => {
	const context = grid.rubric?.contexts.find((item) => item.id === grid.contextId);
	return importFingerprint({
		contextId: grid.contextId,
		contextRevision: context?.expectedRevision ?? 0,
		classId: context?.classId,
		className: context?.className,
		academicYear: context?.academicYear,
		rubricRevision: grid.rubric?.module.revision ?? 0,
		policyRevision: context?.latenessPolicy?.revision ?? 0,
		decisionRevision: grid.finalization?.revision ?? 0,
		students: grid.students.map((member) => [
			member.id,
			member.name,
			member.corrections.map((record) => [record.assessmentId, record.revision, record.needsReview ?? false])
		])
	});
};

export const saveAnnualGradePolicy = async (
	db: Pick<Database, 'transaction'>,
	value: z.infer<typeof annualPolicyWriteSchema>
) => {
	const parsed = annualPolicyWriteSchema.safeParse(value);
	if (!parsed.success) error(422, 'Vérifiez les paramètres de la politique annuelle.');
	const { academicYear, expectedRevision, ...policy } = parsed.data;
	return db.transaction(async (tx) => {
		const [active] = await tx
			.select({
				year: teachingContexts.academicYear,
				archived: academicYears.archivedAt,
				purged: academicYears.purgedAt
			})
			.from(teachingContexts)
			.leftJoin(academicYears, eq(academicYears.academicYear, teachingContexts.academicYear))
			.where(and(eq(teachingContexts.academicYear, academicYear), isNull(teachingContexts.archivedAt)))
			.limit(1);
		if (!active || active.archived || active.purged) error(409, 'Cette année est en lecture seule.');
		const revision = expectedRevision + 1;
		const [saved] =
			expectedRevision === 0
				? await tx
						.insert(annualGradePolicies)
						.values({ academicYear, policy, revision })
						.onConflictDoNothing()
						.returning()
				: await tx
						.update(annualGradePolicies)
						.set({ policy, revision })
						.where(
							and(
								eq(annualGradePolicies.academicYear, academicYear),
								eq(annualGradePolicies.revision, expectedRevision)
							)
						)
						.returning();
		if (!saved) {
			const [current] = await tx
				.select()
				.from(annualGradePolicies)
				.where(eq(annualGradePolicies.academicYear, academicYear));
			if (
				current?.revision !== revision ||
				current.policy.pointsPerDay !== policy.pointsPerDay ||
				current.policy.limitDays !== policy.limitDays ||
				current.policy.afterLimit !== policy.afterLimit
			) {
				error(409, 'La politique annuelle a changé. Actualisez les paramètres avant de les modifier.');
			}
		}
		return { ...policy, revision };
	});
};

export const applyGradeDecision = async (
	db: Pick<Database, 'transaction'>,
	value: z.infer<typeof gradeDecisionSchema>
): Promise<GradeDecisionReceipt> => {
	const parsed = gradeDecisionSchema.safeParse(value);
	if (!parsed.success) error(422, 'Décision de notation invalide.');
	const { contextId, requestId, action, reviewToken } = parsed.data;
	const fingerprint = await importFingerprint(parsed.data);
	return db.transaction(async (tx) => {
		const [prior] = await tx
			.select()
			.from(gradeDecisionReceipts)
			.where(and(eq(gradeDecisionReceipts.contextId, contextId), eq(gradeDecisionReceipts.requestId, requestId)));
		if (prior) {
			if (prior.fingerprint !== fingerprint) error(409, 'Cette demande correspond à une autre décision.');
			return prior.receipt;
		}
		const { moduleId, editable } = await readGradeExportContext(tx, contextId);
		if (!editable) error(409, 'Cette année est en lecture seule.');
		const grid = await getGradeGrid(tx, moduleId, contextId);
		const context = grid.rubric?.contexts.find((item) => item.id === contextId);
		if (!grid.rubric || !context || (await gradeReviewToken(grid)) !== reviewToken)
			error(409, 'La classe, les résultats ou les règles ont changé. Actualisez la grille avant de confirmer.');
		const freeze = action === 'finalize';
		if (freeze === Boolean(grid.finalization?.finalizedAt))
			error(409, 'Cette décision ne correspond plus à l’état de la classe.');
		const status = gradeExportStatus(grid);
		if (freeze && !status.ready) error(409, status.reason);
		const now = freeze ? new Date() : null;
		const revision = (grid.finalization?.revision ?? 0) + 1;
		const rubric = freeze
			? {
					...grid.rubric,
					contexts: [{ ...context, latenessPolicy: context.latenessPolicy ?? { ...defaultGradePolicy, revision: 0 } }]
				}
			: null;
		await tx
			.insert(gradeFinalizations)
			.values({ contextId, revision, finalizedAt: now, rubric })
			.onConflictDoUpdate({
				target: gradeFinalizations.contextId,
				set: { revision, finalizedAt: now, rubric }
			});
		if (freeze) {
			const records = status.calculated.map(({ student, calculation }) => ({
				contextId,
				studentId: student.id,
				name: student.name,
				calculation,
				corrections: student.corrections.map(
					({ assessmentId, rubricRevision, revision, status, submittedAt, latenessDecision, scores, needsReview }) => ({
						assessmentId,
						rubricRevision,
						revision,
						status,
						submittedAt,
						latenessDecision,
						scores,
						needsReview
					})
				)
			}));
			for (const group of batches(records, 10)) await tx.insert(finalizedStudentGrades).values(group);
		} else await tx.delete(finalizedStudentGrades).where(eq(finalizedStudentGrades.contextId, contextId));
		const receipt = { revision, finalizedAt: now?.toISOString() ?? null };
		await tx.insert(gradeDecisionReceipts).values({ contextId, requestId, fingerprint, receipt });
		return receipt;
	});
};
