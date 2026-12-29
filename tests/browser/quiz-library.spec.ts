import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import type { QuizDraft } from '../../src/lib/domain/quiz-content.js';
import { studentRosterMarker } from '../../src/lib/domain/roster-import.js';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { quizDrafts, teachingContexts } from '../../src/lib/server/db/schema.js';
import type { NativeQuizFixture } from '../../src/lib/server/db/testing/quiz-fixtures.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('quiz filters survive Back and reset from an empty list on a narrow screen', async ({ app, page }) => {
	page.setDefaultTimeout(16000);
	const source = await app.call<NativeQuizFixture>('native-quiz');
	await activate(page, app);
	await page.setViewportSize({ width: 320, height: 400 });
	await page.goto(app.origin + '/enseignant/quiz');
	const search = page.getByRole('searchbox', { name: 'Rechercher' });
	const year = page.getByRole('combobox', { name: 'Année', exact: true });
	await expect(page.getByRole('button', { name: 'Rechercher dans Campus' })).toBeEnabled();
	const active = page.getByRole('tab', { name: 'Actifs' });
	await active.click();
	await expect(active).toHaveAttribute('aria-selected', 'true');
	await year.selectOption({ index: 1 });
	await expect(year).not.toHaveValue('');
	await search.fill(source.content.title);
	const row = page.locator('#quiz-' + source.quizId);
	await row.getByRole('link', { name: /Consulter/ }).click();
	await expect(page).toHaveURL(/\/modules\/.+\/quiz\?/);
	await page.goBack();
	await expect(search).toHaveValue(source.content.title);
	await expect(active).toHaveAttribute('aria-selected', 'true');
	await expect(year).not.toHaveValue('');
	await search.fill('NO_MATCH_QUIZ');
	await expect(page.getByRole('status')).toContainText('0 quiz affiché');
	await page.getByRole('button', { name: 'Réinitialiser les filtres' }).press('Enter');
	await expect(search).toBeFocused();
	await expect(search).toHaveValue('');
	await expect(page.getByRole('tab', { name: 'Tous' })).toHaveAttribute('aria-selected', 'true');
	await expect(year).toHaveValue('');
	await page.locator('html').evaluate((root) => (root.style.fontSize = '200%'));
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
	const duplicate = row.getByRole('button', { name: /Dupliquer/ });
	await duplicate.press('Enter');
	const dialog = page.getByRole('dialog', { name: 'Dupliquer le quiz' });
	await expect(dialog).toBeInViewport({ ratio: 1 });
	await expect(dialog.getByRole('combobox')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(duplicate).toBeFocused();
});

test('copies questions across the library, saves without a lesson and opens after choosing a grading line', async ({
	app,
	page
}) => {
	page.setDefaultTimeout(16000);
	const source = await app.call<NativeQuizFixture>('native-quiz');
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/quiz');
	const row = page.locator('#quiz-' + source.quizId);
	const copy = page.getByRole('dialog', { name: 'Dupliquer le quiz' });
	await expect(async () => {
		await row.getByRole('button', { name: /Dupliquer/ }).click();
		await expect(copy).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	await copy.getByLabel('Cours de destination').selectOption(source.contextId);
	await copy.getByRole('link', { name: 'Préparer les questions' }).click();
	const parameters = page.getByRole('button', { name: 'Paramètres', exact: true });
	const settings = page.getByRole('dialog', { name: 'Paramètres du quiz' });
	const title = settings.getByLabel('Titre du quiz');
	const status = page.getByRole('status').filter({ hasText: /^Enregistré$/ });
	const index = page.getByRole('navigation', { name: 'Index des questions' });
	const picker = page.getByRole('combobox', { name: 'Question à consulter' });
	const preview = page.getByRole('region', { name: 'Aperçu de la question' });
	const controls = page.locator('.quiz-composer :is(h1, [role="status"], button, select):visible');
	for (const text of ['W'.repeat(60), 'W'.repeat(199), 'W'.repeat(200), 'W'.repeat(201), 'Questions réutilisées']) {
		const expectedTitle = text.slice(0, 200);
		await parameters.click();
		await expect(title).toHaveAttribute('maxlength', '200');
		await title.fill(text);
		await expect(title).toHaveValue(expectedTitle);
		await page.keyboard.press('Escape');
		await expect(settings).toBeHidden();
		await expect(page.getByRole('heading', { name: expectedTitle, exact: true })).toBeVisible();
		await expect(status).toBeVisible();
		for (const width of [320, 390, 768, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			await expect(width === 1440 ? index : picker).toBeVisible();
			await expect
				.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
				.toBeLessThanOrEqual(0);
			const outside = await controls.evaluateAll((elements) =>
				elements
					.filter((element) => {
						const { left, right } = element.getBoundingClientRect();
						return left < 0 || right > innerWidth;
					})
					.map((element) => element.textContent)
			);
			expect(outside).toEqual([]);
			if (width === 1440) {
				const list = await index.boundingBox();
				expect(list!.x + list!.width).toBeLessThanOrEqual((await preview.boundingBox())!.x);
			}
		}
	}
	await expect(page).toHaveURL(/[?&]quiz=[\da-f-]+/u);
	const viewport = page.viewportSize()!;
	await page.setViewportSize({ width: 320, height: 400 });
	await page.locator('html').evaluate((root) => (root.style.fontSize = '200%'));
	await page.getByRole('button', { name: 'Modifier la question 1', exact: true }).press('Enter');
	const question = page.getByRole('dialog', { name: 'Question 1', exact: true });
	const type = question.getByRole('combobox', { name: 'Type de question' });
	await expect(type).toBeFocused();
	await expect(type).toBeInViewport({ ratio: 1 });
	expect(await question.evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0);
	await page.keyboard.press('Escape');
	await expect(question).toBeHidden();
	await page.locator('html').evaluate((root) => root.style.removeProperty('font-size'));
	await page.setViewportSize(viewport);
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

test('a teacher can consult questions and answers from a closed year in the library', async ({ app, page }) => {
	await activate(page, app);
	const quiz = await app.call<NativeQuizFixture>('native-quiz');
	quiz.content.title = 'W'.repeat(200);
	quiz.content.questions[0].code += ' // ' + 'W'.repeat(350);
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		await db.update(quizDrafts).set({ content: quiz.content }).where(eq(quizDrafts.id, quiz.quizId));
		await db
			.update(teachingContexts)
			.set({ archivedAt: new Date(), academicYear: '2019-2020' })
			.where(eq(teachingContexts.id, quiz.contextId));
	} finally {
		client.close();
	}
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(app.origin + '/enseignant/quiz');
	const row = page.locator('#quiz-' + quiz.quizId);
	const reading = page.getByRole('dialog', { name: quiz.content.title, exact: true });
	const consult = row.getByRole('button', { name: 'Consulter ' + quiz.content.title, exact: true });
	const close = reading.getByRole('button', { name: 'Fermer la fenêtre' });
	const overflow = () => reading.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth);
	const release = Promise.withResolvers<void>();
	await page.route(
		app.origin + '/api/teaching/quizzes/' + quiz.quizId,
		async (route) => {
			await release.promise;
			await route.fulfill({ status: 503 });
		},
		{ times: 1 }
	);
	await expect(async () => {
		await page.getByRole('tab', { name: 'Archivés', exact: true }).click();
		await page.getByRole('combobox', { name: 'Année', exact: true }).selectOption('2019-2020');
		await consult.click();
		await expect(reading).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	await expect(reading.getByRole('status')).toHaveText('Chargement des questions…');
	expect(await overflow()).toBe(0);
	release.resolve();
	await expect(reading.getByRole('alert')).toHaveText('Les questions sont indisponibles.');
	expect(await overflow()).toBe(0);
	await reading.getByRole('button', { name: 'Réessayer' }).click();
	await expect(reading.getByText(quiz.content.questions[0].prompt, { exact: true })).toBeVisible();
	const first = quiz.content.questions[0];
	for (const option of first.options) {
		const item = reading.getByText(option.text, { exact: true }).first().locator('..');
		if (first.correctOptionIds.includes(option.id)) await expect(item).toContainText('Bonne réponse');
	}
	await expect(reading.getByRole('button', { name: /Enregistrer/ })).toHaveCount(0);
	await expect(reading).toHaveAccessibleDescription(/2019-2020 · Lecture seule/);
	const code = reading.getByRole('region', { name: 'Code de la question 1' });
	await expect(code).toHaveText(first.code);
	await expect(code.getByText('const', { exact: true })).toBeVisible();
	for (const width of [320, 390, 768, 1440, 667]) {
		await page.setViewportSize({ width, height: width === 667 ? 320 : 844 });
		expect(await overflow()).toBe(0);
		const title = await reading.getByRole('heading', { name: quiz.content.title }).boundingBox();
		expect(title!.x + title!.width).toBeLessThanOrEqual((await close.boundingBox())!.x);
		const scroll = await code.evaluate((pre) => {
			pre.scrollLeft = pre.scrollWidth;
			return pre.scrollLeft;
		});
		expect(scroll).toBeGreaterThan(0);
	}
	await reading.getByRole('button', { name: 'Fermer', exact: true }).click();
	await expect(reading).toBeHidden();
	await consult.click();
	await close.click();
	await expect(reading).toBeHidden();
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
	const distribution = page.getByRole('dialog', { name: 'Codes individuels', exact: true });
	const showCodes = page.getByRole('button', { name: 'Afficher les codes individuels', exact: true });
	await expect(async () => {
		await showCodes.click();
		await expect(distribution).toBeVisible({ timeout: 500 });
	}).toPass({ timeout: 20000 });
	await expect(distribution.getByRole('listitem')).toHaveCount(source.roster.length);
	await expect(distribution.getByRole('heading', { name: 'Codes individuels' })).toBeInViewport({ ratio: 1 });
	await page.screenshot({ path: info.outputPath('quiz-private-codes.png') });
	const search = distribution.getByRole('searchbox', { name: 'Rechercher un étudiant' });
	await search.fill('Introuvable');
	await expect(distribution.getByText('Aucun étudiant pour cette recherche.')).toBeVisible();
	await distribution.getByRole('button', { name: 'Effacer la recherche' }).click();
	await expect(search).toBeFocused();
	await expect(search).toHaveValue('');
	const person = source.roster.at(-1)!;
	await search.fill(studentRosterMarker(person.id).toLowerCase());
	await expect(distribution.getByRole('listitem')).toHaveCount(1);
	await expect(distribution.getByRole('listitem')).toContainText(person.name);
	await page.evaluate(() => {
		let attempts = 0;
		Object.defineProperty(navigator.clipboard, 'writeText', {
			value: async () => {
				if (++attempts === 2) throw new DOMException('Clipboard is unavailable', 'NotAllowedError');
			}
		});
	});
	const personalLink = distribution.getByRole('listitem').getByRole('button');
	const width = await personalLink.evaluate((e) => e.getBoundingClientRect().width);
	await personalLink.click();
	await expect(personalLink).toHaveText('Copié');
	await expect(personalLink).toBeFocused();
	expect(await personalLink.evaluate((e) => e.getBoundingClientRect().width)).toBe(width);
	await personalLink.click();
	await expect(distribution.getByRole('listitem').getByRole('alert')).toContainText('Copie impossible');
	await expect(personalLink).toContainText('Copier le lien');
	await personalLink.click();
	await expect(distribution.getByRole('alert')).toHaveCount(0);
	await expect(personalLink).toHaveText('Copié');
	await search.blur();
	await page.keyboard.press('Escape');
	await expect(showCodes).toBeFocused();
	const viewport = page.viewportSize()!;
	await page.setViewportSize({ width: 320, height: 400 });
	await page.locator('html').evaluate((root) => (root.style.fontSize = '200%'));
	await showCodes.press('Enter');
	const lastCopy = distribution.getByRole('button', { name: /Copier le lien/ }).last();
	await expect(search).toHaveValue('');
	await expect(distribution.getByRole('listitem')).toHaveCount(source.roster.length);
	const close = distribution.getByRole('button', { name: 'Fermer', exact: true });
	await close.press('Shift+Tab');
	await expect(lastCopy).toBeFocused();
	await expect(lastCopy).toBeInViewport({ ratio: 1 });
	await close.click();
	await expect(showCodes).toBeFocused();
	await page.locator('html').evaluate((root) => root.style.removeProperty('font-size'));
	await page.setViewportSize(viewport);
	const rosterSearch = page.getByRole('searchbox', { name: 'Rechercher un étudiant' });
	await rosterSearch.fill(source.roster[0].name);
	const table = page.getByRole('table', { name: /Suivi individuel/ });
	await expect(table.getByText(source.roster[0].name, { exact: true })).toBeVisible();
	await expect(table.getByText(source.roster[1].name, { exact: true })).toHaveCount(0);
	await rosterSearch.clear();
	const rosterFilter = page.getByRole('combobox', { name: 'Suivi des étudiants', exact: true });
	await rosterFilter.selectOption('ready');
	await expect(table.getByText(/Aucun étudiant ne correspond/)).toBeVisible();
	await rosterSearch.fill('Introuvable');
	await table.getByRole('button', { name: 'Réinitialiser les filtres' }).click();
	await expect(rosterSearch).toBeFocused();
	await expect(rosterSearch).toHaveValue('');
	await expect(rosterFilter).toHaveValue('');
	await expect(table.getByText(source.roster[0].name, { exact: true })).toBeVisible();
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

test('the quiz library restores the room link when an archived year reopens', async ({ app, page }) => {
	await activate(page, app);
	const quiz = await app.call<NativeQuizFixture>('native-quiz');
	const opened = await page.request.post(app.origin + '/api/teaching/quizzes/' + quiz.quizId + '/rooms', {
		headers: { Origin: app.origin },
		data: { id: quiz.runId, quizId: quiz.quizId, expectedQuizRevision: quiz.quizRevision }
	});
	expect(opened.status()).toBe(200);
	await page.goto(app.origin + '/enseignant/quiz/' + quiz.runId);
	const abandon = { name: 'Abandonner la salle', exact: true };
	await expect(page.getByRole('button', { name: 'Rechercher dans Campus' })).toBeEnabled();
	await page.getByRole('button', abandon).click();
	await page.getByRole('alertdialog').getByRole('button', abandon).click();
	await expect(page.getByRole('heading', { name: 'Salle abandonnée', exact: true })).toBeVisible();
	const room = '/enseignant/quiz/' + quiz.runId;
	const library = app.origin + '/enseignant/quiz';
	const row = page.locator('#quiz-' + quiz.quizId);
	const results = row.getByRole('link', { name: 'Voir les résultats de ' + quiz.content.title, exact: true });
	await page.goto(library);
	await expect(results).toHaveAttribute('href', room);
	const annual = app.origin + '/enseignant/classes/annees?annee=2026-2027';
	await page.goto(annual);
	await page.getByRole('button', { name: 'Archiver sans supprimer', exact: true }).click();
	await page.getByRole('button', { name: 'Archiver 2026-2027', exact: true }).click();
	const reopen = page.getByRole('button', { name: 'Rouvrir l’année', exact: true });
	await expect(reopen).toBeEnabled();
	await page.goto(library);
	await expect(row.getByRole('button', { name: /Consulter/ })).toBeVisible();
	await expect(results).toHaveCount(0);
	await expect(row).toContainText('Salle indisponible');
	await page.goto(annual);
	await reopen.click();
	await expect(page.getByText('Année active', { exact: true })).toBeVisible();
	await page.goto(library);
	await expect(results).toHaveAttribute('href', room);
	await results.click();
	await expect(page.getByRole('heading', { name: 'Salle abandonnée', exact: true })).toBeVisible();
});
