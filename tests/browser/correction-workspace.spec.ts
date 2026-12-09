import { test, expect } from './fixtures.js';
import { activate } from './support/auth.js';

test('detailed correction sends only the selected student’s private work in every queue', async ({ app, page }) => {
	await activate(page, app);
	const [commentOwner, selectedStudent] = app.ids.students;
	const url = `${app.origin}/enseignant/notation/${app.ids.currentContext}`;
	const comment = 'Les fonctionnalités sont bien maîtrisées.';
	const ownData = await page.request.get(`${url}/${commentOwner}/__data.json`);
	expect(ownData.ok()).toBe(true);
	expect(await ownData.text()).toContain(comment);
	for (const queue of ['etudiants', 'evaluations', 'blocages']) {
		for (const suffix of ['', '/__data.json']) {
			const response = await page.request.get(`${url}/${selectedStudent}${suffix}?file=${queue}`);
			expect(response.ok()).toBe(true);
			const content = await response.text();
			expect(content).toContain('Camille Demo');
			expect(content).toContain('Aline Moreau');
			expect(content).not.toContain(comment);
		}
	}
});
