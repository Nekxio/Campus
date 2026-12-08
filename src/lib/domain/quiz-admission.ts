import { z } from 'zod';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const quizAccessCodeSchema = z
	.string()
	.max(40)
	.transform((value) => value.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'))
	.pipe(z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/, 'Saisissez les 12 caractères du code individuel.'));

export const createQuizAccessCode = () =>
	Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => alphabet[byte & 31]).join('');

export const formatQuizAccessCode = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? '';
