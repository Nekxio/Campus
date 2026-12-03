import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const wrangler = createRequire(require.resolve('wrangler/package.json'));
const { Miniflare, convertV4MiniflareOptions } = wrangler('miniflare');
const { build } = wrangler('esbuild');

const settings = {
	ORIGIN: 'https://campus.fixture.invalid',
	BETTER_AUTH_SECRET: 'fictional-isolated-worker-settings-123456789',
	TURSO_DATABASE_URL: 'https://database.fixture.invalid',
	TURSO_AUTH_TOKEN: 'fictional-only'
};

const statementResult = (stmt, identifier) => {
	const sql = stmt.sql;
	if (/^(BEGIN|COMMIT|ROLLBACK)\b/i.test(sql)) return { cols: [], rows: [], affected_row_count: 0 };
	assert.match(sql, /from "oauth_resource"/i);
	const columns = sql.slice('select '.length, sql.indexOf(' from ')).split(', ');
	const fields = {
		id: { type: 'text', value: identifier },
		identifier: { type: 'text', value: identifier },
		name: { type: 'text', value: 'Fixture resource' }
	};
	return {
		cols: columns.map((column) => ({ name: column.replaceAll('"', '') })),
		rows: [columns.map((column) => fields[column.replaceAll('"', '')] ?? { type: 'null' })],
		affected_row_count: 0
	};
};

test(
	'Better Auth reuses its initialization and keeps concurrent Turso transactions in their own requests',
	{ timeout: 15_000 },
	async () => {
		const bundled = await build({
			stdin: {
				contents: `
import { withAuth } from './src/lib/server/auth/runtime.ts';
const usedClients = new WeakSet();
export default {
	async fetch(request) {
		const path = new URL(request.url).pathname;
		let rawClient;
		const result = await withAuth(async (auth, client, origin) => {
			rawClient = client;
			if (usedClients.has(client)) throw new Error('Turso client reused across requests');
			usedClients.add(client);
			if (path === '/initialize') return {};
			const transactions = [];
			const transaction = client.transaction.bind(client);
			client.transaction = (mode) => {
				transactions.push(path);
				return transaction(mode);
			};
			const context = await auth.$context;
			const identifier = origin + path;
			const policy = await context.adapter.transaction((tx) =>
				tx.findOne({ model: 'oauthResource', where: [{ field: 'identifier', value: identifier }] })
			);
			return { resource: policy?.identifier, transactions };
		});
		return Response.json({ ...result, closed: rawClient.closed });
	}
};`,
				resolveDir: process.cwd()
			},
			bundle: true,
			write: false,
			format: 'esm',
			platform: 'browser',
			conditions: ['workerd', 'worker', 'production'],
			external: ['node:*', 'cloudflare:workers'],
			plugins: [
				{
					name: 'fictional-auth-env',
					setup(builder) {
						builder.onResolve({ filter: /^\$app\/env\/private$/ }, () => ({
							path: 'private',
							namespace: 'fixture'
						}));
						builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
							contents: Object.entries(settings)
								.map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`)
								.join('\n')
						}));
					}
				}
			]
		});

		const firstStarted = Promise.withResolvers();
		const secondFinished = Promise.withResolvers();
		const transactionCommits = [];
		let seedReads = 0;
		const runtime = new Miniflare(
			convertV4MiniflareOptions({
				modules: true,
				compatibilityDate: '2026-10-11',
				compatibilityFlags: ['nodejs_compat'],
				cf: false,
				script: bundled.outputFiles[0].text,
				outboundService: async (request) => {
					const url = new URL(request.url);
					assert.equal(url.origin, settings.TURSO_DATABASE_URL);
					assert.equal(url.pathname, '/v2/pipeline');
					const body = await request.json();
					let baton = body.baton ?? null;
					const results = [];
					const storedSql = new Map();
					for (const item of body.requests) {
						let response;
						if (item.type === 'store_sql') {
							storedSql.set(item.sql_id, item.sql);
							response = { type: 'store_sql' };
						} else if (item.type === 'batch') {
							const identifier = item.batch.steps[1].stmt.args[0].value;
							if (identifier.endsWith('/first')) {
								firstStarted.resolve();
								await secondFinished.promise;
							}
							baton = identifier;
							response = {
								type: 'batch',
								result: {
									step_results: item.batch.steps.map(({ stmt }) =>
										statementResult({ sql: stmt.sql ?? storedSql.get(stmt.sql_id) }, identifier)
									),
									step_errors: item.batch.steps.map(() => null)
								}
							};
						} else if (item.type === 'execute') {
							const identifier = item.stmt.args[0]?.value;
							if (identifier === settings.ORIGIN + '/mcp' && ++seedReads === 1) {
								results.push({
									type: 'error',
									error: { code: 'SQLITE_ERROR', message: 'no such table: oauth_resource' }
								});
								continue;
							}
							if (item.stmt.sql === 'COMMIT') transactionCommits.push(baton);
							response = { type: 'execute', result: statementResult(item.stmt, identifier) };
						} else {
							assert.equal(item.type, 'close');
							baton = null;
							response = { type: 'close' };
						}
						results.push({ type: 'ok', response });
					}
					return Response.json({ baton, results });
				}
			})
		);
		const run = async (path) => {
			const response = await runtime.dispatchFetch('http://localhost' + path, { signal: AbortSignal.timeout(5_000) });
			if (response.status !== 200) assert.fail(await response.text());
			return response.json();
		};
		try {
			// The provider tolerates a failed seed at startup and retries from the next instance.
			assert.deepEqual(await run('/initialize'), { closed: true });
			assert.deepEqual(await run('/initialize'), { closed: true });
			assert.equal(seedReads, 2);

			const first = run('/first');
			try {
				await Promise.race([
					firstStarted.promise,
					first.then(() => assert.fail('The first request finished without reaching Turso'))
				]);
				assert.deepEqual(await run('/second'), {
					resource: settings.ORIGIN + '/second',
					transactions: ['/second'],
					closed: true
				});
			} finally {
				secondFinished.resolve();
				assert.deepEqual(await first, {
					resource: settings.ORIGIN + '/first',
					transactions: ['/first'],
					closed: true
				});
			}
			assert.deepEqual(transactionCommits, [settings.ORIGIN + '/second', settings.ORIGIN + '/first']);
			assert.equal(seedReads, 2, 'warm requests must skip the startup seed');
		} finally {
			await runtime.dispose();
		}
	}
);
