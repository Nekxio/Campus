import { createHash } from 'node:crypto';
import { mcpScopes } from '../../src/lib/domain/remote-mcp.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('agent buttons copy connection commands and recover from unavailable clipboard access', async ({
	page,
	context,
	app
}, info) => {
	const capture = async (name: string) => {
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
		await page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true });
	};
	await activate(page, app);
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: app.origin });
	await page.goto(app.origin + '/enseignant/compte');
	const navigation = page.getByRole('navigation', { name: 'Sections du compte' });
	const applications = navigation.getByRole('link', { name: 'Applications connectées' });
	await applications.focus();
	await page.keyboard.press('Enter');
	await expect(applications).toHaveAttribute('aria-current', 'page');
	await expect(page.getByRole('heading', { name: 'Connecter un assistant' })).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Copier la commande Codex', exact: true })).toBeInViewport();
	const commands = {
		Codex: `codex mcp add campus-local --url '${app.origin}/mcp'`,
		Claude: `claude mcp add --transport http --scope user campus-local '${app.origin}/mcp' && claude mcp login campus-local`
	};
	const success = page.locator('[data-sonner-toast][data-type="success"]').filter({ hasText: 'Commande copiée' });
	for (const agent of ['Codex', 'Claude'] as const) {
		const textbox = page.getByRole('textbox', { name: `Commande ${agent}`, exact: true });
		await expect(textbox).toBeVisible();
		await expect(textbox).toHaveValue(commands[agent]);
		const button = page.getByRole('button', { name: `Copier la commande ${agent}`, exact: true });
		await expect(button).toBeEnabled({ timeout: 60000 });
		await expect(button.locator('svg[aria-hidden="true"]')).toHaveAttribute(
			'viewBox',
			agent === 'Codex' ? '0 0 24 24' : '0 0 26 28'
		);
		await button.focus();
		await page.keyboard.press('Enter');
		await expect(success).toBeVisible();
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(commands[agent]);
		if (agent === 'Codex') {
			await expect(success).toHaveCSS('opacity', '1');
			await capture('applications-copied');
		}
		await success.getByRole('button', { name: 'Fermer la notification' }).click();
		await expect(success).toHaveCount(0);
	}
	await expect(page.getByRole('heading', { name: 'Aucune application autorisée' })).toBeVisible();
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/);
		await page.getByRole('button', { name: 'Copier la commande Codex', exact: true }).focus();
		await capture(`applications-${theme}`);
	}
	await page.evaluate(() => {
		Object.defineProperty(navigator.clipboard, 'writeText', {
			configurable: true,
			value: async () => {
				throw new DOMException('Clipboard access denied', 'NotAllowedError');
			}
		});
	});
	await page.getByRole('button', { name: 'Copier la commande Codex', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: 'Copie impossible' })).toBeVisible();
	const fallback = page.getByRole('textbox', { name: 'Commande Codex', exact: true });
	await expect(fallback).toHaveValue(commands.Codex);
	await expect(fallback).toBeFocused();
	expect(
		await fallback.evaluate((node: HTMLTextAreaElement) => node.value.slice(node.selectionStart, node.selectionEnd))
	).toBe(commands.Codex);
	await expect(success).toHaveCount(0);
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
	});
	await page.getByRole('button', { name: 'Copier la commande Claude', exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Commande Claude', exact: true })).toBeFocused();
	await expect(success).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	await capture('applications-copy-error');
});

test('native setup and explicit OAuth expansion keep configured, granted and usable access distinct', async ({
	page,
	context,
	browser,
	app,
	request
}) => {
	await activate(page, app);
	const noScript = await browser.newContext({
		storageState: await context.storageState(),
		javaScriptEnabled: false,
		viewport: page.viewportSize()!
	});
	const callback = 'http://127.0.0.1:47913/callback';
	const verifier = 'fictional-connection-verifier-'.repeat(3);
	const appName = 'Assistant de démonstration';
	const applicationsUrl = app.origin + '/enseignant/applications';
	await noScript.route(callback + '**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<p>Callback</p>' })
	);
	try {
		const reader = await noScript.newPage();
		await reader.goto(app.origin + '/enseignant/compte');
		await reader
			.getByRole('navigation', { name: 'Sections du compte' })
			.getByRole('link', { name: 'Applications connectées' })
			.click();
		await expect(reader).toHaveURL(applicationsUrl);
		await expect(reader.getByRole('heading', { name: 'Connecter un assistant' })).toBeInViewport();
		const setup = reader.getByRole('textbox', { name: 'Commande Codex', exact: true });
		await expect(setup).toHaveValue(`codex mcp add campus-local --url '${app.origin}/mcp'`);
		await expect(setup).toHaveAttribute('readonly', '');
		await expect(reader.getByRole('textbox', { name: 'Commande Claude', exact: true })).toHaveValue(
			`claude mcp add --transport http --scope user campus-local '${app.origin}/mcp' && claude mcp login campus-local`
		);
		await expect(reader.getByRole('button', { name: 'Copier la commande Codex', exact: true })).toHaveCount(0);
		await reader.getByText('Demander des droits supplémentaires avec Codex', { exact: true }).click();
		const expansion = reader.getByRole('textbox', { name: 'Commande Codex pour demander tous les droits' });
		await expect(expansion).toBeVisible();
		const command = await expansion.inputValue();
		expect(command).toBe(`codex mcp login campus-local --scopes ${mcpScopes.join(',')}`);
		const requestedScopes = command.split(' --scopes ')[1].split(',');
		await expect(reader.getByRole('heading', { name: 'Aucune application autorisée' })).toBeVisible();

		const resource = app.origin + '/mcp';
		const unauthenticated = await request.get(resource);
		expect(unauthenticated.status()).toBe(401);
		const initialScopes = /\bscope="([^"]+)"/.exec(unauthenticated.headers()['www-authenticate'])?.[1];
		expect(initialScopes).toBe('modules:read');
		const registration = await request.post(app.origin + '/api/auth/oauth2/register', {
			data: {
				client_name: appName,
				redirect_uris: [callback],
				token_endpoint_auth_method: 'none',
				application_type: 'native',
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code']
			}
		});
		expect(registration.status()).toBe(201);
		const { client_id: clientId } = await registration.json();
		const authorize = async (scope: string) => {
			const query = new URLSearchParams({
				client_id: clientId,
				redirect_uri: callback,
				response_type: 'code',
				scope,
				resource,
				state: 'fictional-connection-state',
				code_challenge: createHash('sha256').update(verifier).digest('base64url'),
				code_challenge_method: 'S256',
				prompt: 'consent'
			});
			await reader.goto(app.origin + '/api/auth/oauth2/authorize?' + query);
			await expect(reader.getByRole('heading', { name: `Autoriser ${appName}` })).toBeVisible();
		};
		const exchange = async () => {
			await expect(reader).toHaveURL(/^http:\/\/127\.0\.0\.1:47913\/callback\?/);
			const code = new URL(reader.url()).searchParams.get('code');
			expect(code).toBeTruthy();
			const response = await request.post(app.origin + '/api/auth/oauth2/token', {
				form: {
					grant_type: 'authorization_code',
					client_id: clientId,
					code: code!,
					code_verifier: verifier,
					redirect_uri: callback,
					resource
				}
			});
			expect(response.status()).toBe(200);
			return response.json();
		};
		const rpc = (accessToken: string, method: 'tools/list' | 'tools/call', params?: { name: string }) =>
			request.post(resource, {
				headers: {
					authorization: 'Bearer ' + accessToken,
					accept: 'application/json, text/event-stream',
					'mcp-protocol-version': '2025-11-25'
				},
				data: { jsonrpc: '2.0', id: 1, method, params }
			});
		const accept = reader.getByRole('button', { name: `Autoriser ${appName}`, exact: true });
		const grant = reader.getByRole('region', { name: `Autorisation de ${appName}` });
		await authorize(initialScopes!);
		await expect(reader.getByRole('checkbox', { name: 'Tout autoriser' })).toHaveCount(0);
		await accept.click();
		const first = await exchange();
		expect(first.scope).toBe(initialScopes);
		await reader.goto(applicationsUrl);
		await expect(grant.getByText('Autorisation accordée', { exact: true })).toBeVisible();
		await expect(grant.getByText('Lire les notes et exports', { exact: true })).toHaveCount(0);
		const narrow = await rpc(first.access_token, 'tools/list');
		expect(narrow.status()).toBe(200);
		expect(await narrow.text()).not.toContain('get_grade_grid');
		const moduleRead = await rpc(first.access_token, 'tools/call', { name: 'get_import_context' });
		expect(moduleRead.status()).toBe(200);
		const packet = await moduleRead.text();
		const message = /^data: (\{.*\})$/m.exec(packet)?.[1] ?? packet;
		expect(JSON.parse(message)).toMatchObject({ result: { structuredContent: { modules: expect.any(Array) } } });

		await authorize(requestedScopes.join(' '));
		const approveAll = reader.getByRole('checkbox', { name: 'Tout autoriser', exact: true });
		await expect(approveAll).not.toBeChecked();
		await reader.getByRole('button', { name: 'Refuser', exact: true }).click();
		await expect(reader).toHaveURL(/error=access_denied/);
		await reader.goto(applicationsUrl);
		await expect(grant.getByText('Lire les notes et exports', { exact: true })).toHaveCount(0);

		await authorize(requestedScopes.join(' '));
		const persistence = reader.getByRole('checkbox', { name: 'Maintenir l’accès jusqu’à révocation' });
		await expect(persistence).not.toBeChecked();
		await approveAll.check();
		await accept.click();
		const expanded = await exchange();
		expect(expanded.scope.split(' ').sort()).toEqual([...mcpScopes].sort());
		await reader.goto(applicationsUrl);
		await expect(grant.getByText('Lire les notes et exports', { exact: true })).toBeVisible();
		const available = await rpc(expanded.access_token, 'tools/list');
		expect(available.status()).toBe(200);
		expect(await available.text()).toContain('get_grade_grid');
		await grant.locator('summary', { hasText: 'Révoquer l’accès' }).click();
		await grant.getByRole('button', { name: 'Révoquer l’accès', exact: true }).click();
		await expect(reader.getByRole('heading', { name: 'Aucune application autorisée' })).toBeVisible();
		expect((await rpc(expanded.access_token, 'tools/list')).status()).toBe(401);
	} finally {
		await noScript.close();
	}
});
