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
	const success = page.getByRole('button', { name: 'Copié', exact: true });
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
		const width = (await button.boundingBox())?.width;
		await button.focus();
		await page.keyboard.press('Enter');
		await expect(success).toBeFocused();
		expect((await success.boundingBox())?.width).toBe(width);
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(commands[agent]);
		if (agent === 'Codex') {
			await expect(success).toHaveCSS('opacity', '1');
			await capture('applications-copied');
		}
		await expect(button).toBeFocused();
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
		const writes: string[] = [];
		Object.defineProperty(navigator.clipboard, 'writeText', {
			configurable: true,
			value: async (text: string) => {
				writes.push(text);
				document.body.dataset.commandWrites = JSON.stringify(writes);
			}
		});
	});
	await page.getByRole('button', { name: 'Copier la commande Codex', exact: true }).dblclick({ delay: 55 });
	await expect(success).toBeFocused();
	await expect(page.locator('body')).toHaveAttribute(
		'data-command-writes',
		JSON.stringify([commands.Codex, commands.Codex])
	);
	await expect(page.getByRole('alert').filter({ hasText: 'Copie impossible' })).toHaveCount(0);
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
	});
	await page.getByRole('button', { name: 'Copier la commande Claude', exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Commande Claude', exact: true })).toBeFocused();
	await expect(success).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	await capture('applications-copy-error');
});
