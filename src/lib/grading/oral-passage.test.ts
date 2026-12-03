import { describe, expect, it } from 'vitest';
import type { RubricAssessment } from '#lib/domain/grading.js';
import type { OralStudent } from '#lib/domain/oral-defense.js';
import {
	applyCommonScore,
	buildOralCommand,
	makeOralDraft,
	makeOralDraftSchema,
	oralOutcomeNames,
	reconcileOralDraft
} from './oral-passage.js';

const assessment = {
	id: 'oral',
	title: 'Soutenance',
	kind: 'oral',
	purpose: 'graded',
	groups: [{ id: 'group', title: 'Présentation' }],
	lines: [{ id: 'demo', groupId: 'group', label: 'Démonstration', description: '', maxPoints: 5 }]
} satisfies RubricAssessment;
const participant = (
	id: string,
	points: number | null,
	status: OralStudent['status'] = 'to_evaluate'
): OralStudent => ({
	id,
	name: id,
	revision: 2,
	status,
	observation: '',
	needsReview: false,
	scores: [{ lineId: 'demo', points }]
});
const data = (people: OralStudent[]) => ({ assessment, participants: people, contextRevision: 3, rubricRevision: 4 });

describe('oral passage drafts', () => {
	it('fills a shared score only in editable empty cells, preserving zero, invalid input and absences', () => {
		const original = makeOralDraft(
			data([
				participant('Alix', 0),
				participant('Noé', null),
				participant('Lou', null),
				participant('Emma', null, 'absent_justified')
			])
		);
		original.students[2].scores[0].points = '7';
		const applied = applyCommonScore(original, 'demo', '4');
		expect(applied.studentIds).toEqual(['Noé']);
		expect(applied.draft.students.map((student) => student.scores[0].points)).toEqual(['0', '4', '7', '']);
		expect(original.students[1].scores[0].points).toBe('');
	});

	it('submits only changed students, differentiates zero from blank and keeps a complete draft pending', () => {
		const source = data([participant('Alix', 0), participant('Noé', null), participant('Lou', 3, 'graded')]);
		const draft = makeOralDraft(source);
		draft.students[0].status = 'graded';
		draft.students[1].observation = 'Clarifier la réponse.';
		const command = buildOralCommand(source, draft, 'retry-key');
		expect(command.students).toEqual([
			{ studentId: 'Alix', expectedRevision: 2, status: 'graded', scores: [{ lineId: 'demo', points: 0 }] },
			{
				studentId: 'Noé',
				expectedRevision: 2,
				status: 'to_evaluate',
				scores: [{ lineId: 'demo', points: null }],
				observation: 'Clarifier la réponse.'
			}
		]);
		draft.students[1].scores[0].points = '5';
		expect(buildOralCommand(source, draft, 'retry-key').students[1].status).toBe('to_evaluate');
	});

	it('preserves saved points when absent fields were edited before the absence decision', () => {
		const source = data([participant('Alix', 3)]);
		const draft = makeOralDraft(source);
		draft.students[0].scores[0].points = 'invalid';
		draft.students[0].status = 'absent_unjustified';
		expect(buildOralCommand(source, draft, 'retry-key').students[0].scores[0].points).toBe(3);
	});

	it('names each changed outcome and distinguishes a new grade from an edited observation on a previously graded student', () => {
		const source = data([
			participant('Alix', 4, 'graded'),
			participant('Noé', 5),
			participant('Lou', null),
			participant('Mika', 3, 'graded'),
			participant('Nina', null)
		]);
		const draft = makeOralDraft(source);
		draft.students[0].observation = 'Réponse reformulée.';
		draft.students[1].status = 'graded';
		draft.students[2].scores[0].points = '0';
		draft.students[4].status = 'absent_justified';
		const command = buildOralCommand(source, draft, 'retry-key');
		expect(oralOutcomeNames(source.participants, command.students)).toEqual({
			graded: ['Noé'],
			drafts: ['Lou'],
			absent: ['Nina'],
			updated: ['Alix']
		});
	});

	it('checks changed grades and permits an untouched legacy value alongside a partial student', () => {
		const source = data([participant('Alix', 7, 'graded'), participant('Noé', null)]);
		const draft = makeOralDraft(source);
		const schema = makeOralDraftSchema(() => source);
		draft.students[1].observation = 'À reprendre.';
		expect(schema.safeParse(draft).success).toBe(true);
		draft.students[1].status = 'graded';
		expect(schema.safeParse(draft).success).toBe(false);
		draft.students[1].scores[0].points = '1.5';
		expect(schema.safeParse(draft).success).toBe(false);
		draft.students[1].scores[0].points = '0';
		expect(schema.safeParse(draft).success).toBe(true);
	});

	it('requires an explicit rubric review before a saved observation can revalidate a stale grade', () => {
		const source = data([{ ...participant('Alix', 4, 'graded'), needsReview: true }]);
		const schema = makeOralDraftSchema(() => source);
		const draft = makeOralDraft(source);
		expect(schema.safeParse(draft).success).toBe(true);
		draft.students[0].observation = 'Reformulation à approfondir.';
		expect(schema.safeParse(draft).success).toBe(false);
		draft.students[0].reviewed = true;
		expect(schema.safeParse(draft).success).toBe(true);
		expect(buildOralCommand(source, draft, 'retry-key').students[0]).toHaveProperty('reviewed', true);
		expect(reconcileOralDraft(source, draft, { ...source, contextRevision: 8 }).draft.students[0].reviewed).toBe(true);
		expect(reconcileOralDraft(source, draft, { ...source, rubricRevision: 9 }).draft.students[0].reviewed).toBe(false);
		draft.students[0].reviewed = false;
		draft.students[0].status = 'to_evaluate';
		expect(schema.safeParse(draft).success).toBe(true);
		expect(buildOralCommand(source, draft, 'retry-key').students[0]).not.toHaveProperty('reviewed');
	});

	it('requires an explicit choice when a new remote absence would disable locally edited points', () => {
		const source = data([participant('Alix', null)]);
		const draft = makeOralDraft(source);
		draft.students[0].scores[0].points = '4';
		const latest = data([participant('Alix', null, 'absent_justified')]);
		const outcome = reconcileOralDraft(source, draft, latest);
		expect(outcome.conflicts).toMatchObject([{ field: 'Statut', local: 'to_evaluate', saved: 'absent_justified' }]);
		expect(outcome.draft.students[0]).toMatchObject({ status: 'to_evaluate', scores: [{ points: '4' }] });
		const acceptedAbsence = reconcileOralDraft(source, draft, latest, { [outcome.conflicts[0].key]: 'saved' });
		expect(buildOralCommand(latest, acceptedAbsence.draft, 'retry-key').students).toEqual([]);
	});

	it('shows the local raw value of a retired criterion before the teacher accepts the new rubric', () => {
		const source = data([participant('Alix', null)]);
		const draft = makeOralDraft(source);
		draft.students[0].scores[0].points = 'six';
		const latest = { ...source, assessment: { ...assessment, lines: [] }, rubricRevision: 5 };
		expect(reconcileOralDraft(source, draft, latest).conflicts).toMatchObject([
			{ field: 'Démonstration', local: 'six', retired: true }
		]);
	});

	it('retains invalid local text during reconciliation and picks up independent remote changes', () => {
		const original = data([participant('Alix', 3)]);
		const local = makeOralDraft(original);
		local.students[0].scores[0].points = '7';
		const current = data([{ ...participant('Alix', 3), revision: 3, observation: 'Du second onglet.' }]);
		const reconciled = reconcileOralDraft(original, local, current);
		expect(reconciled.draft.students[0]).toMatchObject({ observation: 'Du second onglet.', scores: [{ points: '7' }] });
		expect(reconciled.conflicts).toEqual([]);
		current.participants[0].scores[0].points = 4;
		const overlap = reconcileOralDraft(original, local, current);
		expect(overlap.conflicts).toMatchObject([{ field: 'Démonstration', saved: '4', local: '7' }]);
		const withSaved = reconcileOralDraft(original, local, current, { [overlap.conflicts[0].key]: 'saved' });
		expect(withSaved.draft.students[0].scores[0].points).toBe('4');
	});
});
