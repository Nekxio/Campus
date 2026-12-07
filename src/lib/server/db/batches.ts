import type { BatchItem } from 'drizzle-orm/batch';
import { sql } from 'drizzle-orm';
import type { Database } from './index.js';

// Keep statements below 1,000 bound values even for the widest teaching rows.
export function batches<T>(rows: readonly T[], size = 100): T[][] {
	const result: T[][] = [];
	for (let offset = 0; offset < rows.length; offset += size) result.push(rows.slice(offset, offset + size));
	return result;
}
export const jsonIdSet = (ids: readonly string[]) => sql`(select value from json_each(${JSON.stringify(ids)}))`;
export const runWriteBatches = async (tx: Pick<Database, 'batch'>, statements: BatchItem<'sqlite'>[]) => {
	for (const [first, ...rest] of batches(statements, 32)) {
		await tx.batch([first, ...rest]);
	}
};
