import { editRubricSection } from './support/grading.js';
import { createHash } from 'node:crypto';
import type { Locator, Page, Route } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { fulfillFormAction, readFormActionCommand, readFormActionReceipt } from './support/form-actions.js';

test.beforeEach(({ page }) => {
	page.setDefaultTimeout(15000);
});

const errorToasts = (page: Page) =>
	page.locator('[data-sonner-toast][data-type="error"], [data-sonner-toast][data-type="warning"]');
const successes = (page: Page) => page.locator('[data-sonner-toast][data-type="success"]');
const expectFailureFeedback = async (page: Page, alert: Locator) => {
	await expect(alert).toBeVisible();
	await page.evaluate(
		() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
	);
	await expect(errorToasts(page)).toHaveCount(0);
};
async function malformed(route: Route) {
	await route.fulfill({ status: 200, json: {} });
}
async function openNewClass(page: Page) {
	await expect(async () => {
		await page.getByRole('button', { name: 'Nouvelle classe', exact: true }).click();
		await expect(page.getByRole('dialog', { name: 'Nouvelle classe' })).toBeVisible({
			timeout: 1000
		});
	}).toPass({ timeout: 60000 });
	const dialog = page.getByRole('dialog', { name: 'Nouvelle classe' });
	await dialog.getByLabel('Nom de la classe').fill('Classe feedback fictive');
	return dialog;
}

test('class, roster import, edit, deletion and attachment close only after decoded receipts', async ({ page, app }) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/classes');
	const dialog = await openNewClass(page);
	await page.route('**/enseignant/classes?/createClass', malformed);
	await dialog.getByRole('button', { name: 'Créer la classe', exact: true }).click();
	await expectFailureFeedback(page, dialog.getByRole('alert'));
	await expect(dialog.getByLabel('Nom de la classe')).toHaveValue('Classe feedback fictive');
	await expect(successes(page).filter({ hasText: 'La classe a été créée.' })).toHaveCount(0);
	await page.unroute('**/enseignant/classes?/createClass');
	await dialog.getByRole('button', { name: 'Créer la classe', exact: true }).click();
	await expect(dialog).not.toBeVisible();
	await expect(page.getByRole('heading', { name: 'Classe feedback fictive', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Importer une liste', exact: true }).click();
	const roster = page.getByRole('dialog', { name: 'Importer les étudiants' });
	await roster.getByLabel('Liste des étudiants', { exact: true }).fill('Étudiant feedback fictif');
	const rosterEndpoint = '**/enseignant/classes?/importStudents';
	await page.route(rosterEndpoint, malformed);
	await roster.getByRole('button', { name: 'Ajouter 1 étudiant', exact: true }).click();
	await expectFailureFeedback(page, roster.getByRole('alert'));
	await expect(roster.getByLabel('Liste des étudiants', { exact: true })).toHaveValue('Étudiant feedback fictif');
	await page.unroute(rosterEndpoint);
	await roster.getByRole('button', { name: 'Ajouter 1 étudiant', exact: true }).click();
	await expect(roster).not.toBeVisible();
	await page.getByRole('button', { name: 'Modifier Étudiant feedback fictif', exact: true }).click();
	const edit = page.getByRole('dialog', { name: 'Modifier l’étudiant', exact: true });
	await edit.getByLabel('Nom complet', { exact: true }).fill('Étudiant renommé fictif');
	const studentEndpoint = '**/enseignant/classes?/updateStudent';
	await page.route(studentEndpoint, malformed);
	await edit.getByRole('button', { name: 'Enregistrer', exact: true }).click();
	await expectFailureFeedback(page, edit.getByRole('alert'));
	await page.unroute(studentEndpoint);
	await edit.getByRole('button', { name: 'Enregistrer', exact: true }).click();
	await expect(edit).not.toBeVisible();
	await page.getByRole('button', { name: 'Supprimer Étudiant renommé fictif' }).click();
	const deletion = page.getByRole('alertdialog');
	await page.route('**/enseignant/classes?/removeStudent', malformed);
	await deletion.getByRole('button', { name: 'Supprimer définitivement', exact: true }).click();
	await expectFailureFeedback(page, deletion.getByRole('alert'));
	await expect(deletion).toBeVisible();
	await page.unroute('**/enseignant/classes?/removeStudent');
	await deletion.getByRole('button', { name: 'Supprimer définitivement', exact: true }).click();
	await expect(deletion).not.toBeVisible();
	await page.getByRole('button', { name: 'Rattacher un cours', exact: true }).click();
	const attachment = page.getByRole('dialog', { name: 'Rattacher un cours', exact: true });
	await attachment.getByLabel('Cours à rattacher').selectOption(app.ids.module);
	const attachmentEndpoint = '**/enseignant/classes?/attachModule';
	await page.route(attachmentEndpoint, malformed);
	await attachment.getByRole('button', { name: 'Rattacher le cours', exact: true }).click();
	await expectFailureFeedback(page, attachment.getByRole('alert'));
	await page.unroute(attachmentEndpoint);
	const attached = page.waitForResponse(
		(r) => r.url().includes('/enseignant/classes?/attachModule') && r.request().method() === 'POST'
	);
	await attachment.getByRole('button', { name: 'Rattacher le cours', exact: true }).click();
	const receipt = await readFormActionReceipt(await attached);
	expect(receipt.moduleId).not.toBe(app.ids.module);
	await expect(attachment).not.toBeVisible();
	await expect(successes(page).filter({ hasText: 'Le cours a été rattaché à la classe.' })).toHaveCount(1);
});

async function expectGradingError(page: Page, alert: Locator) {
	await expect(alert).toBeVisible();
	await expect(alert).toBeFocused();
	await expect(page.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(0);
}

test('rubric malformed success preserves the draft and local removal is information, not a server success', async ({
	page,
	app
}) => {
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/modules/' + app.ids.module + '/bareme');
	await editRubricSection(page, 'Quiz');
	const title = page.getByLabel('Nom de la section', { exact: true }).filter({ visible: true });
	await expect(title).toBeVisible();
	await title.fill('Section feedback fictive');
	const endpoint = '**/enseignant/modules/' + app.ids.module + '/bareme?/saveRubric';
	await page.route(endpoint, malformed);
	await page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first().click();
	await expectGradingError(page, page.getByRole('alert').filter({ hasText: 'Vérifiez le barème' }));
	await expect(title).toHaveValue('Section feedback fictive');
	await expect(page.getByText('Enregistrement non confirmé. Réessayez.', { exact: true })).toBeVisible();
	await page.unroute(endpoint);
	const save = page.getByRole('button', { name: 'Enregistrer le barème', exact: true }).first();
	await save.focus();
	await save.press('Enter');
	await expect(successes(page).filter({ hasText: 'Barème enregistré.' })).toHaveCount(1);
	const savedSection = page.getByRole('heading', { name: 'Section feedback fictive', exact: true });
	await expect(savedSection).toHaveCount(1);
	await editRubricSection(page, 'Section feedback fictive');
	await page.getByRole('button', { name: 'Retirer la section', exact: true }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Retirer du brouillon', exact: true }).click();
	await expect(
		page.locator('[data-sonner-toast][data-type="info"]').filter({ hasText: 'Section retirée du brouillon.' })
	).toHaveCount(1);
	await expect(save).toBeEnabled();
	await expect(savedSection).toHaveCount(0);
});

test('correction and comment failures preserve independent drafts until their complete receipts', async ({
	page,
	app
}) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
	await expect(async () => {
		await page.getByLabel('Évaluation', { exact: true }).selectOption({ label: 'Projet' });
		await expect(page.getByRole('button', { name: 'Enregistrer Projet', exact: true })).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	const points = page.getByLabel(/^Navigation(?: \(optionnel\))?$/, { exact: true });
	await expect(points).toBeEnabled();
	await points.fill('1');
	const correctionEndpoint = '**/enseignant/notation/*/*?/saveAssessment';
	await page.route(correctionEndpoint, malformed);
	await page.getByRole('button', { name: 'Enregistrer Projet', exact: true }).click();
	await expectGradingError(page, page.getByRole('alert').filter({ hasText: 'Vérifiez la correction' }));
	await expect(points).toHaveValue('1');
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	const comment = page.getByRole('textbox', {
		name: 'Commentaire privé du semestre (optionnel)',
		exact: true
	});
	await comment.fill('Commentaire feedback fictif');
	const commentEndpoint = '**/enseignant/notation/*/*?/saveComment';
	const commands: unknown[] = [];
	await page.route(commentEndpoint, async (route) => {
		commands.push(await readFormActionCommand(route.request()));
		await malformed(route);
	});
	await page.getByRole('button', { name: 'Enregistrer le commentaire', exact: true }).click();
	await expectGradingError(page, page.getByRole('alert').filter({ hasText: 'Vérifiez la correction' }));
	await expect(comment).toHaveValue('Commentaire feedback fictif');
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: async () => {
					throw new DOMException('Refus', 'NotAllowedError');
				}
			}
		});
	});
	const copy = page.getByRole('button', { name: 'Copier', exact: true });
	await copy.click();
	await expect(
		page.getByText('Copie indisponible. Sélectionnez le commentaire pour le copier.', { exact: true })
	).toBeVisible();
	await expect(page.getByRole('alert').filter({ hasText: 'Vérifiez la correction' })).toBeVisible();
	await expect(page.getByText('Commentaire non enregistré', { exact: true })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Commentaire privé enregistré.' })).toHaveCount(0);
	await page.unroute(commentEndpoint);
	const savedComment = page.waitForRequest((r) => r.url().endsWith('?/saveComment') && r.method() === 'POST');
	await page.getByRole('button', { name: 'Enregistrer le commentaire', exact: true }).click();
	expect(await readFormActionCommand(await savedComment)).toEqual(commands[0]);
	await expect(page.getByRole('status').filter({ hasText: 'Commentaire privé enregistré.' })).toHaveCount(1);
	await expect(points).toHaveValue('1');
	await expect(page.getByRole('button', { name: 'Enregistrer Projet', exact: true })).toBeEnabled();
	await page.unroute(correctionEndpoint);
	await page.getByRole('button', { name: 'Enregistrer Projet', exact: true }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Projet enregistré.' })).toHaveCount(1);
});

test('class and individual PDF failures are actionable and only a validated export downloads', async ({
	page,
	app
}) => {
	await app.call('complete-class');
	await activate(page, app);
	let downloads = 0;
	page.on('download', () => downloads++);
	for (const individual of [false, true]) {
		await page.goto(
			individual
				? `${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`
				: `${app.origin}/enseignant/notation?module=${app.ids.module}&contexte=${app.ids.currentContext}`
		);
		if (individual) {
			await expect(async () => {
				const details = page.getByRole('button', { name: 'Détails du bilan', exact: true });
				if (!(await page.getByRole('region', { name: 'Détails du bilan', exact: true }).isVisible()))
					await details.click();
				await expect(page.getByRole('region', { name: 'Détails du bilan', exact: true })).toBeVisible({
					timeout: 1000
				});
			}).toPass({ timeout: 60000 });
		}
		const button = page.getByRole('button', {
			name: individual ? 'Télécharger le PDF individuel de Aline Moreau' : 'Télécharger le PDF',
			exact: true
		});
		await expect(button).toBeEnabled();
		const endpoint = individual ? '**/api/teaching/contexts/*/students/*/export' : '**/api/teaching/contexts/*/export';
		await page.route(endpoint, malformed);
		await button.click();
		const feedback = individual ? page : page.getByRole('dialog', { name: 'PDF de la classe', exact: true });
		await expectGradingError(
			page,
			feedback.getByRole('alert').filter({ hasText: individual ? 'PDF individuel indisponible' : 'PDF indisponible' })
		);
		if (!individual) {
			await page.keyboard.press('Escape');
			await expect(feedback.getByRole('heading', { name: 'PDF de la classe', exact: true })).toBeHidden();
		}
		expect(downloads).toBe(individual ? 1 : 0);
		await page.unroute(endpoint);
		const downloaded = page.waitForEvent('download');
		await button.click();
		await downloaded;
		await expect(
			page.getByRole('status').filter({
				hasText: individual ? 'PDF individuel préparé.' : 'PDF préparé pour les 12 étudiants'
			})
		).toHaveCount(1);
	}
});

test('activation and sign-in reject malformed verification responses without navigation success', async ({
	page,
	app,
	context
}) => {
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
	await page.goto(app.origin + '/activation');
	await expect(page.getByText('Invitation introuvable', { exact: true })).toBeVisible();
	await page.evaluate((token) => {
		window.location.hash = 'token=' + token;
	}, app.invitation);
	const create = page.getByRole('button', { name: 'Créer ma clé d’accès', exact: true });
	await expect(create).toBeEnabled();
	await page.route('**/api/auth/passkey/verify-registration', malformed);
	await create.click();
	await expectFailureFeedback(page, page.getByRole('alert'));
	await expect(page).toHaveURL(app.origin + '/activation');
	await expect(successes(page)).toHaveCount(0);
	await page.unroute('**/api/auth/passkey/verify-registration');
	await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
	await cdp.detach();
	await activate(page, app);
	await context.request.post(app.origin + '/api/auth/sign-out', {
		headers: { Origin: app.origin },
		data: {}
	});
	await page.goto(app.origin + '/connexion');
	await page.route('**/api/auth/passkey/verify-authentication', malformed);
	await page.getByRole('button', { name: 'Me connecter', exact: true }).click();
	await expectFailureFeedback(page, page.getByRole('alert'));
	await expect(page).toHaveURL(app.origin + '/connexion');
	await expect(successes(page)).toHaveCount(0);
	await page.unroute('**/api/auth/passkey/verify-authentication');
	await page.getByRole('button', { name: 'Me connecter', exact: true }).click();
	await expect(page).toHaveURL(app.origin + '/');
});

test('consent and revocation require their real response contracts before success', async ({ page, app, request }) => {
	await activate(page, app);
	const callback = 'http://127.0.0.1:47913/callback';
	// Native client registration uses the anonymous request context, as in remote-access.spec.ts.
	const registered = await request.post(app.origin + '/api/auth/oauth2/register', {
		data: {
			client_name: 'Feedback fictif',
			redirect_uris: [callback],
			token_endpoint_auth_method: 'none',
			application_type: 'native',
			grant_types: ['authorization_code'],
			response_types: ['code']
		}
	});
	expect(registered.status()).toBe(201);
	const clientId = (await registered.json()).client_id as string;
	const query = new URLSearchParams({
		client_id: clientId,
		redirect_uri: callback,
		response_type: 'code',
		scope: 'modules:read',
		resource: app.origin + '/mcp',
		state: 'fictitious-feedback-state',
		code_challenge: createHash('sha256').update('fictitious-feedback-verifier'.repeat(4)).digest('base64url'),
		code_challenge_method: 'S256',
		prompt: 'consent'
	});
	const authorized = await page.request.get(app.origin + '/api/auth/oauth2/authorize?' + query, {
		maxRedirects: 0
	});
	expect(authorized.status()).toBe(302);
	await page.goto(new URL(authorized.headers().location, app.origin).href);
	await expect(page.locator('form[action*="/decideConsent"]')).toHaveAttribute('data-enhanced', 'true');
	await page.route('**/autoriser?**/decideConsent', (route) =>
		fulfillFormAction(route, { receipt: { url: 'javascript:alert(1)' } })
	);
	await page.getByRole('button', { name: 'Autoriser Feedback fictif', exact: true }).click();
	await expectFailureFeedback(page, page.getByRole('alert'));
	await expect(successes(page)).toHaveCount(0);
	await page.unroute('**/autoriser?**/decideConsent');
	// The callback is fulfilled locally; no client service or external request is started.
	await page.route(callback + '**', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><html lang="fr"><title>Client fictif</title><p>Décision reçue.</p></html>'
		})
	);
	await page.getByRole('button', { name: 'Autoriser Feedback fictif', exact: true }).click();
	await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:47913\/callback\?/);
	await page.goto(app.origin + '/enseignant/applications');
	await expect(page.locator('form[action="?/revokeApplication"]')).toHaveAttribute('data-enhanced', 'true');
	await page.locator('summary', { hasText: 'Révoquer l’accès' }).click();
	const revoke = page.getByRole('button', { name: 'Révoquer l’accès', exact: true });
	await page.route('**/enseignant/applications?/revokeApplication', malformed);
	await revoke.click();
	await expectFailureFeedback(page, page.getByRole('alert'));
	await expect(page.getByText('Autorisation accordée', { exact: true })).toBeVisible();
	await expect(successes(page).filter({ hasText: 'a été révoqué' })).toHaveCount(0);
	await page.unroute('**/enseignant/applications?/revokeApplication');
	await revoke.click();
	await expect(page.getByRole('heading', { name: 'Aucune application autorisée' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Applications connectées', exact: true })).toBeFocused();
	await expect(successes(page).filter({ hasText: 'a été révoqué' })).toHaveCount(1);
});
