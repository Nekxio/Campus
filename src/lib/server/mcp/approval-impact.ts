import { error } from '@sveltejs/kit';
import { importFingerprint } from '../../domain/module-import.js';
import type { Database } from '../db/index.js';

export type ImpactStore = Pick<Database, 'select'>;

export type ApprovalImpactItem = {
	kind: string;
	id: string;
	name: string;
	consequence: string;
};

// Used only to present the review to the authorized requester. Persist the fingerprint alone.
export type ApprovalImpact = {
	question: string;
	items: ApprovalImpactItem[];
	impactFingerprint: string;
};

const label = (name: string) =>
	name
		.replace(/\s+/gu, ' ')
		.replace(/\p{Cf}/gu, '')
		.trim();

export const affected = (kind: string, id: string, name: string, consequence: string): ApprovalImpactItem => ({
	kind,
	id,
	name: label(name),
	consequence: label(consequence)
});

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const byImpactId = <T extends { id: string }>(rows: readonly T[]) =>
	[...rows].sort((a, b) => compareText(a.id, b.id));

export const staleImpact = () =>
	error(409, 'Les éléments concernés ont changé. Relisez la demande avant de confirmer.');

export type ApprovalImpactSubject = { id: string; name: string };

// Room and account adapters pass their checked target, captured command and authoritative evidence here.
export type ApprovalImpactBatch = {
	operation: string;
	subject: ApprovalImpactSubject;
	question: string;
	command: unknown;
	evidence: unknown;
	items: ApprovalImpactItem[];
};

export const projectApprovalImpact = async (batch: ApprovalImpactBatch): Promise<ApprovalImpact | null> => {
	const items = byImpactId(batch.items).sort((a, b) => compareText(a.kind, b.kind));
	if (!items.length) return null;
	const subject = { id: batch.subject.id, name: label(batch.subject.name) };
	const impactFingerprint = await importFingerprint({
		version: 1,
		operation: batch.operation,
		subject,
		question: batch.question,
		command: batch.command,
		// SQL timestamps need their ISO value; the import canonicalizer expects JSON data.
		evidence: JSON.parse(JSON.stringify(batch.evidence)),
		items
	});
	return {
		question: `Confirmez-vous ${batch.question} pour « ${subject.name} » (${subject.id}) ?\n${items
			.map(({ id, name, consequence }) => `- ${name} (${id}) · ${consequence}`)
			.join('\n')}`,
		items,
		impactFingerprint
	};
};
