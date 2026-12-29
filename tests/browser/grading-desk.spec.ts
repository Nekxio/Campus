import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { readFormActionCommand, submitWithDelayedReceipt } from './support/form-actions.js';
import { activate } from './support/auth.js';
import { gradingRows, showGradingContext, setGradingFilters } from './support/grading.js';
import type { BrowserFixture } from './support/process.js';

const openDesk = async (page: Page, app: BrowserFixture, url: string) => {
	page.setDefaultTimeout(15000);
	page.setDefaultNavigationTimeout(60000);
	await activate(page, app);
	await expect(page.getByRole('heading', { name: 'Mon atelier' })).toBeVisible();
	await expect(async () => {
		const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
		expect(response?.ok()).toBe(true);
	}).toPass({ timeout: 60000 });
};

test('grading desk follows an assessment through the roster, autosaves and identifies each export blocker @mobile', async ({
	app,
	page
}, testInfo) => {
	const { currentContext, module: moduleId } = app.ids;
	const grid = app.origin + `/enseignant/notation?module=${moduleId}&contexte=${currentContext}`;
	await openDesk(page, app, grid);
	await expect(page.getByRole('navigation', { name: 'Modes de notation' }).getByRole('link')).toHaveText([
		'Par étudiant',
		'Par évaluation'
	]);
	await expect(page.getByRole('link', { name: 'Ouvrir la soutenance', exact: true })).toHaveAttribute(
		'href',
		`/enseignant/notation/${currentContext}/soutenance/${app.ids.oral}`
	);
	const pending = gradingRows(page).filter({ hasText: 'Noé Petit' });
	await expect(pending.getByText('—', { exact: true })).toBeVisible();
	await expect(pending.getByText('Note absente', { exact: true })).toBeAttached();
	await expect(pending.getByText('En attente', { exact: true })).toBeVisible();
	const exportLinks = page.getByRole('region', { name: 'Export PDF du module' }).getByRole('link');
	await expect(exportLinks).toHaveAccessibleName('7 corrections pour 3 étudiants');
	const queueHref = (await exportLinks.getAttribute('href'))!;
	await showGradingContext(page);
	await page.getByRole('button', { name: 'Finalisation des résultats' }).click();
	const incompleteDecision = page.getByRole('dialog', { name: 'Finalisation des résultats' });
	await expect(incompleteDecision.getByRole('button', { name: 'Finaliser la classe' })).toBeDisabled();
	const resume = incompleteDecision.getByRole('link', { name: 'Voir les corrections en attente' });
	await expect(resume).toHaveAttribute('href', queueHref);
	await resume.click();
	await expect(incompleteDecision).toBeHidden();
	await expect(page.getByRole('region', { name: 'Blocages de l’export' }).getByRole('link')).toHaveCount(7);
	await page.goto(grid);
	await exportLinks.click();
	const blockers = page.getByRole('region', { name: 'Blocages de l’export' });
	await expect(exportLinks).toHaveAttribute('aria-current', 'page');
	await expect(blockers.getByRole('link')).toHaveCount(7);
	await expect(blockers.getByRole('link').first()).toBeVisible();
	await blockers.getByRole('link').first().click();
	await expect(page.getByRole('link', { name: 'Blocage suivant' })).toBeVisible();
	await page.getByRole('link', { name: 'Blocage suivant' }).click();
	await expect(page).toHaveURL(/file=blocages/);
	await page.goto(grid);
	await page.getByRole('link', { name: 'Par évaluation', exact: true }).click();
	await page.getByLabel('Évaluation à corriger').selectOption({ label: 'Projet' });
	const evaluation = page.getByRole('region', { name: 'Corrections par évaluation' });
	await evaluation.getByRole('link', { name: /Ouvrir Projet pour Aline/ }).click();
	await expect(page.getByLabel('Évaluation', { exact: true })).toHaveValue('1');
	const points = page.getByLabel(/^Navigation(?: \(optionnel\))?$/);
	const saved = page.waitForResponse(
		(response) => response.url().endsWith('?/saveAssessment') && response.status() === 200
	);
	await points.fill('0');
	await saved;
	await page.reload();
	await expect(points).toHaveValue('0');
	await page.getByRole('link', { name: 'Étudiant suivant' }).click();
	await expect(page.getByLabel('Évaluation', { exact: true })).toHaveValue('1');
	for (const width of [320, 390, 768, 1024, 1440, 1920]) {
		await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
		await page.evaluate(() => window.scrollTo(0, 0));
		if (width === 320) {
			const entry = page.getByRole('button', { name: 'Aller aux points' });
			await expect(entry).toBeInViewport();
			await entry.click();
			await expect(points).toBeFocused();
			await expect(points).toBeInViewport();
		}
		await expect
			.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
			.toBe(true);
		await page.screenshot({ path: testInfo.outputPath('correction-' + width + '.png') });
	}
	await page.goto(grid);
	await expect(page.getByRole('button', { name: 'Actualiser', exact: true })).toBeEnabled();
	await setGradingFilters(page, { search: 'o' });
	await page.getByRole('button', { name: 'Zoé Dupont', exact: true }).click();
	await expect(page).toHaveURL(/etudiant=/);
	const selection = page.url();
	await app.call('complete-class');
	await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
	await expect(page.getByRole('button', { name: /^PDF de la classe/ })).toContainText('12/12');
	await expect(page).toHaveURL(selection);
	await expect(page.locator('#selected-student-summary')).toHaveAccessibleName('Bilan de Zoé Dupont');
	await expect(page.getByRole('searchbox', { name: 'Rechercher un étudiant' })).toHaveValue('o');
	await expect(exportLinks).toHaveCount(0);
	await showGradingContext(page);
	await page.getByRole('button', { name: 'Finalisation des résultats', exact: true }).click();
	await page.getByRole('button', { name: 'Finaliser la classe' }).click();
	const decision = page.getByRole('dialog');
	await submitWithDelayedReceipt(page, decision, '?/gradeDecision', 'Confirmer');
	await expect(decision.getByRole('heading', { name: 'Résultats finalisés', exact: true })).toBeVisible();
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto(app.origin + '/enseignant/notation/' + currentContext + '/' + app.ids.students[0]);
	const finalIndex = page.getByRole('navigation', { name: 'Index des résultats finalisés' });
	const finalizedStudentLink = finalIndex.getByRole('link', { name: 'Aline Moreau', exact: true });
	await expect(finalizedStudentLink).toHaveAttribute('aria-current', 'page');
	await expect(finalizedStudentLink).toBeInViewport();
	await expect(page.getByRole('heading', { name: 'Résultats finalisés' })).toBeInViewport();
	await expect(page.locator('.frozen-result > dl dd').first()).toBeInViewport();
	await page.goto(grid);
	await page.reload();
	await showGradingContext(page);
	await page.getByRole('button', { name: 'Résultats finalisés', exact: true }).click();
	await page.getByRole('button', { name: 'Rouvrir la notation' }).click();
	await page.getByRole('button', { name: 'Confirmer', exact: true }).click();
	await expect(decision.getByRole('heading', { name: 'Finalisation des résultats', exact: true })).toBeVisible();
});

test('reviews the class queue, simulates annual and rubric changes, and advances a live oral passage', async ({
	app,
	page
}, info) => {
	const { currentContext, module: moduleId, oral, students } = app.ids;
	const widths = [320, 390, 768, 1024, 1440, 1920];
	const capture = async (surface: string, anchor?: Locator) => {
		for (const width of widths) {
			await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
			const dark = width === 390 || width === 1440;
			await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
			await expect.poll(() => page.locator('html').evaluate((node) => node.classList.contains('dark'))).toBe(dark);
			if (anchor) await anchor.evaluate((node) => node.scrollIntoView({ block: 'start' }));
			await expect
				.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
				.toBe(true);
			await page.screenshot({ path: info.outputPath(surface + '-' + width + '.png') });
		}
	};
	const grid = app.origin + `/enseignant/notation?module=${moduleId}&contexte=${currentContext}&vue=blocages`;
	await openDesk(page, app, grid);
	await expect(page.getByRole('region', { name: 'Blocages de l’export' }).getByRole('link').first()).toBeVisible();
	await capture('grille', page.getByRole('navigation', { name: 'Modes de notation' }));
	await showGradingContext(page);
	await page.getByRole('button', { name: /^Politique de retard/ }).click();
	const policy = page.getByRole('dialog', { name: /^Politique de retard/ });
	await policy.getByLabel('Points retirés par jour').fill('2');
	await expect(policy.getByText('13,0 /20')).toBeVisible();
	await submitWithDelayedReceipt(page, policy, '?/savePolicy', /Appliquer à l’année/);
	await expect(policy.getByRole('status')).toContainText('enregistrée');
	await policy.getByRole('button', { name: 'Fermer le panneau' }).click();
	await expect(policy).toBeHidden();
	const rubricPath = app.origin + '/enseignant/modules/' + moduleId + '/bareme';
	const assessmentHref = (id: string) => rubricPath + '?evaluation=' + id + '#assessment-' + id + '-title';
	await page.goto(assessmentHref(app.ids.project));
	await expect(page.locator('#assessment-' + app.ids.project + '-title')).toBeFocused();
	await page.evaluate((href) => {
		const link = document.createElement('a');
		link.href = href;
		document.body.append(link);
		link.click();
		link.remove();
	}, assessmentHref(oral));
	await expect(page.locator('#assessment-' + oral + '-title')).toBeFocused();
	await page.goto(rubricPath + '?evaluation=' + crypto.randomUUID());
	await expect(page.locator('#section-' + app.ids.quiz)).toBeVisible();
	await page.locator('#rubric-calculation').click();
	await page.getByRole('button', { name: 'Simuler un résultat', exact: true }).click();
	const simulation = page.getByRole('dialog', { name: 'Simuler un résultat', exact: true });
	await simulation.locator('summary').filter({ hasText: 'Projet' }).click();
	const criterion = simulation.getByLabel(/^Navigation/);
	await criterion.fill('1');
	await expect(criterion).toHaveValue('1');
	await capture('simulation');
	await page.goto(app.origin + `/enseignant/notation/${currentContext}/soutenance/${oral}?etudiant=${students[0]}`);
	const start = page.getByRole('button', { name: 'Démarrer', exact: true });
	await expect(async () => {
		await start.click();
		await expect(page.getByRole('button', { name: 'Mettre en pause' })).toBeVisible({ timeout: 800 });
	}).toPass({ timeout: 12000 });
	await page.getByRole('button', { name: 'Mettre en pause' }).click();
	await expect(page.getByRole('button', { name: 'Reprendre', exact: true })).toBeVisible();
	await capture('pupitre');
	await page.setViewportSize({ width: 1024, height: 768 });
	const browserSession = await page.context().newCDPSession(page);
	await browserSession.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
	await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBeCloseTo(2, 1);
	await browserSession.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
	await browserSession.detach();
	await page.locator('html').evaluate((node) => (node.style.fontSize = '200%'));
	await expect
		.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
		.toBe(true);
	await expect(page.getByRole('button', { name: 'Passage suivant', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Passage suivant', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(students[1]));
	expect((await page.pageErrors()).map((error) => error.message)).toEqual([]);
});

test('replays an unacknowledged autosave and then persists the newer points typed during that write', async ({
	app,
	page
}) => {
	const url =
		app.origin + `/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}?evaluation=${app.ids.project}`;
	await openDesk(page, app, url);
	const points = page.getByLabel(/^Navigation(?: \(optionnel\))?$/);
	const assessment = page.getByLabel('Évaluation', { exact: true });
	await expect(async () => {
		await assessment.selectOption({ label: 'Quiz' });
		await expect(page.getByRole('button', { name: 'Enregistrer Quiz', exact: true })).toBeVisible({ timeout: 800 });
	}).toPass({ timeout: 15000 });
	await assessment.selectOption({ label: 'Projet' });
	await expect(page.getByRole('button', { name: 'Enregistrer Projet', exact: true })).toBeVisible();
	const captures: string[] = [];
	let accepted = false;
	const release = Promise.withResolvers<void>();
	await page.route(
		(url) => url.search === '?/saveAssessment',
		async (route) => {
			const cmd = await readFormActionCommand<{ requestId: string }>(route.request());
			captures.push(cmd.requestId);
			if (captures.length === 1) {
				const delivered = await route.fetch();
				expect(delivered.status()).toBe(200);
				accepted = true;
				await release.promise;
				await route.abort('failed');
			} else await route.continue();
		}
	);
	await points.fill('0');
	await expect.poll(() => accepted, { timeout: 15000 }).toBe(true);
	await points.fill('2');
	release.resolve();
	await expect(page.getByText('Sauvegarde interrompue. Réessayez.')).toBeVisible();
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
	await expect.poll(() => captures.length).toBe(3);
	await expect(page.getByText('Aucune modification en attente.', { exact: true })).toBeVisible();
	expect(captures[1]).toBe(captures[0]);
	expect(captures[2]).not.toBe(captures[1]);
	await page.reload();
	await expect(points).toHaveValue('2');
});
