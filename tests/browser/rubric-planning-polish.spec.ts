import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

const chooseSection = async (page: Page, title: string) => {
	const select = page.getByLabel('Section du barème', { exact: true });
	await expect(async () => {
		if (await select.isVisible()) {
			const option = select.getByRole('option').filter({ hasText: title });
			await select.selectOption((await option.getAttribute('value'))!);
		} else await page.getByRole('tab', { name: new RegExp(`^${title}`) }).click();
		await expect(page.getByRole('tabpanel').getByLabel('Nom de la section', { exact: true })).toHaveValue(title, {
			timeout: 1000
		});
	}).toPass({ timeout: 60000 });
};

test('rubric description preview renders the current unsaved Markdown', async ({ page, app }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/bareme?retour=module`);
	await chooseSection(page, 'Projet');
	const panel = page.getByRole('tabpanel');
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

test('a long section index scrolls vertically without clipping keyboard focus', async ({ page, app }, info) => {
	test.skip(info.project.name !== 'desktop', 'The same test checks the narrow selector after the desktop index.');
	await page.setViewportSize({ width: 1728, height: 900 });
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/bareme?retour=module`);
	await chooseSection(page, 'Projet');
	for (let index = 0; index < 6; index++) {
		await page.getByRole('button', { name: 'Ajouter une section', exact: true }).click();
		await page
			.getByRole('tabpanel')
			.getByLabel('Nom de la section', { exact: true })
			.fill(`Section fictive ${index + 1} · RéférencesSansEspacesQuiDoiventRevenirÀLaLigneDansLeMenu`);
	}
	const list = page.getByRole('tablist', { name: 'Sections du module', exact: true });
	const selected = list.getByRole('tab', { selected: true });
	await selected.focus();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Shift+Tab');
	await expect(selected).toBeFocused();
	expect(await selected.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
	const geometry = await list.evaluate((element) => {
		const focused = element.querySelector(':focus')!;
		const list = element.getBoundingClientRect();
		const choice = focused.getBoundingClientRect();
		const style = getComputedStyle(focused);
		const outline = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
		return {
			height: element.clientHeight,
			hasScroll: element.scrollHeight > element.clientHeight,
			overflow: element.scrollWidth - element.clientWidth,
			labelsContained: [...element.querySelectorAll('[role="tab"]')].every(
				(choice) => choice.scrollHeight <= choice.clientHeight + 1
			),
			focusInside:
				choice.left - outline >= list.left &&
				choice.right + outline <= list.right &&
				choice.bottom + outline <= list.bottom
		};
	});
	expect(geometry.height).toBeLessThanOrEqual(320);
	expect(geometry.hasScroll).toBe(true);
	expect(geometry.overflow).toBeLessThanOrEqual(1);
	expect(geometry.labelsContained).toBe(true);
	expect(geometry.focusInside).toBe(true);
	await page.screenshot({ path: info.outputPath('long-section-index-focus.png'), fullPage: true });
	await page.setViewportSize({ width: 320, height: 740 });
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	const select = page.getByLabel('Section du barème', { exact: true });
	await expect(select).toBeVisible();
	await select.focus();
	await expect(select).toBeFocused();
	await select.selectOption({ label: 'Quiz' });
	await expect(page.getByRole('tabpanel').getByLabel('Nom de la section', { exact: true })).toHaveValue('Quiz');
	await page.screenshot({ path: info.outputPath('narrow-section-selector-dark.png'), fullPage: true });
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
