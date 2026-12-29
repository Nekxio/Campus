import type { Page } from '@playwright/test';
import { publicationReviewDataSchema } from '../../src/lib/domain/publication.js';
import { comparePublicCourses } from '../../src/lib/domain/publication-differences.js';
import { editableModule, type ModuleDetail } from '../../src/lib/teaching/types.js';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionCommand, readFormActionReceipt } from './support/form-actions.js';

const openPreparation = async (page: Page) => {
	const select = page.getByLabel('Section du cours', { exact: true });
	if (await select.isVisible()) await select.selectOption('preparation');
	else await page.getByRole('tab', { name: 'Références privées', exact: false }).click();
};

test('preparation follows each class link across private and automatic saves @mobile', async ({
	app,
	page,
	request
}) => {
	await activate(page, app);
	const { publicationModule: original, publicationContext: context } = app.ids;
	const api = app.origin + '/api/teaching';
	const headers = { Origin: app.origin };
	const source: ModuleDetail = await (await page.request.get(`${api}/modules/${original}`)).json();
	const schoolClass = await page.request.post(api + '/classes', {
		headers,
		data: { name: 'Copie fictive', academicYear: '2026-2027' }
	});
	expect(schoolClass.ok()).toBe(true);
	const { id: classId } = await schoolClass.json();
	const attached = await page.request.post(`${api}/classes/${classId}/modules`, {
		headers,
		data: { moduleId: original, moduleRevision: source.revision, expectedRevision: 1 }
	});
	expect(attached.ok()).toBe(true);
	const { moduleId: copy, id: copyContext } = await attached.json();
	expect(copy).not.toBe(original);
	expect(copyContext).not.toBe(context);
	const editor = `${app.origin}/enseignant/modules/${original}`;
	const other = `${app.origin}/enseignant/modules/${copy}`;
	const heading = page.locator('.module-heading');
	const link = heading.getByRole('link', { name: /Voir la page publiée/ });
	const studentPage = async (id: string) => {
		const response = await request.get(`${app.origin}/modules/${id}`);
		expect(response.status()).toBe(200);
		const html = await response.text();
		expect(html).not.toContain(source.sourcePath);
		return html;
	};
	const changeTitle = async (id: string, title: string) => {
		const saved = page.waitForResponse(
			(response) =>
				response.url().endsWith(`/enseignant/modules/${id}?/saveModule`) && response.request().method() === 'POST'
		);
		await page.getByLabel('Nom du cours', { exact: true }).fill(title);
		expect((await saved).status()).toBe(200);
		await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toBeVisible();
	};
	await page.goto(other);
	await expect(heading).toContainText('Copie fictive');
	await expect(heading).toContainText('Page non publiée');
	await expect(link).toHaveCount(0);
	await page.goto(`${other}/publication?contexte=${copyContext}`);
	const decision = page.waitForResponse(
		(response) => response.url().endsWith('/publication?/decidePublication') && response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Activer le partage étudiant', exact: true }).click();
	expect((await decision).status()).toBe(200);
	await expect(page.getByRole('heading', { name: 'Diffusion automatique' })).toBeVisible();
	await page.goto(other);
	await readyModuleEditor(page);
	await expect(heading).toContainText('En ligne · mise à jour automatique');
	await expect(heading).toContainText(
		'La mise à jour automatique concerne le nom, la description, les objectifs, les liens visibles, les consignes, les exercices et corrigés, les documents publiés et le suivi des séances. Si vous rendez visible un lien masqué ou un document en brouillon, elle s’arrête. La classe garde la version approuvée jusqu’à votre validation dans Partage. Les références privées et les documents en brouillon restent confidentiels.'
	);
	await expect(link).toHaveAttribute('href', '/modules/' + copyContext);
	expect(await studentPage(copyContext)).toContain(source.title);
	expect(await studentPage(context)).toContain(source.title);
	const liveTitle = 'Copie actualisée automatiquement';
	await changeTitle(copy, liveTitle);
	expect(await studentPage(copyContext)).toContain(liveTitle);
	expect(await studentPage(context)).not.toContain(liveTitle);

	await page.goto(`${editor}?classe=${app.ids.currentClass}&contexte=${context}&annee=2026-2027`);
	await readyModuleEditor(page);
	await expect(heading).toContainText('B2 Demo');
	await expect(link).toHaveAttribute('href', '/modules/' + context);
	await expect(heading).toContainText('En ligne · 1 modification privée');
	const privateTitle = 'Intitulé encore privé';
	await changeTitle(original, privateTitle);
	const review = await page.request.get(`${api}/modules/${original}/publication?contexte=${context}`);
	const selected = publicationReviewDataSchema.parse(await review.json()).selected!;
	const changes = comparePublicCourses(selected.published!, selected.draft!).length;
	expect(changes).toBeGreaterThan(1);
	await expect(heading).toContainText(`En ligne · ${changes} modifications privées`);
	await expect(link).toHaveAttribute('href', selected.publicPath);
	const first = await studentPage(context);
	expect(first).toContain(source.title);
	expect(first).not.toContain(privateTitle);
	const second = await studentPage(copyContext);
	expect(second).toContain(liveTitle);
	expect(second).not.toContain(privateTitle);
	await page.goto(`${editor}/publication?contexte=${context}`);
	await expect(page.getByRole('button', { name: `Comparer avec la page en ligne (${changes})` })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion' })).toBeVisible();
	await expect(page.getByText(/Les droits Drive restent indépendants/)).toBeVisible();

	const saved: ModuleDetail = await (await page.request.get(`${api}/modules/${original}`)).json();
	const restored = await page.request.patch(`${api}/modules/${original}`, {
		headers,
		data: {
			...editableModule(saved),
			expectedRevision: saved.revision,
			title: source.title,
			resources: selected.published!.resources
		}
	});
	expect(restored.ok()).toBe(true);
	await page.goto(editor);
	await expect(heading).toContainText('En ligne · version approuvée');
	await expect(link).toHaveAttribute('href', '/modules/' + context);
	await page.goto(`${editor}?contexte=${copyContext}`);
	await expect(link).toHaveCount(0);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}?contexte=${app.ids.oldContext}`);
	await expect(heading).toContainText('2025-2026');
	await expect(heading).toContainText('Page non publiée');
	await expect(link).toHaveCount(0);
	expect((await request.get(`${app.origin}/modules/${app.ids.oldContext}`)).status()).toBe(404);
});

for (const mode of ['manual', 'automatic']) {
	test(`preparation waits for publication status on ${mode} save @mobile`, async ({ app, page, request }) => {
		await activate(page, app);
		const { publicationModule: id, publicationContext: context } = app.ids;
		const api = `${app.origin}/api/teaching/modules/${id}`;
		const editor = `${app.origin}/enseignant/modules/${id}`;
		const source: ModuleDetail = await (await page.request.get(api)).json();
		const draft = editableModule(source);
		const doc = {
			id: crypto.randomUUID(),
			title: 'Document encore privé',
			semester: 'S1',
			status: 'draft',
			sections: [{ id: 'opening', markdown: '## Préparation' }]
		};
		const seeded = await page.request.patch(api, {
			headers: { Origin: app.origin },
			data: {
				...draft,
				expectedRevision: source.revision,
				studentContent: { ...draft.studentContent, referenceDocuments: [doc] }
			}
		});
		expect(seeded.ok()).toBe(true);
		const before: ModuleDetail = await seeded.json();
		await page.goto(`${editor}/publication?contexte=${context}`);
		await page.getByRole('button', { name: 'Approuver les contenus et activer la diffusion', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Diffusion automatique' })).toBeVisible();

		await page.goto(`${editor}?contexte=${context}&section=resources&contenu=documents`);
		const form = page.locator('#module-form');
		const heading = page.locator('.module-heading');
		const live = 'En ligne · mise à jour automatique';
		const status = page.locator('.editor-save-bar [role="status"]');
		const success = 'Toutes les modifications sont enregistrées.';
		const notice = page.getByText('Cours enregistré.', { exact: true });
		const destination = page.getByLabel('Destination du document', { exact: true });
		await expect(form).toHaveAttribute('data-enhanced', 'true');
		await expect(heading).toContainText(live);
		await expect(status).toHaveText(success);
		await expect(destination).toHaveValue('draft');

		const held = Promise.withResolvers<number>();
		const release = Promise.withResolvers<void>();
		let received = false;
		const saved = page.waitForResponse((response) => {
			if (response.url() !== editor + '?/saveModule' || response.request().method() !== 'POST') return false;
			received = true;
			return true;
		});
		await page.route(
			(url) => received && url.origin + url.pathname === editor + '/__data.json',
			async (route) => {
				expect(route.request().method()).toBe('GET');
				const response = await route.fetch();
				held.resolve(response.status());
				await release.promise;
				await route.fulfill({ response });
			},
			{ times: 1 }
		);
		let changes: number;
		try {
			await destination.selectOption('published');
			await expect(status).toHaveText('Modifications à enregistrer.');
			if (mode === 'manual') await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).click();
			const response = await saved;
			expect(response.status()).toBe(200);
			const receipt = await readFormActionReceipt<ModuleDetail>(response);
			expect(receipt).toMatchObject({
				id,
				revision: before.revision + 1,
				studentContent: { referenceDocuments: [{ id: doc.id, status: 'published' }] }
			});
			expect(await held.promise).toBe(200);
			const review = await page.request.get(`${api}/publication?contexte=${context}`);
			const selected = publicationReviewDataSchema.parse(await review.json()).selected!;
			expect(selected.moduleRevision).toBe(receipt.revision);
			expect(selected.continuous).toBe(false);
			expect(selected.draft!.studentContent.referenceDocuments).toMatchObject([{ id: doc.id }]);
			expect(selected.published!.studentContent.referenceDocuments ?? []).toHaveLength(0);
			changes = comparePublicCourses(selected.published!, selected.draft!).length;
			expect(changes).toBeGreaterThan(1);

			await expect(form).toHaveAttribute('aria-busy', 'true');
			await expect(heading).toContainText(live);
			await expect(status).toHaveText('Actualisation du cours…');
			await expect(notice).toHaveCount(0);
			await expect(page.getByRole('button', { name: 'Enregistrement…', exact: true })).toHaveCount(0);
		} finally {
			release.resolve();
		}
		await expect(status).toHaveText(success);
		expect(await heading.innerText()).toContain(`En ligne · ${changes} modifications privées`);
		await expect(form).toHaveAttribute('aria-busy', 'false');
		await expect(notice).toHaveCount(0);
		const student = await request.get(`${app.origin}/modules/${context}`);
		expect(student.status()).toBe(200);
		const html = await student.text();
		expect(html).toContain(source.title);
		expect(html).not.toContain(doc.title);
	});
}

test('existing module retains save and drafts after an uncertain network update returns to baseline @mobile', async ({
	app,
	page
}) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}?section=preparation`);
	await expect(page.getByRole('heading', { name: 'Références privées', exact: true })).toBeVisible();
	const save = page.getByRole('button', { name: 'Enregistrer le cours', exact: true });
	await expect(save).toHaveCount(1);
	await expect(save).toBeDisabled();
	await save.scrollIntoViewIfNeeded();
	await expect(save).toBeInViewport();
	await expect(page.locator('.module-heading')).toContainText('En ligne');
	await readyModuleEditor(page);
	const section = page.getByLabel('Section du cours', { exact: true });
	if (await section.isVisible()) await section.selectOption('information');
	else await page.getByRole('tab', { name: /^Informations/ }).click();
	const title = page.getByLabel('Nom du cours', { exact: true });
	const original = await title.inputValue();
	const commands: unknown[] = [];
	const endpoint = `${app.origin}/enseignant/modules/${app.ids.publicationModule}?/saveModule`;
	await page.route(endpoint, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		commands.push(await readFormActionCommand(route.request()));
		if (commands.length > 1) return route.continue();
		return route.abort('failed');
	});
	await title.fill(`${original} · réponse incertaine`);
	await expect(save).toBeEnabled();
	await save.click();
	await expect(
		page
			.locator('[aria-labelledby="module-feedback-title"]')
			.getByText('Connexion interrompue. Vos saisies sont conservées ; réessayez.', { exact: true })
	).toBeVisible();
	await title.fill(original);
	await expect(save).toHaveCount(1);
	await expect(save).toBeEnabled();
	await expect(page.locator('.editor-save-bar [role="status"]')).toBeEmpty();
	await expect(page.getByText('Enregistrement non confirmé', { exact: true })).toHaveCount(1);
	await expect(page.getByText('Toutes les modifications sont enregistrées.', { exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Annuler', exact: true }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Quitter le cours ?', exact: true });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
	await expect(title).toHaveValue(original);
	const retried = page.waitForResponse(
		(response) => response.url() === endpoint && response.request().method() === 'POST'
	);
	await save.click();
	const result = await retried;
	expect(result.status()).toBe(200);
	expect(commands).toHaveLength(2);
	expect(commands[1]).toMatchObject({ title: original });
	await expect(title).toHaveValue(original);
	await expect(save).toBeDisabled();
	await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
		'Toutes les modifications sont enregistrées.'
	);
});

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
	await expect(references.getByLabel(/^Intitulé/)).toBeFocused();
	await references.getByLabel(/^Intitulé/).fill('Document privé fictif');
	const url = references.getByLabel(/^Lien HTTPS/);
	await url.fill('http://example.test/private-reference.pdf');
	// Blur validation can move the summary; keyboard activation keeps its focused target.
	await summary.focus();
	await expect(url).toHaveAttribute('aria-invalid', 'true');
	await expect(summary).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(references).not.toHaveAttribute('open', '');
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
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
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	expect((await saved).status()).toBe(200);
	await expect(page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first()).toBeDisabled();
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
	const section = page.getByLabel('Section du cours', { exact: true });
	if (await section.isVisible()) await section.selectOption('resources');
	else await page.getByRole('tab', { name: /^Contenu étudiant/ }).click({ timeout: 15000 });
	const reader = page.getByRole('group', { name: 'Présentation du cours' });
	const resource = reader.getByRole('checkbox', { name: 'Documentation Svelte' });
	const resourceLabel = reader.locator('label').filter({ hasText: 'Documentation Svelte' });
	await expect(resourceLabel).toBeVisible();
	const bounds = await resourceLabel.boundingBox();
	expect(bounds!.height).toBeGreaterThanOrEqual(44);
	await resourceLabel.click({ position: { x: bounds!.width - 7, y: 7 } });
	await expect(resource).toBeChecked();
	await resource.press('Space');
	await expect(resource).not.toBeChecked();
	await resource.press('Space');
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
	const save = page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first();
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
