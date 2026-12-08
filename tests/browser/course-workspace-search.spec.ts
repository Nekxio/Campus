import { expect, test } from './fixtures.js';
import { activate } from './support/auth.js';
import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { lessons } from '../../src/lib/server/db/schema.js';

test('opens the right course, searches its private objects and restores keyboard focus after a search', async ({
	app,
	page
}, info) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/modules');
	const courseName = 'Application web · publication démo';
	await page.getByRole('link', { name: courseName, exact: true }).click();
	await expect(page).toHaveURL(new RegExp('/' + app.ids.publicationModule + '/atelier'));
	await expect(page.getByRole('heading', { name: 'Contenus du cours' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Évaluations et suivi' })).toBeVisible();
	const screenSizes = info.project.name === 'mobile' ? [320, 390, 768] : [1024, 1440, 1920];
	for (const width of screenSizes) {
		await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
			await expect(page.locator('html')).toHaveClass(colorScheme === 'dark' ? /dark/ : /^(?!.*dark)/);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
			if (width === 390 || width === 1440)
				await page.screenshot({ path: info.outputPath('atelier-' + width + '-' + colorScheme + '.png') });
		}
	}
	const regularViewport = page.viewportSize()!;
	await page.setViewportSize({ width: 720, height: 450 });
	const largerText = await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
	const header = page.getByRole('banner');
	const breadcrumb = header.getByText('Atelier du cours', { exact: true });
	await expect(page.locator('html')).toHaveCSS('font-size', '32px');
	await expect(breadcrumb).toHaveCSS('line-height', '40px');
	const headerHeight = (await header.boundingBox())!.height;
	const titleHeight = (await breadcrumb.boundingBox())!.height;
	expect(headerHeight).toBeLessThan(150);
	expect(
		await breadcrumb.evaluate(
			(element) => element.getBoundingClientRect().height <= parseFloat(getComputedStyle(element).lineHeight) + 1
		)
	).toBe(true);
	await expect(header.getByRole('link', { name: 'Mes cours' })).toBeInViewport();
	await expect(header.getByRole('button', { name: 'Rechercher dans Campus' })).toBeInViewport();
	await page.screenshot({ path: info.outputPath('texte-200.png') });
	await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
	await header.getByRole('button', { name: 'Rechercher dans Campus' }).click();
	const zoomDialog = page.getByRole('dialog');
	const zoomInput = zoomDialog.getByRole('searchbox');
	const zoomClose = zoomDialog.getByRole('button', { name: 'Fermer la fenêtre' });
	await expect(zoomInput).toBeFocused();
	const closeAtZoom = (await zoomClose.boundingBox())!;
	const closeToFieldGap = (await zoomInput.boundingBox())!.y - closeAtZoom.y - closeAtZoom.height;
	expect(closeToFieldGap).toBeGreaterThanOrEqual(0);
	await page.screenshot({ path: info.outputPath('couleurs-forcees.png') });
	await writeFile(
		info.outputPath('zoom-200.json'),
		JSON.stringify({ width: 720, height: 450, headerHeight, titleHeight, closeToFieldGap })
	);
	await page.keyboard.press('Escape');
	await page.emulateMedia({ forcedColors: 'none', colorScheme: 'dark', reducedMotion: 'reduce' });
	await largerText.evaluate((element) => element.parentNode?.removeChild(element));
	await page.setViewportSize(regularViewport);
	const trigger = page.getByRole('button', { name: 'Rechercher dans Campus' }).first();
	await expect(trigger).toBeEnabled();
	await trigger.focus();
	await page.keyboard.press('Control+k');
	const input = page.getByRole('searchbox', { name: 'Rechercher dans l’espace enseignant' });
	await expect(input).toBeFocused();
	await input.fill('diaporama');
	const result = page.getByRole('dialog').getByRole('link', { name: /Diaporama du module/ });
	await expect(result).toBeVisible();
	await page.screenshot({ path: info.outputPath('palette-enseignante.png') });
	await page.keyboard.press('ArrowDown');
	await expect(result).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(trigger).toBeFocused();
	await trigger.click();
	await input.fill('diaporama');
	await result.click();
	await expect(page).toHaveURL(new RegExp('/' + app.ids.publicationModule + '\\?[^#]*section=resources#'));
	await expect(page.locator('[id="' + new URL(page.url()).hash.slice(1) + '"]')).toHaveValue(/Diaporama/);
});

test('links the calendar to the exact lesson and copies both stable student addresses from the private directory', async ({
	app,
	page,
	context
}, info) => {
	const id = crypto.randomUUID();
	const startsAt = new Date(Date.now() + 2 * 86400000);
	startsAt.setUTCHours(9, 0, 0, 0);
	const dbClient = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		await createDatabase(dbClient)
			.insert(lessons)
			.values({
				id,
				contextId: app.ids.publicationContext,
				title: 'Relecture du parcours',
				startsAt,
				endsAt: new Date(startsAt.getTime() + 7200000)
			});
	} finally {
		dbClient.close();
	}
	await activate(page, app);
	await page.reload();
	const next = page.getByRole('region', { name: 'Prochaine séance' });
	await expect(next).toContainText('Relecture du parcours');
	await expect(next).toContainText('B2 Demo');
	await page.screenshot({ path: info.outputPath('accueil.png') });
	await next.getByRole('link', { name: 'Ouvrir la préparation' }).click();
	await expect(page).toHaveURL(new RegExp('/' + app.ids.publicationModule + '/atelier'));
	expect(new URL(page.url()).searchParams.get('seance')).toBe(id);
	const planning = page.getByRole('link', { name: 'Consulter la séance sélectionnée' });
	await expect(planning).toHaveAttribute('href', new RegExp(id + '-title$'));
	await expect(page.getByRole('link', { name: 'Bibliothèque de quiz' })).toHaveJSProperty(
		'href',
		app.origin + '/enseignant/quiz'
	);
	await page.goto(app.origin + '/enseignant/vue-etudiante');
	await context.grantPermissions(['clipboard-write', 'clipboard-read'], { origin: app.origin });
	const classRow = page.getByRole('list', { name: 'Classes avec des pages publiées' });
	const classLink = classRow.getByRole('link', { name: 'Ouvrir la classe B2 Demo, nouvel onglet' });
	const courseLink = classRow.getByRole('link', { name: /Application web.*Ouvrir le cours/ });
	for (const [link, button, path] of [
		[classLink, 'Copier le lien de la classe B2 Demo', '/classes/' + app.ids.currentClass],
		[courseLink, 'Copier le lien du cours Application web · publication démo', '/modules/' + app.ids.publicationContext]
	] as const) {
		await expect(link).toHaveJSProperty('href', app.origin + path);
		await classRow.getByRole('button', { name: button }).click();
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(app.origin + path);
		const popup = page.waitForEvent('popup');
		await link.click();
		const studentPage = await popup;
		await expect(studentPage).toHaveURL(app.origin + path);
		await studentPage.close();
	}
	await page.screenshot({ path: info.outputPath('liens-etudiants.png') });
	await page.evaluate(() => {
		Object.defineProperty(navigator.clipboard, 'writeText', {
			value: async () => {
				throw new DOMException('Clipboard is unavailable', 'NotAllowedError');
			}
		});
	});
	await classRow.getByRole('button', { name: /Copier le lien du cours/ }).click();
	const manualLink = classRow.getByRole('textbox', { name: 'Lien à copier' });
	await expect(manualLink).toBeFocused();
	await expect(manualLink).toHaveValue(app.origin + '/modules/' + app.ids.publicationContext);
	expect(
		await manualLink.evaluate((field) =>
			field instanceof HTMLInputElement ? [field.selectionStart, field.selectionEnd] : []
		)
	).toEqual([0, (await manualLink.inputValue()).length]);
	await page.goto(app.origin + '/enseignant/applications');
	await expect(page.getByRole('region', { name: 'Vos autorisations' })).toBeVisible();
	await expect(page.locator('main aside.applications-guidance')).toHaveCount(0);
	if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Ouvrir la navigation' }).click();
	await expect(
		page.getByRole('navigation', { name: 'Accueil de Campus' }).getByRole('link', { name: 'Campus', exact: true })
	).toBeVisible();
});

test('the public reader searches only its released content and opens the exact lesson without teacher cookies', async ({
	app,
	page,
	request
}, info) => {
	const privateSearch = await request.post(app.origin + '/api/enseignant/recherche', {
		headers: { origin: app.origin },
		data: { query: 'demo' }
	});
	expect([401, 403]).toContain(privateSearch.status());
	await page.goto(app.origin + '/modules/' + app.ids.publicationContext);
	const input = page.getByRole('searchbox', { name: 'Rechercher dans les contenus du cours' });
	await input.fill('préparation privée fictive');
	await expect(page.getByText('Aucun résultat pour cette recherche.')).toBeVisible();
	await input.fill('parcours clavier');
	const lesson = page.getByRole('link', { name: /Du brief à la navigation/ });
	await expect(lesson).toBeVisible();
	await page.screenshot({ path: info.outputPath('recherche-etudiante.png') });
	await lesson.click();
	await expect(page).toHaveURL(/tab=suivi&seance=/);
	await expect(page.getByRole('heading', { name: 'Du brief à la navigation' })).toBeFocused();
	await expect(page.getByRole('button', { name: 'Rechercher dans Campus' })).toHaveCount(0);
});

test('reads the teaching outline, switches workshop materials and opens the exact editor field', async ({
	app,
	page
}) => {
	await activate(page, app);
	const path = '/enseignant/modules/' + app.ids.publicationModule + '/atelier';
	await page.goto(app.origin + path);
	await expect(page.getByRole('heading', { name: 'Présentation du cours', exact: true })).toBeVisible();
	const links = page.getByRole('navigation', { name: 'Rubriques de préparation' });
	if (await links.isVisible()) {
		await links.getByRole('link', { name: /^Supports et ressources/ }).click();
	} else {
		const materialSelector = page.getByLabel('Rubrique de préparation', { exact: true });
		await expect(materialSelector).toHaveCSS('background-image', 'none');
		await materialSelector.selectOption('supports');
	}
	await expect(page).toHaveURL(new RegExp('/atelier\\?.*rubrique=supports'));
	const material = page
		.getByRole('region', { name: 'Supports et ressources' })
		.getByRole('link', { name: /Diaporama du module/ });
	await expect(material).toBeVisible();
	await material.click();
	await expect(page).toHaveURL(/section=resources#/);
	const field = page.locator('[id="' + new URL(page.url()).hash.slice(1) + '"]');
	await expect(field).toHaveValue(/Diaporama/);
	const content = page.getByRole('group', { name: 'Afficher les contenus étudiants' });
	await expect(content.getByRole('button', { name: 'Liens', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await content.getByRole('button', { name: 'Consignes', exact: true }).click();
	await expect(page.locator('#module-instructions')).toBeVisible();
	await expect(field).toHaveCount(0);
});
