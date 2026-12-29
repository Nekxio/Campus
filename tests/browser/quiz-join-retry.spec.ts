import { personalQuizCode } from './support/quiz-admission.js';
import type { NativeQuizFixture } from '../../src/lib/server/db/testing/quiz-fixtures.js';
import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

for (const failure of ['prepared reload', 'corrected name', 'lost claim response', 'two tabs'] as const) {
	test(`first quiz admission recovers from ${failure}`, async ({ app, page, context }) => {
		const fixture = await app.call<NativeQuizFixture>('native-quiz');
		await activate(page, app);
		const path = `/api/quizzes/${fixture.contextId}/rooms/${fixture.runId}`;
		const teacherPath = `/api/teaching/quiz-rooms/${fixture.runId}`;
		const url = `${app.origin}/modules/${fixture.contextId}/quiz/${fixture.runId}`;
		const opened = await context.request.post(`${app.origin}/api/teaching/quizzes/${fixture.quizId}/rooms`, {
			headers: { Origin: app.origin },
			data: { id: fixture.runId, quizId: fixture.quizId, expectedQuizRevision: fixture.quizRevision }
		});
		expect(opened.status()).toBe(200);
		await context.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
		await page.goto(url);
		const codes = await Promise.all(
			fixture.roster
				.slice(0, 2)
				.map((person) => personalQuizCode(context.request, app.origin, fixture.runId, person.id))
		);
		const name = page.getByLabel('Code individuel', { exact: true });
		await name.fill(codes[0]);
		const join = page.getByRole('button', { name: 'Rejoindre la salle', exact: true });
		if (failure === 'two tabs') {
			const second = await context.newPage();
			await second.goto(url);
			await second.getByLabel('Code individuel', { exact: true }).fill(codes[1]);
			const admissionResponses: number[] = [];
			context.on('response', (response) => {
				if (new URL(response.url()).pathname === path && ['PUT', 'POST'].includes(response.request().method()))
					admissionResponses.push(response.status());
			});
			await Promise.all([
				join.click(),
				second.getByRole('button', { name: 'Rejoindre la salle', exact: true }).click()
			]);
			await expect.poll(() => [...admissionResponses].sort()).toEqual([200, 200, 409]);
			const state = await (await context.request.get(app.origin + teacherPath)).json();
			expect(state.view.participants.filter((entry: { status: string }) => entry.status !== 'not_joined')).toHaveLength(
				1
			);
			const publicState = await (await context.request.get(app.origin + path)).json();
			expect(publicState.joined).toBe(true);
			const cookie = (await context.cookies(app.origin + path)).find((entry) => entry.name === 'coursely_quiz');
			expect(cookie?.httpOnly).toBe(true);
			await Promise.all([page.reload(), second.reload()]);
			const ready = (tab: typeof page) => tab.getByRole('heading', { name: 'Vous êtes dans la salle' });
			const resume = (tab: typeof page) => tab.getByRole('button', { name: 'Reprendre ici' });
			await expect.poll(async () => (await ready(page).count()) + (await ready(second).count())).toBe(1);
			const [first, other] = (await ready(page).isVisible()) ? [page, second] : [second, page];
			await resume(other).click();
			await expect(ready(other)).toBeVisible();
			await expect(resume(first)).toBeVisible();
			await first.evaluate(() => window.dispatchEvent(new Event('online')));
			const latest = (await (await context.request.get(app.origin + teacherPath)).json()).view;
			const participantId = latest.participants.find((p: { status: string }) => p.status === 'lobby').id;
			const started = await context.request.post(app.origin + teacherPath, {
				headers: { Origin: app.origin },
				data: {
					type: 'start',
					requestId: crypto.randomUUID(),
					review: { revision: latest.rosterRevision, participantIds: [participantId] }
				}
			});
			expect(started.status()).toBe(200);
			await expect(other.getByRole('timer')).toBeVisible();
			await expect(first.getByRole('timer')).toHaveCount(0);
			const choices = (tab: typeof page) => tab.getByRole('radio').or(tab.getByRole('checkbox'));
			const choice = choices(other).first();
			await choice.check();
			const savedId = await choice.inputValue();
			await expect(other.getByText('Réponses enregistrées', { exact: true })).toBeVisible();
			await resume(first).click();
			await expect(choices(first).first()).toBeChecked();
			await expect(choices(first).first()).toHaveValue(savedId);
			await expect(resume(other)).toBeVisible();
			await expect(choices(other)).toHaveCount(0);
			return;
		}
		let failed = false;
		await page.route('**' + path, async (route) => {
			if (route.request().method() !== 'POST' || failed) return route.continue();
			failed = true;
			if (failure === 'lost claim response') expect((await route.fetch()).status()).toBe(200);
			await route.abort('failed');
		});
		await join.click();
		await expect.poll(() => failed).toBe(true);
		await expect(join).toBeEnabled();
		const cookie = (await context.cookies(app.origin + path)).find((entry) => entry.name === 'coursely_quiz');
		expect(cookie?.httpOnly).toBe(true);
		expect(cookie?.sameSite).toBe('Strict');
		expect(cookie?.path).toBe(path);
		if (failure === 'prepared reload' || failure === 'corrected name') {
			const prepared = await (await context.request.get(app.origin + path)).json();
			expect(prepared).toMatchObject({ joined: false });
			expect(prepared).not.toHaveProperty('roster');
			await page.reload();
			await expect(name).toHaveValue('');
			await expect(name).toBeEnabled();
			await name.fill(failure === 'corrected name' ? codes[1] : codes[0]);
			await join.click();
		} else {
			const room = await (await context.request.get(app.origin + teacherPath)).json();
			const started = await context.request.post(app.origin + teacherPath, {
				headers: { Origin: app.origin },
				data: {
					type: 'start',
					requestId: crypto.randomUUID(),
					review: { revision: room.view.rosterRevision, participantIds: [fixture.roster[0].id] }
				}
			});
			expect(started.status()).toBe(200);
			await join.click();
		}
		if (failure === 'prepared reload' || failure === 'corrected name')
			await expect(page.getByRole('heading', { name: 'Vous êtes dans la salle', exact: true })).toBeVisible();
		else await expect(page.locator('#quiz-question-title')).toBeVisible();
		const recoveredCookie = (await context.cookies(app.origin + path)).find((entry) => entry.name === 'coursely_quiz');
		expect(recoveredCookie?.value).toBe(cookie?.value);
		if (failure === 'corrected name') {
			const state = await (await context.request.get(app.origin + teacherPath)).json();
			expect(state.view.participants[0].status).toBe('not_joined');
			expect(state.view.participants[1].status).toBe('lobby');
			await page.reload();
			await expect(page.getByRole('heading', { name: 'Vous êtes dans la salle', exact: true })).toBeVisible();
		}
	});
}
