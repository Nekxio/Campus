import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { deploymentReadinessPath, releaseShaHeader } from '../src/lib/deployment-readiness.js';
import { checkedProductionSha, productionOrigin, type ProductionEnvironment } from './production.js';

const attempts = 3;
const timeoutMs = 5000;
const transientStatuses = new Set([404, 502, 503, 504]);
const hasDirective = (response: Response, header: string, value: string) =>
	response.headers
		.get(header)
		?.split(',')
		.some((directive) => directive.trim().toLowerCase() === value);
const protectedResponse = (response: Response) =>
	hasDirective(response, 'cache-control', 'no-store') && hasDirective(response, 'x-robots-tag', 'noindex');
const hasPagePolicy = (response: Response) => {
	const policy = response.headers.get('content-security-policy') ?? '';
	const directives = policy.split(/[;,]/).map((part) => part.trim());
	return (
		directives.includes("frame-ancestors 'self'") &&
		directives.includes("default-src 'self'") &&
		directives.some((part) => /^script-src 'self' 'nonce-[^']+'$/.test(part))
	);
};

export const verifyProductionDeployment = async (
	settings: ProductionEnvironment,
	{
		request = fetch,
		pause = (milliseconds: number) => delay(milliseconds),
		report = console.info
	}: {
		request?: typeof fetch;
		pause?: (milliseconds: number) => Promise<void>;
		report?: (message: string) => void;
	} = {}
) => {
	const origin = productionOrigin(settings);
	const httpOrigin = origin.replace(/^https:/, 'http:');
	const sha = checkedProductionSha(settings);
	const checks = [
		{
			name: 'static asset',
			url: origin + '/icons/campus-32.png',
			requestOptions: { method: 'HEAD' },
			matches: (response: Response) =>
				response.status === 200 &&
				hasDirective(response, 'x-robots-tag', 'noindex') &&
				hasDirective(response, 'x-content-type-options', 'nosniff') &&
				response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() === 'image/png'
		},
		{
			name: 'database readiness',
			url: origin + deploymentReadinessPath,
			requestOptions: { method: 'GET', headers: { [releaseShaHeader]: sha } },
			matches: (response: Response) =>
				response.status === 204 &&
				response.headers.get(releaseShaHeader) === sha &&
				hasDirective(response, 'cache-control', 'no-store')
		},
		{
			name: 'sign-in page',
			url: origin + '/connexion',
			requestOptions: { method: 'GET' },
			matches: (response: Response) =>
				response.status === 200 &&
				protectedResponse(response) &&
				response.headers.get('content-type')?.split(';', 1)[0].trim() === 'text/html' &&
				hasPagePolicy(response)
		},
		{
			name: 'anonymous home',
			url: origin + '/',
			requestOptions: { method: 'GET' },
			matches: (response: Response) =>
				response.status === 303 &&
				protectedResponse(response) &&
				['/connexion', origin + '/connexion'].includes(response.headers.get('location') ?? '')
		},
		{
			name: 'anonymous session',
			url: origin + '/api/session',
			requestOptions: { method: 'GET' },
			matches: (response: Response) => response.status === 401 && protectedResponse(response)
		},
		{
			name: 'HTTP-to-HTTPS redirect',
			url: httpOrigin + '/connexion',
			requestOptions: { method: 'GET' },
			matches: (response: Response) =>
				[301, 308].includes(response.status) && response.headers.get('location') === origin + '/connexion'
		}
	];
	for (const check of checks) {
		const stage = `Production HTTPS ${check.name}`;
		for (let attempt = 1; attempt <= attempts; attempt++) {
			const response = await request(check.url, {
				...check.requestOptions,
				credentials: 'omit',
				redirect: 'manual',
				signal: AbortSignal.timeout(timeoutMs)
			}).catch(() => undefined);
			report(
				`${stage} (${attempt}/${attempts}): ${response ? `HTTP ${response.status}` : 'transport failure or timeout'}`
			);
			if (response) {
				await response.body?.cancel().catch(() => undefined);
				if (check.matches(response)) break;
				if (!transientStatuses.has(response.status)) throw new Error(`${stage} received an unexpected response.`);
			}
			if (attempt === attempts) throw new Error(`${stage} failed after ${attempts} attempts.`);
			await pause(attempt * 1000);
		}
	}
	report('Production HTTPS readiness checks passed.');
};

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
	verifyProductionDeployment(process.env).catch((cause: unknown) => {
		console.error(cause instanceof Error ? cause.message : 'Production HTTPS readiness checks failed.');
		process.exitCode = 1;
	});
}
