import { describe, expect, it } from 'vitest';
import { consentStatus, matchQuizEmailStudent, parseQuizEmailSchoolDomains } from './quiz-email.js';

const domains = parseQuizEmailSchoolDomains(' School.Example, legacy.example ');

describe('quiz email preferences', () => {
	it('uses the exact configured school domain only for automatic matching', () => {
		const roster = [{ name: 'Jean Dupont' }];
		expect(domains).toEqual(['school.example', 'legacy.example']);
		expect(parseQuizEmailSchoolDomains('school.example,https://invalid.example')).toEqual([]);
		expect(matchQuizEmailStudent(roster, ' JEAN.DUPONT@SCHOOL.EXAMPLE ', domains[0])).toBe(roster[0]);
		expect(matchQuizEmailStudent(roster, 'jean.dupont@school.example', undefined)).toBeUndefined();
		expect(matchQuizEmailStudent(roster, 'jean.dupont@school.example.example', domains[0])).toBeUndefined();
	});

	it('matches given and family names made up of several words at the boundary in the address', () => {
		const roster = [
			{ id: 'a', name: 'Jean Marie RIVIÈRE' },
			{ id: 'b', name: 'Camille DU BOIS' }
		];
		expect(matchQuizEmailStudent(roster, 'jeanmarie.riviere@school.example', domains[0])?.id).toBe('a');
		expect(matchQuizEmailStudent(roster, 'camille.dubois@school.example', domains[0])?.id).toBe('b');
		expect(matchQuizEmailStudent(roster, 'jea.nmarieriviere@school.example', domains[0])).toBeUndefined();
		expect(matchQuizEmailStudent(roster, 'jean.marieriviere@school.example', domains[0])).toBeUndefined();
		expect(matchQuizEmailStudent(roster, 'camilledu.bois@school.example', domains[0])).toBeUndefined();
		expect(matchQuizEmailStudent(roster, 'camille.dubois@legacy.example', domains[0])).toBeUndefined();
		expect(
			matchQuizEmailStudent([{ name: 'Jean Marie Rivière' }], 'jeanmarie.riviere@school.example', domains[0])
		).toBeUndefined();
		expect(matchQuizEmailStudent([{ name: 'Camille Dubois' }], 'camille.dubois@school.example', domains[0])).toEqual({
			name: 'Camille Dubois'
		});
		expect(
			matchQuizEmailStudent(
				[...roster, { id: 'c', name: 'Camille Dubois' }],
				'camille.dubois@school.example',
				domains[0]
			)
		).toBeUndefined();
	});

	it('accepts a recorded annual agreement until expiry or withdrawal', () => {
		const now = 100;
		const agreement = { version: 'quiz-email-v2', expiresAt: 120, confirmedAt: null, withdrawnAt: null };
		expect(consentStatus(null, now)).toBe('none');
		expect(consentStatus(agreement, now)).toBe('confirmed');
		expect(consentStatus(agreement, 120)).toBe('none');
		expect(consentStatus({ ...agreement, version: 'quiz-email-v1' }, now)).toBe('none');
		expect(consentStatus({ ...agreement, withdrawnAt: 95 }, now)).toBe('unsubscribed');
	});
});
