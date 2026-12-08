import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import type { QuizDraft } from '../../src/lib/domain/quiz-content.js';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { teachingContexts } from '../../src/lib/server/db/schema.js';
import type { NativeQuizFixture } from '../../src/lib/server/db/testing/quiz-fixtures.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('copies questions across the library, saves without a lesson and opens after choosing a grading line', async ({
	app,
	page
}) => {
	page.setDefaultTimeout(16000);
	await activate(page, app);
	const source = await app.call<NativeQuizFixture>('native-quiz');
	await page.goto(app.origin + '/enseignant/quiz');
	const row = page.locator('#quiz-' + source.quizId);
	const copy = page.getByRole('dialog', { name: 'Dupliquer le quiz' });
	await expect(async () => {
		await row.getByRole('button', { name: /Dupliquer/ }).click();
		await expect(copy).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	await copy.getByLabel('Cours de destination').selectOption(source.contextId);
	await copy.getByRole('link', { name: 'Préparer les questions' }).click();
	await page.getByRole('button', { name: 'Paramètres', exact: true }).click();
	const settings = page.getByRole('dialog', { name: 'Paramètres du quiz' });
	await settings.getByLabel('Titre du quiz').fill('Questions réutilisées');
	await page.keyboard.press('Escape');
	await expect(page.getByRole('status').filter({ hasText: /^Enregistré$/ })).toBeVisible();
	await expect(page).toHaveURL(/[?&]quiz=[\da-f-]+/u);
	const id = new URL(page.url()).searchParams.get('quiz')!;
	const saved = (await (await page.request.get(app.origin + '/api/teaching/quizzes/' + id)).json()) as QuizDraft;
	expect(saved).toMatchObject({ lessonId: null, lineId: null, assessmentId: null });
	expect(saved.content.questions[0].id).not.toBe(source.content.questions[0].id);
	expect(saved.content.questions[0].prompt).toBe(source.content.questions[0].prompt);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Questions réutilisées' })).toBeVisible();
	await page.goto(app.origin + '/enseignant/quiz');
	await page.getByRole('searchbox', { name: 'Rechercher', exact: true }).fill('réutilisées');
	const created = page.locator('#quiz-' + id);
	await created.getByRole('link', { name: 'Préparer la notation' }).click();
	const notation = page.getByRole('dialog', { name: 'Préparer la notation' });
	await notation.getByRole('button', { name: 'Associer au quiz' }).click();
	await expect(notation).toBeHidden();
	await page.goto(app.origin + '/enseignant/quiz');
	const graded = page.locator('#quiz-' + id);
	await graded.getByRole('link', { name: 'Ouvrir une salle' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Ouvrir la salle' }).click();
	await expect(page).toHaveURL(/\/enseignant\/quiz\/[\da-f-]+/u);
	await expect(page.getByRole('heading', { name: /Questions réutilisées/ })).toBeVisible();
});

test('the quiz library is readable across the six approved screen widths and both themes', async ({
	app,
	page
}, info) => {
	test.skip(info.project.name !== 'desktop', 'The desktop project runs the complete viewport matrix.');
	page.setDefaultTimeout(16000);
	await activate(page, app);
	const fixture = await app.call<NativeQuizFixture>('native-quiz');
	await page.goto(app.origin + '/enseignant/quiz#quiz-' + fixture.quizId);
	const toast = page.locator('[data-sonner-toast]').getByRole('button', { name: 'Fermer la notification' });
	if (await toast.first().isVisible()) await toast.first().click();
	const row = page.locator('#quiz-' + fixture.quizId);
	for (const width of [320, 390, 768, 1024, 1440, 1920]) {
		await page.setViewportSize({ width, height: width < 768 ? 844 : 960 });
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
			await expect(page.locator('html')).toHaveClass(colorScheme === 'dark' ? /dark/ : /^(?!.*dark)/);
			await expect(row.getByRole('heading', { name: fixture.content.title })).toBeVisible();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
			await page.screenshot({ path: info.outputPath('quiz-library-' + width + '-' + colorScheme + '.png') });
		}
	}
});

test('a teacher can consult questions and answers from a closed year in the library', async ({ app, page }) => {
	await activate(page, app);
	const quiz = await app.call<NativeQuizFixture>('native-quiz');
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		await createDatabase(client)
			.update(teachingContexts)
			.set({ archivedAt: new Date(), academicYear: '2019-2020' })
			.where(eq(teachingContexts.id, quiz.contextId));
	} finally {
		client.close();
	}
	await page.goto(app.origin + '/enseignant/quiz');
	const row = page.locator('#quiz-' + quiz.quizId);
	const reading = page.getByRole('dialog', { name: quiz.content.title, exact: true });
	await expect(async () => {
		await page.getByRole('tab', { name: 'Archivés', exact: true }).click();
		await page.getByRole('combobox', { name: 'Année', exact: true }).selectOption('2019-2020');
		await row.getByRole('button', { name: 'Consulter ' + quiz.content.title, exact: true }).click();
		await expect(reading).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	await expect(reading.getByText(quiz.content.questions[0].prompt, { exact: true })).toBeVisible();
	const first = quiz.content.questions[0];
	for (const option of first.options) {
		const item = reading.getByText(option.text, { exact: true }).first().locator('..');
		if (first.correctOptionIds.includes(option.id)) await expect(item).toContainText('Bonne réponse');
	}
	await expect(reading.getByRole('button', { name: /Enregistrer/ })).toHaveCount(0);
});

test('a quiz conflict preserves independent changes and the field selected by the teacher', async ({ app, page }) => {
	await activate(page, app);
	const source = await app.call<NativeQuizFixture>('native-quiz');
	const url = app.origin + '/api/teaching/quizzes/' + source.quizId;
	const saved = (await (await page.request.get(url)).json()) as QuizDraft;
	await page.goto(
		app.origin + '/enseignant/modules/' + saved.moduleId + '/quiz?contexte=' + saved.contextId + '&quiz=' + saved.id
	);
	const settings = page.getByRole('dialog', { name: 'Paramètres du quiz' });
	await expect(async () => {
		await page.getByRole('button', { name: 'Paramètres', exact: true }).click();
		await expect(settings).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	const teacherTitle = 'Mon titre en préparation';
	const newerPrompt = 'Question revue dans une autre fenêtre';
	const { id, moduleId, contextId, lineId, lessonId, assessmentId } = saved;
	const update = await page.request.patch(url, {
		headers: { Origin: app.origin },
		data: {
			id,
			moduleId,
			contextId,
			lineId,
			lessonId,
			assessmentId,
			requestId: crypto.randomUUID(),
			expectedRevision: saved.revision,
			content: {
				...saved.content,
				title: 'Titre de la seconde fenêtre',
				questions: saved.content.questions.map((q, i) => (i ? q : { ...q, prompt: newerPrompt }))
			}
		}
	});
	expect(update.status()).toBe(200);
	await settings.getByLabel('Titre du quiz').fill(teacherTitle);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Comparer les versions' }).click();
	const comparison = page.getByRole('dialog', { name: 'Comparer les versions du quiz' });
	await expect(comparison.getByText('Titre de la seconde fenêtre', { exact: true })).toBeVisible();
	await comparison.getByRole('radio', { name: /Ma saisie/ }).check();
	await comparison.getByRole('button', { name: 'Appliquer mes choix' }).click();
	await expect.poll(async () => (await (await page.request.get(url)).json()).content.title).toBe(teacherTitle);
	const result = (await (await page.request.get(url)).json()) as QuizDraft;
	expect(result.content.questions[0].prompt).toBe(newerPrompt);
	expect(result.revision).toBe(saved.revision + 2);
});

test('the teacher distributes private individual codes and the public room shows one admission field', async ({
	app,
	page,
	browser
}, info) => {
	test.skip(info.project.name !== 'desktop', 'The desktop project runs the complete viewport matrix.');
	page.setDefaultTimeout(16000);
	await activate(page, app);
	const source = await app.call<NativeQuizFixture>('native-quiz');
	const opened = await page.request.post(app.origin + '/api/teaching/quizzes/' + source.quizId + '/rooms', {
		headers: { Origin: app.origin },
		data: { id: source.runId, quizId: source.quizId, expectedQuizRevision: source.quizRevision }
	});
	expect(opened.status()).toBe(200);
	await page.goto(app.origin + '/enseignant/quiz/' + source.runId);
	const distribution = page.getByRole('dialog', { name: 'Distribuer les codes individuels' });
	await expect(async () => {
		await page.getByRole('button', { name: 'Distribuer les codes', exact: true }).click();
		await expect(distribution).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	await expect(distribution.getByRole('listitem')).toHaveCount(source.roster.length);
	await page.screenshot({ path: info.outputPath('quiz-private-codes.png') });
	await distribution.getByRole('button', { name: 'Fermer', exact: true }).last().click();
	const rosterSearch = page.getByRole('searchbox', { name: 'Rechercher un étudiant' });
	await rosterSearch.fill(source.roster[0].name);
	const table = page.getByRole('table', { name: /Suivi individuel/ });
	await expect(table.getByText(source.roster[0].name, { exact: true })).toBeVisible();
	await expect(table.getByText(source.roster[1].name, { exact: true })).toHaveCount(0);
	await rosterSearch.clear();
	const rosterFilter = page.getByRole('combobox', { name: 'Suivi des étudiants', exact: true });
	await rosterFilter.selectOption('ready');
	await expect(table.getByText(/Aucun étudiant ne correspond/)).toBeVisible();
	await rosterFilter.selectOption('');
	const guest = await browser.newContext();
	try {
		const student = await guest.newPage();
		await student.goto(app.origin + '/modules/' + source.contextId + '/quiz/' + source.runId);
		await expect(student.getByLabel('Code individuel')).toBeVisible();
		const html = await student.content();
		for (const person of source.roster) {
			expect(html).not.toContain(person.name);
			expect(html).not.toContain(person.id);
		}
		for (const width of [320, 390, 768, 1024, 1440, 1920]) {
			for (const target of [page, student]) {
				await target.setViewportSize({ width, height: width < 768 ? 844 : 960 });
				for (const colorScheme of ['light', 'dark'] as const) {
					await target.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
					await expect(target.locator('html')).toHaveClass(colorScheme === 'dark' ? /dark/ : /^(?!.*dark)/);
					expect(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
					await target.screenshot({
						path: info.outputPath(
							(target === page ? 'quiz-room-' : 'quiz-admission-') + width + '-' + colorScheme + '.png'
						)
					});
				}
			}
		}
		await student.setViewportSize({ width: 844, height: 390 });
		await student.evaluate(() => {
			document.documentElement.style.fontSize = '125%';
		});
		await expect(student.getByLabel('Code individuel')).toBeVisible();
		expect(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	} finally {
		await guest.close();
	}
});

test('a teacher reads a selected question and its correct options without changing the saved quiz', async ({
	app,
	page
}) => {
	await activate(page, app);
	const source = await app.call<NativeQuizFixture>('native-quiz');
	const saved = () =>
		page.request
			.get(app.origin + '/api/teaching/quizzes/' + source.quizId)
			.then((response) => response.json() as Promise<QuizDraft>);
	const before = await saved();
	await page.goto(app.origin + '/enseignant/quiz');
	await page
		.locator('#quiz-' + source.quizId)
		.getByRole('link', { name: /Consulter/ })
		.click();
	const preview = page.getByRole('region', { name: 'Aperçu de la question' });
	const [first, second] = before.content.questions;
	await expect(preview.getByRole('heading', { name: first.prompt })).toBeVisible();
	const picker = page.getByLabel('Question à consulter', { exact: true });
	if (await picker.isVisible()) await picker.selectOption(second.id);
	else await page.getByRole('button', { name: 'Question 2 · ' + second.prompt, exact: true }).click();
	await expect(preview.getByRole('heading', { name: second.prompt })).toBeVisible();
	for (const option of second.options) {
		const row = preview.getByRole('listitem').filter({ hasText: option.text });
		await expect(row).toBeVisible();
		if (second.correctOptionIds.includes(option.id)) await expect(row).toContainText('Bonne réponse');
	}
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect((await saved()).revision).toBe(before.revision);
});
