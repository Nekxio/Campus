import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { classPdfPanel, classPdfTrigger, closeClassPdf, gradingRows, returnToGradingClass } from './support/grading.js';

const exportRegion = (page: Page) => page.getByRole('region', { name: 'Export PDF du module', exact: true });
const summary = (page: Page) => page.locator('#selected-student-summary');

async function capture(page: Page, info: TestInfo, name: string, fullPage = false) {
	await page.evaluate(() => document.fonts.ready);
	const path = info.outputPath(name + '.png');
	await page.screenshot({ path, fullPage, animations: 'disabled' });
	await info.attach(name, { path, contentType: 'image/png' });
}

async function dismissActivationNotification(page: Page) {
	const close = page.getByRole('button', { name: 'Fermer la notification', exact: true });
	if (await close.isVisible()) {
		await close.click();
		await expect(close).not.toBeVisible();
	}
}

async function expectNoOverflow(page: Page) {
	await expect
		.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
		.toBeLessThanOrEqual(1);
}

test('student deep links use a main-content detail and restore the class focus, scroll and all results', async ({
	page,
	app
}, info) => {
	const roster = await app.call<{ names: string[]; results: string[] }>('complete-class');
	await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
	await activate(page, app);
	const studentId = app.ids.students[11];
	const studentName = roster.names[11];
	await page.goto(app.origin + '/enseignant/notation?module=' + app.ids.module + '&etudiant=' + studentId);
	await expect(exportRegion(page).getByRole('button', { name: 'Télécharger le PDF', exact: true })).toBeEnabled();
	await dismissActivationNotification(page);
	await expect(summary(page)).toHaveAccessibleName('Bilan de ' + studentName);
	await expect(summary(page)).toBeVisible();
	const correction = summary(page).getByRole('link', {
		name: 'Ouvrir la correction détaillée',
		exact: true
	});
	await expect(correction).toHaveAttribute('href', '/enseignant/notation/' + app.ids.currentContext + '/' + studentId);
	await expect(
		summary(page).getByRole('button', {
			name: 'Télécharger le PDF individuel de ' + studentName,
			exact: true
		})
	).toBeEnabled();
	const results = summary(page).getByRole('region', { name: 'Résultats du module', exact: true });
	const assessments = summary(page).getByRole('region', { name: 'Évaluations', exact: true });
	await expect(results.getByRole('heading')).toHaveText(roster.results);
	await expect(results.getByText('20,0 /20', { exact: true })).toHaveCount(roster.results.length);
	for (const title of ['Quiz', 'Projet', 'Soutenance'])
		await expect(assessments.getByRole('heading', { name: title, exact: true })).toBeVisible();

	await page.setViewportSize({ width: 390, height: 844 });
	await expect(page.getByRole('link', { name: 'Propositions de ce module', exact: true })).toHaveAttribute(
		'href',
		'/enseignant/propositions?contexte=' + app.ids.currentContext
	);
	const modulePages = page.getByRole('button', { name: 'Changer de page du module', exact: true });
	await modulePages.focus();
	await page.keyboard.press('Enter');
	const rubric = page
		.getByRole('dialog', { name: 'Pages du module', exact: true })
		.getByRole('link', { name: 'Barème', exact: true });
	await expect(rubric).toBeVisible();
	const rubricHref = new URL((await rubric.getAttribute('href'))!, app.origin);
	expect(rubricHref.pathname).toBe('/enseignant/modules/' + app.ids.module + '/bareme');
	expect(rubricHref.searchParams.get('retour')).toBe('notation');
	expect(rubricHref.searchParams.get('contexte')).toBe(app.ids.currentContext);
	expect(rubricHref.searchParams.get('etudiant')).toBe(studentId);
	await page.keyboard.press('Escape');
	await expect(modulePages).toBeFocused();

	await expect(
		page.getByRole('main').getByRole('complementary', { name: 'Bilan de ' + studentName, exact: true })
	).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Étudiants', exact: true })).toHaveCount(0);
	await expect(page.locator('.roster-pane')).not.toBeVisible();
	const canonical = new URL(page.url());
	await returnToGradingClass(page);
	const student = gradingRows(page).getByRole('button', { name: studentName, exact: true });
	await expect(student).toBeFocused();
	await expect(student).toBeInViewport();
	for (const key of ['annee', 'classe', 'module', 'contexte'])
		expect(new URL(page.url()).searchParams.get(key)).toBe(canonical.searchParams.get(key));
	expect(new URL(page.url()).searchParams.has('etudiant')).toBe(false);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
	const classScroll = await page.evaluate(() => scrollY);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(new RegExp('etudiant=' + studentId));
	await expect(summary(page)).toBeFocused();
	await expect(summary(page)).toHaveAccessibleName('Bilan de ' + studentName);
	await capture(page, info, 'grading-mobile-individual');
	await summary(page).getByRole('button', { name: 'Retour à la classe', exact: true }).focus();
	await page.keyboard.press('Enter');
	await expect(student).toBeFocused();
	await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - classScroll)).toBeLessThanOrEqual(2);
	await expect(student).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Enter');
	await expect(summary(page)).toBeFocused();

	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
		for (const width of [1440, 1024, 390, 320]) {
			await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
			await expect(summary(page)).toHaveAccessibleName('Bilan de ' + studentName);
			await expect(results.getByRole('heading')).toHaveText(roster.results);
			await expect(assessments.getByRole('heading')).toHaveText(['Évaluations', 'Quiz', 'Projet', 'Soutenance']);
			await expect(async () => {
				const bounds = await page.evaluate(() => {
					const summary = document.getElementById('selected-student-summary')!;
					const results = summary.querySelector('[aria-label="Résultats du module"]')!.getBoundingClientRect();
					const correction = summary.querySelector('a[href^="/enseignant/notation/"]')!.getBoundingClientRect();
					const assessments = summary.querySelector('[aria-label="Évaluations"]')!.getBoundingClientRect();
					return {
						resultsTop: results.top,
						resultsBottom: results.bottom,
						correctionBottom: correction.bottom,
						assessmentsTop: assessments.top
					};
				});
				expect(bounds.correctionBottom).toBeLessThanOrEqual(bounds.resultsTop);
				expect(bounds.resultsBottom).toBeLessThanOrEqual(bounds.assessmentsTop);
			}).toPass({ timeout: 15000 });
			await expect(page.locator('.roster-pane')).toBeVisible({ visible: width >= 1024 });
			await expectNoOverflow(page);
		}
	}
	await capture(page, info, 'grading-small-dark-individual');

	await page.goto(
		app.origin + '/enseignant/notation?module=' + app.ids.secondModule + '&etudiant=' + app.ids.students[0]
	);
	await expect(summary(page)).toHaveAccessibleName('Bilan de Aline Moreau');
	await expect(summary(page)).toBeVisible();
	const independentResults = summary(page).getByRole('region', {
		name: 'Résultats du module',
		exact: true
	});
	await expect(independentResults.getByRole('heading')).toHaveText(['Dossier 1', 'Dossier 2']);
	await expect(independentResults.getByText('En attente', { exact: true })).toHaveCount(2);
	const independentAssessments = summary(page).getByRole('region', {
		name: 'Évaluations',
		exact: true
	});
	await expect(independentAssessments.getByRole('heading')).toHaveText(['Évaluations', 'Dossier 1', 'Dossier 2']);
	await expect(independentAssessments.getByText('Évaluation à compléter.', { exact: true })).toHaveCount(2);
	await expect(
		summary(page).getByRole('link', { name: 'Ouvrir la correction détaillée', exact: true })
	).toHaveAttribute('href', '/enseignant/notation/' + app.ids.secondContext + '/' + app.ids.students[0]);
	const exportDisclosure = classPdfTrigger(page);
	await expect(exportDisclosure).toContainText('Indisponible');
	await exportDisclosure.click();
	await expect(classPdfPanel(page).getByRole('button', { name: 'Télécharger le PDF', exact: true })).toBeDisabled();
	await closeClassPdf(page);
	await expect(
		summary(page).getByRole('button', {
			name: 'Télécharger le PDF individuel de Aline Moreau',
			exact: true
		})
	).toBeDisabled();
	await expectNoOverflow(page);
	await capture(page, info, 'grading-small-pending-individual');
	await returnToGradingClass(page);
	await expect(gradingRows(page)).toHaveCount(12);
	for (const row of await gradingRows(page).all()) {
		await expect(row.locator('dt')).toHaveText(['Dossier 1', 'Dossier 2']);
		await expect(row.locator('dd')).toHaveText(['En attente', 'En attente']);
	}
	await page.setViewportSize({ width: 1440, height: 900 });
	await expect(page.getByRole('table').getByRole('columnheader')).toHaveText([
		'Étudiant',
		'Dossier 1',
		'Dossier 2',
		'État'
	]);
	await expect(gradingRows(page)).toHaveCount(12);
	await expectNoOverflow(page);
});
