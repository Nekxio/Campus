import { personalQuizCode } from './support/quiz-admission.js';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { quizGradeReports, quizRuns, students } from '../../src/lib/server/db/schema.js';
import { quizRosterLimit } from '../../src/lib/domain/quiz-session.js';
import { studentRosterMarker } from '../../src/lib/domain/roster-import.js';
import { readFormActionCommand, fulfillFormAction } from './support/form-actions.js';
import type { Locator, Page } from '@playwright/test';
import type { QuizArchive, QuizDraft, QuizDraftWrite } from '../../src/lib/domain/quiz-content.js';
import type { NativeQuizFixture } from '../../src/lib/server/db/testing/quiz-fixtures.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

const readyWorkspace = async (page: Page) => {
	const mobile = (page.viewportSize()?.width ?? 1440) < 768;
	await expect(async () => {
		await page
			.getByRole('button', {
				name: mobile ? 'Ouvrir la navigation' : 'Choisir le thème',
				exact: true
			})
			.click();
		await expect(
			mobile
				? page
						.getByRole('navigation', { name: 'Navigation principale', exact: true })
						.getByRole('link', { name: 'Notation', exact: true })
				: page.getByRole('menuitemradio', { name: 'Thème système', exact: true })
		).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	await page.keyboard.press('Escape');
	if (mobile) await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCount(0);
};

test.beforeEach(async ({ page }, info) => {
	page.on('pageerror', (error) => {
		void info.attach('teacher-quiz-client-error', { body: error.stack ?? error.message });
	});
});

test('reviews attendance and the exact invitation recipients in the lobby dialog @mobile', async ({ app, page }) => {
	await activate(page, app);
	const quiz = await app.call<NativeQuizFixture>('native-quiz');
	const [first, second] = app.ids.students;
	const consentId = crypto.randomUUID();
	const participants = [
		{
			id: first,
			name: 'Aline Moreau',
			homonym: false,
			joined: false,
			email: 'aline@example.test',
			suppressed: false,
			consentId
		},
		{
			id: second,
			name: 'Bastien Petit',
			homonym: false,
			joined: false,
			email: 'bastien@example.test',
			suppressed: false,
			consentId: crypto.randomUUID()
		}
	];
	let roomParticipants: typeof participants = [];
	const submitted: unknown[] = [];
	const refreshStarted = Promise.withResolvers<void>();
	const releaseRefresh = Promise.withResolvers<void>();
	let holdRefresh = false;
	let refreshes = 0;
	let deliveries: { studentId: string; state: string }[] = [];
	await page.route('**/quiz-email', async (route) => {
		if (route.request().method() === 'POST') {
			submitted.push(route.request().postDataJSON());
			deliveries = [{ studentId: first, state: 'pending' }];
		} else if (holdRefresh) {
			refreshes += 1;
			refreshStarted.resolve();
			await releaseRefresh.promise;
		}
		await route.fulfill({ json: { enabled: true, participants: roomParticipants, deliveries } });
	});
	await page.clock.install();
	await page.goto(`${app.origin}/enseignant/modules/${quiz.moduleId}/quiz?contexte=${quiz.contextId}`);
	await readyWorkspace(page);
	await page.getByRole('button', { name: 'Ouvrir une salle', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Ouvrir la salle', exact: true }).click();
	const access = page.getByRole('group', { name: 'Accès étudiant' });
	const trigger = access.getByRole('button', { name: 'Inviter par e-mail', exact: true });
	await expect(access.getByRole('button', { name: 'Afficher les codes individuels' })).toBeVisible();
	await expect(access.getByRole('button', { name: 'Copier le lien étudiant' })).toBeVisible();
	await expect(access.getByRole('link', { name: 'Ouvrir le quiz étudiant · nouvel onglet' })).toBeVisible();
	await expect(trigger).toHaveText('');
	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Invitations au quiz' });
	const send = dialog.getByRole('button', { name: 'Envoyer les invitations', exact: true });
	await expect(dialog.getByText('Aucune adresse rattachée pour les invitations.', { exact: false })).toBeVisible();
	await expect(dialog.getByRole('checkbox')).toHaveCount(0);
	await expect(send).toBeDisabled();
	roomParticipants = participants;
	await page.clock.runFor(5000);
	await expect(dialog.getByRole('checkbox', { name: /^Aline Moreau/ })).toBeChecked();
	await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
	await expect(trigger).toBeFocused();
	expect(submitted).toEqual([]);
	await trigger.click();
	await dialog.getByRole('checkbox', { name: /^Bastien Petit/ }).uncheck();
	await expect(dialog.getByRole('checkbox')).toHaveCount(participants.length);
	await expect(send).toBeEnabled();
	await expect(dialog.getByText('1 invitation à envoyer.', { exact: false })).toBeVisible();
	await send.click();
	await expect(dialog.getByText('En file d’envoi', { exact: false })).toBeVisible();
	expect(submitted).toEqual([{ students: [{ studentId: first, consentId }] }]);
	holdRefresh = true;
	try {
		await page.clock.runFor(5000);
		await refreshStarted.promise;
		await page.clock.runFor(5000);
		expect(refreshes).toBe(1);
	} finally {
		releaseRefresh.resolve();
	}
});

test('abandons a waiting room only after confirmation', async ({ app, page }) => {
	await activate(page, app);
	const quiz = await app.call<NativeQuizFixture>('native-quiz');
	await page.goto(`${app.origin}/enseignant/modules/${quiz.moduleId}/quiz?contexte=${quiz.contextId}`);
	await readyWorkspace(page);
	await page.getByRole('button', { name: 'Ouvrir une salle', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Ouvrir la salle', exact: true }).click();
	const controls = page.getByRole('region', { name: 'Contexte et commandes du quiz' });
	await expect(controls.getByRole('button', { name: 'Démarrer avec ces étudiants' })).toBeDisabled();
	const abandon = controls.getByRole('button', { name: 'Abandonner la salle', exact: true });
	await abandon.click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog.getByText('Aucune note ni absence ne sera enregistrée.', { exact: false })).toBeVisible();
	await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
	await expect(abandon).toBeVisible();
	await abandon.click();
	await dialog.getByRole('button', { name: 'Abandonner la salle', exact: true }).click();
	await expect(page.getByText('Aucune note ni absence enregistrée.', { exact: true })).toBeVisible();
	await expect(abandon).toHaveCount(0);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Salle abandonnée', exact: true })).toBeVisible();
});

test('recovers a legacy lobby indexed with an oversized roster before the room initialized', async ({ app, page }) => {
	await activate(page, app);
	const quiz = await app.call<NativeQuizFixture>('native-quiz');
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	const db = createDatabase(client);
	try {
		await db.insert(quizRuns).values({
			id: quiz.runId,
			quizId: quiz.quizId,
			contextId: quiz.contextId,
			teacherId: app.ids.teacher,
			quizRevision: quiz.quizRevision,
			openingFingerprint: 'legacy-opening',
			shuffleSeed: 'legacy-shuffle-seed',
			gradeBaselines: Array.from({ length: quizRosterLimit + 1 }, (_, index) => ({
				studentId: crypto.randomUUID(),
				name: `Fictional student ${index + 1}`,
				correctionRevision: 0,
				requestId: crypto.randomUUID()
			}))
		});
		const workspace = `${app.origin}/enseignant/modules/${quiz.moduleId}/quiz?contexte=${quiz.contextId}`;
		const indexedRoom = () => db.select().from(quizRuns).where(eq(quizRuns.id, quiz.runId)).get();
		await page.goto(workspace);
		await readyWorkspace(page);
		await page.getByRole('link', { name: 'Piloter la salle', exact: true }).click();
		await expect(page.getByText('Cette salle n’a pas pu être ouverte.', { exact: false })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Copier le lien étudiant', exact: true })).toBeHidden();
		const controls = page.getByRole('region', { name: 'Contexte et commandes du quiz' });
		await expect(controls.getByRole('button', { name: 'Démarrer avec ces étudiants' })).toBeDisabled();
		const abandon = controls.getByRole('button', { name: 'Abandonner la salle', exact: true });
		await abandon.click();
		const dialog = page.getByRole('alertdialog');
		await expect(dialog.getByText('Aucune note ni absence ne sera enregistrée.', { exact: false })).toBeVisible();
		await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
		expect(await indexedRoom()).toMatchObject({ status: 'lobby' });
		await abandon.click();
		await dialog.getByRole('button', { name: 'Abandonner la salle', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Salle abandonnée', exact: true })).toBeVisible();
		await page.reload();
		await expect(page.getByText('Aucune note ni absence enregistrée.', { exact: true })).toBeVisible();
		expect(await indexedRoom()).toMatchObject({ status: 'closed', gradeBaselines: [] });
		expect(await db.select().from(quizGradeReports).where(eq(quizGradeReports.runId, quiz.runId))).toEqual([]);
		await page.goto(workspace);
		await readyWorkspace(page);
		const reopen = page.getByRole('link', { name: 'Ouvrir une salle', exact: true });
		await expect(reopen).toBeVisible();
		await reopen.click();
		const newRoom = page.getByRole('dialog', { name: 'Nouvelle salle', exact: true });
		await newRoom.getByRole('checkbox', { name: `${quiz.roster[0].name} · repère` }).check();
		await newRoom.getByRole('button', { name: 'Créer la salle', exact: true }).click();
		await expect(page).toHaveURL(new RegExp(`/enseignant/quiz/(?!${quiz.runId})[a-f0-9-]{36}$`));
		await expect(page.getByRole('heading', { name: 'Admission', exact: true })).toBeVisible();
	} finally {
		client.close();
	}
});

test('the teacher archives and restores a quiz with one retryable decision and keeps its history accessible', async ({
	app,
	page,
	request
}) => {
	await activate(page, app);
	const fixture = await app.call<NativeQuizFixture>('native-quiz');
	await page.goto(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?contexte=${fixture.contextId}`);
	await readyWorkspace(page);
	const commands: QuizArchive[] = [];
	await page.route(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?/setArchive`, async (route) => {
		commands.push(await readFormActionCommand<QuizArchive>(route.request()));
		if (commands.length !== 1) return route.continue();
		const response = await route.fetch();
		expect(response.status()).toBe(200);
		await route.abort('failed');
	});
	const row = page.getByRole('row').filter({ hasText: fixture.content.title });
	await row.getByRole('button', { name: `Archiver ${fixture.content.title}`, exact: true }).click();
	const retry = row.getByRole('button', { name: /Réessayer l’archivage/ });
	await expect(retry).toBeFocused();
	await page.setViewportSize({ width: 320, height: 568 });
	await retry.press('Enter');
	await expect(row.getByText('Archivé', { exact: true }).filter({ visible: true })).toBeVisible();
	await expect(row.getByRole('button', { name: 'Ouvrir une salle' })).toHaveCount(0);
	await expect(row.getByRole('button', { name: `Consulter ${fixture.content.title}`, exact: true })).toBeEnabled();
	expect(commands[1]).toEqual(commands[0]);
	const publicUrl = `${app.origin}/api/quizzes/${fixture.contextId}`;
	expect(await (await request.get(publicUrl)).json()).not.toContainEqual(
		expect.objectContaining({ id: fixture.quizId })
	);
	const restore = row.getByRole('button', { name: `Restaurer ${fixture.content.title}`, exact: true });
	await expect(restore).toBeFocused();
	await expect(restore).toBeInViewport({ ratio: 1 });
	await restore.click();
	await expect(row.getByRole('button', { name: `Archiver ${fixture.content.title}`, exact: true })).toBeFocused();
	await expect(row.getByRole('button', { name: 'Ouvrir une salle' })).toBeEnabled();
	expect(await (await request.get(publicUrl)).json()).toContainEqual(expect.objectContaining({ id: fixture.quizId }));
});

test('teacher quiz editor preserves later edits, retries the exact save and keeps a conflict draft', async ({
	app,
	page,
	context
}, info) => {
	page.setDefaultTimeout(20000);
	await activate(page, app);
	const fixture = await app.call<NativeQuizFixture>('native-quiz');
	await page.goto(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?contexte=${fixture.contextId}`);
	await expect(page.getByRole('heading', { name: 'Quiz', exact: true })).toBeVisible();
	await readyWorkspace(page);
	const editQuiz = page.getByRole('button', {
		name: `Modifier ${fixture.content.title}`,
		exact: true
	});
	await expect(editQuiz).toHaveText('');
	await expect(page.getByRole('button', { name: 'Ouvrir une salle', exact: true })).toHaveText('Ouvrir une salle');
	await editQuiz.hover();
	await expect(page.getByRole('tooltip', { name: 'Modifier' })).toBeVisible();
	await editQuiz.click();
	const preview = page.getByRole('region', { name: 'Code de la question 1' });
	await expect(preview.locator('code')).toHaveText(fixture.content.questions[0].code);
	await expect(preview.getByText('const', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Paramètres', exact: true }).click();
	const sheet = page.getByRole('dialog', { name: 'Paramètres du quiz', exact: true });
	const title = sheet.getByLabel('Titre du quiz', { exact: true });
	const duration = sheet.getByLabel('Durée du quiz', { exact: true });
	await expect(duration).toHaveValue('10:00');
	expect((await duration.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await sheet.getByRole('button', { name: 'Ajouter 30 secondes', exact: true }).click();
	await expect(duration).toHaveValue('10:30');
	await sheet.getByRole('button', { name: 'Retirer 30 secondes', exact: true }).click();
	await expect(duration).toHaveValue('10:00');
	await duration.fill('0:30');
	await expect(sheet.getByRole('button', { name: 'Retirer 30 secondes', exact: true })).toBeDisabled();
	await duration.fill('240:00');
	await expect(sheet.getByRole('button', { name: 'Ajouter 30 secondes', exact: true })).toBeDisabled();
	await duration.fill('1:15');
	await sheet.getByRole('button', { name: 'Enregistrer le quiz', exact: true }).click();
	await expect(
		sheet.getByText('Choisissez une durée de 0:30 à 240:00, par pas de 30 secondes.', { exact: true })
	).toBeVisible();
	await duration.fill('1:30');
	await expect(duration).not.toHaveAttribute('aria-invalid', 'true');
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await title.fill('Quiz enregistré après coupure');
	const commands: QuizDraftWrite[] = [];
	let lost = false;
	let conflict = false;
	await page.route(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?/saveQuiz`, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		commands.push(await readFormActionCommand<QuizDraftWrite>(route.request()));
		if (conflict) return fulfillFormAction(route, { status: 409, message: 'Version modifiée dans une autre fenêtre.' });
		if (lost) return route.continue();
		lost = true;
		const response = await route.fetch();
		expect(response.status()).toBe(200);
		await route.abort('failed');
	});
	await sheet.getByRole('button', { name: 'Enregistrer le quiz', exact: true }).click();
	await expect.poll(() => commands.length).toBe(1);
	await expect(sheet.getByRole('button', { name: 'Réessayer l’enregistrement', exact: true })).toBeEnabled();
	await title.fill('Modification suivante conservée');
	await sheet.getByRole('button', { name: 'Réessayer l’enregistrement', exact: true }).click();
	await expect.poll(() => commands.length).toBe(2);
	expect(commands[0].content.durationSeconds).toBe(90);
	expect(commands[1]).toEqual(commands[0]);
	await expect(title).toHaveValue('Modification suivante conservée');
	const saved = (await (
		await context.request.get(`${app.origin}/api/teaching/quizzes/${fixture.quizId}`)
	).json()) as QuizDraft;
	expect(saved.content.title).toBe('Quiz enregistré après coupure');
	await sheet.getByRole('button', { name: 'Enregistrer le quiz', exact: true }).click();
	await expect.poll(() => commands.length).toBe(3);
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
	await expect(page.getByRole('heading', { name: 'Modification suivante conservée', exact: true })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Enregistré' })).toBeVisible();
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await page.getByRole('button', { name: 'Modifier la question 1', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'Question 1', exact: true })).toBeVisible();
	const current = page.getByRole('dialog', { name: 'Question 1', exact: true });
	await expect(current.getByRole('radio', { name: 'Première option' })).toBeChecked();
	const type = current.getByRole('combobox', { name: 'Type de question' });
	await type.selectOption('true_false');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Annuler' }).click();
	await expect(type).toHaveValue('single');
	await expect(current.getByRole('radio', { name: 'Première option' })).toBeChecked();
	await expect(page.getByLabel('Extrait de code (optionnel)', { exact: true })).toHaveValue(
		fixture.content.questions[0].code
	);
	await page.getByLabel('Extrait de code (optionnel)', { exact: true }).scrollIntoViewIfNeeded();
	await page.keyboard.press('Escape');
	conflict = true;
	await page.getByRole('button', { name: 'Paramètres', exact: true }).click();
	await title.fill('Saisie à conserver après conflit');
	await duration.fill('2:00');
	await sheet.getByRole('button', { name: 'Enregistrer le quiz', exact: true }).click();
	await expect.poll(() => commands.length).toBe(4);
	await expect(title).toHaveValue('Saisie à conserver après conflit');
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
	await expect(
		page.getByRole('alert').getByText('Version modifiée dans une autre fenêtre.', { exact: true })
	).toBeVisible();
	await page.getByRole('button', { name: 'Recharger la version enregistrée', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Saisie à conserver après conflit', exact: true })).toBeVisible();
	await expect(page.getByRole('alertdialog')).toBeHidden();
	if (info.project.name === 'mobile') {
		await page.evaluate(async () => {
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
			await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
		});
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
		await expect
			.poll(() => page.locator('.teacher-header').evaluate((element) => element.getBoundingClientRect().top))
			.toBe(0);
		await expect(
			page.getByRole('alert').getByText('Version modifiée dans une autre fenêtre.', { exact: true })
		).toBeInViewport({ ratio: 1 });
		expect(
			await page.locator('.skip-link').evaluate((element) => element.getBoundingClientRect().bottom)
		).toBeLessThanOrEqual(0);
	}
	await page.getByRole('button', { name: 'Recharger la version enregistrée', exact: true }).click();
	await page
		.getByRole('alertdialog')
		.getByRole('button', { name: 'Recharger la version enregistrée', exact: true })
		.click();
	await expect(page.getByRole('alertdialog')).toBeHidden();
	await expect(page.getByRole('heading', { name: 'Modification suivante conservée', exact: true })).toBeVisible();
	await expect(
		page.getByRole('alert').getByText('Version modifiée dans une autre fenêtre.', { exact: true })
	).toHaveCount(0);
	await page.getByRole('button', { name: 'Paramètres', exact: true }).click();
	await expect(duration).toHaveValue('1:30');
	await page.keyboard.press('Escape');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('teacher opens and operates a real durable room through authenticated HTTP while the roster updates live @mobile', async ({
	app,
	browser,
	page,
	context
}, info) => {
	page.setDefaultTimeout(20000);
	await activate(page, app);
	const fixture = await app.call<NativeQuizFixture>('native-quiz');
	await page.goto(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?contexte=${fixture.contextId}`);
	await readyWorkspace(page);
	if (info.project.name === 'mobile') {
		const entry = page.getByRole('row').filter({ hasText: fixture.content.title });
		await expect(entry.getByRole('button', { name: `Modifier ${fixture.content.title}`, exact: true })).toBeInViewport({
			ratio: 1
		});
		await expect(entry.getByRole('button', { name: 'Ouvrir une salle', exact: true })).toBeInViewport({
			ratio: 1
		});
		expect(
			await page
				.locator('[data-slot="table-container"]')
				.evaluate((element) => element.scrollWidth <= element.clientWidth)
		).toBe(true);
	}
	const opening = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/enseignant/modules/${fixture.moduleId}/quiz?/openRoom`) &&
			response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Ouvrir une salle', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Ouvrir la salle', exact: true }).click();
	const opened = await opening;
	expect(opened.status(), await opened.text()).toBe(200);
	await expect(page).toHaveURL(new RegExp(`/enseignant/quiz/[a-f0-9-]{36}$`));
	await expect(page.getByRole('heading', { name: fixture.content.title, exact: true })).toBeVisible();
	const roomViewport = page.viewportSize()!;
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: roomViewport.height });
	const participation = page.getByRole('button', { name: 'Données de participation', exact: true });
	const rosterTop = () =>
		page
			.getByRole('heading', { name: 'Participants', exact: true })
			.evaluate((element) => (element as HTMLElement).offsetTop);
	await expect(participation).toHaveAttribute('aria-haspopup', 'dialog');
	await participation.scrollIntoViewIfNeeded();
	const beforeNotice = await rosterTop();
	await participation.focus();
	await participation.press('Enter');
	const notice = page.getByRole('dialog', { name: 'Données de participation', exact: true });
	await expect(notice.getByRole('link', { name: /Protection des données/ })).toBeInViewport();
	expect(Math.abs((await rosterTop()) - beforeNotice)).toBeLessThanOrEqual(1);
	await page.screenshot({ path: info.outputPath('quiz-participation-notice.png') });
	await page.keyboard.press('Escape');
	await expect(notice).toBeHidden();
	await expect(participation).toBeFocused();
	await page.setViewportSize(roomViewport);
	const runId = new URL(page.url()).pathname.split('/').at(-1)!;
	const commands: string[] = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url() === `${app.origin}/api/teaching/quiz-rooms/${runId}`)
			commands.push(request.postDataJSON().type);
	});
	const checkDecision = async (trigger: Locator, target: string, label: string, consequence: string) => {
		if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 568 });
		const dialog = page.getByRole('alertdialog');
		const cancel = dialog.getByRole('button', { name: 'Annuler', exact: true });
		const action = dialog.getByRole('button', { name: label, exact: true });
		const before = commands.length;
		for (const key of ['Escape', 'Enter']) {
			await trigger.press('Enter');
			await expect(cancel).toBeFocused();
			await expect(cancel).toBeInViewport({ ratio: 1 });
			await expect(dialog.getByRole('heading')).toContainText(target);
			await expect(dialog.getByRole('heading')).toBeInViewport({ ratio: 1 });
			await expect(dialog.getByText(consequence, { exact: false })).toBeInViewport({ ratio: 1 });
			await expect(action).toHaveText(label);
			await expect(action).toBeInViewport({ ratio: 1 });
			expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
			if (key === 'Escape') {
				await page.keyboard.press('Tab');
				await expect(action).toBeFocused();
			}
			await page.keyboard.press(key);
			await expect(dialog).toHaveCount(0);
			await expect(trigger).toBeFocused();
			expect(commands).toHaveLength(before);
		}
		if (info.project.name === 'mobile') await page.setViewportSize(roomViewport);
	};
	await checkDecision(
		page.getByRole('button', { name: 'Abandonner la salle', exact: true }),
		fixture.content.title,
		'Abandonner la salle',
		'Aucune note ni absence ne sera enregistrée.'
	);
	const roomUrl = `${app.origin}/api/quizzes/${fixture.contextId}/rooms/${runId}`;
	const start = page.getByRole('button', { name: 'Démarrer avec ces étudiants', exact: true });
	await expect(start).toBeDisabled();
	const admission = {
		headers: { Origin: app.origin },
		data: {
			code: await personalQuizCode(context.request, app.origin, runId, fixture.roster[0].id),
			fullscreenConfirmed: true
		}
	};
	const prepared = await context.request.put(roomUrl, admission);
	expect(prepared.status()).toBe(200);
	const joined = await context.request.post(roomUrl, admission);
	expect(joined.status()).toBe(200);
	const second = await browser.newContext();
	try {
		const secondAdmission = {
			...admission,
			data: {
				...admission.data,
				code: await personalQuizCode(context.request, app.origin, runId, fixture.roster[1].id)
			}
		};
		expect((await second.request.put(roomUrl, secondAdmission)).status()).toBe(200);
		expect((await second.request.post(roomUrl, secondAdmission)).status()).toBe(200);
	} finally {
		await second.close();
	}
	await expect(
		page.getByRole('row').filter({ hasText: fixture.roster[0].name }).getByText('Prêt', { exact: true })
	).toBeVisible();
	await expect(
		page.getByRole('row').filter({ hasText: fixture.roster[1].name }).getByText('Prêt', { exact: true })
	).toBeVisible();
	const student = fixture.roster[0].name;
	const openDetail = page.getByRole('button', { name: `Voir le détail de ${student}`, exact: true });
	const detail = page.getByRole('dialog', { name: student, exact: true });
	await openDetail.press('Enter');
	await checkDecision(
		detail.getByRole('button', { name: 'Libérer cette identité' }),
		student,
		'Libérer l’accès',
		'L’ancien code et l’accès actuel seront révoqués.'
	);
	await page.keyboard.press('Escape');
	await expect(detail).toBeHidden();
	await expect(openDetail).toBeFocused();
	await start.click();
	await expect(page.getByRole('button', { name: 'Clôturer le quiz', exact: true })).toBeEnabled();
	await expect(
		page.getByRole('row').filter({ hasText: fixture.roster[0].name }).getByText('En cours', { exact: true })
	).toBeVisible();
	await expect(
		page.getByRole('row').filter({ hasText: fixture.roster[1].name }).getByText('En cours', { exact: true })
	).toBeVisible();
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await page.evaluate(() => window.scrollTo(0, 0));
	await openDetail.click();
	await expect(detail).toBeVisible();
	await expect(detail).toHaveAttribute('aria-modal', info.project.name === 'desktop' ? 'false' : 'true');
	await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCount(info.project.name === 'desktop' ? 0 : 1);
	await checkDecision(
		detail.getByRole('button', { name: 'Autoriser un nouvel appareil' }),
		student,
		'Remplacer l’accès',
		'Les réponses confirmées et le temps restant seront conservés.'
	);
	await checkDecision(
		detail.getByRole('button', { name: 'Interrompre avec zéro' }),
		student,
		'Interrompre avec zéro',
		'recevra zéro pour cette tentative à la clôture.'
	);
	await checkDecision(
		detail.getByRole('button', { name: 'Retirer de la liste attendue' }),
		student,
		'Retirer sans noter',
		'Aucun zéro d’absence ne sera créé.'
	);
	if (info.project.name === 'desktop') {
		const toolbar = page.getByRole('region', {
			name: 'Contexte et commandes du quiz',
			exact: true
		});
		await expect(toolbar).toBeInViewport({ ratio: 1 });
		await expect(toolbar.getByLabel('Temps restant maximal', { exact: true })).toBeInViewport({
			ratio: 1
		});
		await expect(toolbar.getByRole('button', { name: 'Clôturer le quiz', exact: true })).toBeInViewport({ ratio: 1 });
		await page.getByRole('button', { name: 'Clôturer le quiz', exact: true }).click();
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Revenir à la salle', exact: true }).click();
		await expect(page.getByRole('alertdialog')).toBeHidden();
		await expect(detail).toBeVisible();
		const inspectorBounds = await detail.boundingBox();
		const toolbarBounds = await toolbar.boundingBox();
		expect(inspectorBounds!.y).toBeGreaterThanOrEqual(toolbarBounds!.y + toolbarBounds!.height);
		expect(inspectorBounds!.width).toBeLessThanOrEqual(400);
		const roster = page.getByRole('table');
		expect((await roster.boundingBox())!.y).toBeGreaterThanOrEqual(toolbarBounds!.y + toolbarBounds!.height);
		await expect(roster.getByRole('row').first()).toBeInViewport({ ratio: 1 });
		await expect(roster.getByRole('row').nth(1)).toBeInViewport({ ratio: 1 });
	}
	await detail.getByLabel('Temps supplémentaire', { exact: true }).fill('120');
	await detail.getByRole('button', { name: 'Ajouter du temps', exact: true }).click();
	await expect(
		detail.getByText('En secondes. À ajouter : 2 min. Déjà accordé : 2 min.', { exact: true })
	).toBeVisible();
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await page.evaluate(() => window.scrollTo(0, 0));
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	if (info.project.name === 'desktop') {
		const rosterPosition = await page.getByRole('table').boundingBox();
		const nextStudent = page.getByRole('button', {
			name: `Sélectionner ${fixture.roster[1].name}`,
			exact: true
		});
		await nextStudent.click();
		await expect(page.getByRole('dialog', { name: fixture.roster[1].name, exact: true })).toBeVisible();
		expect(await page.getByRole('table').boundingBox()).toEqual(rosterPosition);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toBeHidden();
		await expect(nextStudent).toBeFocused();
	} else {
		await page.keyboard.press('Escape');
		await expect(detail).toBeHidden();
		await expect(
			page.getByRole('button', { name: `Voir le détail de ${fixture.roster[0].name}`, exact: true })
		).toBeFocused();
	}
	const close = page.getByRole('button', { name: 'Clôturer le quiz', exact: true });
	await close.click();
	const balance = page.getByRole('alertdialog');
	const finish = balance.getByRole('button', { name: 'Clôturer et noter' });
	await expect(balance.getByRole('button', { name: 'Revenir à la salle' })).toBeFocused();
	await expect(finish).toBeDisabled();
	await expect(balance.getByRole('combobox')).toHaveCount(12);
	await expect(balance.getByRole('combobox').first()).toHaveValue('');
	await page.keyboard.press('Escape');
	await expect(close).toBeFocused();
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 568 });
	await close.click();
	await expect(balance).toBeVisible();
	await expect(finish).toBeInViewport();
	expect(await balance.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
	await expect(balance.getByRole('combobox').first()).toBeInViewport({ ratio: 0.95 });
	await balance.getByRole('button', { name: /Confirmer les 10 absences/ }).click();
	await expect(finish).toBeDisabled();
	await balance.getByRole('combobox', { name: new RegExp(fixture.roster[0].name) }).selectOption('blank');
	await balance.getByRole('combobox', { name: new RegExp(fixture.roster[1].name) }).selectOption('defer');
	await expect(finish).toBeEnabled();
	await expect(balance.getByRole('status')).toContainText('1 report · 11 zéros confirmés');
	const grades = page.getByRole('link', { name: 'Vérifier les notes', exact: true });
	const releaseClose = Promise.withResolvers<void>();
	await page.route(
		`${app.origin}/api/teaching/quiz-rooms/${runId}`,
		async (route) => {
			const response = await route.fetch();
			await releaseClose.promise;
			await route.fulfill({ response });
		},
		{ times: 1 }
	);
	try {
		await finish.click();
		await expect(page.getByText('Transfert des notes en cours…', { exact: true })).toBeVisible();
		await expect(grades).toBeDisabled();
	} finally {
		releaseClose.resolve();
	}
	await page.setViewportSize(roomViewport);
	await expect(page.getByRole('alertdialog')).toBeHidden();
	expect(commands).toEqual(['start', 'add_time', 'close']);
	await expect(page.getByText('Quiz clôturé', { exact: true }).filter({ visible: true })).toBeVisible();
	await expect(page.getByRole('status', { name: 'Bilan du quiz', exact: true })).toHaveText(
		'1 copie terminée · 10 absents · 1 report'
	);
	await expect(page.getByText(/12 terminés sur 12|En direct/)).toHaveCount(0);
	await expect(page.getByText('11 notes transférées.', { exact: true })).toBeVisible({ timeout: 30000 });
	await expect(grades).toBeEnabled();
	if (info.project.name === 'desktop') {
		// Simulate a crash after the individual reports, before committing the run status.
		const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
		const db = createDatabase(client);
		try {
			await db.update(quizRuns).set({ status: 'running' }).where(eq(quizRuns.id, runId));
			await page.reload();
			await expect(grades).toBeDisabled();
			await readyWorkspace(page);
			await page.getByRole('button', { name: 'Terminer le transfert' }).click();
			await expect(grades).toBeEnabled({ timeout: 30000 });
			await expect(page.getByText('11 notes transférées.', { exact: true })).toBeVisible();
			expect(await db.select().from(quizGradeReports).where(eq(quizGradeReports.runId, runId))).toHaveLength(11);
		} finally {
			client.close();
		}
	}
	await page.getByRole('button', { name: `Voir le détail de ${fixture.roster[0].name}`, exact: true }).click();
	const closedDetail = page.getByRole('dialog', { name: fixture.roster[0].name, exact: true });
	await expect(closedDetail.getByText('Temps restant', { exact: true }).locator('..').locator('dd')).toHaveText(
		'Clôturé'
	);
	await page.keyboard.press('Escape');
	await expect(closedDetail).toBeHidden();
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await page.evaluate(() => window.scrollTo(0, 0));
	const added = await context.request.post(`${app.origin}/api/teaching/classes/${app.ids.currentClass}/students`, {
		headers: { Origin: app.origin },
		data: { kind: 'import', source: 'Maël\nNew student left out', expectedRevision: 1 }
	});
	expect(added.status(), await added.text()).toBe(200);
	const candidatesUrl = `${app.origin}/api/teaching/quiz-rooms/${runId}/candidates`;
	await page.route(candidatesUrl, (route) => route.fulfill({ status: 503, body: 'Unavailable' }), { times: 1 });
	await page.goto(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?contexte=${fixture.contextId}`);
	const reopen = page.getByRole('link', { name: 'Ouvrir une salle', exact: true });
	const results = page.getByRole('link', { name: `Voir les résultats de ${fixture.content.title}`, exact: true });
	await expect(reopen).toBeVisible();
	await expect(results).toHaveText('');
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await results.click();
	await expect(page.getByRole('dialog', { name: 'Nouvelle salle', exact: true })).toHaveCount(0);
	await page.goto(`${app.origin}/enseignant/modules/${fixture.moduleId}/quiz?contexte=${fixture.contextId}`);
	await reopen.click();
	const retake = page.getByRole('dialog', { name: 'Nouvelle salle', exact: true });
	await expect(retake.getByRole('alert')).toContainText('La liste des étudiants est indisponible. Réessayez.');
	await expect(retake.getByRole('button', { name: 'Créer la salle', exact: true })).toBeDisabled();
	await retake.getByRole('button', { name: 'Réessayer', exact: true }).click();
	await expect(retake.getByRole('group', { name: 'Sans note · 2', exact: true })).toBeVisible();
	await expect(retake.getByRole('checkbox', { name: fixture.roster[0].name })).toHaveCount(0);
	await expect(
		retake.getByRole('group', { name: 'Passages reportés · 1' }).getByRole('checkbox', { name: fixture.roster[1].name })
	).toBeVisible();
	await retake.getByRole('checkbox', { name: 'Maël · repère' }).check();
	await retake.getByRole('checkbox', { name: `${fixture.roster[2].name} · repère` }).check();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await retake.getByRole('button', { name: 'Créer la salle', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`/enseignant/quiz/(?!${runId})[a-f0-9-]{36}$`));
	await expect(page.getByRole('table').getByText(fixture.roster[2].name, { exact: true })).toBeVisible();
	await expect(page.getByRole('table').getByText(fixture.roster[0].name, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('table').getByText('Maël', { exact: true })).toBeVisible();
	await expect(page.getByRole('table').getByText('New student left out', { exact: true })).toHaveCount(0);
	await page.getByRole('link', { name: 'Quiz du module', exact: true }).click();
	await page.getByRole('button', { name: `Consulter ${fixture.content.title}`, exact: true }).click();
	await expect(page.getByText('Cette version est figée', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Enregistrer le quiz', exact: true })).toHaveCount(0);
});

test('reviews homonyms in person and requires a fresh review after an anonymous claim changes device', async ({
	app,
	browser,
	context,
	page
}) => {
	page.setDefaultTimeout(20000);
	await activate(page, app);
	const fixture = await app.call<NativeQuizFixture>('native-quiz');
	const [original] = fixture.roster;
	const classClient = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	const db = createDatabase(classClient);
	const [record] = await db.select().from(students).where(eq(students.id, original.id));
	const classUrl = `${app.origin}/enseignant/classes?classe=${record.classId}`;
	await page.goto(classUrl);
	await readyWorkspace(page);
	await page.getByRole('button', { name: 'Importer une liste', exact: true }).click();
	const preview = page.getByRole('dialog', { name: 'Importer les étudiants' });
	await preview.getByLabel('Liste des étudiants', { exact: true }).fill(`${original.name}\n${original.name}`);
	await expect(preview.getByRole('checkbox')).toHaveCount(2);
	const [firstDuplicate, secondDuplicate] = await preview.getByRole('checkbox').all();
	await expect(firstDuplicate).not.toBeChecked();
	await expect(secondDuplicate).not.toBeChecked();
	await secondDuplicate.check();
	await expect(preview.getByRole('status').filter({ hasText: '1 doublon ignoré' })).toBeVisible();
	const commandPath = '**/enseignant/classes?/importStudents';
	let lostResponseStatus: number | undefined;
	await page.route(commandPath, async (route) => {
		if (lostResponseStatus !== undefined) return route.continue();
		lostResponseStatus = (await route.fetch()).status();
		await route.abort('failed');
	});
	await preview.getByRole('button', { name: 'Ajouter 1 étudiant', exact: true }).click();
	await expect(preview.getByRole('alert')).toBeVisible();
	expect(lostResponseStatus).toBe(200);
	await preview.getByRole('button', { name: 'Ajouter 1 étudiant', exact: true }).click();
	await expect(preview).toBeHidden();
	await page.unroute(commandPath);
	const peers = await db.select().from(students).where(eq(students.name, original.name));
	classClient.close();
	expect(peers).toHaveLength(2);
	const peer = peers.find((student) => student.id !== original.id)!;
	const markers = [original, peer].map(({ id }) => studentRosterMarker(id));
	expect(markers[0]).not.toBe(markers[1]);
	for (const marker of markers) {
		await expect(page.getByText(marker, { exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: `Modifier ${original.name}, repère ${marker}` })).toBeVisible();
	}

	const teacherPath = `${app.origin}/api/teaching/quiz-rooms/${fixture.runId}`;
	const write = (type: string, extra?: Record<string, unknown>) =>
		context.request.post(teacherPath, {
			headers: { Origin: app.origin },
			data: { type, requestId: crypto.randomUUID(), ...extra }
		});
	const opened = await context.request.post(`${app.origin}/api/teaching/quizzes/${fixture.quizId}/rooms`, {
		headers: { Origin: app.origin },
		data: { id: fixture.runId, quizId: fixture.quizId, expectedQuizRevision: fixture.quizRevision }
	});
	expect(opened.status()).toBe(200);
	await page.goto(`${app.origin}/enseignant/quiz/${fixture.runId}`);
	await expect(page.getByText(/En direct$/).filter({ visible: true })).toBeVisible();
	const studentUrl = `${app.origin}/modules/${fixture.contextId}/quiz/${fixture.runId}`;
	const devices = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
	try {
		const [firstDevice, secondDevice, replacement] = await Promise.all(
			devices.map(async (device) => {
				device.setDefaultTimeout(20000);
				await device.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
				const studentPage = await device.newPage();
				await studentPage.goto(studentUrl);
				return studentPage;
			})
		);
		const choose = (studentPage: Page) => studentPage.getByLabel('Code individuel', { exact: true });
		const claim = async (studentPage: Page, marker: string) => {
			await expect(studentPage.getByText(original.name, { exact: false })).toHaveCount(0);
			await choose(studentPage).fill(
				await personalQuizCode(
					context.request,
					app.origin,
					fixture.runId,
					marker === markers[0] ? original.id : peer.id
				)
			);
			await studentPage.getByRole('button', { name: 'Rejoindre la salle', exact: true }).click();
			await expect(studentPage.getByRole('heading', { name: 'Vous êtes dans la salle' })).toBeVisible();
			await expect(studentPage.getByText(`${original.name} · repère ${marker}`, { exact: true })).toBeVisible();
		};
		const review = (marker: string) =>
			page.getByRole('checkbox', { name: `Inclure ${original.name}, repère ${marker}`, exact: true });
		const connected = (marker: string) =>
			page.getByRole('row').filter({ hasText: marker }).getByText('Connecté', { exact: true });
		const start = page.getByRole('button', { name: 'Démarrer avec ces étudiants', exact: true });
		await expect(start).toBeDisabled();
		expect((await write('start')).status()).toBe(422);
		await claim(firstDevice, markers[0]);
		await expect(connected(markers[0])).toBeVisible();
		await expect(review(markers[0])).toBeChecked();
		await expect(start).toBeEnabled();
		await claim(secondDevice, markers[1]);
		await expect(connected(markers[1])).toBeVisible();
		await expect(review(markers[1])).toBeChecked();
		await expect(start).toHaveAccessibleDescription('2 étudiants au départ');
		await review(markers[1]).uncheck();
		await expect(start).toHaveAccessibleDescription('1 étudiant au départ');
		const search = page.getByRole('searchbox', { name: 'Rechercher un étudiant' });
		await search.fill(markers[1]);
		await expect(start).toHaveAccessibleDescription('1 étudiant au départ · 1 hors filtre');
		await page.getByRole('button', { name: 'Réinitialiser les filtres' }).click();
		await expect(review(markers[1])).not.toBeChecked();
		await page.route(teacherPath, async (route) => {
			if (route.request().method() !== 'POST') return route.continue();
			expect(route.request().postDataJSON().review.participantIds).toEqual([original.id]);
			expect((await write('remove_lobby', { participantId: peer.id })).status()).toBe(200);
			await replacement.reload();
			await claim(replacement, markers[1]);
			await route.fulfill({ response: await route.fetch() });
		});
		const staleStart = page.waitForResponse(
			(response) => response.url() === teacherPath && response.request().method() === 'POST'
		);
		await start.click();
		expect((await staleStart).status()).toBe(409);
		await expect(start).toBeDisabled();
		await page.unroute(teacherPath);
		await page.getByRole('button', { name: 'Actualiser l’état de la salle', exact: true }).click();
		await expect(connected(markers[1])).toBeVisible();
		await expect(review(markers[1])).not.toBeChecked();
		await expect(review(markers[0])).toBeChecked();
		await start.click();
		await expect(replacement.getByRole('heading', { name: 'Admission en attente' })).toBeVisible();
		await expect(firstDevice.locator('#quiz-question-title')).toBeVisible();
		const view = await (await context.request.get(teacherPath)).json();
		expect(view.view.participants.find(({ id }: { id: string }) => id === peer.id).status).toBe('awaiting_admission');
		expect((await write('admit_late', { participantId: peer.id })).status()).toBe(200);
		await expect(replacement.locator('#quiz-question-title')).toBeVisible();
	} finally {
		await Promise.all(devices.map((device) => device.close()));
	}
});
