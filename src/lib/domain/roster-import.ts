import { studentNameSchema } from './teaching.js';
export type RosterPreview = {
	names: string[];
	duplicates: string[];
	errors: { line: number; message: string }[];
};
export const rosterNameKey = (value: string) =>
	value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
export const rosterHomonymNames = (names: readonly string[]) => {
	const seen = new Set<string>();
	const duplicates = new Set<string>();
	for (const name of names) {
		const key = rosterNameKey(name);
		if (seen.has(key)) duplicates.add(key);
		seen.add(key);
	}
	return duplicates;
};
export const studentRosterMarker = (id: string) => {
	// FNV-1a spreads the whole UUID across the human-readable marker, including fixture UUIDs with common prefixes.
	let hash = 14695981039346656037n;
	for (const character of id.toLowerCase())
		hash = BigInt.asUintN(64, (hash ^ BigInt(character.charCodeAt(0))) * 1099511628211n);
	const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
	let marker = '';
	for (let index = 0; index < 8; index++) {
		marker = alphabet[Number(hash & 31n)] + marker;
		hash >>= 5n;
	}
	return `${marker.slice(0, 4)}-${marker.slice(4)}`;
};
export const rosterHeaderKey = (value: string) =>
	value
		.trim()
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[ _-]/g, '');

// Small RFC-style reader: quoted delimiters, doubled quotes, BOM and CRLF are supported.
export const readRosterRows = (source: string, delimiter: string) => {
	const rows: { values: string[]; line: number }[] = [];
	let values: string[] = [];
	let cell = '';
	let quoted = false;
	let afterQuote = false;
	let line = 1;
	let rowLine = 1;
	for (let index = 0; index <= source.length; index++) {
		const char = source[index];
		if (quoted) {
			if (char === undefined) throw new Error('Une cellule CSV contient des guillemets non refermés.');
			if (char === '"') {
				if (source[index + 1] === '"') {
					cell += '"';
					index++;
				} else {
					quoted = false;
					afterQuote = true;
				}
			} else {
				cell += char;
				if (char === '\n') line++;
			}
			continue;
		}
		if (char === '"' && cell === '' && !afterQuote) {
			quoted = true;
			continue;
		}
		if (char === delimiter || char === '\n' || char === undefined) {
			values.push(cell.replace(/\r$/, ''));
			cell = '';
			afterQuote = false;
			if (char !== delimiter) {
				if (values.some((v) => v.trim())) rows.push({ values, line: rowLine });
				values = [];
				line++;
				rowLine = line;
			}
		} else if (afterQuote && !/\s/.test(char))
			throw new Error('Séparateur CSV manquant après une cellule entre guillemets.');
		else if (!afterQuote) cell += char;
	}
	return rows;
};
type RosterLine = { line: number; name: string };
const inspectRoster = (source: string, existingNames: string[]) => {
	const result: RosterPreview & { rows: (RosterLine & { duplicate: boolean })[] } = {
		names: [],
		duplicates: [],
		errors: [],
		rows: []
	};
	if (source.length > 200000) return { ...result, errors: [{ line: 1, message: 'La liste est trop volumineuse.' }] };
	const clean = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
	const first = clean.split('\n').find((line) => line.trim()) ?? '';
	const delimiter = [';', '\t', ','].find((d) => first.includes(d)) ?? '\u0000';
	let rows: ReturnType<typeof readRosterRows>;
	try {
		rows = readRosterRows(clean, delimiter);
	} catch (cause) {
		return {
			...result,
			errors: [{ line: 1, message: cause instanceof Error ? cause.message : 'La liste ne peut pas être lue.' }]
		};
	}
	if (!rows.length) return { ...result, errors: [{ line: 1, message: 'Ajoutez au moins un nom.' }] };
	const headers = rows[0].values.map(rosterHeaderKey);
	const full = headers.findIndex((h) => ['nomcomplet', 'fullname', 'name', 'etudiant'].includes(h));
	const last = headers.findIndex((h) => ['nom', 'lastname'].includes(h));
	const firstName = headers.findIndex((h) => ['prenom', 'firstname'].includes(h));
	const hasHeader = full >= 0 || (last >= 0 && firstName >= 0) || (headers.length === 1 && last === 0);
	if (hasHeader) rows.shift();
	if (rows.length > 1000)
		return {
			...result,
			errors: [{ line: 1, message: 'Importez au plus 1 000 lignes à la fois.' }]
		};
	if (!hasHeader && rows.some((r) => r.values.length !== 1))
		return {
			...result,
			errors: [
				{
					line: rows[0].line,
					message: 'Pour plusieurs colonnes, ajoutez un en-tête « nom complet » ou « prénom » et « nom ».'
				}
			]
		};
	const seen = new Set(existingNames.map(rosterNameKey));
	for (const row of rows) {
		let name =
			full >= 0
				? row.values[full]
				: firstName >= 0 && last >= 0
					? `${row.values[firstName] ?? ''} ${row.values[last] ?? ''}`
					: row.values[0];
		if (hasHeader && row.values.length !== headers.length) {
			result.errors.push({ line: row.line, message: 'Nombre de colonnes incorrect.' });
			continue;
		}
		if (firstName >= 0 && last >= 0 && (!row.values[firstName]?.trim() || !row.values[last]?.trim())) name = '';
		const parsed = studentNameSchema.safeParse(name);
		if (!parsed.success) {
			result.errors.push({ line: row.line, message: 'Le nom est vide ou dépasse 200 caractères.' });
			continue;
		}
		const key = rosterNameKey(parsed.data);
		const duplicate = seen.has(key);
		result.rows.push({ line: row.line, name: parsed.data, duplicate });
		(duplicate ? result.duplicates : result.names).push(parsed.data);
		seen.add(key);
	}
	return result;
};

export const previewRoster = (source: string, existingNames: string[] = []): RosterPreview => {
	const { names, duplicates, errors } = inspectRoster(source, existingNames);
	return { names, duplicates, errors };
};

export const reviewRosterImport = (source: string, existingNames: string[], approvedHomonymLines: number[] = []) => {
	const { rows, errors } = inspectRoster(source, existingNames);
	const approved = new Set(approvedHomonymLines);
	const duplicateRows = rows.filter(({ duplicate }) => duplicate).map(({ line, name }) => ({ line, name }));
	const duplicateLines = new Set(duplicateRows.map(({ line }) => line));
	for (const line of approved)
		if (!duplicateLines.has(line)) errors.push({ line, message: 'Cette ligne ne correspond plus à un homonyme.' });
	const entries = rows
		.filter(({ duplicate, line }) => !duplicate || approved.has(line))
		.map(({ line, name }) => ({ line, name }));
	return { entries, duplicateRows, rows, errors, skipped: rows.length - entries.length };
};
