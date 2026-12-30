import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import {
	classPdfPanel,
	classPdfTrigger,
	closeClassPdf,
	gradingRows,
	openGradingFilters,
	returnToGradingClass,
	showGradingContext
} from './support/grading.js';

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

test('grading keeps selected values, PDF and the correction return usable with enlarged text', async ({
	page,
	app
}) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/notation?module=' + app.ids.module);
	const gridUrl = page.url();
	const change = page.getByRole('button', { name: 'Changer le contexte' });
	const pdf = classPdfTrigger(page);
	const identity = page.locator('.grading-identity');
	await expect(pdf).toBeVisible();
	await page.emulateMedia({ reducedMotion: 'reduce' });
	for (const [width, root] of [
		[320, 16],
		[390, 32],
		[768, 32],
		[1440, 32],
		[1280, 32]
	]) {
		await page.setViewportSize({ width, height: 900 });
		await page.locator('html').evaluate((html, size) => (html.style.fontSize = size + 'px'), root);
		await expect(change).toBeVisible();
		await expect(identity.locator('p')).toHaveText(['Application web · démo', 'B2 Demo']);
		await showGradingContext(page);
		await expect(page.locator('#grading-context')).toHaveValue(app.ids.currentClass);
		await expect(page.locator('#grading-module')).toHaveValue(app.ids.module);
		await page.evaluate(() => document.fonts.ready);
		await expect(page.getByRole('heading', { level: 1, name: 'Notation', exact: true })).toBeVisible();
		const marker = page.locator('.teacher-header .header-title');
		await expect(marker).toHaveText('Notation');
		await expect(marker).toBeInViewport({ ratio: 1 });
		expect(await marker.evaluate((item) => item.scrollWidth - item.clientWidth)).toBeLessThanOrEqual(1);
		if (width === 390) {
			const toggle = page.locator('#sidebar-toggle');
			await expect(toggle).toBeInViewport({ ratio: 1 });
			expect((await toggle.boundingBox())!.width).toBeGreaterThanOrEqual(44);
			await toggle.focus();
			await page.keyboard.press('Tab');
			await expect(page.getByRole('button', { name: 'Rechercher dans Campus' })).toBeFocused();
			await page.keyboard.press('Tab');
			await expect(page.getByRole('button', { name: 'Choisir le thème' })).toBeFocused();
		}
		const layout = await page.locator('.grading-scope').evaluate((scope) => {
			const bounds = (selector: string) => scope.querySelector(selector)!.getBoundingClientRect();
			const title = bounds('.grading-identity p');
			const change = bounds('#grading-context-toggle');
			const values = [...scope.querySelectorAll('select')].map((select) => {
				const box = select.getBoundingClientRect();
				const arrow = select.parentElement!.querySelector('svg')!.getBoundingClientRect();
				const value = select.selectedOptions[0].text;
				const wrapped = select.closest('[data-slot="field"]')!.querySelector('.context-value');
				if (box.left < 0 || box.right > innerWidth || arrow.right > box.right) return false;
				if (wrapped?.getClientRects().length) {
					const range = document.createRange();
					range.selectNodeContents(wrapped);
					const text = range.getBoundingClientRect();
					return (
						wrapped.textContent?.trim() === value &&
						text.left >= box.left &&
						text.right <= arrow.left &&
						text.top >= box.top &&
						text.bottom <= box.bottom
					);
				}
				const style = getComputedStyle(select);
				const canvas = document.createElement('canvas').getContext('2d')!;
				canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
				const start = box.left + select.clientLeft + parseFloat(style.paddingLeft);
				return (
					start + canvas.measureText(value).width <= Math.min(arrow.left, box.right - parseFloat(style.paddingRight))
				);
			});
			return {
				titleFits: title.right <= change.left || title.bottom <= change.top,
				stacked: bounds('#grading-context').bottom <= bounds('label[for="grading-module"]').top,
				values
			};
		});
		expect(layout).toEqual({ titleFits: true, stacked: true, values: [true, true] });
		const course = identity.locator('p').first();
		for (const label of [course, pdf.locator('span').first()]) {
			const { lines, splitWords } = await label.evaluate((element) => {
				const range = document.createRange();
				range.selectNodeContents(element);
				const lines = range.getClientRects().length;
				const splitWords = [];
				for (const node of element.childNodes) {
					if (node.nodeType !== Node.TEXT_NODE) continue;
					for (const match of node.textContent!.matchAll(/\S+/g)) {
						range.setStart(node, match.index);
						range.setEnd(node, match.index + match[0].length);
						if (range.getClientRects().length !== 1) splitWords.push(match[0]);
					}
				}
				return { lines, splitWords };
			});
			expect(lines).toBeGreaterThan(0);
			expect(splitWords).toEqual([]);
			if (label === course && width === 320) expect(lines).toBe(2);
		}
		await expectNoOverflow(page);
	}
	await change.press('Enter');
	await expect(change).toBeFocused();
	await expect(page.locator('#grading-context')).toBeHidden();
	await pdf.press('Enter');
	await expect(classPdfPanel(page)).toBeVisible();
	await closeClassPdf(page);
	const filters = await openGradingFilters(page);
	await filters.getByRole('searchbox').fill('Aline');
	await filters.getByRole('button', { name: 'Voir les résultats' }).click();
	await expect(page.locator('#grading-filter-trigger')).toBeFocused();
	const student = gradingRows(page).getByRole('button', { name: 'Aline Moreau', exact: true });
	await student.press('Enter');
	await expect(summary(page)).toBeFocused();
	await returnToGradingClass(page);
	await expect(student).toBeFocused();
	await expect(gradingRows(page)).toHaveCount(1);
	await student.press('Enter');
	await summary(page).getByRole('link', { name: 'Ouvrir la correction détaillée' }).click();
	await expect(page).toHaveURL(
		app.origin + '/enseignant/notation/' + app.ids.currentContext + '/' + app.ids.students[0]
	);
	await page.getByRole('link', { name: 'Retour à la grille', exact: true }).click();
	await expect(summary(page)).toHaveAccessibleName('Bilan de Aline Moreau');
	await returnToGradingClass(page);
	await expect(gradingRows(page)).toHaveCount(1);
	await expect(page).toHaveURL(gridUrl);
	await expect(student).toBeFocused();
	await expect(student).toBeInViewport();
});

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
	await expect(page.locator('a[href^="/enseignant/propositions"]')).toHaveCount(0);
	const modulePages = page.getByRole('button', { name: 'Pages du cours · Notation', exact: true });
	await modulePages.focus();
	await page.keyboard.press('Enter');
	const rubric = page
		.getByRole('dialog', { name: 'Pages du cours', exact: true })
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
	const project = assessments.getByRole('link', { name: 'Ouvrir Projet pour ' + studentName, exact: true });
	await expect(project).toHaveAttribute(
		'href',
		'/enseignant/notation/' + app.ids.currentContext + '/' + studentId + '?evaluation=' + app.ids.project
	);
	expect((await project.boundingBox())!.height).toBeGreaterThanOrEqual(44);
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

	// A short split view must keep the active record accessible next to the last row.
	await page.setViewportSize({ width: 1024, height: 390 });
	await gradingRows(page).getByRole('button', { name: roster.names[0], exact: true }).click();
	await expect(summary(page)).toHaveAccessibleName('Bilan de ' + roster.names[0]);
	await summary(page).evaluate((panel) => (panel.scrollTop = panel.scrollHeight));
	await student.click();
	await expect(summary(page)).toHaveAccessibleName('Bilan de ' + studentName);
	await expect(correction).toBeInViewport({ ratio: 1 });
	await page.setViewportSize({ width: 320, height: 844 });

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
		await expect(row.locator('dd [aria-hidden="true"]')).toHaveText(['—', '—']);
		await expect(row.locator('dd .sr-only')).toHaveText(['Note absente', 'Note absente']);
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
