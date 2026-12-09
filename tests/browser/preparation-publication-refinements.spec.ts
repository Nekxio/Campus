import type { Page } from '@playwright/test';
import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { createDatabase } from '../../src/lib/server/db/index.js';
import * as tables from '../../src/lib/server/db/schema.js';
import { editableModule, type ModuleDetail, type ModuleDraft } from '../../src/lib/teaching/types.js';
import { publicationDecisionSchema } from '../../src/lib/domain/publication.js';
import { test, expect, draftCreationSubmit, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { fulfillFormAction, readFormActionCommand, readFormActionReceipt } from './support/form-actions.js';

const openPreparation = async (page: Page) => {
	const select = page.getByLabel('Section du module', { exact: true });
	if (await select.isVisible()) await select.selectOption('preparation');
	else await page.getByRole('tab', { name: 'Références privées', exact: false }).click();
};

test('module save follows real changes and returns to a clean disabled state', async ({ app, page }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}`);
	await readyModuleEditor(page);
	const save = page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first();
	const title = page.getByLabel('Nom du module', { exact: true });
	const original = await title.inputValue();
	const writes: unknown[] = [];
	page.on('request', async (request) => {
		if (request.method() === 'POST' && request.url().endsWith(app.ids.publicationModule + '?/saveModule'))
			writes.push(await readFormActionCommand(request));
	});
	await expect(save).toBeDisabled();
	await title.fill(`${original} · modification fictive`);
	await expect(save).toBeEnabled();
	await title.fill(original);
	await expect(save).toBeDisabled();
	expect(writes).toEqual([]);
	await title.fill(`${original} · modification enregistrée`);
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/enseignant/modules/${app.ids.publicationModule}?/saveModule`) &&
			response.request().method() === 'POST'
	);
	await save.click();
	expect((await saved).status()).toBe(200);
	await expect(save).toBeDisabled();
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	expect(writes).toHaveLength(1);
});

for (const failure of ['network', 'invalid-receipt-applied'] as const) {
	test(`existing module retains save and drafts after an uncertain ${failure} update returns to baseline`, async ({
		app,
		page
	}) => {
		await activate(page, app);
		await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}`);
		await readyModuleEditor(page);
		const title = page.getByLabel('Nom du module', { exact: true });
		const original = await title.inputValue();
		const save = page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first();
		const commands: unknown[] = [];
		const endpoint = `${app.origin}/enseignant/modules/${app.ids.publicationModule}?/saveModule`;
		await page.route(endpoint, async (route) => {
			if (route.request().method() !== 'POST') return route.continue();
			commands.push(await readFormActionCommand(route.request()));
			if (commands.length > 1) return route.continue();
			if (failure === 'network') return route.abort('failed');
			const response = await route.fetch();
			expect(response.status()).toBe(200);
			await fulfillFormAction(route, { receipt: {} });
		});
		await title.fill(`${original} · réponse incertaine`);
		await save.click();
		await expect(
			page
				.locator('[aria-labelledby="module-feedback-title"]')
				.getByText(
					failure === 'network'
						? 'Connexion interrompue. Vos saisies sont conservées ; réessayez.'
						: 'Réponse indisponible. Vos saisies sont conservées ; réessayez.',
					{ exact: true }
				)
		).toBeVisible();
		await title.fill(original);
		await expect(save).toBeEnabled();
		await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toHaveCount(0);
		await page.getByRole('button', { name: 'Annuler', exact: true }).click();
		const dialog = page.getByRole('alertdialog', { name: 'Quitter le module ?', exact: true });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
		await expect(title).toHaveValue(original);
		const retried = page.waitForResponse(
			(response) => response.url() === endpoint && response.request().method() === 'POST'
		);
		await save.click();
		const result = await retried;
		expect(result.status()).toBe(failure === 'network' ? 200 : 409);
		expect(commands).toHaveLength(2);
		expect(commands[1]).toMatchObject({ title: original });
		await expect(title).toHaveValue(original);
		if (failure === 'network') await expect(save).toBeDisabled();
		else {
			await expect(page.getByRole('button', { name: 'Recharger la version actuelle', exact: true })).toBeVisible();
			await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toHaveCount(0);
			await page.getByRole('button', { name: 'Recharger la version actuelle', exact: true }).click();
			const reload = page.getByRole('alertdialog', { name: 'Recharger le module ?', exact: true });
			await expect(reload).toBeVisible();
			await reload.getByRole('button', { name: 'Recharger et remplacer', exact: true }).click();
			await expect(title).toHaveValue(`${original} · réponse incertaine`);
			await expect(save).toBeDisabled();
			await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
		}
	});
}

test('private references remain editable after removing both private note fields', async ({ app, page }) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}`);
	await readyModuleEditor(page);
	await openPreparation(page);
	const references = page.locator('details').filter({
		has: page.locator('summary').filter({ hasText: 'Dossier et références privées' })
	});
	const summary = references.locator('summary').first();
	const framing = page.getByLabel(/^Cadrage pédagogique(?: \(optionnel\))?$/, { exact: true });
	const nextSteps = page.getByLabel(/^Prochaines étapes(?: \(optionnel\))?$/, { exact: true });
	await expect(framing).toHaveCount(0);
	await expect(nextSteps).toHaveCount(0);
	await expect(references).not.toHaveAttribute('open', '');
	await summary.focus();
	await page.keyboard.press('Enter');
	await expect(references).toHaveAttribute('open', '');
	await expect(summary).toBeFocused();
	const source = references.getByLabel(/^Dossier source local(?: \(optionnel\))?$/, { exact: true });
	await source.fill('/fictional/private/reference-folder');
	await references.getByRole('button', { name: 'Ajouter une référence', exact: true }).click();
	await references.getByLabel(/^Intitulé/).fill('Document privé fictif');
	const url = references.getByLabel(/^Lien HTTPS/);
	await url.fill('http://example.test/private-reference.pdf');
	// Blur validation can move the summary; keyboard activation keeps its focused target.
	await summary.focus();
	await expect(url).toHaveAttribute('aria-invalid', 'true');
	await expect(summary).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(references).not.toHaveAttribute('open', '');
	await page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first().click();
	await expect(references).toHaveAttribute('open', '');
	await expect(url).toHaveAttribute('aria-invalid', 'true');
	await expect(source).toHaveValue('/fictional/private/reference-folder');
	await expect(url).toHaveValue('http://example.test/private-reference.pdf');
	await page.getByRole('button', { name: /^Référence 1 · Lien HTTPS ·/ }).click();
	await expect(url).toBeFocused();
	await url.fill('https://example.test/private-reference.pdf');
	await summary.focus();
	await expect(url).not.toHaveAttribute('aria-invalid', 'true');
	await expect(summary).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(references).not.toHaveAttribute('open', '');
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/enseignant/modules/${app.ids.publicationModule}?/saveModule`) &&
			response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first().click();
	expect((await saved).status()).toBe(200);
	await expect(page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first()).toBeDisabled();
	await page.reload();
	await readyModuleEditor(page);
	await openPreparation(page);
	await summary.click();
	await expect(source).toHaveValue('/fictional/private/reference-folder');
	await expect(url).toHaveValue('https://example.test/private-reference.pdf');
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}/atelier?rubrique=notes`);
	await expect(page.getByRole('heading', { name: 'Références privées', exact: true })).toBeVisible();
	await expect(page.getByText('/fictional/private/reference-folder', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Document privé fictif', exact: true })).toHaveAttribute(
		'href',
		'https://example.test/private-reference.pdf'
	);
});

test('private references close on the first pointer activation after blur validation and cancel a drag-out', async ({
	app,
	page
}, info) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}`);
	await readyModuleEditor(page);
	await openPreparation(page);
	const references = page.locator('details').filter({
		has: page.locator('summary').filter({ hasText: 'Dossier et références privées' })
	});
	const summary = references.locator('summary').first();
	const activateSummary = () => (info.project.name === 'mobile' ? summary.tap() : summary.click());
	await activateSummary();
	await references.getByRole('button', { name: 'Ajouter une référence', exact: true }).click();
	await references.getByLabel(/^Intitulé/).fill('Référence fictive · clic souris');
	const url = references.getByLabel(/^Lien HTTPS/);
	await url.fill('http://example.test/private-mouse-reference.pdf');
	await expect(url).toBeFocused();
	await activateSummary();
	await expect(references).not.toHaveAttribute('open', '');
	await activateSummary();
	await expect(references).toHaveAttribute('open', '');
	await expect(url).toHaveValue('http://example.test/private-mouse-reference.pdf');
	await url.fill('https://example.test/private-mouse-reference.pdf');
	await expect(url).toBeFocused();
	await activateSummary();
	await expect(references).not.toHaveAttribute('open', '');
	await expect(url).not.toHaveAttribute('aria-invalid', 'true');
	await activateSummary();
	await expect(references).toHaveAttribute('open', '');
	await summary.scrollIntoViewIfNeeded();
	const bounds = await summary.boundingBox();
	expect(bounds).not.toBeNull();
	await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
	await page.mouse.down();
	await page.mouse.move(Math.max(1, bounds!.x - 16), bounds!.y + bounds!.height + 16);
	await page.mouse.up();
	await expect(references).toHaveAttribute('open', '');
	await activateSummary();
	await expect(references).not.toHaveAttribute('open', '');
});

test('creation can retry its exact captured command after the current form returns to its baseline', async ({
	app,
	page
}) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/nouveau`);
	await readyModuleEditor(page);
	const title = page.getByLabel('Nom du module', { exact: true });
	const create = draftCreationSubmit(page);
	await expect(create).toBeEnabled();
	const commands: { id: string; payload: ModuleDraft }[] = [];
	let stored: ModuleDetail | undefined;
	await page.route(`${app.origin}/enseignant/modules/nouveau?/createModule`, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		const command = await readFormActionCommand<{ id: string; draft: ModuleDraft }>(route.request());
		commands.push({ id: command.id, payload: command.draft });
		if (commands.length > 1) return route.continue();
		const response = await route.fetch();
		expect(response.status()).toBe(200);
		stored = await readFormActionReceipt<ModuleDetail>(response);
		await route.abort('failed');
	});
	await title.fill('Création fictive · tentative conservée');
	await create.press('Enter');
	await expect(
		page
			.locator('[aria-labelledby="module-feedback-title"]')
			.getByText('Connexion interrompue. Vos saisies sont conservées ; réessayez.', {
				exact: true
			})
	).toBeVisible();
	await title.fill('');
	await expect(create).toBeEnabled();
	await create.press('Enter');
	await expect(
		page.getByText('Cours créé. Vos modifications actuelles restent à enregistrer.', {
			exact: true
		})
	).toBeVisible();
	expect(commands).toHaveLength(2);
	expect(commands[1]).toEqual(commands[0]);
	expect(stored!.id).toBe(commands[0].id);
	await expect(title).toHaveValue('');
	await expect(page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first()).toBeEnabled();
});

test('publication names first publication and update from the selected saved state', async ({ app, page }) => {
	const moduleId = crypto.randomUUID();
	const contextId = crypto.randomUUID();
	const client = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const db = createDatabase(client);
		await db.insert(tables.modules).values({ id: moduleId, title: 'Première publication fictive' });
		await db.insert(tables.teachingContexts).values({
			id: contextId,
			moduleId,
			classId: app.ids.currentClass,
			className: 'Classe fictive de publication',
			academicYear: '2026-2027'
		});
	} finally {
		client.close();
	}
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${moduleId}/publication?contexte=${contextId}`);
	const state = page.locator('.publication-state');
	await expect(state.getByRole('heading', { name: 'Première publication', exact: true })).toBeVisible();
	await expect(page.getByLabel('Classe sélectionnée', { exact: true })).toHaveText('B2 Demo');
	await expect(page.locator('.publication-scope').getByRole('combobox')).toHaveCount(0);
	await expect(state).toContainText('Ce module n’a pas encore de page publique pour cette classe.');
	const published = page.waitForResponse(
		(response) =>
			response.url().endsWith(`/enseignant/modules/${moduleId}/publication?/decidePublication`) &&
			response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Activer le partage étudiant', exact: true }).first().click();
	const result = await published;
	expect(result.status()).toBe(200);
	const command = publicationDecisionSchema.parse(await readFormActionCommand(result.request()));
	expect(command.contextId).toBe(contextId);
	expect(command.expectedRevision).toBe(0);
	await expect(state.getByRole('heading', { name: 'Diffusion automatique', exact: true })).toBeVisible();
	await expect(
		page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion', exact: true })
	).toHaveCount(0);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`
	);
	await expect(state.getByRole('heading', { name: 'Activation de la diffusion', exact: true })).toBeVisible();
	await expect(state).toContainText(
		'Des modifications privées sont en attente. Comparez les versions avant d’activer leur diffusion.'
	);
	await expect(
		page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion', exact: true }).first()
	).toBeEnabled();
});

test('preparation saves reader links and hidden resources for the next publication', async ({ app, page }) => {
	await activate(page, app);
	const endpoint = `${app.origin}/api/teaching/modules/${app.ids.publicationModule}`;
	const saved: ModuleDetail = await (await page.request.get(endpoint)).json();
	const draft = editableModule(saved);
	const exerciseId = crypto.randomUUID();
	const updated = await page.request.patch(endpoint, {
		headers: { Origin: app.origin },
		data: {
			...draft,
			expectedRevision: saved.revision,
			studentContent: {
				instructions: '',
				projectInstructions: '',
				...draft.studentContent,
				exercises: [
					{
						id: exerciseId,
						title: 'Atelier de démonstration',
						instructions: 'Lire les supports.',
						solution: '',
						code: ''
					}
				]
			}
		}
	});
	expect(updated.ok()).toBe(true);
	const editor = `${app.origin}/enseignant/modules/${app.ids.publicationModule}?section=resources`;
	const published = `${app.origin}/modules/${app.ids.publicationContext}?tab=ressources`;
	await page.goto(editor);
	await readyModuleEditor(page);
	const section = page.getByLabel('Section du module', { exact: true });
	if (await section.isVisible()) await section.selectOption('resources');
	else await page.getByRole('tab', { name: /^Contenu étudiant/ }).click({ timeout: 15000 });
	const reader = page.getByRole('group', { name: 'Présentation du cours' });
	const resource = reader.getByRole('checkbox', { name: 'Documentation Svelte' });
	await resource.press('Space', { timeout: 15000 });
	await expect(resource).toBeChecked();
	await reader.getByRole('button', { name: 'Ajouter un renvoi' }).click();
	const source = reader.getByLabel('Afficher dans', { exact: true });
	await expect(source).toBeFocused();
	await expect(source.locator('option[value^="lesson:"]')).toHaveCount(0);
	await source.selectOption(`exercise:${exerciseId}`);
	const label = 'Reprendre les supports de la séance';
	await reader.getByLabel('Texte du renvoi', { exact: true }).fill(label);
	const destination = reader.getByLabel('Destination', { exact: true });
	await expect(destination.locator('option[value^="lesson:"]')).toHaveCount(0);
	await expect(destination.locator('option[value="tab:suivi"]')).toHaveCount(0);
	await destination.selectOption({ label: 'Supports du cours' });
	const save = page.getByRole('button', { name: 'Enregistrer le module', exact: true }).first();
	await save.click();
	await expect(save).toBeDisabled();
	await page.reload();
	await expect(resource).toBeChecked();
	await expect(reader.getByLabel('Texte du renvoi', { exact: true })).toHaveValue(label);
	await page.goto(published);
	await expect(page.getByRole('link', { name: 'Documentation Svelte' })).toBeVisible();
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`
	);
	const publish = page
		.getByRole('button', { name: 'Approuver les contenus et activer la diffusion', exact: true })
		.first();
	await publish.click({ timeout: 15000 });
	await expect(page.getByRole('heading', { name: 'Diffusion automatique', exact: true })).toBeVisible();
	await expect(publish).toHaveCount(0);
	await page.goto(published);
	await expect(page.getByRole('link', { name: 'Documentation Svelte' })).toHaveCount(0);
	await page.goto(`${app.origin}/modules/${app.ids.publicationContext}?tab=supports&atelier=${exerciseId}`);
	await expect(page.getByRole('link', { name: label })).toHaveAttribute('href', /tab=supports/);
});
