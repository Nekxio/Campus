import type { Page } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('mobile navigation closes only the top visible layer on Escape @mobile', async ({ page, app }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await activate(page, app);
	const toggle = page.getByRole('button', { name: 'Ouvrir la navigation', exact: true });
	const drawer = page.getByRole('dialog', { name: 'Navigation principale', exact: true });
	const account = drawer.getByRole('button', { name: /^Menu utilisateur de / });
	await page.getByRole('button', { name: 'Rechercher dans Campus' }).click();
	const search = page.getByRole('dialog').getByRole('searchbox');
	await expect(search).toBeFocused();
	await page.keyboard.press('Control+b');
	await expect(drawer).toBeHidden();
	await expect(search).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(search).toBeHidden();
	const controls = [
		...['Campus', 'Accueil', 'Mes cours', 'Classes', 'Quiz', 'Notation', 'Liens étudiants'].map((name) =>
			drawer.getByRole('link', { name, exact: true })
		),
		account,
		drawer.getByRole('button', { name: 'Fermer le panneau', exact: true })
	];

	for (const reducedMotion of ['no-preference', 'reduce'] as const) {
		await page.emulateMedia({ reducedMotion });
		for (const [index, control] of controls.entries()) {
			await toggle.press('Enter');
			await expect(controls[0]).toBeFocused();
			for (let i = 0; i < index; i++) await page.keyboard.press('Tab');
			await expect(control).toBeFocused();
			if (control === account) {
				await page.keyboard.press('Enter');
				const menu = page.getByRole('menu');
				await expect(menu).toBeVisible();
				await page.keyboard.press('Escape');
				await expect(menu).toBeHidden();
				await expect(drawer).toBeVisible();
				await expect(account).toBeFocused();
			}
			await page.keyboard.press('Escape');
			await expect(drawer).toBeHidden();
			await expect(toggle).toBeFocused();
		}
	}
});

const measureWorkspace = async (page: Page) =>
	page.locator('[data-slot="sidebar-inset"]').evaluate((element) => {
		const bounds = element.getBoundingClientRect();
		return {
			left: bounds.left,
			width: bounds.width,
			expanded: document.getElementById('sidebar-toggle')?.getAttribute('aria-expanded')
		};
	});

const measureSidebar = async (page: Page) =>
	page.locator('[data-slot="sidebar-container"]').evaluate((sidebar) => {
		const brandBand = sidebar.querySelector('[data-slot="sidebar-header"]')!;
		const toolbar = document.querySelector('[data-slot="sidebar-inset"] > header')!;
		const center = (bounds: DOMRect) => bounds.left + bounds.width / 2;
		const railCenter = center(sidebar.querySelector('[data-slot="sidebar-inner"]')!.getBoundingClientRect());
		return {
			brandBottom: brandBand.getBoundingClientRect().bottom,
			toolbarBottom: toolbar.getBoundingClientRect().bottom,
			controls: [...sidebar.querySelectorAll('a.brand-home, [data-sidebar="menu-button"]')].map((control) => {
				const bounds = control.getBoundingClientRect();
				const icon = control.firstElementChild!.getBoundingClientRect();
				return {
					width: bounds.width,
					height: bounds.height,
					controlOffset: Math.abs(center(bounds) - railCenter),
					iconOffset: Math.abs(center(icon) - railCenter)
				};
			})
		};
	});

test('a viewport change closes the drawer without losing the saved rail', async ({ page, app }) => {
	await activate(page, app);
	const toggle = page.locator('#sidebar-toggle');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await page.reload();
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(toggle).toHaveAccessibleName('Ouvrir la navigation');
	await toggle.press('Enter');
	const drawer = page.getByRole('dialog', { name: 'Navigation principale' });
	await expect(drawer).toBeVisible();
	await page.setViewportSize({ width: 1024, height: 768 });
	await expect(drawer).toHaveCount(0);
	await expect(toggle).toBeFocused();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(toggle).toHaveAccessibleName('Ouvrir la navigation');
	await toggle.click();
	await expect(drawer).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(toggle).toBeFocused();
});

test('collapsed desktop navigation keeps the same workspace width across home and modules', async ({
	page,
	app
}, info) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await activate(page, app);
	const toggle = page.locator('#sidebar-toggle');
	await expect(async () => {
		if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 1000 });
	}).toPass({ timeout: 15000 });
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	const expandedSidebar = await measureSidebar(page);
	expect.soft(expandedSidebar.brandBottom, 'Expanded masthead divider').toBe(expandedSidebar.toolbarBottom);
	const documents: string[] = [];
	page.on('request', (request) => {
		if (request.isNavigationRequest() && request.resourceType() === 'document') {
			documents.push(new URL(request.url()).pathname);
		}
	});
	await page
		.getByRole('navigation', { name: 'Navigation principale', exact: true })
		.getByRole('link', { name: 'Mes cours', exact: true })
		.click();
	await expect(page).toHaveURL(`${app.origin}/enseignant/modules`);
	await expect(page.getByRole('heading', { level: 1, name: 'Mes cours', exact: true })).toBeVisible();
	await expect(async () => {
		if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 1000 });
	}).toPass({ timeout: 15000 });
	const initial = await measureWorkspace(page);
	const collapsedSidebar = await measureSidebar(page);
	expect.soft(collapsedSidebar.brandBottom, 'Collapsed masthead divider').toBe(collapsedSidebar.toolbarBottom);
	expect(collapsedSidebar.controls).toHaveLength(8);
	for (const { width, height, controlOffset, iconOffset } of collapsedSidebar.controls) {
		expect.soft(width, 'Rail control width').toBe(44);
		expect.soft(height, 'Rail control height').toBe(44);
		expect.soft(controlOffset, 'Rail control alignment').toBeLessThanOrEqual(1);
		expect.soft(iconOffset, 'Rail icon alignment').toBeLessThanOrEqual(1);
	}

	await page.goBack();
	await expect(page).toHaveURL(`${app.origin}/`);
	await expect(page.getByRole('heading', { name: 'Mon atelier', exact: true })).toBeVisible();
	const home = await measureWorkspace(page);

	await page.goForward();
	await expect(page).toHaveURL(`${app.origin}/enseignant/modules`);
	await expect(page.getByRole('heading', { level: 1, name: 'Mes cours', exact: true })).toBeVisible();
	const modules = await measureWorkspace(page);
	await info.attach('workspace-geometry', {
		body: JSON.stringify({ initial, home, modules, documents }, null, 2),
		contentType: 'application/json'
	});
	console.info('Workspace geometry:', JSON.stringify({ initial, home, modules, documents }));
	expect(documents, 'Client navigation must keep the document and root layout').toEqual([]);

	for (const [destination, geometry] of Object.entries({ home, modules })) {
		expect.soft(geometry.expanded, `${destination}: sidebar remains collapsed`).toBe('false');
		expect.soft(geometry.left, `${destination}: workspace left edge`).toBe(initial.left);
		expect.soft(geometry.width, `${destination}: workspace width`).toBe(initial.width);
	}
	await page.reload();
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});
