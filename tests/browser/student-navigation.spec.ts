import { openModulePages, closeModulePages } from './support/module-navigation.js';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';

test('public course keeps the complete class and year beside or below the actions with enlarged text', async ({
	page,
	app
}) => {
	await page.goto(app.origin + '/modules/' + app.ids.publicationContext);
	const header = page.locator('.public-header');
	const search = header.getByRole('button', { name: 'Rechercher dans ce cours' });
	const theme = header.getByRole('button', { name: 'Choisir le thème' });
	const title = page.getByRole('heading', { level: 1, name: 'Application web · publication démo', exact: true });
	await expect(search).toBeEnabled();
	await expect(header.locator('.public-context span')).toHaveText(['B2 Demo', '· 2026-2027']);
	for (const [width, root] of [
		[320, 16],
		[1440, 32],
		[1280, 32],
		[768, 32],
		[390, 32]
	]) {
		await page.setViewportSize({ width, height: 900 });
		await page.locator('html').evaluate((html, size) => (html.style.fontSize = size + 'px'), root);
		await page.evaluate(() => document.fonts.ready);
		await expect(search).toBeInViewport({ ratio: 1 });
		await expect(theme).toBeInViewport({ ratio: 1 });
		await expect(title).toBeVisible();
		await expect(page.getByRole('link', { name: 'Retour à la classe', exact: true })).toBeVisible();
		const words = await title.evaluate((heading) => {
			const box = heading.getBoundingClientRect();
			const range = document.createRange();
			const result = [];
			for (const node of heading.childNodes) {
				if (node.nodeType !== Node.TEXT_NODE) continue;
				for (const match of node.textContent!.matchAll(/\S+/g)) {
					range.setStart(node, match.index);
					range.setEnd(node, match.index + match[0].length);
					const rect = range.getBoundingClientRect();
					const fits = rect.left >= Math.max(0, box.left) - 1 && rect.right <= Math.min(innerWidth, box.right) + 1;
					if (fits && range.getClientRects().length === 1) result.push(match[0]);
				}
			}
			return result;
		});
		expect(words, `title at ${width}px, root ${root}px`).toEqual(['Application', 'web', '·', 'publication', 'démo']);
		const layout = await header.evaluate((element) => {
			const [brand, context, actions] = [...element.querySelectorAll('.header-inner > *')].map((item) =>
				item.getBoundingClientRect()
			);
			const lines = [...element.querySelectorAll('.public-context span')].map((span) => {
				const range = document.createRange();
				range.selectNodeContents(span);
				const rect = range.getBoundingClientRect();
				return range.getClientRects().length === 1 && rect.left >= context.left - 1 && rect.right <= context.right + 1;
			});
			return {
				inside: element.scrollWidth <= innerWidth && context.left >= 0 && context.right <= innerWidth,
				firstRow: brand.right <= actions.left && brand.bottom > actions.top && actions.bottom > brand.top,
				below: context.top >= Math.max(brand.bottom, actions.bottom),
				between: context.left >= brand.right && context.right <= actions.left,
				lines
			};
		});
		expect(layout).toMatchObject({ inside: true, firstRow: true, lines: [true, true] });
		expect(width <= 768 ? layout.below : layout.between).toBe(true);
	}
	await search.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Rechercher dans ce cours' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(search).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(theme).toBeFocused();
});

test('student navigation opens published pages while keeping the draft private', async ({
	page,
	app,
	request
}, info) => {
	const privatePath = '/enseignant/vue-etudiante';
	const guarded = await request.get(app.origin + privatePath, { maxRedirects: 0 });
	expect(guarded.status()).toBe(303);
	expect(guarded.headers().location).toBe('/connexion');
	await activate(page, app);
	if (info.project.name === 'mobile') {
		await expect(async () => {
			const show = page.getByRole('button', { name: /^(Ouvrir|Afficher) la navigation$/ });
			if (await show.isVisible()) await show.click();
			await expect(page.getByRole('link', { name: 'Liens étudiants', exact: true })).toBeVisible({
				timeout: 1000
			});
		}).toPass({ timeout: 60000 });
	}
	const account = page.getByRole('button', { name: /Menu utilisateur de/ });
	const applications = page.getByRole('menuitem', { name: 'Applications connectées' });
	await expect(async () => {
		if (!(await applications.isVisible())) await account.click();
		await expect(applications).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 30000 });
	await expect(applications).toHaveCount(1);
	await expect(applications).toHaveAttribute('href', '/enseignant/applications');
	await expect(page.getByRole('menuitem', { name: 'Notifications' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	const nav = page.getByRole('link', { name: 'Liens étudiants', exact: true });
	await expect(nav).not.toHaveAttribute('target', '_blank');
	await nav.click();
	const choice = page;
	await expect(choice).toHaveURL(app.origin + privatePath);
	await expect(choice.getByRole('heading', { name: 'Liens étudiants', exact: true })).toBeVisible();
	const list = choice.getByRole('list', { name: 'Classes avec des pages publiées' });
	await expect(list.getByRole('link')).toHaveCount(2);
	await choice.screenshot({
		path: info.outputPath('student-view-class-choice.png'),
		fullPage: true
	});
	const publicOpened = choice.waitForEvent('popup');
	await list.getByRole('link', { name: /Ouvrir la classe/ }).click();
	const publicClass = await publicOpened;
	await expect(publicClass).toHaveURL(app.origin + '/classes/' + app.ids.currentClass);
	await expect(publicClass.getByRole('heading', { name: 'B2 Demo', exact: true })).toBeVisible();
	expect(await publicClass.content()).not.toContain('PRIVATE');
	await page.goto(app.origin + '/enseignant/modules/' + app.ids.publicationModule);
	await readyModuleEditor(page);
	const title = page.getByLabel('Nom du cours', { exact: true });
	// Keep this edit unsent while the published page loads in the other tab.
	await page.evaluate(() => window.dispatchEvent(new Event('offline')));
	await title.fill('PRIVATE_UNSAVED_STUDENT_NAVIGATION');
	const published = page.getByRole('link', { name: /Voir la page publiée/ });
	await expect(published).toHaveAttribute('href', '/modules/' + app.ids.publicationContext);
	await expect((await openModulePages(page)).getByRole('link', { name: 'Partage', exact: true })).toHaveAttribute(
		'href',
		/\/enseignant\/modules\/.+\/publication/
	);
	await closeModulePages(page);
	const moduleOpened = page.waitForEvent('popup');
	await published.click();
	const publicModule = await moduleOpened;
	await expect(
		publicModule.getByRole('heading', { name: 'Application web · publication démo', exact: true })
	).toBeVisible();
	await expect(publicModule.getByRole('navigation', { name: 'Navigation principale' })).toHaveCount(0);
	await expect(publicModule.getByRole('link', { name: 'Voir mes modules' })).toHaveCount(0);
	await expect(publicModule.getByRole('link', { name: 'Partage', exact: true })).toHaveCount(0);
	expect(await publicModule.content()).not.toContain('PRIVATE_UNSAVED_STUDENT_NAVIGATION');
	await expect(title).toHaveValue('PRIVATE_UNSAVED_STUDENT_NAVIGATION');
	await publicModule.screenshot({
		path: info.outputPath('published-module-new-tab.png'),
		fullPage: true
	});
	await (await openModulePages(page)).getByRole('link', { name: 'Barème', exact: true }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
	await expect(title).toHaveValue('PRIVATE_UNSAVED_STUDENT_NAVIGATION');
});
