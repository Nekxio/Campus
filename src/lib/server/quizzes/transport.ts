import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { idSchema } from '../../domain/contracts.js';
import type { QuizRoom } from './room.js';
import { quizRoomRpcErrorSchema, type QuizRoomRpcInput, type QuizRoomRpcValues } from './rpc.js';

export const quizRoomTransport = (runId: string) => {
	const binding = env.QUIZ_ROOMS as DurableObjectNamespace<QuizRoom> | undefined;
	if (!binding) error(503, 'Le service de quiz en direct est indisponible.');
	const id = idSchema.safeParse(runId);
	if (!id.success) error(404, 'Élément introuvable.');
	const stub = binding.get(binding.idFromName(id.data));
	const rpc = async <Method extends keyof QuizRoomRpcValues>(
		input: Extract<QuizRoomRpcInput, { method: Method }>
	): Promise<QuizRoomRpcValues[Method]> => {
		const result = await stub.rpc(input);
		if (result.ok !== true) {
			if (result.ok !== false) throw new Error('Invalid quiz RPC result.');
			const failure = quizRoomRpcErrorSchema.parse(result.error);
			if (failure.kind === 'http') error(failure.status, failure.message);
			if (failure.kind === 'domain' || failure.kind === 'invalid_input') error(409, failure.message);
			throw new Error(failure.code);
		}
		if (result.method !== input.method) throw new Error('Mismatched quiz RPC result.');
		return result.value as QuizRoomRpcValues[Method];
	};
	return { rpc, fetch: (request: Request) => stub.fetch(request) };
};
