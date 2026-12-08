import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';

test('keeps unsent course edits offline and reconciles two teachers’ tabs before updating the student page', async ({
	page,
	context,
	app
}) => {
	await activate(page, app);
	await page.goto(
		app.origin +
			'/enseignant/modules/' +
			app.ids.publicationModule +
			'/publication?contexte=' +
			app.ids.publicationContext
	);
	await page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion' }).click();
	await expect(page.getByRole('heading', { name: 'Diffusion automatique' })).toBeVisible();
	const path = `/enseignant/modules/${app.ids.publicationModule}?section=information&contexte=${app.ids.publicationContext}`;
	await page.goto(app.origin + path);
	await readyModuleEditor(page);
	const other = await context.newPage();
	await other.goto(app.origin + path);
	await readyModuleEditor(other);
	const first = page.getByLabel('Nom du module', { exact: true });
	const second = other.getByLabel('Nom du module', { exact: true });
	const acknowledged = 'Toutes les modifications sont enregistrées.';
	await expect(first).toBeVisible();
	await expect(second).toBeVisible();
	const network = await context.newCDPSession(page);
	await network.send('Network.enable');
	const changeConnectivity = (offline: boolean) =>
		network.send('Network.emulateNetworkConditions', {
			offline,
			latency: 0,
			downloadThroughput: -1,
			uploadThroughput: -1
		});
	await changeConnectivity(true);
	await first.fill('Projet · version locale');
	await expect(page.getByText('Hors connexion.', { exact: false }).first()).toBeVisible();
	await second.fill('Projet · version enregistrée');
	await expect(other.getByText(acknowledged, { exact: true })).toBeVisible();
	await expect
		.poll(async () =>
			(await (await context.request.get(app.origin + '/modules/' + app.ids.publicationContext)).text()).includes(
				'Projet · version enregistrée'
			)
		)
		.toBe(true);
	await changeConnectivity(false);
	await expect(page.getByRole('radio', { name: /Ma saisie/ })).toBeVisible();
	await page.getByRole('radio', { name: /Ma saisie/ }).check();
	await page.getByRole('button', { name: 'Appliquer mes choix' }).click();
	await expect(page.getByText(acknowledged, { exact: true })).toBeVisible();
	await page.reload();
	await expect(first).toHaveValue('Projet · version locale');
	const publicPage = await context.newPage();
	await publicPage.goto(app.origin + '/modules/' + app.ids.publicationContext);
	await expect(publicPage.getByRole('heading', { name: 'Projet · version locale', exact: true }).first()).toBeVisible();
});
