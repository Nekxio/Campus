import { afterEach, beforeEach, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import { academicYears, modules, quizDrafts, resources } from '../db/schema.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { getCourseWorkspace } from './course-workspace.js';
import { searchTeacherWorkspace } from './workspace-search.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;
beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
});
afterEach(() => client.close());

it('lists a course’s reference documents with their audience, without loading their contents into the workspace', async () => {
	const id = crypto.randomUUID();
	await db
		.update(modules)
		.set({
			studentContent: {
				instructions: '',
				projectInstructions: '',
				exercises: [],
				referenceDocuments: [
					{
						id,
						title: 'Bibliographie de la séance',
						semester: 'S1',
						status: 'draft',
						sections: [{ id: 'enseignant', markdown: '## Choix pour la préparation\nNotes de lecture personnelles.' }]
					}
				]
			}
		})
		.where(eq(modules.id, ids.module));
	const result = await getCourseWorkspace(db, ids.module, ids.currentContext);
	expect(result.context?.id).toBe(ids.currentContext);
	expect(result.contents).toEqual([{ id, title: 'Bibliographie de la séance', kind: 'Document', private: 1 }]);
	expect(JSON.stringify(result)).not.toContain('Notes de lecture personnelles.');
});

it('omits nominative objects when the selected school year was archived early', async () => {
	const options = { academicYear: '2026-2027' };
	expect((await searchTeacherWorkspace(db, 'Student Demo 1', options)).some(({ kind }) => kind === 'Étudiant')).toBe(
		true
	);
	await db.insert(academicYears).values({ academicYear: options.academicYear, archivedAt: new Date() });
	expect(await searchTeacherWorkspace(db, 'Student Demo 1', options)).toEqual([]);
});

it('finds an undated exercise from its body, preserves its teaching context and sends only a result label', async () => {
	const exerciseId = crypto.randomUUID();
	await db
		.update(modules)
		.set({
			studentContent: {
				instructions: '',
				projectInstructions: '',
				exercises: [
					{
						id: exerciseId,
						title: 'Dessiner un écran',
						instructions: 'Étudier une fenêtre modale',
						solution: '',
						code: ''
					}
				]
			}
		})
		.where(eq(modules.id, ids.module));
	const results = await searchTeacherWorkspace(db, 'etudier modale', { academicYear: '2026-2027' });
	expect(results).toHaveLength(1);
	expect(results[0]).toMatchObject({ title: 'Dessiner un écran', kind: 'Exercice' });
	const link = new URL(results[0].href, 'https://campus.test');
	expect(link.pathname).toBe('/enseignant/modules/' + ids.module);
	expect(link.searchParams.get('contexte')).toBe(ids.currentContext);
	expect(link.hash).toBe('#exercise-' + exerciseId + '-title');
	expect(JSON.stringify(results)).not.toContain('fenêtre modale');
});

it('prioritizes the open course among equal titles, escapes wildcard searches, and scopes nominative results to the active year', async () => {
	await db.insert(resources).values(
		[ids.module, ids.secondModule].map((moduleId) => ({
			moduleId,
			label: 'Résumé des critères',
			url: 'https://example.test/lecture',
			kind: 'resource' as const
		}))
	);
	const options = { academicYear: '2026-2027', moduleId: ids.secondModule };
	const matches = await searchTeacherWorkspace(db, 'resume criteres', options);
	expect(matches.map((item) => item.title)).toEqual(['Résumé des critères', 'Résumé des critères']);
	expect(matches[0].href).toContain(ids.secondModule);
	expect(await searchTeacherWorkspace(db, '*?', options)).toEqual([]);
	const roster = await searchTeacherWorkspace(db, 'Student Demo 1', options);
	expect(roster.some((item) => item.kind === 'Étudiant')).toBe(true);
	expect(JSON.stringify(roster)).not.toContain(ids.oldStudent);
	const oral = await searchTeacherWorkspace(db, 'Oral Demo', options);
	expect(oral.find((item) => item.kind === 'Soutenance')?.href).toContain('/soutenance/' + ids.oral);
	const assessment = new URL(oral.find((item) => item.kind === 'Évaluation')!.href, 'https://campus.test');
	expect(assessment.searchParams.get('evaluation')).toBe(ids.oral);
	expect(assessment.hash).toBe('#assessment-' + ids.oral + '-title');
});

it('keeps private references in the workshop and leaves legacy preparation notes out of search', async () => {
	const longText = 'a'.repeat(650);
	const sourceLinks = [{ label: 'Référence privée', url: 'https://example.test/reference' }];
	await db
		.update(modules)
		.set({
			preparation: { framing: '', nextSteps: 'Relire les critères', sourceLinks },
			sourcePath: '/fictional/references',
			objectives: ['Structurer le document'],
			studentContent: { instructions: 'Rédiger le plan', projectInstructions: longText, exercises: [] }
		})
		.where(eq(modules.id, ids.module));
	const { module } = await getCourseWorkspace(db, ids.module, ids.currentContext);
	expect(module.objectives).toEqual(['Structurer le document']);
	expect(module).toMatchObject({ sourcePath: '/fictional/references', sourceLinks });
	expect(module).not.toHaveProperty('framing');
	expect(module).not.toHaveProperty('nextSteps');
	expect(module.projectInstructions).toBe('a'.repeat(600) + '…');
	expect(module.instructions).toBe('Rédiger le plan');
	expect(await searchTeacherWorkspace(db, 'Relire les critères')).toEqual([]);
});

it('lists active quiz titles in the selected workshop, including quizzes prepared without a scoring line or a lesson', async () => {
	const id = crypto.randomUUID();
	const archivedId = crypto.randomUUID();
	const quiz = {
		moduleId: ids.module,
		contextId: ids.currentContext,
		content: { version: 1 as const, title: 'Vérifier la compréhension', durationSeconds: 120, questions: [] }
	};
	await db.insert(quizDrafts).values([
		{ ...quiz, id },
		{ ...quiz, id: archivedId, archived: true }
	]);
	const workspace = await getCourseWorkspace(db, ids.module, ids.currentContext);
	expect(workspace.quizzes).toEqual([{ id, title: quiz.content.title }]);
	expect((await getCourseWorkspace(db, ids.secondModule)).quizzes).toEqual([]);
});
