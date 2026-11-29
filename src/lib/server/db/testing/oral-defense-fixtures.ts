import type { Database } from '../index.js';
import { students } from '../schema.js';
import { createClass, createModule } from '../../teaching/service.js';
import { getRubric, replaceRubric } from '../../teaching/grading.js';
import { emptyModule } from '../../../teaching/types.js';

export const seedOralDefense = async (db: Database, size = 3, academicYear = '2026-2027') => {
	const group = await createClass(db, { name: 'Classe de soutenance fictive', academicYear });
	const members = Array.from({ length: size }, (_, position) => ({
		id: crypto.randomUUID(),
		classId: group.id,
		position,
		name: ['Alix', 'Noé', 'Lou'][position] ?? `Camille Martin ${position}`
	}));
	await db.insert(students).values(members);
	const contextId = crypto.randomUUID();
	const module = await createModule(db, {
		...emptyModule(),
		title: 'Projets de démonstration',
		contexts: [{ id: contextId, classId: group.id, lessons: [] }]
	});
	const initial = await getRubric(db, module.id);
	const assessmentId = crypto.randomUUID();
	const groupId = crypto.randomUUID();
	const lines = ['Démonstration', 'Choix techniques', 'Questions'].map((label, i) => ({
		id: crypto.randomUUID(),
		label,
		description: 'Critère de la soutenance',
		groupId,
		maxPoints: i === 2 ? 10 : 5
	}));
	const oral = {
		id: assessmentId,
		title: 'Oral de projet',
		kind: 'oral' as const,
		purpose: 'graded' as const,
		groups: [{ id: groupId, title: 'Présentation' }],
		lines
	};
	const secondGroup = crypto.randomUUID();
	const formative = {
		...oral,
		id: crypto.randomUUID(),
		title: 'Oral blanc',
		purpose: 'formative' as const,
		groups: [{ id: secondGroup, title: 'Entraînement' }],
		lines: [{ ...lines[0], id: crypto.randomUUID(), groupId: secondGroup }]
	};
	const rubric = await replaceRubric(db, module.id, {
		expectedRevision: initial.module.revision,
		assessments: [oral, formative],
		results: [
			{ id: crypto.randomUUID(), title: 'Résultat oral', rule: { kind: 'points_ratio', assessmentIds: [oral.id] } }
		],
		contexts: []
	});
	return {
		contextId,
		moduleId: module.id,
		classId: group.id,
		academicYear,
		members,
		oral,
		formative,
		rubricRevision: rubric.module.revision,
		contextRevision: rubric.contexts.find((c) => c.id === contextId)!.expectedRevision
	};
};
