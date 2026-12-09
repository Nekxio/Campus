import { openModulePages, closeModulePages } from './support/module-navigation.js';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';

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
	const title = page.getByLabel('Nom du module', { exact: true });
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
