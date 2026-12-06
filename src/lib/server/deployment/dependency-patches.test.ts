import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const projectRequire = createRequire(import.meta.url);

const resolveMinimatch = (require: NodeJS.Require) => {
	const manifest = pathToFileURL(require.resolve('minimatch/package.json'));
	const minimatch = require('minimatch/package.json') as {
		version: string;
		exports: { '.': { import: { default: string } } };
	};
	const entries = [
		['CommonJS', pathToFileURL(require.resolve('minimatch'))],
		['ESM', new URL(minimatch.exports['.'].import.default, manifest)]
	] as const;
	return { version: minimatch.version, entries };
};

describe.each([
	{ parent: 'eslint', rejectsOverflow: true },
	{ parent: '@stryker-mutator/core', rejectsOverflow: false }
])('$parent minimatch distribution', ({ parent, rejectsOverflow }) => {
	const { entries, version } = resolveMinimatch(createRequire(projectRequire.resolve(parent)));
	for (const [format, entry] of entries) {
		const diagnostic = `${parent} resolved minimatch ${version} at ${entry.pathname}. Check with a clean pnpm install --frozen-lockfile.`;
		it(`honors a configured expansion limit (${format})`, async () => {
			const { Minimatch } = await import(entry.href);
			const pattern = '**/../a/b/**/../c/d';
			const expand = () => new Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 2 }).set;
			if (rejectsOverflow) expect(expand, diagnostic).toThrow(RangeError);
			else expect(expand(), diagnostic).toHaveLength(2);
		});

		it(`preserves ordinary matching (${format})`, async () => {
			const { Minimatch } = await import(entry.href);
			const ordinary = new Minimatch('**/../a/b/**/../c/d', { optimizationLevel: 2 });
			expect(ordinary.set).toHaveLength(4);
			expect(ordinary.match('../a/b/../c/d')).toBe(true);
			expect(ordinary.match('x/a/b/y/c/d')).toBe(true);
			const small = new Minimatch('{x,*}/{0..9}', { optimizationLevel: 2 });
			expect(small.set).toHaveLength(10);
			expect(small.match('x/2')).toBe(true);
			expect(small.match('y/7')).toBe(true);
			expect(small.match('.y/5')).toBe(false);
			for (const optimizationLevel of [0, 1, 2]) {
				const normal = new Minimatch('src/**/*.ts', { optimizationLevel });
				expect(normal.match('src/routes/index.ts')).toBe(true);
				expect(normal.match('src/.private/index.ts')).toBe(false);
				expect(normal.match('src/routes/index.js')).toBe(false);
				expect(new Minimatch('src/Exact.ts', { optimizationLevel }).match('src/exact.ts')).toBe(false);
				expect(new Minimatch('src/Exact.ts', { optimizationLevel, nocase: true }).match('src/exact.ts')).toBe(true);
				expect(new Minimatch('a/../b', { optimizationLevel }).match('a/../b')).toBe(optimizationLevel !== 1);
				expect(new Minimatch('a/../b', { optimizationLevel }).match('b')).toBe(optimizationLevel !== 0);
			}
		});
	}
});
