import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { assessments, quizDrafts, rubricLines, teachingContexts } from '../db/schema.js';
import { copyQuizContent } from '../../domain/quiz-content.js';

export const copyCourseQuizzes = async (
	tx: Pick<Database, 'select' | 'insert'>,
	sourceContextId: string,
	target: { moduleId: string; contextId: string; rubricIds?: ReadonlyMap<string, string> }
) => {
	const source = await tx
		.select({ draft: quizDrafts, sourceModule: teachingContexts.moduleId })
		.from(quizDrafts)
		.innerJoin(teachingContexts, eq(teachingContexts.id, quizDrafts.contextId))
		.where(eq(quizDrafts.contextId, sourceContextId));
	if (!source.length) return;
	const rows = await tx
		.select({ lineId: rubricLines.id, assessmentId: assessments.id })
		.from(rubricLines)
		.innerJoin(assessments, eq(assessments.id, rubricLines.assessmentId))
		.where(
			and(
				eq(assessments.moduleId, target.moduleId),
				eq(assessments.kind, 'quiz'),
				eq(assessments.purpose, 'graded'),
				isNull(assessments.retiredAt),
				isNull(rubricLines.retiredAt)
			)
		);
	const activeLines = new Map(rows.map((entry) => [entry.lineId, entry.assessmentId]));
	for (const { draft, sourceModule } of source) {
		const remap = (id: string | null) => id && (sourceModule === target.moduleId ? id : target.rubricIds?.get(id));
		const line = remap(draft.lineId);
		const section = remap(draft.assessmentId);
		const bound = line && section && activeLines.get(line) === section;
		await tx.insert(quizDrafts).values({
			id: crypto.randomUUID(),
			moduleId: target.moduleId,
			contextId: target.contextId,
			lessonId: null,
			lineId: bound ? line : null,
			assessmentId: bound ? section : null,
			content: copyQuizContent(draft.content),
			needsReview: draft.needsReview,
			archived: draft.archived
		});
	}
};
