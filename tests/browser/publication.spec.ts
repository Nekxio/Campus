import { readFormActionCommand, readFormActionReceipt } from './support/form-actions.js';
import type { Page } from '@playwright/test';
import { test as base, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import type { BrowserFixture } from './support/process.js';
import {
	publicationDecisionSchema,
	publicationReceiptSchema,
	type PublicationDecision
} from '../../src/lib/domain/publication.js';

type ExpectedFailure = { path: string; status: number | 'net::ERR_FAILED' };
const test = base.extend<{ runtime: ExpectedFailure[] }>({
	runtime: [
		async ({ context, app }, use) => {
			// Keep the server alive until runtime assertions finish.
			const expected: ExpectedFailure[] = [];
			const errors: string[] = [];
			const matches = (url: string, status: ExpectedFailure['status']) =>
				expected.some((failure) => failure.path === new URL(url).pathname && failure.status === status);
			const observe = (page: Page) => {
				page.on('pageerror', (error) => errors.push(error.message));
				page.on('console', (message) => {
					if (message.type() !== 'error') return;
					const url = message.location().url;
					if (
						message.text().startsWith('TypeError: Failed to fetch') &&
						message.text().includes('/src/runtime/app/forms/client.js') &&
						expected.some((failure) => failure.status === 'net::ERR_FAILED' && failure.path.startsWith('/enseignant/'))
					)
						return;
					// Only Chromium's resource diagnostic for an explicitly expected fault is allowed.
					if (
						url &&
						expected.some(
							(failure) =>
								matches(url, failure.status) &&
								message.text() ===
									(typeof failure.status === 'number'
										? `Failed to load resource: the server responded with a status of ${failure.status} (Conflict)`
										: 'Failed to load resource: net::ERR_FAILED')
						)
					)
						return;
					errors.push(message.text());
				});
			};
			context.pages().forEach(observe);
			context.on('page', observe);
			context.on('response', (response) => {
				if (response.status() >= 400 && !matches(response.url(), response.status()))
					errors.push(`HTTP ${response.status()} ${response.url()}`);
			});
			context.on('requestfailed', (request) => {
				if (!matches(request.url(), 'net::ERR_FAILED') || request.failure()?.errorText !== 'net::ERR_FAILED')
					errors.push(`${request.failure()?.errorText} ${request.url()}`);
			});
			try {
				await use(expected);
			} finally {
				expect(errors, `No unexpected JavaScript, console, HTTP or network errors on ${app.origin}`).toEqual([]);
			}
		},
		{ auto: true }
	]
});

function reviewUrl(app: BrowserFixture) {
	return `${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`;
}
function publishButton(page: Page) {
	return page.getByRole('button', {
		name: /^(?:Activer le partage étudiant|Approuver les contenus et activer la diffusion)$/
	});
}
async function decide(page: Page, app: BrowserFixture, action: PublicationDecision['action']) {
	const response = page.waitForResponse(
		(response) =>
			response.url() ===
				`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?/decidePublication` &&
			response.request().method() === 'POST'
	);
	if (action === 'publish') await publishButton(page).click();
	else {
		await page.getByRole('button', { name: 'Dépublier', exact: true }).click();
		const dialog = page.getByRole('alertdialog', { name: 'Dépublier ce cours ?', exact: true });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'Dépublier ce cours', exact: true }).click();
	}
	const saved = await response;
	expect(saved.status()).toBe(200);
	const command = publicationDecisionSchema.parse(await readFormActionCommand(saved.request()));
	expect(command.action).toBe(action);
	const receipt = publicationReceiptSchema.parse(await readFormActionReceipt(saved));
	expect(receipt.requestId).toBe(command.requestId);
	expect(receipt.contextId).toBe(app.ids.publicationContext);
	expect(receipt.publicPath).toBe('/modules/' + app.ids.publicationContext);
	await expect(page.getByRole('button', { name: 'Actualiser les références', exact: true }).first()).toBeEnabled();
	return { command, receipt };
}

test('mobile review reads the student preview before approving a private change @mobile', async ({ app, page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await activate(page, app);
	await page.goto(reviewUrl(app));
	const jump = page.getByRole('link', { name: 'Consulter l’aperçu étudiant' });
	const approve = publishButton(page);
	await expect(approve).toHaveCount(1);
	await expect(approve).toBeInViewport();
	await jump.click();
	const preview = page.getByRole('region', { name: 'Aperçu privé du contenu étudiant' });
	await expect(preview).toBeFocused();
	await page.locator('#publication-sections-trigger').click();
	await page.getByRole('link', { name: 'Dossiers et remises', exact: true }).click();
	const section = `#review-${app.ids.publicationContext}-dossiers`;
	await expect(page.locator(section)).toBeFocused();
	await page.getByRole('link', { name: 'Revenir aux actions de publication' }).click();
	await expect(page.getByRole('group', { name: 'Actions de publication' })).toBeFocused();
	expect(new URL(page.url()).hash).toBe(section);
	await expect(page.getByText(/La section demandée n’est pas disponible/)).toHaveCount(0);
	await expect(approve).toBeInViewport();
	await expect(approve).toBeEnabled();
	await approve.click();
	await expect(page.getByRole('heading', { name: 'Diffusion automatique' })).toBeVisible();
	await expect(approve).toHaveCount(0);
});

test('preparation checklist keeps preview and publication controls in place', async ({ app, page }, info) => {
	if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 844 });
	await activate(page, app);
	await page.goto(reviewUrl(app));
	const trigger = page.getByRole('button', { name: /^Vérifier la préparation/ });
	await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
	const review = page.locator('.review-sections');
	await expect(trigger.locator('..')).toHaveCSS('border-bottom-width', '0px');
	await expect(review).toHaveCSS('border-top-width', '1px');
	await page.screenshot({ path: info.outputPath('publication-review.png'), animations: 'disabled' });
	const reviewTop = () => review.evaluate((element) => (element as HTMLElement).offsetTop);
	const beforeOpening = await reviewTop();
	await trigger.focus();
	await trigger.press('Enter');
	const checklist = page.getByRole('dialog', { name: 'Vérifier la préparation', exact: true });
	await expect(checklist).toBeVisible();
	await expect(
		checklist.getByRole('region', { name: 'Contenus présents (5)', exact: true }).getByRole('listitem')
	).toHaveCount(5);
	const rubric = checklist.getByRole('link', { name: 'Modifier le barème', exact: true });
	const row = rubric.locator('..');
	await expect(rubric).toContainText('Barème');
	expect((await rubric.boundingBox())!.width).toBeGreaterThanOrEqual((await row.boundingBox())!.width - 1);
	expect((await rubric.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await expect(rubric).toHaveAttribute('href', new RegExp(`/bareme\\?contexte=${app.ids.publicationContext}&`));
	expect(Math.abs((await reviewTop()) - beforeOpening)).toBeLessThanOrEqual(1);
	expect(await checklist.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
	await page.screenshot({ path: info.outputPath('publication-preparation-checklist.png'), animations: 'disabled' });
	await page.keyboard.press('Escape');
	await expect(checklist).toBeHidden();
	await expect(trigger).toBeFocused();
	await expect(publishButton(page)).toBeEnabled();

	await page.goto(`${app.origin}/enseignant/modules/${app.ids.module}/publication?contexte=${app.ids.currentContext}`);
	await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
	await trigger.click();
	const missing = checklist.getByRole('region', { name: 'Contenus absents de l’aperçu', exact: true });
	const complete = missing.getByRole('link').first();
	await expect(complete).toHaveAttribute('href', new RegExp(`[?&]contexte=${app.ids.currentContext}(?:&|$)`));
	await complete.click();
	await expect(page).toHaveURL(new RegExp(`/enseignant/modules/${app.ids.module}(?:/bareme)?\\?`));
	await expect(checklist).toBeHidden();
});

test('preview scroll chains to the page at its boundaries', async ({ app, page }, testInfo) => {
	test.skip(testInfo.project.name !== 'desktop', 'The preview has its own scroll area on desktop.');
	await page.setViewportSize({ width: 1440, height: 800 });
	await activate(page, app);
	await page.goto(reviewUrl(app));
	const preview = page.getByRole('region', {
		name: 'Contenu de l’aperçu, défilement au clavier'
	});
	await preview.scrollIntoViewIfNeeded();
	await preview.evaluate((element) => {
		element.scrollTop = element.scrollHeight;
	});
	await preview.hover();
	const before = await page.evaluate(() => window.scrollY);
	await page.mouse.wheel(0, 500);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
});

test('a course awaiting approval keeps its public snapshot until the teacher enables continuous sharing', async ({
	app,
	page,
	request
}) => {
	const path = app.origin + '/modules/' + app.ids.publicationContext;
	const before = await request.get(path + '/__data.json');
	expect(before.ok()).toBe(true);
	const snapshot = await before.text();
	await activate(page, app);
	await page.goto(app.origin + '/enseignant/modules/' + app.ids.publicationModule);
	await readyModuleEditor(page);
	await page.getByLabel('Nom du cours', { exact: true }).fill('PRIVATE_UNPUBLISHED_TITLE_MARKER');
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith('/enseignant/modules/' + app.ids.publicationModule + '?/saveModule') &&
			response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	expect((await saved).status()).toBe(200);
	const after = await request.get(path + '/__data.json');
	expect(await after.text()).toBe(snapshot);
	await page.goto(
		`${app.origin}/enseignant/modules/${app.ids.publicationModule}/publication?contexte=${app.ids.publicationContext}`
	);
	await expect(page.getByText('Titre, description ou objectifs modifiés', { exact: true })).toBeVisible();
	await expect(page.locator('.preview-content')).toContainText('PRIVATE_UNPUBLISHED_TITLE_MARKER');
	await page.goto(path);
	await expect(page.getByRole('heading', { name: 'Application web · publication démo', exact: true })).toBeVisible();
	expect(await page.content()).not.toContain('PRIVATE_UNPUBLISHED_TITLE_MARKER');
	await expect(page.getByRole('region', { name: 'Supports du cours', exact: true })).toBeVisible();
});

test('publish, unpublish and republish retain the exact module and class URLs', async ({
	app,
	context,
	page,
	request
}) => {
	await activate(page, app);
	await page.goto(reviewUrl(app));
	const modulePath = '/modules/' + app.ids.publicationContext;
	const classPath = '/classes/' + app.ids.currentClass;
	const publicLink = page.getByRole('link', {
		name: 'Voir la page publiée · nouvel onglet',
		exact: true
	});
	await expect(publicLink).toHaveAttribute('href', modulePath);
	const published = await decide(page, app, 'publish');
	await expect(page.locator('.publication-state')).toContainText('Chaque enregistrement actualise la page étudiante.');
	await expect(publicLink).toHaveAttribute('href', modulePath);
	const first = await request.get(app.origin + modulePath + '/__data.json');
	expect(first.status()).toBe(200);
	expect(first.headers()['cache-control']).toBe('no-store');
	expect(first.headers()['x-robots-tag']).toBe('noindex, nofollow');
	expect(await first.text()).toContain('course-version-2.pdf');
	const directory = await context.newPage();
	const moduleLink = directory.getByRole('link').and(directory.locator(`a[href$="${modulePath}"]`));
	const directoryResponse = await directory.goto(app.origin + classPath);
	expect(directoryResponse?.status()).toBe(200);
	await expect(moduleLink).toBeVisible();
	expect(await moduleLink.evaluate((link: HTMLAnchorElement) => new URL(link.href).pathname)).toBe(modulePath);
	const unpublished = await decide(page, app, 'unpublish');
	expect(unpublished.receipt.revision).toBe(published.receipt.revision + 1);
	expect(unpublished.receipt.unpublishedAt).not.toBeNull();
	await expect(publicLink).toHaveCount(0);
	await expect(page.locator('.publication-state')).toContainText('La page du cours n’est plus consultable.');
	const unavailable = await request.get(app.origin + modulePath);
	expect(unavailable.status()).toBe(404);
	expect(unavailable.headers()['cache-control']).toBe('no-store');
	expect(unavailable.headers()['x-robots-tag']).toBe('noindex, nofollow');
	expect((await directory.reload())?.status()).toBe(200);
	await expect(moduleLink).toHaveCount(0);
	const republished = await decide(page, app, 'publish');
	expect(republished.receipt.revision).toBe(unpublished.receipt.revision + 1);
	expect(republished.receipt.unpublishedAt).toBeNull();
	await expect(publicLink).toHaveAttribute('href', modulePath);
	const restored = await request.get(app.origin + modulePath + '/__data.json');
	expect(restored.status()).toBe(200);
	const restoredSnapshot = await restored.text();
	expect((await directory.reload())?.status()).toBe(200);
	await expect(moduleLink).toBeVisible();
	expect(await moduleLink.evaluate((link: HTMLAnchorElement) => new URL(link.href).pathname)).toBe(modulePath);
	// A delayed retry of the earlier unpublish must not undo the newer republication.
	const replay = await page.request.post(
		`${app.origin}/api/teaching/modules/${app.ids.publicationModule}/publication`,
		{
			headers: { Origin: app.origin, 'Idempotency-Key': unpublished.command.requestId },
			data: unpublished.command
		}
	);
	expect(replay.status()).toBe(200);
	expect(publicationReceiptSchema.parse(await replay.json())).toEqual(unpublished.receipt);
	const afterReplay = await request.get(app.origin + modulePath + '/__data.json');
	expect(afterReplay.status()).toBe(200);
	expect(await afterReplay.text()).toBe(restoredSnapshot);
});

test('a real second window causes 409 without replacing the reviewed preview before manual refresh', async ({
	app,
	page,
	context,
	request,
	runtime
}) => {
	const endpoint = `/enseignant/modules/${app.ids.publicationModule}/publication?/decidePublication`;
	runtime.push({ path: endpoint.split('?')[0], status: 409 });
	await activate(page, app);
	await page.goto(reviewUrl(app));
	await expect(publishButton(page)).toBeEnabled();
	const preview = page.locator('.preview-content');
	const reviewed = await preview.textContent();
	const publicBefore = await request.get(`${app.origin}/modules/${app.ids.publicationContext}/__data.json`);
	expect(publicBefore.status()).toBe(200);
	const other = await context.newPage();
	try {
		await other.goto(`${app.origin}/enseignant/modules/${app.ids.publicationModule}`);
		await readyModuleEditor(other);
		await other.getByLabel('Nom du cours', { exact: true }).fill('Version enregistrée dans la deuxième fenêtre');
		const saved = other.waitForResponse(
			(response) =>
				response.url().endsWith('/enseignant/modules/' + app.ids.publicationModule + '?/saveModule') &&
				response.request().method() === 'POST'
		);
		await other.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
		expect((await saved).status()).toBe(200);
		await other.goto(reviewUrl(app));
		await expect(other.locator('.preview-content')).toContainText('Version enregistrée dans la deuxième fenêtre');
		await decide(other, app, 'publish');
		await expect(other.locator('.publication-state')).toContainText(
			'Chaque enregistrement actualise la page étudiante.'
		);
		const changedPublic = await request.get(`${app.origin}/modules/${app.ids.publicationContext}/__data.json`);
		expect(changedPublic.status()).toBe(200);
		const publishedSnapshot = await changedPublic.text();
		expect(publishedSnapshot).not.toBe(await publicBefore.text());
		expect(publishedSnapshot).toContain('Version enregistrée dans la deuxième fenêtre');
		expect(await preview.textContent()).toBe(reviewed);
		const conflicted = page.waitForResponse(
			(response) => response.url().endsWith(endpoint) && response.request().method() === 'POST'
		);
		await publishButton(page).click();
		expect((await conflicted).status()).toBe(409);
		const feedback = page.getByRole('alert').filter({ hasText: 'Version à vérifier de nouveau' });
		await expect(feedback).toBeVisible();
		await expect(feedback).toContainText('Votre aperçu est conservé.');
		expect(await preview.textContent()).toBe(reviewed);
		await expect(preview).not.toContainText('Version enregistrée dans la deuxième fenêtre');
		await expect(publishButton(page)).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Dépublier', exact: true })).toBeDisabled();
		const afterConflict = await request.get(`${app.origin}/modules/${app.ids.publicationContext}/__data.json`);
		expect(afterConflict.status()).toBe(200);
		expect(await afterConflict.text()).toBe(publishedSnapshot);
		await page.getByRole('button', { name: 'Actualiser les références', exact: true }).first().click();
		await expect(preview).toContainText('Version enregistrée dans la deuxième fenêtre');
		await expect(feedback).toHaveCount(0);
		await expect(page.locator('.publication-state')).toContainText(
			'Chaque enregistrement actualise la page étudiante.'
		);
		await expect(publishButton(page)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Dépublier', exact: true })).toBeEnabled();
	} finally {
		await other.close();
	}
});

test('a committed publication with a lost response retries the identical command and receipt', async ({
	app,
	page,
	request,
	runtime
}) => {
	const endpoint = `/enseignant/modules/${app.ids.publicationModule}/publication?/decidePublication`;
	runtime.push({ path: endpoint.split('?')[0], status: 'net::ERR_FAILED' });
	await activate(page, app);
	await page.goto(reviewUrl(app));
	await expect(publishButton(page)).toBeEnabled();
	const reviewed = await page.locator('.preview-content').textContent();
	const commands: { body: string | null; key: string | undefined }[] = [];
	const receipts: ReturnType<typeof publicationReceiptSchema.parse>[] = [];
	await page.route(app.origin + endpoint, async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		const command = await readFormActionCommand<PublicationDecision>(route.request());
		commands.push({ body: JSON.stringify(command), key: command.requestId });
		const saved = await route.fetch();
		expect(saved.status()).toBe(200);
		receipts.push(publicationReceiptSchema.parse(await readFormActionReceipt(saved)));
		if (commands.length === 1) await route.abort('failed');
		else await route.fulfill({ response: saved });
	});
	await publishButton(page).click();
	const interrupted = page.getByRole('alert').filter({ hasText: 'Publication interrompue' });
	await expect(interrupted).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Diffusion automatique' })).toHaveCount(0);
	await page.evaluate(() => {
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: async () => {
					throw new DOMException('Denied', 'NotAllowedError');
				}
			}
		});
	});
	await page.getByRole('button', { name: 'Copier le lien du cours', exact: true }).click();
	const manualLink = page.getByRole('textbox', { name: 'Lien à copier', exact: true });
	await expect(manualLink).toHaveValue(`${app.origin}/modules/${app.ids.publicationContext}`);
	await expect(manualLink).toBeFocused();
	await expect(interrupted).toBeVisible();
	expect(await page.locator('.preview-content').textContent()).toBe(reviewed);
	expect(commands).toHaveLength(1);
	expect(receipts).toHaveLength(1);
	const committed = await request.get(`${app.origin}/modules/${app.ids.publicationContext}/__data.json`);
	expect(committed.status()).toBe(200);
	const snapshot = await committed.text();
	expect(snapshot).toContain('course-version-2.pdf');
	await expect(publishButton(page)).toBeEnabled();
	const retried = await decide(page, app, 'publish');
	expect(commands).toHaveLength(2);
	expect(commands[1]).toEqual(commands[0]);
	expect(commands[0].key).toBe(retried.command.requestId);
	expect(receipts[1]).toEqual(receipts[0]);
	expect(retried.receipt).toEqual(receipts[0]);
	await expect(page.locator('.publication-state')).toContainText('Chaque enregistrement actualise la page étudiante.');
	const afterRetry = await request.get(`${app.origin}/modules/${app.ids.publicationContext}/__data.json`);
	expect(afterRetry.status()).toBe(200);
	expect(await afterRetry.text()).toBe(snapshot);
	await page.unroute(app.origin + endpoint);
	await decide(page, app, 'unpublish');
	await expect(page.locator('.publication-state')).toContainText('La page du cours n’est plus consultable.');
	// The old successful publish receipt is still exact after the opposite decision.
	const replay = await page.request.post(
		`${app.origin}/api/teaching/modules/${app.ids.publicationModule}/publication`,
		{
			headers: { Origin: app.origin, 'Idempotency-Key': retried.command.requestId },
			data: retried.command
		}
	);
	expect(replay.status()).toBe(200);
	expect(publicationReceiptSchema.parse(await replay.json())).toEqual(retried.receipt);
	expect((await request.get(`${app.origin}/modules/${app.ids.publicationContext}`)).status()).toBe(404);
});

test('a failed manual refresh or mismatched read preserves the review and blocks decisions until a validated read', async ({
	app,
	page,
	runtime
}) => {
	const endpoint = `/api/teaching/modules/${app.ids.publicationModule}/publication`;
	runtime.push({ path: endpoint, status: 'net::ERR_FAILED' });
	await activate(page, app);
	await page.goto(reviewUrl(app));
	await expect(publishButton(page)).toBeEnabled();
	const preview = page.locator('.preview-content');
	const reviewed = await preview.textContent();
	const refresh = page.getByRole('button', { name: 'Actualiser les références', exact: true }).first();
	let attempts = 0;
	const read = (url: URL) => url.origin === app.origin && url.pathname === endpoint;
	await page.route(read, async (route) => {
		if (route.request().method() !== 'GET') return route.fallback();
		attempts += 1;
		if (attempts === 1) return route.abort('failed');
		const response = await route.fetch();
		expect(response.status()).toBe(200);
		const data = await response.json();
		data.module = {
			id: '00000000-0000-4000-8000-000000000099',
			title: 'WRONG_REVIEW_MUST_NOT_BE_APPLIED'
		};
		await route.fulfill({ response, json: data });
	});
	for (let attempt = 1; attempt <= 2; attempt += 1) {
		await refresh.click();
		await expect(page.getByRole('alert')).toContainText('La version que vous avez examinée est conservée.');
		await expect(refresh).toBeEnabled();
		expect(attempts).toBe(attempt);
		expect(await preview.textContent()).toBe(reviewed);
		await expect(page.getByText('WRONG_REVIEW_MUST_NOT_BE_APPLIED', { exact: true })).toHaveCount(0);
		await expect(publishButton(page)).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Dépublier', exact: true })).toBeDisabled();
	}
	await page.unroute(read);
	const loaded = page.waitForResponse(
		(response) => new URL(response.url()).pathname === endpoint && response.request().method() === 'GET'
	);
	await refresh.click();
	expect((await loaded).status()).toBe(200);
	await expect(page.getByRole('alert')).toHaveCount(0);
	expect(await preview.textContent()).toBe(reviewed);
	await expect(publishButton(page)).toBeEnabled();
	await decide(page, app, 'publish');
	await expect(page.locator('.publication-state')).toContainText('Chaque enregistrement actualise la page étudiante.');
});
