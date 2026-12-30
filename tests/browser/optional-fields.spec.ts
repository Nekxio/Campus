import type { Locator, Page } from '@playwright/test';
import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { test, expect, readyModuleEditor } from './fixtures.js';
import { activate } from './support/auth.js';
import { readFormActionCommand, readFormActionReceipt } from './support/form-actions.js';

const expectOptional = async (field: Locator) => {
	await expect(field).toBeVisible();
	await expect(field).toHaveJSProperty('required', false);
	await expect(field).not.toHaveAttribute('aria-required', 'true');
};

const openPrivateComment = async (page: Page) => {
	const field = page.getByRole('textbox', {
		name: 'Commentaire privé du semestre (optionnel)',
		exact: true
	});
	await expect(async () => {
		if (!(await field.isVisible()))
			await page.getByRole('button', { name: 'Commentaire privé du semestre', exact: true }).click();
		await expect(field).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60000 });
	return field;
};

test('a long course description keeps its selection and the next field within reach @mobile', async ({ app, page }) => {
	await activate(page, app);
	await page.setViewportSize({ width: 320, height: 844 });
	await page.goto(app.origin + '/enseignant/modules/nouveau');
	await expect(page.locator('#module-form')).toHaveAttribute('data-enhanced', 'true');
	await page.locator('summary').filter({ hasText: 'Informations facultatives' }).click();
	const description = page.getByLabel('Description (optionnel)', { exact: true });
	const objectives = page.getByLabel('Objectifs pédagogiques (optionnel)', { exact: true });
	const text = Array.from({ length: 100 }, (_, i) => `Paragraphe ${i + 1} du cours fictif à relire.`).join('\n\n');
	await description.fill(text);
	const checkHeight = async () => {
		const metrics = await description.evaluate((field) => ({
			height: field.getBoundingClientRect().height,
			limit: Math.min(12 * parseFloat(getComputedStyle(field).lineHeight), innerHeight * 0.45),
			overflow: field.scrollHeight - field.clientHeight,
			scroll: getComputedStyle(field).overflowY
		}));
		expect(Math.abs(metrics.height - metrics.limit)).toBeLessThanOrEqual(1);
		expect(metrics.overflow).toBeGreaterThan(0);
		expect(metrics.scroll).toBe('auto');
	};
	await checkHeight();
	await description.press('Tab');
	await expect(objectives).toBeFocused();
	await expect(objectives).toBeInViewport();
	await description.focus();
	await description.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(3, 26, 'backward'));
	const selection = () =>
		description.evaluate((field: HTMLTextAreaElement) => [
			field.selectionStart,
			field.selectionEnd,
			field.selectionDirection
		]);
	await description.press('Shift+Tab');
	const expand = page.getByRole('button', { name: 'Agrandir', exact: true });
	await expect(expand).toBeFocused();
	await expand.press('Enter');
	await expect(description).toBeFocused();
	expect(await selection()).toEqual([3, 26, 'backward']);
	expect((await description.boundingBox())!.height).toBeGreaterThan(844 * 0.45);
	await page.setViewportSize({ width: 640, height: 390 });
	await page.getByRole('button', { name: 'Réduire', exact: true }).click();
	await expect(description).toBeFocused();
	expect(await selection()).toEqual([3, 26, 'backward']);
	await checkHeight();
	await description.press('ArrowLeft');
	expect((await selection()).slice(0, 2)).toEqual([3, 3]);
	await description.evaluate((field: HTMLTextAreaElement) => {
		const end = field.value.length - 1;
		field.setSelectionRange(end, end);
	});
	await description.press('ArrowRight');
	expect((await selection()).slice(0, 2)).toEqual([text.length, text.length]);
	await expect.poll(() => description.evaluate((field) => field.scrollTop)).toBeGreaterThan(0);
	await expect(description).toHaveValue(text);
	await description.press('Tab');
	await expect(objectives).toBeFocused();
});

test('the active description line stays visible with inline save actions during keyboard navigation @mobile', async ({
	app,
	page
}) => {
	await activate(page, app);
	await page.setViewportSize({ width: 320, height: 844 });
	const path = app.origin + '/enseignant/modules/' + app.ids.publicationModule;
	await page.goto(path);
	await expect(page.locator('#module-form')).toHaveAttribute('data-enhanced', 'true');
	const description = page.getByLabel('Description (optionnel)', { exact: true });
	const save = page.getByRole('button', { name: 'Enregistrer le cours', exact: true });
	const paragraphs = Array.from({ length: 100 }, (_, i) => `Paragraphe fictif ${String(i + 1).padStart(3, '0')}.`);
	const text = paragraphs.join('\n\n');
	await page.getByLabel('Nom du cours', { exact: true }).click();
	await page.keyboard.press('Tab');
	await expect(page.getByRole('button', { name: 'Agrandir', exact: true })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(description).toBeFocused();
	const saved = page.waitForResponse(
		(response) => response.url() === path + '?/saveModule' && response.request().method() === 'POST'
	);
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText(text);
	await expect(save).toHaveCount(1);
	await expect(save).toBeEnabled();
	await expect(save).toBeVisible();
	await expect(page.locator('.editor-save-bar')).toHaveCSS('position', 'static');
	expect(await readFormActionReceipt(await saved)).toMatchObject({ description: text });
	await expect(page.locator('#module-form')).toHaveAttribute('aria-busy', 'false');

	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('ArrowLeft');
	await expect(description).toHaveJSProperty('selectionStart', 0);
	// Short paragraphs occupy one line each. Hit-test both edges at the actual caret column.
	const activeLine = () =>
		description.evaluate((field: HTMLTextAreaElement) => {
			const { selectionStart, selectionEnd } = field;
			const row = field.value.slice(0, selectionStart).split('\n').length - 1;
			const style = getComputedStyle(field);
			const rect = field.getBoundingClientRect();
			const height = parseFloat(style.lineHeight);
			const x = rect.left + field.clientLeft + parseFloat(style.paddingLeft) + 1;
			const y = rect.top + field.clientTop + parseFloat(style.paddingTop) + row * height - field.scrollTop;
			return {
				selectionStart,
				selectionEnd,
				top: document.elementFromPoint(x, y + 1) === field,
				bottom: document.elementFromPoint(x, y + height - 1) === field
			};
		});
	for (let step = 1; step <= 24; step++) {
		await page.keyboard.press('ArrowDown');
		if (![6, 8, 10, 24].includes(step)) continue;
		const start = text.indexOf(paragraphs[step / 2]);
		await expect(description).toBeFocused();
		await expect.poll(activeLine).toEqual({ selectionStart: start, selectionEnd: start, top: true, bottom: true });
		await expect(description).toBeInViewport({ ratio: 1 });
	}
	expect(await description.evaluate((field) => field.scrollTop)).toBeGreaterThan(0);
	await page.keyboard.press('Tab');
	await expect(page.getByLabel('Objectifs pédagogiques (optionnel)', { exact: true })).toBeFocused();
});

test('optional module information and private comments stay optional and can be saved empty', async ({ app, page }) => {
	test.setTimeout(360000);
	await activate(page, app);
	const modulePath = `/enseignant/modules/${app.ids.module}`;
	const moduleEndpoint = `${modulePath}?/saveModule`;
	await page.goto(`${app.origin}${modulePath}?contexte=${app.ids.currentContext}`);
	await readyModuleEditor(page);
	const title = page.getByLabel('Nom du cours', { exact: true });
	const description = page.getByLabel('Description (optionnel)', { exact: true });
	const objectives = page.getByLabel('Objectifs pédagogiques (optionnel)', { exact: true });
	await expect(title).toHaveJSProperty('required', true);
	await expect(title).toHaveAttribute('aria-required', 'true');
	await expectOptional(description);
	await expectOptional(objectives);
	await expect(description).toHaveAttribute('maxlength', '20000');
	const updatedTitle = `${await title.inputValue()} — informations facultatives`;
	await title.fill(updatedTitle);
	await description.fill('');
	await objectives.fill('');
	const moduleSaved = page.waitForResponse(
		(response) => response.url().endsWith(moduleEndpoint) && response.request().method() === 'POST'
	);
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	const moduleResponse = await moduleSaved;
	expect(moduleResponse.status()).toBe(200);
	expect(await readFormActionCommand(moduleResponse.request())).toMatchObject({
		description: '',
		objectives: []
	});
	await expect(page.locator('.editor-save-bar [role="status"]')).toHaveText(
		'Toutes les modifications sont enregistrées.'
	);
	await page.reload();
	await readyModuleEditor(page);
	await expect(description).toHaveValue('');
	await expect(objectives).toHaveValue('');
	await expectOptional(description);
	await expectOptional(objectives);
	await title.fill('');
	await page.getByRole('button', { name: 'Enregistrer le cours', exact: true }).first().click();
	await expect(title).toHaveAttribute('aria-invalid', 'true');
	await title.fill(updatedTitle);
	await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
	const comment = await openPrivateComment(page);
	await expectOptional(comment);
	await expect(comment).toHaveAttribute('maxlength', '10000');
	const commentEndpoint = `/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}?/saveComment`;
	const saveComment = async (content: string) => {
		await comment.fill(content);
		const saved = page.waitForResponse(
			(response) => response.url().endsWith(commentEndpoint) && response.request().method() === 'POST'
		);
		await page.getByRole('button', { name: 'Enregistrer le commentaire', exact: true }).click();
		const response = await saved;
		expect(response.status()).toBe(200);
		expect(await readFormActionCommand(response.request())).toMatchObject({ content });
		await expect(page.getByText('Commentaire privé enregistré.', { exact: true })).toBeVisible();
	};
	await saveComment('Commentaire fictif à effacer.');
	await saveComment('');
	await page.reload();
	const reloadedComment = await openPrivateComment(page);
	await expect(reloadedComment).toHaveValue('');
	await expectOptional(reloadedComment);
});

test('correction and comment saves follow their own draft and keep unchanged failed requests retryable', async ({
	app,
	page
}) => {
	await activate(page, app);
	await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
	const point = page.getByRole('textbox', { name: 'Total de points', exact: true });
	await expect(point).toBeEnabled();
	const savedPoint = await point.inputValue();
	const changedPoint = String(Number(savedPoint) > 0 ? Number(savedPoint) - 1 : 1);
	const saveCorrection = page.locator('button[type="submit"][form="correction-form"]');
	const comment = await openPrivateComment(page);
	const savedComment = await comment.inputValue();
	const saveComment = page.getByRole('button', { name: 'Enregistrer le commentaire', exact: true });
	await expect(saveCorrection).toBeDisabled();
	await expect(saveComment).toBeDisabled();
	await point.fill(changedPoint);
	await expect(saveCorrection).toBeEnabled();
	await expect(saveComment).toBeDisabled();
	await point.fill(savedPoint);
	await expect(saveCorrection).toBeDisabled();
	await comment.fill(`${savedComment} Commentaire fictif.`);
	await expect(saveComment).toBeEnabled();
	await expect(saveCorrection).toBeDisabled();
	await comment.fill(savedComment);
	await expect(saveComment).toBeDisabled();

	for (const operation of [
		{
			endpoint: '**/enseignant/notation/*/*?/saveAssessment',
			field: point,
			value: changedPoint,
			save: saveCorrection
		},
		{
			endpoint: '**/enseignant/notation/*/*?/saveComment',
			field: comment,
			value: `${savedComment} Commentaire fictif.`,
			save: saveComment
		}
	]) {
		const requests: unknown[] = [];
		await page.route(operation.endpoint, async (route) => {
			requests.push(await readFormActionCommand(route.request()));
			if (requests.length === 1) await route.abort('failed');
			else await route.continue();
		});
		await operation.field.fill(operation.value);
		await operation.save.click();
		await expect(
			page.getByRole('alert').getByText('Connexion interrompue. Vos saisies sont conservées ; réessayez.', {
				exact: true
			})
		).toBeVisible();
		await expect(operation.field).toHaveValue(operation.value);
		await expect(operation.save).toBeEnabled();
		const saved = page.waitForResponse(
			async (response) =>
				response.request().method() === 'POST' &&
				JSON.stringify(await readFormActionCommand(response.request())) === JSON.stringify(requests[0])
		);
		await operation.save.click();
		expect((await saved).status()).toBe(200);
		await expect(operation.save).toBeDisabled();
		expect(requests).toHaveLength(2);
		expect(requests[1]).toEqual(requests[0]);
		await page.unroute(operation.endpoint);
	}
});

test('an empty retained proposal comment is optional and saves without accepting points', async ({ app, page }) => {
	const database = createClient({ url: pathToFileURL(app.manifest.databasePath).href });
	try {
		const recordedPoints = () =>
			database.execute({
				sql: 'SELECT c.id, c.assessment_id, c.status, c.revision, s.line_id, s.points FROM correction c LEFT JOIN score s ON s.correction_id = c.id WHERE c.context_id = ? AND c.student_id = ? ORDER BY c.id, s.line_id',
				args: [app.ids.currentContext, app.ids.students[0]]
			});
		const before = (await recordedPoints()).rows;
		await activate(page, app);
		await page.goto(
			`${app.origin}/enseignant/propositions?proposition=${app.ids.proposals[0]}&contexte=${app.ids.currentContext}`
		);
		const comment = page.getByRole('textbox', {
			name: 'Commentaire retenu (optionnel)',
			exact: true
		});
		await expect(async () => {
			if (!(await comment.isVisible()))
				await page.getByRole('button', { name: 'Examiner le commentaire', exact: true }).click();
			await expect(comment).toBeVisible({ timeout: 1000 });
		}).toPass({ timeout: 60000 });
		await expectOptional(comment);
		await expect(comment).toHaveAttribute('maxlength', '10000');
		await comment.fill('');
		const endpoint = '/enseignant/propositions?/decideProposal';
		const saved = page.waitForResponse(
			(response) => response.url().endsWith(endpoint) && response.request().method() === 'POST'
		);
		await page.getByRole('button', { name: 'Reprendre le commentaire', exact: true }).click();
		const response = await saved;
		expect(response.status()).toBe(200);
		const command = await readFormActionCommand<{ decision: unknown }>(response.request());
		expect(command.decision).toMatchObject({
			action: 'accept_comment',
			content: ''
		});
		expect(command.decision).not.toHaveProperty('scores');
		expect(await readFormActionReceipt(response)).toMatchObject({ state: 'pending', commentState: 'accepted' });
		await expect(comment).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Valider les points', exact: true })).toBeEnabled();
		expect((await recordedPoints()).rows).toEqual(before);
		const storedComment = await database.execute({
			sql: 'SELECT content FROM semester_comment WHERE context_id = ? AND student_id = ?',
			args: [app.ids.currentContext, app.ids.students[0]]
		});
		expect(storedComment.rows[0].content).toBe('');
		await page.goto(`${app.origin}/enseignant/notation/${app.ids.currentContext}/${app.ids.students[0]}`);
		await expect(await openPrivateComment(page)).toHaveValue('');
	} finally {
		database.close();
	}
});
