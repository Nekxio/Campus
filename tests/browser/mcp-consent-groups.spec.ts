import { createHash } from 'node:crypto';
import { mcpScopes } from '../../src/lib/domain/remote-mcp.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('first authorization starts small and allows explicit full access', async ({
	app,
	page,
	context,
	request
}, info) => {
	page.setDefaultTimeout(15000);
	await activate(page, app);
	await app.call('legacy-jwt-signing-key');
	const callback = 'http://127.0.0.1:47913/callback';
	const verifier = 'fictional-grouped-consent-verifier-'.repeat(3);
	const registration = await request.post(app.origin + '/api/auth/oauth2/register', {
		data: {
			client_name: 'Grouped fixture',
			redirect_uris: [callback],
			token_endpoint_auth_method: 'none',
			application_type: 'native',
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code']
		}
	});
	expect(registration.status()).toBe(201);
	const clientId: string = (await registration.json()).client_id;
	const openConsent = async (scopes: readonly string[]) => {
		const query = new URLSearchParams({
			client_id: clientId,
			redirect_uri: callback,
			response_type: 'code',
			scope: scopes.join(' '),
			resource: app.origin + '/mcp',
			state: 'grouped-fixture-state',
			code_challenge: createHash('sha256').update(verifier).digest('base64url'),
			code_challenge_method: 'S256',
			prompt: 'consent'
		});
		await page.goto(app.origin + '/api/auth/oauth2/authorize?' + query);
		await expect(page.locator('form[action*="/decideConsent"]')).toHaveAttribute('data-enhanced', 'true');
	};
	await context.route(callback + '**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Callback</p>' }));
	const discovery = await request.get(app.origin + '/mcp');
	expect(discovery.status()).toBe(401);
	const discoveredScopes =
		discovery
			.headers()
			['www-authenticate'].match(/\bscope="([^"]+)"/)?.[1]
			.split(' ') ?? [];
	expect(discoveredScopes).toEqual(['modules:read']);
	await openConsent(discoveredScopes);
	await expect(page.locator('.permission-group')).toHaveCount(1);
	await expect(page.getByRole('checkbox', { name: /Tout autoriser/ })).toHaveCount(0);
	await expect(page.getByText('Des données d’étudiants sont concernées', { exact: true })).toHaveCount(0);
	await page.getByRole('button', { name: 'Autoriser Grouped fixture', exact: true }).click();
	await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:47913\/callback\?/);
	await openConsent(mcpScopes);
	await expect(page.locator('.permission-group')).toHaveCount(11);
	await expect(page.locator('.permission-group details[open]')).toHaveCount(0);
	for (const scope of mcpScopes)
		await expect(page.locator('input[type="checkbox"][name="scopes"][value="' + scope + '"]')).toBeChecked({
			checked: scope === 'modules:read'
		});
	await expect(page.getByText('Suppression d’étudiants', { exact: true })).toBeVisible();
	await expect(page.getByText('Purge des données annuelles', { exact: true })).toBeVisible();
	await expect(page.getByText('La lecture des notes peut couvrir toute une classe.', { exact: false })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Données transmises aux applications (nouvel onglet)' })).toHaveAttribute(
		'href',
		'/confidentialite#assistants-ia'
	);
	await expect(page.getByRole('button', { name: 'Autoriser Grouped fixture', exact: true })).toBeEnabled();
	await page.screenshot({ path: info.outputPath('consent-groups.png'), fullPage: true });
	await page.emulateMedia({ colorScheme: 'dark' });
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.screenshot({ path: info.outputPath('consent-groups-dark.png'), fullPage: true });
	await page.emulateMedia({ colorScheme: 'light' });
	const viewport = page.viewportSize()!;
	await page.setViewportSize({ width: 320, height: 844 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	await page.setViewportSize(viewport);
	const sharing = page.getByRole('checkbox', { name: 'Partage étudiant', exact: true });
	const update = page.locator('input[name="scopes"][value="modules:update"]');
	const added = page.getByRole('status').filter({ hasText: 'Modifier les brouillons' });
	await sharing.check();
	await expect(update).toBeChecked();
	await expect(added).toBeVisible();
	await sharing.uncheck();
	await expect(update).not.toBeChecked();
	await expect(added).toHaveCount(0);
	await page.getByText('Quiz', { exact: true }).click();
	const readQuiz = page.locator('input[name="scopes"][value="quizzes:read"]');
	const writeQuiz = page.locator('input[name="scopes"][value="quizzes:write"]');
	const reviewQuiz = page.locator('input[name="scopes"][value="quizzes:review"]');
	await writeQuiz.check();
	await reviewQuiz.check();
	await reviewQuiz.uncheck();
	await expect(readQuiz).toBeChecked();
	await writeQuiz.uncheck();
	await expect(readQuiz).not.toBeChecked();
	const modules = page.getByRole('checkbox', { name: 'Modules et barèmes', exact: true });
	await modules.focus();
	await page.keyboard.press('Space');
	await expect(modules).toBeChecked();
	await page.keyboard.press('Space');
	await expect(modules).toBeChecked({ indeterminate: true });
	await expect(page.getByText('1 / 4 sélectionnés', { exact: true })).toBeVisible();
	const moduleDetails = page.locator('summary', { hasText: 'Modules et barèmes' });
	await moduleDetails.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('checkbox', { name: 'Lire mes modules et barèmes', exact: true })).toBeDisabled();
	await update.check();
	await sharing.check();
	await sharing.uncheck();
	await expect(update).toBeChecked();
	await modules.check();
	await page.getByRole('checkbox', { name: 'Modifier les brouillons (optionnel)', exact: true }).uncheck();
	await expect(page.getByRole('checkbox', { name: 'Modifier les brouillons (optionnel)', exact: true })).toBeVisible();
	await expect(modules).toBeChecked({ indeterminate: true });
	await modules.check();
	await moduleDetails.click();
	const all = page.getByRole('checkbox', { name: 'Tout autoriser', exact: true });
	const persistent = page.getByRole('checkbox', { name: 'Maintenir l’accès jusqu’à révocation', exact: true });
	await expect(persistent).toBeDisabled();
	await all.check();
	await expect(persistent).not.toBeChecked();
	await persistent.check();
	await all.uncheck();
	await expect(persistent).toBeDisabled();
	await expect(persistent).not.toBeChecked();
	await all.check();
	await expect(persistent).not.toBeChecked();
	await page.getByRole('button', { name: 'Autoriser Grouped fixture', exact: true }).click();
	await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:47913\/callback\?/);
	const exchange = await request.post(app.origin + '/api/auth/oauth2/token', {
		form: {
			grant_type: 'authorization_code',
			code: new URL(page.url()).searchParams.get('code')!,
			code_verifier: verifier,
			client_id: clientId,
			redirect_uri: callback,
			resource: app.origin + '/mcp'
		}
	});
	expect(exchange.status()).toBe(200);
	const granted: string = (await exchange.json()).scope;
	expect(granted.split(' ').sort()).toEqual([...mcpScopes].sort());

	await page.goto(app.origin + '/enseignant/applications');
	const renewal = page.getByText('Renouvellement limité à la session d’origine.', { exact: true });
	await expect(renewal).toBeHidden();
	await page.locator('summary', { hasText: `Droits accordés (${mcpScopes.length})` }).click();
	await expect(renewal).toBeVisible();

	const restricted = ['modules:read', 'modules:update', 'roster:manage'];
	await openConsent(restricted);
	await expect(page.locator('.permission-group')).toHaveCount(2);
	await expect(page.locator('input[type="checkbox"][name="scopes"]')).toHaveCount(3);
	await expect(page.getByText('Suppression d’étudiants', { exact: true })).toHaveCount(0);
	await expect(page.getByText('Purge des données annuelles', { exact: true })).toHaveCount(0);
	await expect(page.getByText('Des données d’étudiants sont concernées', { exact: true })).toBeVisible();
	await expect(page.getByText('La lecture des notes peut couvrir toute une classe.', { exact: false })).toHaveCount(0);
	await expect(page.getByRole('checkbox', { name: 'Classes et étudiants', exact: true })).toBeChecked();
	await page.getByRole('button', { name: 'Refuser', exact: true }).click();
	await expect(page).toHaveURL(/error=access_denied/);

	// A narrower request may omit a prerequisite of a previously granted right.
	await openConsent(['modules:read', 'grades:read', 'corrections:propose']);
	await expect(page.locator('input[value="corrections:propose"]')).toHaveCount(0);
	await expect(page.getByText(/Proposer des corrections.*Lire les corrections sélectionnées/)).toBeVisible();
	await expect(page.getByRole('checkbox', { name: /Tout autoriser/ })).toHaveCount(0);
	await expect(page.getByRole('checkbox', { name: 'Notes et corrections', exact: true })).toBeChecked();
	await page.getByRole('button', { name: 'Autoriser Grouped fixture', exact: true }).click();
	await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:47913\/callback\?code=/);
});
