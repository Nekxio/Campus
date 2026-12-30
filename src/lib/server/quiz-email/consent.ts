import { error } from '@sveltejs/kit';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import {
	automaticConsentNotice,
	consentStatus,
	consentText,
	consentVersion,
	matchQuizEmailStudent,
	quizEmailMatchLocalPart,
	quizEmailPrivacyVersion
} from '../../domain/quiz-email.js';
import type { Database } from '../db/index.js';
import {
	classes,
	quizEmailConsents as consents,
	quizEmailContacts as contacts,
	quizEmailRequests as requests,
	students
} from '../db/schema.js';
import { activeClassFilter } from '../teaching/annual-access.js';
import { readPublicEnrollmentClassId } from '../teaching/publications.js';
import { verifyWithdrawalToken, withdrawalToken } from './provider.js';

const annualExpiry = (academicYear: string) => Date.UTC(Number(academicYear.slice(5)), 8, 1);
const activeClass = async (db: Pick<Database, 'select'>, classId: string) => {
	const [record] = await db
		.select({ academicYear: classes.academicYear, revision: classes.revision })
		.from(classes)
		.where(and(eq(classes.id, classId), activeClassFilter(db)));
	return record;
};

export const readQuizEmailStatuses = async (
	db: Pick<Database, 'select'>,
	classId: string,
	now = Date.now(),
	studentId?: string
) => {
	const rows = await db
		.select({
			studentId: contacts.studentId,
			email: contacts.email,
			consent: {
				id: consents.id,
				version: consents.version,
				expiresAt: consents.expiresAt,
				withdrawnAt: consents.withdrawnAt,
				suppressedAt: consents.suppressedAt
			},
			suppressedAt: contacts.suppressedAt
		})
		.from(contacts)
		.innerJoin(students, and(eq(contacts.studentId, students.id), eq(contacts.classId, students.classId)))
		.leftJoin(
			consents,
			and(
				eq(contacts.currentConsentId, consents.id),
				eq(contacts.email, consents.email),
				eq(contacts.studentId, consents.studentId)
			)
		)
		.where(and(eq(contacts.classId, classId), studentId ? eq(contacts.studentId, studentId) : undefined));
	return Object.fromEntries(
		rows.map(({ studentId, email, consent, suppressedAt }) => {
			const status = consentStatus(consent, now);
			return [
				studentId,
				{
					email,
					status,
					suppressed: suppressedAt !== null || consent?.suppressedAt != null,
					consentId: status === 'confirmed' ? (consent?.id ?? null) : null
				}
			] as const;
		})
	);
};

export const readQuizEmailRequests = (db: Pick<Database, 'select'>, classId: string) =>
	db
		.select({ id: requests.id, email: requests.email })
		.from(requests)
		.where(eq(requests.classId, classId))
		.orderBy(requests.email);

type ContactStore = Pick<Database, 'select' | 'insert' | 'delete' | 'update'>;
const setContact = async (tx: ContactStore, classId: string, studentId: string, email: string) => {
	const [sameAddress] = await tx
		.select()
		.from(contacts)
		.where(and(eq(contacts.classId, classId), eq(contacts.email, email)));
	if (sameAddress?.studentId === studentId) return;
	if (sameAddress) error(409, 'Cette adresse est déjà rattachée à un autre étudiant de la classe.');
	const [suppression] = await tx
		.select({ at: consents.suppressedAt })
		.from(consents)
		.innerJoin(students, eq(consents.studentId, students.id))
		.where(and(eq(students.classId, classId), eq(consents.email, email), isNotNull(consents.suppressedAt)))
		.limit(1);
	const values = { email, suppressedAt: suppression?.at ?? null, currentConsentId: null };
	await tx
		.insert(contacts)
		.values({ classId, studentId, ...values })
		.onConflictDoUpdate({
			target: contacts.studentId,
			set: values
		});
};

const recordConsent = async (
	tx: ContactStore,
	studentId: string,
	request: Pick<typeof requests.$inferSelect, 'id' | 'email' | 'version' | 'disclosure' | 'requestedAt'>,
	expiresAt: number
) => {
	await tx.insert(consents).values({ ...request, studentId, expiresAt });
	await tx.update(contacts).set({ currentConsentId: request.id }).where(eq(contacts.studentId, studentId));
};

export const attachQuizEmailRequest = async (
	tx: ContactStore,
	classId: string,
	studentId: string,
	requestId: string
) => {
	const current = await activeClass(tx, classId);
	if (!current) error(409, 'La classe a changé. Actualisez son effectif.');
	const [request] = await tx
		.delete(requests)
		.where(and(eq(requests.classId, classId), eq(requests.id, requestId)))
		.returning({
			id: requests.id,
			email: requests.email,
			version: requests.version,
			disclosure: requests.disclosure,
			requestedAt: requests.requestedAt
		});
	if (!request) error(409, 'Cette demande n’est plus disponible. Actualisez la classe.');
	await setContact(tx, classId, studentId, request.email);
	await recordConsent(tx, studentId, request, annualExpiry(current.academicYear));
};

export const requestQuizEmailConsent = async (
	db: Database,
	email: string,
	publicClassId: string,
	domain: string | undefined,
	secret: string,
	now = Date.now()
) => {
	const request = {
		id: crypto.randomUUID(),
		email,
		version: consentVersion,
		disclosure: [consentText, automaticConsentNotice, '/confidentialite (' + quizEmailPrivacyVersion + ')'].join('\n'),
		requestedAt: now
	};
	await db.transaction(async (tx) => {
		const classId = await readPublicEnrollmentClassId(tx, publicClassId);
		if (!classId) return;
		const current = await activeClass(tx, classId);
		if (!current) return;
		const expiry = annualExpiry(current.academicYear);
		if (expiry <= now) return;

		// Never expose a previous signup's withdrawal capability to a repeat requester.
		const [unmatched] = await tx
			.select({ id: requests.id })
			.from(requests)
			.where(and(eq(requests.classId, classId), eq(requests.email, email)));
		if (unmatched) return;
		const [linked] = await tx
			.select({ studentId: contacts.studentId, consent: consents })
			.from(contacts)
			.leftJoin(
				consents,
				and(
					eq(contacts.currentConsentId, consents.id),
					eq(contacts.email, consents.email),
					eq(contacts.studentId, consents.studentId)
				)
			)
			.where(and(eq(contacts.classId, classId), eq(contacts.email, email)));
		if (linked) {
			const status = consentStatus(linked.consent, now);
			if (status === 'confirmed') return;
			await recordConsent(tx, linked.studentId, request, expiry);
			return;
		}

		const roster = quizEmailMatchLocalPart(email, domain)
			? await tx
					.select({ id: students.id, name: students.name, linkedAddress: contacts.email })
					.from(students)
					.leftJoin(contacts, eq(contacts.studentId, students.id))
					.where(eq(students.classId, classId))
			: [];
		const student = matchQuizEmailStudent(roster, email, domain);
		if (student && student.linkedAddress === null) {
			await setContact(tx, classId, student.id, email);
			await recordConsent(tx, student.id, request, expiry);
			await tx
				.update(classes)
				.set({ revision: current.revision + 1 })
				.where(eq(classes.id, classId));
		} else {
			await tx
				.insert(requests)
				.values({ classId, ...request })
				.onConflictDoNothing();
		}
	});
	return '#' + request.id + '.' + (await withdrawalToken(secret, request.id));
};

export const withdrawQuizEmailConsent = async (
	db: Database,
	secret: string,
	id: string,
	token: string,
	now = Date.now()
) => {
	if (!(await verifyWithdrawalToken(secret, id, token))) return false;
	await db.transaction(async (tx) => {
		await tx.delete(requests).where(eq(requests.id, id));
		await tx
			.update(consents)
			.set({ withdrawnAt: now, tokenHash: null })
			.where(and(eq(consents.id, id), isNull(consents.withdrawnAt)));
	});
	return true;
};

export const quizEmailProof = async (db: Database, classId: string) =>
	(
		await db
			.select({
				studentId: consents.studentId,
				email: consents.email,
				version: consents.version,
				disclosure: consents.disclosure,
				requestedAt: consents.requestedAt,
				expiresAt: consents.expiresAt,
				providerId: consents.providerId,
				suppressedAt: consents.suppressedAt,
				confirmedAt: consents.confirmedAt,
				withdrawnAt: consents.withdrawnAt
			})
			.from(consents)
			.innerJoin(students, eq(students.id, consents.studentId))
			.where(eq(students.classId, classId))
	).map((proof) => ({
		...proof,
		method: proof.version === consentVersion ? 'signup-form' : 'double-opt-in',
		source: proof.version === consentVersion ? 'class-signup-form' : 'class-signup-link'
	}));
