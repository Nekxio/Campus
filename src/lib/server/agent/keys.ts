import { rosterAgentPermissions, type RosterAgentAction } from '../../domain/roster-agent.js';
import { proposalAgentPermissions, type ProposalAgentAction } from '../../domain/proposals.js';
import { quizAgentPermissions, type QuizAgentAction } from '../../domain/quiz-agent.js';
import { and, eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { Client } from '@libsql/client/web';
import type { Auth } from '../auth.js';
import { createDatabase } from '../db/index.js';
import { apikey, user } from '../db/schema.js';
import { agentConfigId, agentPermissions, type AgentAction } from '../../domain/module-import.js';
import { httpFailure, McpOperationError } from '../../mcp/failure.js';

export async function issueAgentKey(
	auth: Auth,
	client: Client,
	email: string,
	name = 'Codex',
	days = 30,
	withCorrections = false,
	withQuizzes = false,
	withRoster = false
) {
	if (!Number.isInteger(days) || days < 1 || days > 90 || !name.trim() || name.length > 64)
		throw new Error('Use a name and a key duration between 1 and 90 days.');
	const db = createDatabase(client);
	const [teacher] = await db.select().from(user).where(eq(user.email, email.trim().toLowerCase()));
	if (!teacher || teacher.role !== 'teacher') throw new Error('An existing teacher account is required.');
	return auth.api.createApiKey({
		body: {
			configId: agentConfigId,
			userId: teacher.id,
			name: name.trim(),
			expiresIn: days * 86400,
			permissions: {
				...agentPermissions,
				...(withCorrections ? proposalAgentPermissions : {}),
				...(withQuizzes ? quizAgentPermissions : {}),
				...(withRoster ? rosterAgentPermissions : {})
			}
		}
	});
}
export async function revokeAgentKey(client: Client, email: string, keyId: string) {
	const db = createDatabase(client);
	const [teacher] = await db.select({ id: user.id }).from(user).where(eq(user.email, email.trim().toLowerCase()));
	if (!teacher) throw new Error('Teacher account not found.');
	const removed = await db
		.delete(apikey)
		.where(and(eq(apikey.id, keyId), eq(apikey.referenceId, teacher.id), eq(apikey.configId, agentConfigId)))
		.returning({ id: apikey.id });
	return removed.length === 1;
}
export function agentBearer(request: Request) {
	const match = /^Bearer ([A-Za-z\d_]{64,200})$/.exec(request.headers.get('authorization') ?? '');
	if (!match) error(401, 'Une clé agent valide est nécessaire.');
	return match[1];
}
export async function authenticateAgent(
	auth: Auth,
	client: Client,
	key: string,
	action: AgentAction | ProposalAgentAction | QuizAgentAction | RosterAgentAction
) {
	const verified = await auth.api.verifyApiKey({
		body: {
			configId: agentConfigId,
			key,
			permissions:
				action === 'roster_manage'
					? { 'class-rosters': ['manage'] }
					: action.startsWith('quiz_')
						? { 'quiz-drafts': [action === 'quiz_read' ? 'read' : 'write'] }
						: action.startsWith('proposal_')
							? { 'correction-proposals': [action === 'proposal_read' ? 'read' : 'create'] }
							: { 'module-drafts': [action] }
		}
	});
	if (!verified.valid || !verified.key) {
		const limited = ['RATE_LIMITED', 'RATE_LIMIT_EXCEEDED', 'USAGE_EXCEEDED'].includes(verified.error?.code ?? '');
		if (limited) {
			const details = verified.error && 'details' in verified.error ? verified.error.details : null;
			const delay = details && typeof details === 'object' && 'tryAgainIn' in details ? details.tryAgainIn : null;
			throw Object.assign(
				new McpOperationError(
					httpFailure(
						429,
						true,
						typeof delay === 'number' && Number.isFinite(delay) ? Math.max(1, Math.ceil(delay / 1000)) : undefined
					)
				),
				{ status: 429 }
			);
		}
		error(401, 'Clé agent invalide, expirée, révoquée ou sans ce droit.');
	}
	if (!verified.key.expiresAt) error(401, 'Une clé agent à durée limitée est nécessaire.');
	const [teacher] = await createDatabase(client)
		.select({ id: user.id, role: user.role })
		.from(user)
		.where(eq(user.id, verified.key.referenceId));
	if (!teacher || teacher.role !== 'teacher') error(403, 'Accès enseignant requis.');
	return { teacherId: teacher.id, keyId: verified.key.id, permissions: verified.key.permissions };
}
export function requireRubricPermission(permissions: unknown) {
	const parsed: unknown = typeof permissions === 'string' ? JSON.parse(permissions) : permissions;
	if (
		!parsed ||
		typeof parsed !== 'object' ||
		!('module-drafts' in parsed) ||
		!Array.isArray(parsed['module-drafts']) ||
		!parsed['module-drafts'].includes('rubric')
	)
		error(403, 'Cette clé ne peut remplacer les barèmes.');
}
