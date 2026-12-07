import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDatabase, type Database } from '../db/index.js';
import { seedFoundationFixtures } from '../db/testing/fixtures.js';
import { assessmentDeadlines, rubricLines } from '../db/schema.js';
import { createServerTiming } from '../server-timing.js';
import { instrumentDatabaseClient } from '../db/timing.js';
import { editableModule } from '../../teaching/types.js';
import { getRubric, replaceRubric } from './grading.js';
import { getModule, updateModule } from './service.js';
import type { RubricDraft } from '../../domain/grading.js';

let client: Client;
let db: Database;
let ids: Awaited<ReturnType<typeof seedFoundationFixtures>>;

beforeEach(async () => {
	client = createClient({ url: ':memory:' });
	db = createDatabase(client);
	await migrate(db, { migrationsFolder: './drizzle' });
	ids = await seedFoundationFixtures(db);
});
afterEach(() => client.close());

const measure = async <T>(write: (database: Database) => Promise<T>) => {
	const timing = createServerTiming();
	const result = await write(createDatabase(instrumentDatabaseClient(client, timing)));
	const calls = Number(/desc="(\d+) calls"/.exec(timing.header())?.[1]);
	expect(calls).toBeGreaterThan(0);
	expect(calls).toBeLessThanOrEqual(34);
	return result;
};

const assessment = (position: number, lineCount: number): RubricDraft['assessments'][number] => {
	const groups = [{ id: crypto.randomUUID(), title: 'Criteria' }];
	return {
		id: crypto.randomUUID(),
		title: `Assessment ${position}`,
		kind: 'other',
		purpose: 'graded',
		groups,
		lines: Array.from({ length: lineCount }, (_, index) => ({
			id: crypto.randomUUID(),
			groupId: groups[0].id,
			label: `Criterion ${index}`,
			description: '',
			maxPoints: 20
		}))
	};
};

describe('Bounded draft saves', () => {
	it.each([45, 200])('saves %i stable lesson identities within the write budget', async (size) => {
		const before = await getModule(db, ids.secondModule);
		const draft = editableModule(before);
		const lessons = Array.from({ length: size }, (_, index) => ({
			id: crypto.randomUUID(),
			title: `Lesson ${index}`,
			startsAt: '2026-10-25T02:15:00+02:00',
			endsAt: '2026-10-25T02:45:00+01:00',
			recap: '',
			toDo: ''
		}));
		draft.contexts[0].lessons = lessons;
		const result = await measure((database) =>
			updateModule(database, before.id, { ...draft, expectedRevision: before.revision })
		);
		expect(result.contexts[0].lessons.map(({ id }) => id).sort()).toEqual(lessons.map(({ id }) => id).sort());
		expect(result.contexts[0].lessons[0]).toMatchObject({
			startsAt: '2026-10-25T00:15:00.000Z',
			endsAt: '2026-10-25T01:45:00.000Z'
		});
	});

	it.each([
		[20, 2],
		[100, 1000]
	])('saves %i assessments with up to %i criteria and retires only omitted children', async (size, lineCount) => {
		const before = await getRubric(db, ids.secondModule);
		const assessments = Array.from({ length: size }, (_, index) => assessment(index, index === 0 ? lineCount : 1));
		const context = before.contexts[0];
		const input = {
			assessments,
			results: [],
			contexts: [
				{
					id: context.id,
					expectedRevision: context.expectedRevision,
					deadlines: assessments.map(({ id }) => ({
						assessmentId: id,
						dueAt: '2026-10-25T02:45:00+01:00',
						submissionInstructions: ''
					}))
				}
			],
			expectedRevision: before.module.revision
		};
		const saved = await measure((database) => replaceRubric(database, ids.secondModule, input));
		const originalDeadlines = await db
			.select()
			.from(assessmentDeadlines)
			.where(eq(assessmentDeadlines.contextId, context.id));
		const original = assessments[0].lines.pop()!;
		const replacement = await measure((database) =>
			replaceRubric(database, ids.secondModule, {
				...input,
				expectedRevision: saved.module.revision,
				contexts: [
					{
						...input.contexts[0],
						expectedRevision: saved.contexts[0].expectedRevision,
						deadlines: input.contexts[0].deadlines.slice(1)
					}
				]
			})
		);
		expect(replacement.assessments).toEqual(assessments);
		const [retired] = await db.select().from(rubricLines).where(eq(rubricLines.id, original.id));
		expect(retired.retiredAt).toBeInstanceOf(Date);
		const remainingDeadlines = await db
			.select()
			.from(assessmentDeadlines)
			.where(eq(assessmentDeadlines.contextId, context.id));
		expect(remainingDeadlines).toEqual(
			originalDeadlines.filter(({ assessmentId }) => assessmentId !== assessments[0].id)
		);
	});
});
