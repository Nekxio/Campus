import { describe, expect, it } from 'vitest';
import { publicationSnapshotSchema } from '#lib/domain/publication.js';
import type { CourseReaderReferences } from '#lib/domain/course-reader-config.js';
import { formatCourseDeadline } from './course-presentation.js';
import { courseLocation, courseUrl } from './course-navigation.js';
import { parseCourseMarkdown, parseInlineExerciseText } from './exercise-instructions.js';
import { buildCourseReader, prepareDossier, projectCourseReader } from './course-reader.js';

describe('course dates', () => {
	it('shows the Paris date and time without changing either deadline instant', () => {
		expect(formatCourseDeadline('2027-01-23T22:59:59.999Z')).toBe('23 janvier 2027, 23 h 59');
		expect(formatCourseDeadline('2027-05-01T21:59:00Z')).toBe('1er mai 2027, 23 h 59');
	});
});

describe('course links', () => {
	it('projects the heading destinations rendered in exercise instructions and lesson notes', () => {
		const exercise = '00000000-0000-4000-8000-000000000001';
		const lesson = '00000000-0000-4000-8000-000000000002';
		const snapshot = publicationSnapshotSchema.parse({
			version: 2,
			title: 'Fictional publication',
			description: '',
			className: 'Demo',
			academicYear: '2026-2027',
			objectives: [],
			resources: [],
			deadlines: [],
			recap: '## General notes',
			toDo: '',
			studentContent: {
				exercises: [
					{ id: exercise, title: 'Exercise', instructions: '## Details\n\n## Details', solution: '## Answer {#answer}' }
				]
			},
			lessonNotes: [
				{
					id: lesson,
					label: 'Lesson',
					startsAt: '2026-12-01T08:00:00Z',
					recap: '9 h à 10 h. ## Preparation\n\n## Summary',
					toDo: '## Preparation'
				}
			]
		});
		const links: NonNullable<CourseReaderReferences['exerciseLinks']>[string] = [
			{ label: 'Details', target: { tab: 'supports', exercise, anchor: 'details' } },
			{ label: 'Second details heading', target: { tab: 'supports', exercise, anchor: 'details-1' } },
			{ label: 'Lesson recap', target: { tab: 'suivi', lesson, anchor: 'preparation' } },
			{ label: 'Lesson to do', target: { tab: 'suivi', lesson, anchor: 'preparation-1' } },
			{ label: 'General notes', target: { tab: 'suivi', lesson: 'general', anchor: 'general-notes' } }
		];
		const projected = projectCourseReader(snapshot, {
			exerciseLinks: {
				[exercise]: [
					...links,
					{ label: 'Missing heading', target: { tab: 'supports', exercise, anchor: 'details-2' } },
					{ label: 'Solution only', target: { tab: 'supports', exercise, anchor: 'answer' } },
					{ label: 'Missing lesson heading', target: { tab: 'suivi', lesson, anchor: 'preparation-2' } }
				]
			}
		});
		expect(projected.reader?.exerciseLinks?.[exercise]).toEqual(links);
	});

	it('restores a server-rendered preview destination without its fragment', () => {
		const current = new URL('https://campus.test/preview?contexte=test&classe=class&section=preparation');
		const prefix = 'review-test';
		const path = courseUrl(current, { tab: 'ressources' }, prefix, { serverPreview: true });
		const destination = new URL(path, current);
		expect(destination.hash).toBe('#review-test-ressources');
		expect(destination.searchParams.get('section')).toBe('preparation');
		expect(destination.searchParams.get('classe')).toBe('class');
		destination.hash = '';
		expect(courseLocation(destination, prefix).tab).toBe('ressources');

		destination.hash = '#review-test-dossiers';
		expect(courseLocation(destination, prefix).tab).toBe('dossiers');
		const enhanced = new URL(courseUrl(destination, { tab: 'supports' }, prefix), current);
		expect(enhanced.searchParams.has('tab')).toBe(false);
		expect(enhanced.hash).toBe('#review-test-supports');

		destination.hash = '';
		destination.searchParams.set('tab', 'quiz');
		expect(courseLocation(destination, prefix).tab).toBeUndefined();
	});

	it('round trips the target and prior supports search, scope and page without touching the review context', () => {
		const origin = new URL(
			'https://campus.test/preview?contexte=test&section=planning&q=projet&scope=S2&page=2&atelier=old'
		);
		const path = courseUrl(
			origin,
			{ tab: 'dossiers', dossier: 'dossier-id', section: 'remise', anchor: 'releves' },
			'review-test'
		);
		const result = new URL(path, origin);
		expect(result.searchParams.get('contexte')).toBe('test');
		expect(result.searchParams.get('section')).toBe('planning');
		expect(result.searchParams.has('atelier')).toBe(false);
		expect(courseLocation(result, 'review-test')).toEqual({
			tab: 'dossiers',
			dossier: 'dossier-id',
			section: 'remise',
			anchor: 'releves',
			supports: { query: 'projet', scope: 'S2', page: 2 }
		});
	});

	it('opens legacy dossier links and preserves document anchors and support filters', () => {
		const origin = new URL('https://campus.test/modules/test?tab=remise&dossier=old&q=projet&scope=S2&page=2');
		expect(courseLocation(origin)).toMatchObject({ tab: 'dossiers', dossier: 'old', section: 'remise' });
		const path = courseUrl(origin, { tab: 'supports', document: 'case-id', anchor: 'tables' });
		expect(courseLocation(new URL(path, origin))).toEqual({
			tab: 'supports',
			document: 'case-id',
			anchor: 'tables',
			supports: { query: 'projet', scope: 'S2', page: 2 }
		});
	});

	it('keeps multiline legacy lists and recognizes standalone HTTPS links safely', () => {
		const blocks = parseCourseMarkdown('- Déposer le PDF.\n- Vérifier les liens.\n\nhttps://campus.test/guide');
		expect(blocks[0]).toMatchObject({ kind: 'list', items: ['Déposer le PDF.', 'Vérifier les liens.'] });
		expect(parseInlineExerciseText('https://campus.test/guide')).toEqual([
			{ kind: 'link', text: 'https://campus.test/guide', href: 'https://campus.test/guide' }
		]);
		expect(parseInlineExerciseText('[Lien](javascript:alert(1))')).toEqual([{ kind: 'text', text: 'Lien' }]);
	});
});

describe('dossier documents', () => {
	it('keeps the existing deadline instructions when the optional dossier submission was left empty', () => {
		const assessmentId = crypto.randomUUID();
		const snapshot = publicationSnapshotSchema.parse({
			version: 2,
			title: 'Course',
			description: '',
			className: 'Demo',
			academicYear: '2026-2027',
			objectives: [],
			resources: [],
			recap: '',
			toDo: '',
			lessonNotes: [],
			deadlines: [
				{ assessmentId, label: 'Projet', dueAt: '2026-12-01T08:00:00Z', submissionInstructions: 'Remise sur Teams.' }
			],
			rubric: [{ assessmentId, title: 'Projet', kind: 'project', groups: [] }],
			studentContent: { dossiers: [{ assessmentId, instructions: '', resourceIds: [], submission: { body: ' ' } }] }
		});
		const [deadline] = buildCourseReader(snapshot, {}).deadlines;
		expect(deadline.dossier).toBeDefined();
		expect(deadline.dossier?.submission).toBeUndefined();
		expect(deadline.submission.details).toMatchObject([{ text: 'Remise sur Teams.' }]);
	});
	const instructions = [
		'## Demande {#brief}',
		'Le brief et ses données.',
		'## Les cinq pièces à remettre {#pieces}',
		'| Pièce | Détail |',
		'| --- | --- |',
		'| Cahier des charges | Décrire le besoin. |',
		'## Barème {#bareme}',
		'Attribuer zéro en l’absence de preuve.',
		'### Cahier des charges · 3 points',
		'| Critère | Points | Attendu au maximum |',
		'| --- | --- | --- |',
		'| Vérification | 3 | Trois résultats sont observables. Attribuer un point par résultat. |',
		'## Annexes',
		'Les données d’origine.'
	]
		.join('\n\n')
		.replaceAll('\n\n|', '\n|');
	const rubric = {
		title: 'Dossier',
		kind: 'project' as const,
		groups: [
			{
				title: 'Cahier des charges',
				lines: [
					{
						label: 'Vérification',
						maxPoints: 3,
						description: 'Trois résultats sont observables.\n\nMaîtrise partielle. Les résultats restent incomplets.'
					}
				]
			}
		]
	};

	it('puts the pieces before the brief and integrates textual criteria into the structured grid', () => {
		const result = prepareDossier(instructions, rubric);
		expect(result.instructions.find((block) => block.kind === 'heading')).toMatchObject({ anchor: 'pieces' });
		expect(result.instructions.find((block) => block.kind === 'table')).toMatchObject({ stacked: true });
		expect(result.instructions.some((block) => block.kind === 'heading' && block.anchor === 'bareme')).toBe(false);
		expect(result.rubricNotes.some((block) => block.kind === 'table')).toBe(false);
		expect(JSON.stringify(result.rubricNotes)).toContain('Attribuer zéro');
		expect(result.rubric?.groups[0].lines[0].description).toContain('Attribuer un point par résultat.');
		expect(result.rubric?.groups[0].lines[0].description).toContain('Maîtrise partielle.');
	});

	it('keeps the text rubric and its table for an older dossier without a structured grid', () => {
		const result = prepareDossier(instructions, { ...rubric, groups: [] });
		expect(result.rubricNotes.some((block) => block.kind === 'table')).toBe(true);
		expect(JSON.stringify(result.instructions)).toContain('Les données d’origine.');
	});
});
