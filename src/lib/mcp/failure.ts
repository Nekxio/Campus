export const failureMessages = {
	VALIDATION: 'Vérifiez les arguments et les conditions de cette commande.',
	CONFLICT: 'Relisez les données actuelles et rapprochez vos modifications avant une nouvelle commande.',
	UNAUTHORIZED: 'Vérifiez la connexion de l’application ou la clé agent.',
	FORBIDDEN: 'Cette opération nécessite une autorisation supplémentaire.',
	NOT_FOUND: 'La ressource demandée est introuvable.',
	RATE_LIMITED: 'Le quota est atteint. Patientez avant de réessayer la même commande.',
	UNAVAILABLE: 'Opération indisponible.',
	INTERNAL_ERROR: 'L’opération a échoué.',
	REQUEST_TOO_LARGE: 'Réduisez la taille de la commande.',
	RESPONSE_TOO_LARGE: 'Réduisez le périmètre demandé ou utilisez une lecture par pages.'
} as const;

type FailureCode = keyof typeof failureMessages;
type Recovery = 'CORRECT_INPUT' | 'REREAD' | 'AUTHORIZE' | 'RETRY_IDENTICAL' | 'NONE';
export type McpFailure = { code: FailureCode; recovery: Recovery; retryAfterSeconds?: number };

export const validationFailure = { code: 'VALIDATION', recovery: 'CORRECT_INPUT' } as const;
export const responseTooLarge = { code: 'RESPONSE_TOO_LARGE', recovery: 'CORRECT_INPUT' } as const;
export const isMcpRequestId = (id: unknown): id is string | number =>
	typeof id === 'number'
		? Number.isSafeInteger(id)
		: typeof id === 'string' && id.length > 0 && id.length <= 128 && new TextEncoder().encode(id).length <= 128;

export const unavailableFailure = (idempotent: boolean, transient: boolean): McpFailure => ({
	code: transient ? 'UNAVAILABLE' : 'INTERNAL_ERROR',
	recovery: !idempotent ? 'REREAD' : transient ? 'RETRY_IDENTICAL' : 'NONE'
});

export const httpFailure = (status: number, idempotent = true, retryAfterSeconds?: number): McpFailure => {
	switch (status) {
		case 401:
			return { code: 'UNAUTHORIZED', recovery: 'AUTHORIZE' };
		case 403:
			return { code: 'FORBIDDEN', recovery: 'AUTHORIZE' };
		case 404:
			return { code: 'NOT_FOUND', recovery: 'CORRECT_INPUT' };
		case 409:
			return { code: 'CONFLICT', recovery: 'REREAD' };
		case 413:
			return { code: 'REQUEST_TOO_LARGE', recovery: 'CORRECT_INPUT' };
		case 429:
			return {
				code: 'RATE_LIMITED',
				recovery: 'RETRY_IDENTICAL',
				...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds })
			};
		default:
			return status < 500 ? validationFailure : unavailableFailure(idempotent, [502, 503, 504].includes(status));
	}
};

export const toolFailure = (failure: McpFailure) => {
	const guidance =
		failure.code === 'UNAVAILABLE' || failure.code === 'INTERNAL_ERROR'
			? failure.recovery === 'RETRY_IDENTICAL'
				? ' Conservez les identifiants et réessayez la même commande.'
				: failure.recovery === 'REREAD'
					? ' Relisez les données actuelles avant une nouvelle commande.'
					: ''
			: '';
	return {
		isError: true,
		content: [{ type: 'text' as const, text: failureMessages[failure.code] + guidance }],
		structuredContent: { error: failure }
	};
};

export class McpOperationError extends Error {
	constructor(
		public readonly failure: McpFailure,
		message: string = failureMessages[failure.code],
		options?: ErrorOptions
	) {
		super(message, options);
	}
}
