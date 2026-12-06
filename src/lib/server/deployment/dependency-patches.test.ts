import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const projectRequire = createRequire(import.meta.url);
const eslintRequire = createRequire(projectRequire.resolve('eslint'));
const minimatchManifest = pathToFileURL(eslintRequire.resolve('minimatch/package.json'));
const minimatch = eslintRequire('minimatch/package.json') as {
	version: string;
	exports: { '.': { import: { default: string } } };
};
const entries = [
	['CommonJS', pathToFileURL(eslintRequire.resolve('minimatch'))],
	['ESM', new URL(minimatch.exports['.'].import.default, minimatchManifest)]
] as const;

describe('minimatch security backport', () => {
	for (const [format, entry] of entries) {
		it(`resolves the patched distribution from ESLint (${format})`, async () => {
			const diagnostic = `ESLint resolved minimatch ${minimatch.version} at ${entry.pathname}. Check with a clean pnpm install --frozen-lockfile.`;
			const source = await readFile(entry, 'utf8');
			expect(source.includes('globParts.length >= braceExpandMax'), diagnostic).toBe(true);
			expect(source.includes('if (globParts.length > 1000) return globParts;'), diagnostic).toBe(true);
		});

		it(`preserves ordinary matching (${format})`, async () => {
			const { Minimatch } = await import(entry.href);
			const ordinary = new Minimatch('**/../a/b/**/../c/d', { optimizationLevel: 2 });
			expect(ordinary.set).toHaveLength(4);
			expect(ordinary.match('../a/b/../c/d')).toBe(true);
			expect(ordinary.match('x/a/b/y/c/d')).toBe(true);
			const small = new Minimatch('{x,*}/{0..9}', { optimizationLevel: 2 });
			expect(small.set).toHaveLength(10);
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
