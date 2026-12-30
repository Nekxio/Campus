import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionCommand } from './support/form-actions.js';

const summary = (page: Page) => page.getByRole('region', { name: 'Bilan des évaluations' });
const bilan = (page: Page) => page.getByRole('button', { name: 'Bilan', exact: true });
const returnToEntry = (page: Page) => page.getByRole('button', { name: 'Revenir à la saisie', exact: true });

test.beforeEach(({ page }) => page.setDefaultTimeout(15000));

const fontDiagnostics = new WeakMap<Page, () => Promise<void>>();
const jumpDiagnostics = new WeakMap<Page, unknown[]>();
test.afterEach(async ({ page }, info) => {
	await fontDiagnostics.get(page)?.();
	const jumps = jumpDiagnostics.get(page);
	if (jumps?.length) {
		await writeFile(info.outputPath('jump-geometry.json'), JSON.stringify(jumps, null, 2));
		if (info.status !== info.expectedStatus) await page.screenshot({ path: info.outputPath('jump-failure.png') });
	}
});

function observeInter(page: Page, info: TestInfo, origin: string) {
	const responses: { url: string; resourceType: string; status: number }[] = [];
	const failures: { url: string; resourceType: string; error: string | undefined }[] = [];
	let loaded: unknown = null;
	let probe: { url: string; httpStatus: number; bytes: number; sha256: string } | null = null;
	const interFile = (url: string) => /^inter-.*\.woff2$/.test(new URL(url).pathname.split('/').at(-1) ?? '');
	page.on('response', (response) => {
		if (interFile(response.url()))
			responses.push({
				url: response.url(),
				resourceType: response.request().resourceType(),
				status: response.status()
			});
	});
	page.on('requestfailed', (request) => {
		if (interFile(request.url()))
			failures.push({
				url: request.url(),
				resourceType: request.resourceType(),
				error: request.failure()?.errorText
			});
	});
	const persist = async () => {
		await writeFile(
			info.outputPath('inter-network.json'),
			JSON.stringify(
				{
					loaded,
					probe,
					responses,
					fontResponses: responses.filter((response) => response.resourceType === 'font'),
					nonFontResponses: responses.filter((response) => response.resourceType !== 'font'),
					revalidations: responses.filter((response) => response.status === 304),
					failures
				},
				null,
				2
			)
		);
	};
	fontDiagnostics.set(page, persist);
	return async () => {
		try {
			// Like annual-summary's probe: loaded faces plus an owned HTTP read of real font bytes.
			const font = await page.evaluate(async () => {
				const loads = await Promise.all(
					[400, 500, 600, 700].map(async (weight) => ({
						weight,
						faces: (
							await document.fonts.load(`${weight} 16px "Inter Variable"`, 'Évaluation Bilan à compléter 012')
						).map((face) => ({ family: face.family, status: face.status }))
					}))
				);
				await document.fonts.ready;
				return { family: getComputedStyle(document.body).fontFamily, loads };
			});
			loaded = font;
			expect(font.family).toContain('Inter Variable');
			for (const load of font.loads) {
				expect(load.faces.length, `Inter ${load.weight}: nonempty FontFaceSet.load`).toBeGreaterThan(0);
				for (const face of load.faces) {
					expect(face.family).toContain('Inter Variable');
					expect(face.status).toBe('loaded');
				}
			}
			const fontResponses = responses.filter((response) => response.resourceType === 'font');
			expect(fontResponses.length, 'Observed actual Inter font request').toBeGreaterThan(0);
			// A .woff2?import script is a URL module, not a font download. Preserve its raw status.
			for (const response of responses)
				expect([200, 304], `${response.resourceType} ${response.url}`).toContain(response.status);
			expect(failures, 'No failed Inter requests').toEqual([]);
			const latin = fontResponses.find((response) =>
				new URL(response.url).pathname.endsWith('/inter-latin-wght-normal.woff2')
			);
			if (!latin) throw new Error('No actual request for the installed Inter Latin font.');
			expect(new URL(latin.url).origin).toBe(origin);
			const response = await page.request.get(latin.url);
			const body = await response.body();
			probe = {
				url: latin.url,
				httpStatus: response.status(),
				bytes: body.byteLength,
				sha256: createHash('sha256').update(body).digest('hex')
			};
			expect(probe.httpStatus).toBe(200);
			expect(probe.bytes).toBe(48256);
			expect(probe.sha256).toBe('3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62');
			return { ...font, probe, responses: [...responses], failures: [...failures] };
		} finally {
			await persist();
		}
	};
}

async function selectProject(page: Page) {
	// Like grading.spec: a server-rendered select can be enabled before hydration.
	await expect(async () => {
		await page.getByLabel('Évaluation', { exact: true }).selectOption({ label: 'Projet' });
		await expect(page.getByRole('textbox', { name: /^Navigation(?: \(optionnel\))?$/ })).toBeVisible({
			timeout: 1000
		});
	}).toPass({ timeout: 15000 });
}

async function stableCorrectionLayout(page: Page) {
	const samples = await page.evaluate(async () => {
		const read = () => {
			const summary = document.getElementById('correction-summary')?.getBoundingClientRect();
			return {
				width: innerWidth,
				height: innerHeight,
				scrollHeight: document.scrollingElement?.scrollHeight,
				workspaceWidth: document.getElementById('workspace-content')?.getBoundingClientRect().width,
				summaryTop: summary ? summary.top + scrollY : null,
				summaryWidth: summary?.width,
				summaryHeight: summary?.height
			};
		};
		const samples = [read()];
		let stableFrames = 0;
		for (let frame = 0; frame < 30; frame++) {
			await new Promise<void>((done) => requestAnimationFrame(() => done()));
			const current = read();
			stableFrames = JSON.stringify(current) === JSON.stringify(samples.at(-1)) ? stableFrames + 1 : 0;
			samples.push(current);
			if (stableFrames === 3) return samples;
		}
		throw new Error('Correction responsive geometry did not settle before keyboard activation.');
	});
	const jumps = jumpDiagnostics.get(page) ?? [];
	jumps.push({ phase: 'layout-before-input', samples });
	jumpDiagnostics.set(page, jumps);
}

async function belowHeader(page: Page, target: Locator) {
	await expect(target).toBeFocused();
	const geometry = await target.evaluate((node) => {
		const rect = node.getBoundingClientRect();
		const header = document.querySelector('.teacher-header')?.getBoundingClientRect();
		const headerBottom = Math.max(0, header?.bottom ?? 0);
		const root = document.scrollingElement;
		const fullyVisible = (box: DOMRect) =>
			box.top >= headerBottom && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
		const measure = (element: Element | null) => {
			if (!element) return null;
			const box = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			return {
				tag: element.tagName,
				id: element.id,
				rect: box.toJSON(),
				scrollTop: element.scrollTop,
				scrollHeight: element.scrollHeight,
				clientHeight: element.clientHeight,
				maxScroll: Math.max(0, element.scrollHeight - element.clientHeight),
				overflowY: style.overflowY,
				scrollPaddingTop: style.scrollPaddingTop,
				scrollPaddingBottom: style.scrollPaddingBottom,
				scrollMarginTop: style.scrollMarginTop,
				fits: box.height <= innerHeight - headerBottom,
				fullyVisible: fullyVisible(box)
			};
		};
		const ancestors = [];
		for (let parent = node.parentElement; parent; parent = parent.parentElement) ancestors.push(measure(parent));
		const summary = document.getElementById('correction-summary');
		return {
			target: measure(node),
			top: rect.top,
			bottom: rect.bottom,
			minimumTop: rect.top + scrollY - (document.documentElement.scrollHeight - innerHeight),
			headerBottom,
			header: header?.toJSON(),
			viewport: { width: innerWidth, height: innerHeight },
			visualViewport: window.visualViewport
				? {
						height: visualViewport!.height,
						offsetTop: visualViewport!.offsetTop,
						scale: visualViewport!.scale
					}
				: null,
			scrollY,
			compatMode: document.compatMode,
			scrollingElement: measure(root),
			documentElement: measure(document.documentElement),
			body: measure(document.body),
			ancestors,
			focused: document.activeElement === node,
			activeElement: { tag: document.activeElement?.tagName, id: document.activeElement?.id },
			summary: measure(summary),
			entry: measure(document.getElementById('correction-entry')),
			summaryControls: summary
				? [...summary.querySelectorAll('button, a')]
						.filter((element) => element.getBoundingClientRect().width > 0)
						.map((element) => ({
							name: element.getAttribute('aria-label') ?? element.textContent?.trim(),
							...measure(element)
						}))
				: [],
			overflow: document.documentElement.scrollWidth - innerWidth
		};
	});
	const jumps = jumpDiagnostics.get(page) ?? [];
	jumps.push(geometry);
	jumpDiagnostics.set(page, jumps);
	expect(geometry.focused).toBe(true);
	expect(geometry.top).toBeGreaterThanOrEqual(geometry.headerBottom);
	await expect(target).toBeInViewport();
	if (geometry.target?.fits) {
		expect(geometry.target.fullyVisible, 'A jump target that fits must be completely visible').toBe(true);
		await expect(target).toBeInViewport({ ratio: 1 });
	} else {
		await expect(target.getByRole('heading', { name: 'Bilan des évaluations', exact: true })).toBeInViewport();
		await expect(returnToEntry(page)).toBeInViewport();
	}
	expect(geometry.overflow).toBeLessThanOrEqual(1);
}

async function jumpRoundTrip(page: Page) {
	const url = page.url();
	const draft = async () => {
		// Autosave temporarily locks the assessment and comment while the viewport changes.
		await expect(
			page.locator('#correction-form[aria-busy="true"], #semester-comment-form[aria-busy="true"]')
		).toHaveCount(0);
		return page
			.locator(
				'#correction-form input, #correction-form select, #correction-form textarea, #semester-comment-form textarea, #assessment-status, #assessment-choice'
			)
			.evaluateAll((nodes) =>
				nodes.map((node) => {
					const field = node as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
					return { id: field.id, value: field.value, disabled: field.disabled };
				})
			);
	};
	const before = await draft();
	// focus() + keyboard events do not wait for the sidebar's responsive layout to settle.
	await stableCorrectionLayout(page);
	await bilan(page).focus();
	await page.keyboard.press('Enter');
	await belowHeader(page, summary(page));
	await returnToEntry(page).focus();
	await page.keyboard.press('Space');
	await belowHeader(page, page.locator('#correction-entry'));
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	expect(page.url()).toBe(url);
	expect(new URL(page.url()).hash).toBe('');
	expect(await draft(), 'Internal jumps must not alter points, status, assessment or comment').toEqual(before);
}

test('local jumps preserve one draft through resize, invalid points, absence and delay decisions @mobile', async ({
	page,
	app
}, testInfo) => {
	const requireInter = observeInter(page, testInfo, app.origin);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
	await expect(page.locator('#correction-choice')).toBeEnabled();
	await writeFile(testInfo.outputPath('font-readiness.json'), JSON.stringify(await requireInter(), null, 2));
	const quiz = page.getByRole('textbox', { name: /^Total de points(?: \(optionnel\))?$/ });
	await expect(quiz).toBeEnabled();
	if (testInfo.project.name === 'mobile') {
		await expect(bilan(page)).toBeInViewport();
		await quiz.focus();
		await expect(quiz).toBeFocused();
		await belowHeader(page, quiz);
	} else {
		await expect(bilan(page)).toBeHidden();
		await expect(returnToEntry(page)).toBeHidden();
		const active = page.locator('.file-list a[aria-current="page"]');
		await expect(active).toBeInViewport({ ratio: 1 });
		expect(
			await active.evaluate((link) => {
				const { left, right, top, height } = link.getBoundingClientRect();
				return [left + 3, right - 3].every((x) => link.contains(document.elementFromPoint(x, top + height / 2)));
			})
		).toBe(true);
	}
	await selectProject(page);
	const point = page.getByRole('textbox', { name: /^Navigation(?: \(optionnel\))?$/ });
	await expect(point).toHaveValue('4');
	await expect(point).toHaveAccessibleDescription(/Maximum : 5 points/);
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	const comment = page.getByRole('textbox', {
		name: 'Commentaire privé du semestre (optionnel)',
		exact: true
	});
	await comment.fill('Brouillon privé conservé au redimensionnement');
	await point.fill('3');
	const original = await point.elementHandle();
	const requests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/api/teaching/') || request.isNavigationRequest()) requests.push(request.method());
	});
	for (const width of [320, 390, 768, 1440, 390]) {
		await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
		await expect(point).toHaveValue('3');
		await expect(comment).toHaveValue('Brouillon privé conservé au redimensionnement');
		expect(await point.evaluate((node, previous) => node === previous, original)).toBe(true);
		await expect(page.locator('#correction-form')).toHaveCount(1);
		await expect(page.locator('#assessment-status')).toHaveCount(1);
		if (width < 1280) await jumpRoundTrip(page);
		else {
			await expect(bilan(page)).toBeHidden();
			await expect(returnToEntry(page)).toBeHidden();
		}
	}
	if (testInfo.project.name === 'mobile') {
		await bilan(page).tap();
		await belowHeader(page, summary(page));
		await returnToEntry(page).tap();
		await belowHeader(page, page.locator('#correction-entry'));
	}
	expect(requests).toEqual([]);
	await point.fill('');
	await jumpRoundTrip(page);
	await expect(point).toHaveValue('');
	await point.fill('0');
	await jumpRoundTrip(page);
	await expect(point).toHaveValue('0');
	await point.fill('2.5');
	await page.keyboard.press('Tab');
	await expect(point).toHaveAttribute('aria-invalid', 'true');
	await jumpRoundTrip(page);
	await expect(point).toHaveValue('2.5');
	await point.fill('9');
	await page.keyboard.press('Tab');
	await expect(point).toHaveAttribute('aria-invalid', 'true');
	await jumpRoundTrip(page);
	await expect(point).toHaveValue('9');
	await point.fill('3');
	const status = page.getByLabel('Statut de l’évaluation', { exact: true });
	for (const absence of ['absent_unjustified', 'absent_justified']) {
		await status.selectOption(absence);
		await expect(point).toBeDisabled();
		await jumpRoundTrip(page);
		await expect(point).toHaveValue('3');
		await expect(page.getByRole('complementary', { name: 'Remise et suivi' })).toContainText(
			absence === 'absent_unjustified' ? 'Absence injustifiée · zéro' : 'Rattrapage à traiter'
		);
	}
	await status.selectOption('graded');
	await expect(point).toBeEnabled();
	await expect(point).toHaveValue('3');
	await page.getByRole('button', { name: 'Modifier la remise', exact: true }).click();
	await expect(page.getByLabel(/^Date de remise(?: \(optionnel\))?$/)).toHaveValue('2026-10-12T09:10');
	const delay = page.getByLabel('Décision de retard ou non-remise', { exact: true });
	const context = page.getByRole('complementary', { name: 'Remise et suivi' });
	await expect(context).toContainText('2 jours · −2,0 /20');
	for (const [value, label] of [
		['exempt', 'Exception de retard accordée'],
		['refused', 'Production refusée · zéro'],
		['automatic', '2 jours · −2,0 /20']
	]) {
		await delay.selectOption(value);
		await expect(context).toContainText(label);
		await jumpRoundTrip(page);
		await expect(point).toHaveValue('3');
	}
	await expect(page.getByRole('link', { name: 'Ouvrir la remise', exact: true })).toHaveAttribute(
		'href',
		'https://example.test/fictional-submission'
	);
	await page.getByRole('button', { name: 'Modifier la remise', exact: true }).click();
	await expect(page.locator('#submission-fields')).toHaveCount(0);
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	await expect(comment).toHaveCount(0);
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	await expect(comment).toHaveValue('Brouillon privé conservé au redimensionnement');
	expect(requests).toEqual([]);
});

test('jumps retain network retry and real 409 drafts without merging the comment save', async ({
	page,
	app,
	context
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
	await expect(page.locator('#correction-choice')).toBeEnabled();
	await expect(page.getByRole('textbox', { name: /^Total de points(?: \(optionnel\))?$/ })).toBeEnabled();
	await page.setViewportSize({ width: 390, height: 844 });
	await selectProject(page);
	const point = page.getByRole('textbox', { name: /^Navigation(?: \(optionnel\))?$/ });
	await point.fill('3');
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	const comment = page.getByRole('textbox', {
		name: 'Commentaire privé du semestre (optionnel)',
		exact: true
	});
	const text = 'Commentaire privé indépendant des points';
	await comment.fill(text);
	await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: app.origin });
	await page.getByRole('button', { name: 'Copier', exact: true }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
	const endpoint = '**/enseignant/notation/*/*?/saveAssessment';
	const commands: unknown[] = [];
	await page.route(endpoint, async (route) => {
		commands.push(await readFormActionCommand(route.request()));
		if (commands.length === 1) await route.abort('failed');
		else await route.continue();
	});
	const save = page.getByRole('button', { name: 'Enregistrer Projet', exact: true });
	await save.click();
	const feedback = page.getByRole('alert').filter({ hasText: 'Vérifiez la correction' });
	await expect(feedback).toBeFocused();
	await expect(point).toHaveValue('3');
	await jumpRoundTrip(page);
	await expect(comment).toHaveValue(text);
	const saved = page.waitForResponse(
		(response) => response.url().endsWith('?/saveAssessment') && response.status() === 200
	);
	await save.click();
	await saved;
	await expect(save).toBeDisabled();
	expect(commands).toHaveLength(2);
	expect(commands[1]).toEqual(commands[0]);
	await expect(comment).toHaveValue(text);
	await expect(page.getByText('Commentaire non enregistré', { exact: true })).toBeVisible();
	const commentSaved = page.waitForResponse(
		(response) => response.url().endsWith('?/saveComment') && response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Enregistrer le commentaire', exact: true }).click();
	expect((await commentSaved).status()).toBe(200);
	await page.reload();
	await expect(page.getByRole('textbox', { name: /^Total de points(?: \(optionnel\))?$/ })).toBeEnabled();
	await selectProject(page);
	await expect(point).toHaveValue('3');
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	await expect(comment).toHaveValue(text);
	await point.fill('2');
	await comment.fill('Brouillon conservé pendant le conflit');
	await app.call('conflict-correction');
	const conflict = page.waitForResponse(
		(response) =>
			response.url().endsWith('?/saveAssessment') && response.request().method() === 'POST' && response.status() === 409
	);
	await save.click();
	await conflict;
	await expect(page.getByRole('alert').filter({ hasText: 'Version à actualiser' })).toBeFocused();
	await jumpRoundTrip(page);
	await expect(point).toHaveValue('2');
	await expect(comment).toHaveValue('Brouillon conservé pendant le conflit');
	await expect(save).toBeDisabled();
	await page.getByRole('button', { name: 'Recharger la version actuelle', exact: true }).click();
	await expect(page.getByRole('alertdialog', { name: 'Recharger la correction ?' })).toBeVisible();
	await page.getByRole('button', { name: 'Continuer à modifier', exact: true }).click();
	await expect(point).toHaveValue('2');
	await page.getByRole('button', { name: 'Recharger la version actuelle', exact: true }).click();
	await page.getByRole('button', { name: 'Recharger et remplacer', exact: true }).click();
	await expect(page.getByRole('textbox', { name: /^Total de points(?: \(optionnel\))?$/ })).toBeEnabled();
	await selectProject(page);
	await expect(point).toHaveValue('5');
	await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
	await expect(comment).toHaveValue(text);
});
