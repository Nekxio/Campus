import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

const themeTrigger = (page: Page) => page.getByRole('button', { name: 'Choisir le thème', exact: true });

const openThemeMenu = async (page: Page) => {
	const trigger = themeTrigger(page);
	await expect(trigger).toHaveCount(1);
	await expect(trigger).toBeInViewport();
	await expect(async () => {
		if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
			await trigger.focus();
			await page.keyboard.press('Enter');
		}
		await expect(trigger).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 });
		await expect(page.getByRole('menu')).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
	return page.getByRole('menu');
};

const expectNoOverflow = async (page: Page) => {
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
};

test('header theme stays reachable with closed navigation and preserves appearance and accent preferences @mobile', async ({
	app,
	page
}, info) => {
	test.setTimeout(90000);
	await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
	await activate(page, app);
	const hideNavigation = page.getByRole('button', {
		name: 'Réduire la navigation',
		exact: true
	});
	await expect(async () => {
		if (await hideNavigation.isVisible()) await hideNavigation.click();
		await expect(page.getByRole('button', { name: /^(Ouvrir|Déployer) la navigation$/ })).toBeVisible({
			timeout: 1000
		});
	}).toPass({ timeout: 60000 });

	const trigger = themeTrigger(page);
	await expect(page.locator('header').getByRole('button', { name: 'Choisir le thème' })).toHaveCount(1);
	const triggerBounds = await trigger.boundingBox();
	expect(triggerBounds).not.toBeNull();
	expect(triggerBounds!.width).toBeGreaterThanOrEqual(44);
	expect(triggerBounds!.height).toBeGreaterThanOrEqual(44);
	const menu = await openThemeMenu(page);
	const appearance = () => page.getByRole('group', { name: 'Thème de l’interface', exact: true });
	const accents = () => page.getByRole('group', { name: 'Couleur d’accent', exact: true });
	await expect(appearance().getByRole('menuitemradio')).toHaveCount(3);
	await expect(accents().getByRole('menuitemradio')).toHaveCount(4);
	await expect(menu.getByRole('menuitemradio', { name: 'Thème système' })).toHaveAttribute('aria-checked', 'true');
	const menuBounds = await menu.boundingBox();
	expect(menuBounds).not.toBeNull();
	expect(menuBounds!.y).toBeGreaterThanOrEqual(triggerBounds!.y + triggerBounds!.height - 1);
	expect(Math.abs(menuBounds!.x + menuBounds!.width - triggerBounds!.x - triggerBounds!.width)).toBeLessThanOrEqual(2);
	await page.keyboard.press('Escape');
	await expect(trigger).toBeFocused();
	await expect(menu).toHaveCount(0);
	expect(await trigger.evaluate((node) => node.matches(':focus-visible'))).toBe(true);
	const focusVisible = await trigger.evaluate((node) => {
		const style = getComputedStyle(node);
		return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
	});
	expect(focusVisible).toBe(true);

	for (const [name, scheme, opposite] of [
		['Thème sombre', 'dark', 'light'],
		['Thème clair', 'light', 'dark']
	] as const) {
		await openThemeMenu(page);
		await page.getByRole('menuitemradio', { name, exact: true }).click();
		await expect(page.locator('html')).toHaveCSS('color-scheme', scheme);
		await page.emulateMedia({ colorScheme: opposite });
		await expect(page.locator('html')).toHaveCSS('color-scheme', scheme);
		await page.reload();
		await expect(page.locator('html')).toHaveCSS('color-scheme', scheme);
		await openThemeMenu(page);
		await expect(page.getByRole('menuitemradio', { name, exact: true })).toHaveAttribute('aria-checked', 'true');
		await expect(appearance().getByRole('menuitemradio', { checked: true })).toHaveCount(1);
		await page.keyboard.press('Escape');
	}

	await openThemeMenu(page);
	await page.getByRole('menuitemradio', { name: 'Thème système', exact: true }).click();
	for (const scheme of ['dark', 'light'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		await expect(page.locator('html')).toHaveCSS('color-scheme', scheme);
	}
	await page.reload();
	await openThemeMenu(page);
	await expect(page.getByRole('menuitemradio', { name: 'Thème système', exact: true })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	const indigo = accents().getByRole('menuitemradio', { name: 'Indigo', exact: true });
	const blue = accents().getByRole('menuitemradio', { name: 'Azur', exact: true });
	await expect(indigo).toBeChecked();
	const systemBounds = await appearance().getByRole('menuitemradio', { name: 'Thème système' }).boundingBox();
	const targets = await accents().getByRole('menuitemradio').all();
	const row = await Promise.all(targets.map((target) => target.boundingBox()));
	for (const bounds of row) {
		expect(bounds!.width).toBeGreaterThanOrEqual(44);
		expect(bounds!.height).toBeGreaterThanOrEqual(44);
		expect(bounds!.y).toBeGreaterThanOrEqual(systemBounds!.y + systemBounds!.height);
		expect(bounds!.y).toBe(row[0]!.y);
	}
	await page.screenshot({ path: info.outputPath('compact-accent-menu.png'), animations: 'disabled' });
	await indigo.focus();
	await page.keyboard.press('ArrowRight');
	await expect(blue).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(menu).toHaveCount(0);
	await expect(trigger).toBeFocused();
	const primary = () =>
		page.locator('html').evaluate((node) => getComputedStyle(node).getPropertyValue('--primary').trim());
	await expect.poll(primary).toBe('#0066bd');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect.poll(primary).toBe('#78cfff');
	await expectNoOverflow(page);

	if (info.project.name === 'desktop') {
		const showNavigation = page.getByRole('button', {
			name: 'Déployer la navigation',
			exact: true
		});
		if (await showNavigation.isVisible()) await showNavigation.click();
		await expect(hideNavigation).toBeVisible();
		await expect(trigger).toHaveCount(1);
		await expect(trigger).toBeInViewport();
	}
	await page.goto(`${app.origin}/modules/${app.ids.publicationContext}`);
	await expect.poll(primary).toBe('#78cfff');
	await expect(page.locator('header').getByRole('button', { name: 'Choisir le thème' })).toHaveCount(1);
	await openThemeMenu(page);
	await expect(page.getByRole('menuitemradio', { name: 'Thème système', exact: true })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await expect(blue).toBeChecked();
	await indigo.click();
	await expect.poll(primary).toBe('#a2b7ff');
	await expectNoOverflow(page);
});
