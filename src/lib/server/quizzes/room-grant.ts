import { error } from '@sveltejs/kit';
import type { z } from 'zod';
import type { QuizGradeWrite } from '../../domain/quiz-content.js';
import type { QuizTeacherProjection } from '../../domain/quiz-session.js';
import type { Database } from '../db/index.js';
import { hasLiveSession, isPersistentGrant, readOAuthGrant } from '../mcp/grant-state.js';
import { stringArray } from '../mcp/values.js';
import { reportDelegatedQuizRoomGrade } from '../teaching/quiz-rooms.js';
import type { quizRoomPrincipalSchema } from './rpc.js';

export type QuizRoomPrincipal = z.infer<typeof quizRoomPrincipalSchema>;
export const quizRoomReadScopes = ['modules:read', 'quiz-rooms:read'] as const;
export const quizRoomControlScopes = [...quizRoomReadScopes, 'quiz-rooms:control'] as const;
export const quizRoomGradeScopes = [...quizRoomControlScopes, 'grades:read', 'grades:write'] as const;

const denied: () => never = () => error(403, 'Autorisation de l’application insuffisante ou révoquée.');

export const requireQuizRoomGrant = async (
	db: Pick<Database, 'select'>,
	principal: QuizRoomPrincipal,
	required: readonly string[]
) => {
	const { teacherId, clientId, scopes, grant } = principal;
	if (!grant || grant.expiresAt <= Date.now() || !required.every((scope) => scopes.includes(scope))) denied();
	const current = await readOAuthGrant(db, teacherId, clientId, grant.sessionId);
	if (
		!current ||
		current.id !== grant.consentId ||
		current.reference !== grant.reference ||
		grant.expiresAt <= Date.now() ||
		!(isPersistentGrant(current.reference) ? current.activeRefresh : hasLiveSession(current))
	)
		denied();
	const granted = stringArray(current.scopes);
	if (!scopes.every((scope) => granted.includes(scope))) denied();
};

export const reportGrantQuizRoomGrade = (
	db: Database,
	principal: QuizRoomPrincipal,
	view: () => QuizTeacherProjection,
	input: QuizGradeWrite
) =>
	reportDelegatedQuizRoomGrade(db, principal.teacherId, view, input, (tx) =>
		requireQuizRoomGrant(tx, principal, quizRoomGradeScopes)
	);
