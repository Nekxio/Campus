import { expect, test } from './fixtures.js';
import { activate } from './support/auth.js';
import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { createDatabase } from '../../src/lib/server/db/index.js';
import { lessons } from '../../src/lib/server/db/schema.js';

test('opens the right course, searches its private objects and restores keyboard focus after a search @mobile', async ({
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
	const fieldAtZoom = (await zoomInput.boundingBox())!;
	const closeToFieldGap = closeAtZoom.x - (fieldAtZoom.x + fieldAtZoom.width);
	expect(closeToFieldGap).toBeGreaterThanOrEqual(0);
	await expect(zoomInput).toBeInViewport({ ratio: 1 });
	await expect(zoomClose).toBeInViewport({ ratio: 1 });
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
	const results = page.getByRole('dialog').locator('.command-results');
	await input.fill("fin d'année");
	await expect(results.getByRole('link', { name: /Années scolaires/ })).toHaveAttribute(
		'href',
		'/enseignant/classes/annees'
	);
	await input.fill('calendrier école');
	await expect(results.getByRole('status')).toHaveText('1 action rapide disponible.');
	await expect(results.getByRole('link', { name: /Calendrier de l’école/ })).toHaveAttribute(
		'href',
		'/enseignant/applications#school-calendar-heading'
	);
	if (info.project.name === 'mobile') {
		await page.setViewportSize({ width: 320, height: 844 });
		await expect(input).toHaveAttribute('maxlength', '100');
		for (const query of ['https://example.invalid/' + 'a'.repeat(70), 'X'.repeat(100)]) {
			await input.fill(query);
			await expect(input).toHaveValue(query);
			const status = results.getByRole('status');
			await expect(status).toHaveText('Aucun résultat. Essayez un cours, une classe ou un nom.');
			await expect(status).toBeVisible();
			expect(await results.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
		}
	}
	await input.fill('diaporama');
	const result = page.getByRole('dialog').getByRole('link', { name: /Diaporama du module/ });
	await expect(result).toBeVisible();
	await page.screenshot({ path: info.outputPath('palette-enseignante.png') });
	await page.keyboard.press('ArrowDown');
	await expect(result).toBeFocused();
	await input.press('ArrowUp');
	await expect(results.getByRole('link').last()).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(trigger).toBeFocused();
	await page.setViewportSize(regularViewport);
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
	const tasks = page.getByRole('region', { name: 'À traiter' });
	const proposals = tasks.locator('details').filter({ hasText: 'Propositions à examiner' });
	const retakes = tasks.locator('details').filter({ hasText: 'Passages à organiser' });
	await proposals.locator('summary').click();
	await expect(proposals.locator('summary')).toContainText('6');
	await retakes.locator('summary').click();
	await page.screenshot({ path: info.outputPath('accueil.png') });
	await proposals.getByRole('link', { name: /Projet/ }).click();
	await expect(page.locator('#proposal-points-form')).toBeVisible();
	expect(new URL(page.url()).searchParams.get('contexte')).toBe(app.ids.currentContext);
	await page.goto(app.origin + '/');
	if (!(await retakes.getByRole('link', { name: /Soutenance/ }).isVisible())) await retakes.locator('summary').click();
	await retakes.getByRole('link', { name: /Soutenance/ }).click();
	await expect(page.getByRole('button', { name: 'Enregistrer Soutenance', exact: true })).toBeVisible();
	await expect(page).toHaveURL(
		new RegExp('/' + app.ids.currentContext + '/' + app.ids.students[2] + '\\?evaluation=' + app.ids.oral)
	);
	await page.goto(app.origin + '/');
	await next.getByRole('link', { name: 'Ouvrir les contenus' }).click();
	await expect(page).toHaveURL(new RegExp('/' + app.ids.publicationModule + '/atelier'));
	expect(new URL(page.url()).searchParams.get('seance')).toBe(id);
	const planning = page.locator('.workshop-heading').getByRole('link', { name: 'Consulter la séance sélectionnée' });
	await expect(planning).toBeInViewport();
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
		await expect(classRow.getByRole('button', { name: 'Copié', exact: true })).toHaveCount(1);
		const popup = page.waitForEvent('popup');
		await link.click();
		const studentPage = await popup;
		await expect(studentPage).toHaveURL(app.origin + path);
		await studentPage.close();
		await expect(classRow.getByRole('button', { name: 'Copié', exact: true })).toHaveCount(0);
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
	const permissions = page.getByRole('region', { name: 'Aucune application autorisée' });
	await page.getByRole('link', { name: 'Autorisations', exact: true }).click();
	await expect(permissions.getByRole('heading')).toBeFocused();
	if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Ouvrir la navigation' }).click();
	await expect(
		page.getByRole('navigation', { name: 'Accueil de Campus' }).getByRole('link', { name: 'Campus', exact: true })
	).toBeVisible();
});

test('the public reader searches only content available in the student reader without teacher cookies', async ({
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
	const trigger = page.getByRole('banner').getByRole('button', { name: 'Rechercher dans ce cours' });
	const dialog = page.getByRole('dialog', { name: 'Rechercher dans ce cours' });
	const input = dialog.getByRole('searchbox', { name: 'Rechercher dans les contenus du cours' });
	await expect(trigger).toBeEnabled();
	await expect(input).toHaveCount(0);
	await trigger.click();
	await expect(input).toBeFocused();
	await input.fill('préparation privée fictive');
	await expect(page.getByText('Aucun résultat pour cette recherche.')).toBeVisible();
	await input.fill('parcours clavier');
	await expect(page.getByRole('link', { name: /Du brief à la navigation/ })).toHaveCount(0);
	await input.fill('Documentation Svelte');
	const resource = dialog.getByRole('link', { name: /Documentation Svelte/ }).first();
	await expect(resource).toHaveAttribute('target', '_blank');
	await input.press('ArrowDown');
	await expect(resource).toBeFocused();
	await expect(dialog).toHaveCSS('opacity', '1');
	await page.screenshot({ path: info.outputPath('recherche-etudiante.png') });
	await page.keyboard.press('Escape');
	await expect(trigger).toBeFocused();
	await page.keyboard.press('Control+k');
	await expect(input).toBeFocused();
	await expect(input).toHaveValue('');
	await input.fill('Quiz du cours');
	await input.press('Enter');
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(/\btab=quiz\b/);
	await expect(page.getByRole('heading', { name: 'Quiz en classe' })).toBeFocused();
	await expect(page.getByRole('button', { name: 'Rechercher dans Campus' })).toHaveCount(0);
	await page.getByRole('link', { name: 'Retour à la classe' }).click();
	await expect(page).toHaveURL(/\/classes\//);
	await expect(trigger).toHaveCount(0);
});

test('workshop links focus the exact field in the editor and on direct entry @mobile', async ({ app, page }) => {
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
	const direct = new URL(page.url());
	const field = page.locator('[id="' + direct.hash.slice(1) + '"]');
	await expect(field).toHaveValue(/Diaporama/);
	await expect(field).toBeFocused();
	const content = page.getByRole('group', { name: 'Afficher les contenus étudiants' });
	await expect(content.getByRole('button', { name: 'Liens', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await content.getByRole('button', { name: 'Consignes et dossiers', exact: true }).click();
	await expect(page.locator('#module-instructions')).toBeVisible();
	await expect(field).toHaveCount(0);
	await page.goto(direct.href);
	await expect(field).toBeFocused();
	await expect(field).toBeInViewport({ ratio: 1 });
});
