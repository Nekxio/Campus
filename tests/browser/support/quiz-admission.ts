import { expect, type APIRequestContext } from '@playwright/test';

export const personalQuizCode = async (
	request: APIRequestContext,
	origin: string,
	runId: string,
	participantId: string
) => {
	const response = await request.post(`${origin}/api/teaching/quiz-rooms/${runId}/admissions`, {
		headers: { Origin: origin },
		data: { participantId }
	});
	expect(response.status()).toBe(200);
	const { code } = (await response.json()) as { code: string };
	expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
	return code;
};
