import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

import { editRubricSection, rubricEditor } from './support/grading.js';

test('rubric description preview renders the current unsaved Markdown', async ({ page, app }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/bareme?retour=module`);
	await editRubricSection(page, 'Projet');
	const panel = rubricEditor(page);
	await panel
		.locator('tbody')
		.getByRole('button', { name: /^Actions pour / })
		.first()
		.click();
	await page.getByRole('menuitem', { name: 'Modifier la description' }).click();
	const description = panel.getByRole('textbox', { name: /^Description · / });
	const preview = panel.getByText('Aperçu de la description', { exact: true });
	await expect(description).toBeFocused();
	await description.fill('**Critère**\n\n- Donner un exemple.');
	await preview.click();
	const details = preview.locator('..');
	await expect(details.locator('strong')).toHaveText('Critère');
	await expect(details.getByRole('listitem')).toHaveText('Donner un exemple.');
	await description.fill('**Critère révisé**');
	await expect(details.locator('strong')).toHaveText('Critère révisé');
	await expect(details.getByRole('listitem')).toHaveCount(0);
	await expect(description).toHaveValue('**Critère révisé**');
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('the continuous rubric preserves edits across sections and cancels the draft together @mobile', async ({
	page,
	app
}, info) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/modules/' + app.ids.module + '/bareme?retour=module');
	const grid = page.getByRole('region', { name: 'Évaluations et critères' });
	await expect(grid.getByRole('heading', { level: 2 })).toHaveText(['Quiz', 'Projet', 'Soutenance']);
	await expect(grid.getByText('Navigation', { exact: true })).toBeVisible();
	await expect(rubricEditor(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Enregistrer le barème' })).toHaveCount(0);
	const mobile = info.project.name === 'mobile';
	for (const width of mobile ? [430, 390, 375, 320] : [1440, 1024, 768, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await page.emulateMedia({
			colorScheme: width === 1024 || width === 390 ? 'dark' : 'light',
			reducedMotion: 'reduce'
		});
		await page.evaluate(() => document.fonts.ready);
		await expect
			.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
			.toBeLessThanOrEqual(1);
		await page.screenshot({ path: info.outputPath('rubric-read-' + width + '.png'), fullPage: true });
	}
	if (mobile) {
		const calculation = page.locator('#rubric-calculation');
		await calculation.click();
		await page.getByText('Configurer les résultats existants', { exact: true }).click();
		const component = page.getByRole('group', { name: 'Composante 3', exact: true });
		await component.locator('summary').click();
		const label = component.locator('label').filter({ hasText: 'Soutenance' });
		await expect(label).toBeVisible();
		await expect(label).toContainText('120 pts');
		expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
		await expect(component.getByRole('spinbutton')).toHaveValue('60');
		await calculation.click();
	}
	await editRubricSection(page, 'Projet');
	const panel = rubricEditor(page);
	const label = panel.getByLabel('Libellé du critère 1', { exact: true });
	if (mobile) {
		const group = panel.getByLabel('Groupe du critère 1', { exact: true });
		await expect(group.locator('option:checked')).toHaveText('Fonctionnalités');
		expect(await group.evaluate((el) => el.clientWidth)).toBeGreaterThanOrEqual(
			await label.evaluate((el) => el.clientWidth)
		);
	}
	await label.fill('Critère révisé');
	await panel
		.locator('tbody')
		.getByRole('button', { name: /^Actions pour / })
		.first()
		.click();
	await page.getByRole('menuitem', { name: 'Modifier la description' }).click();
	await panel.getByRole('textbox', { name: /^Description · / }).fill('**Exemple** de contrôle.');
	await editRubricSection(page, 'Quiz');
	await expect(grid.locator('strong').filter({ hasText: 'Exemple' })).toBeVisible();
	await panel.getByLabel('Nom de la section', { exact: true }).fill('Quiz modifié');
	await editRubricSection(page, 'Projet');
	await expect(panel.getByLabel('Libellé du critère 1', { exact: true })).toHaveValue('Critère révisé');
	await page.getByRole('button', { name: 'Annuler les modifications' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Annuler les modifications' }).click();
	await expect(grid.getByRole('heading', { level: 2 })).toHaveText(['Quiz', 'Projet', 'Soutenance']);
	await expect(grid.getByText('Critère révisé')).toHaveCount(0);
	await expect(rubricEditor(page)).toHaveCount(0);
});

test('a long section index jumps to the selected section without clipping focus', async ({ page, app }, info) => {
	test.skip(info.project.name !== 'desktop', 'The same test checks the narrow selector after the desktop index.');
	await page.setViewportSize({ width: 1728, height: 900 });
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/bareme?retour=module`);
	await editRubricSection(page, 'Projet');
	for (let index = 0; index < 6; index++) {
		await page.getByRole('button', { name: 'Ajouter une section', exact: true }).click();
		await rubricEditor(page)
			.getByLabel('Nom de la section', { exact: true })
			.fill(`Section fictive ${index + 1} · RéférencesSansEspacesQuiDoiventRevenirÀLaLigneDansLeMenu`);
	}
	const select = page.getByRole('combobox', { name: 'Dans le barème' });
	for (const width of [1728, 320]) {
		await page.setViewportSize({ width, height: 740 });
		await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light', reducedMotion: 'reduce' });
		await expect(select).toBeVisible();
		await select.focus();
		await expect(select).toBeFocused();
		await select.selectOption('section-' + app.ids.quiz);
		const quiz = page.locator('#section-' + app.ids.quiz);
		await expect(quiz).toBeFocused();
		await expect(quiz.getByRole('heading', { name: 'Quiz', exact: true })).toBeInViewport();
		await expect(rubricEditor(page).getByLabel('Nom de la section', { exact: true })).toHaveValue(/^Section fictive 6/);
		await page.screenshot({ path: info.outputPath('long-section-index-' + width + '.png') });
	}
	const overflow = await page.evaluate(() => ({
		width: document.documentElement.scrollWidth - innerWidth,
		elements: [...document.querySelectorAll('main *')]
			.filter((element) => element.getBoundingClientRect().right > innerWidth)
			.map((element) => ({
				tag: element.tagName,
				class: element.className,
				text: element.textContent?.slice(0, 150),
				width: element.getBoundingClientRect().width
			}))
	}));
	expect(overflow.width, JSON.stringify(overflow.elements)).toBeLessThanOrEqual(1);
});
