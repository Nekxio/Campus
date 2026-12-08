import { sql } from 'drizzle-orm';
import { currentAcademicYear } from '#lib/domain/academic-year.js';
import { gradingSelectionQuery } from '#lib/domain/grading-selection.js';
import { searchTerms, type WorkspaceSearchResult } from '#lib/teaching/workspace-search.js';
import type { Database } from '../db/index.js';
import { activeLessonFilter } from '../calendar/state.js';
import { activeClassFilter } from './annual-access.js';

type SearchRow = {
	kind: string;
	title: string;
	moduleId: string | null;
	moduleTitle: string | null;
	contextId: string | null;
	classId: string | null;
	className: string | null;
	academicYear: string | null;
	itemId: string;
	studentId: string | null;
};

const accents: Record<string, string> = {
	a: 'aàâäáãå',
	c: 'cç',
	e: 'eéèêë',
	i: 'iîïíì',
	n: 'nñ',
	o: 'oôöóòõ',
	u: 'uùûüú',
	y: 'yÿý'
};
// SQLite's case folding is ASCII-only. Literal GLOB character sets cover French diacritics without a database extension.
const searchPattern = (term: string) =>
	'*' +
	Array.from(term, (character) => {
		if (character === '[') return '[[]';
		if (character === '*' || character === '?') return '[' + character + ']';
		const letters = accents[character] ?? character;
		return /^[a-z]$/.test(character) ? '[' + letters + letters.toLocaleUpperCase('fr') + ']' : character;
	}).join('') +
	'*';

const resultHref = (row: SearchRow) => {
	const scope = gradingSelectionQuery(row);
	scope.delete('module');
	scope.delete('etudiant');
	const course = '/enseignant/modules/' + row.moduleId;
	const scoped = (base: string, extra: Record<string, string> = {}, anchor = '') => {
		const params = new URLSearchParams(scope);
		for (const [key, value] of Object.entries(extra)) params.set(key, value);
		return base + (params.size ? '?' + params : '') + (anchor ? '#' + anchor : '');
	};
	switch (row.kind) {
		case 'Classe':
			return '/enseignant/classes?classe=' + row.classId;
		case 'Étudiant':
			return '/enseignant/classes?classe=' + row.classId + '#student-' + row.itemId;
		case 'Soutenance':
			return '/enseignant/notation/' + row.contextId + '/soutenance/' + row.itemId;
		case 'Correction':
			return '/enseignant/notation/' + row.contextId + '/' + row.studentId + '?evaluation=' + row.itemId;
		case 'Proposition':
			return scoped('/enseignant/propositions', { proposition: row.itemId });
		case 'Évaluation':
			return scoped(
				course + '/bareme',
				{ retour: 'module', evaluation: row.itemId },
				'assessment-' + row.itemId + '-title'
			);
		case 'Quiz':
			return scoped(course + '/quiz', {}, 'quiz-' + row.itemId);
		case 'Notes privées':
			return scoped(course, { section: 'preparation' }, 'module-framing');
		case 'Consignes':
			return scoped(course, { section: 'resources' }, 'module-instructions');
		case 'Dossier':
			return scoped(course, { section: 'resources' }, 'dossier-' + row.itemId + '-instructions');
		case 'Ressource':
			return scoped(course, { section: 'resources' }, row.itemId + '-label');
		case 'Exercice':
			return scoped(course, { section: 'resources' }, 'exercise-' + row.itemId + '-title');
		case 'Document':
			return scoped(course, { section: 'resources' }, 'document-' + row.itemId + '-title');
		case 'Séance':
			return scoped(course, { section: 'planning' }, row.itemId + '-title');
		default:
			return scoped(course + '/atelier');
	}
};

export const searchTeacherWorkspace = async (
	db: Database,
	query: string,
	{ moduleId, academicYear = currentAcademicYear() }: { moduleId?: string; academicYear?: string } = {}
): Promise<WorkspaceSearchResult[]> => {
	const patterns = searchTerms(query).map(searchPattern);
	if (!patterns.length) return [];
	const matches = sql.join(
		patterns.map((pattern) => sql`catalog.text glob ${pattern}`),
		sql` and `
	);
	const titleMatches = sql.join(
		patterns.map((pattern) => sql`catalog.title glob ${pattern}`),
		sql` and `
	);
	const rows = await db.all<SearchRow>(sql`
		with current_classes as (
			select id, name, academic_year from class where academic_year = ${academicYear} and ${activeClassFilter(db)}
		), scope as (
			select t.id, t.class_id, t.module_id, c.name, c.academic_year
			from teaching_context t join current_classes c on c.id = t.class_id
			where t.archived_at is null
		), objects(kind, title, body, module_id, context_id, class_id, item_id, student_id) as (
			select 'Cours', m.title, m.description || ' ' || m.objectives, m.id, null, null, m.id, null from module m
			union all select 'Notes privées', 'Notes privées', coalesce(json_extract(m.preparation, '$.framing'), '') || ' ' || coalesce(json_extract(m.preparation, '$.nextSteps'), ''), m.id, null, null, m.id, null from module m where json_extract(m.preparation, '$.framing') != '' or json_extract(m.preparation, '$.nextSteps') != ''
			union all select 'Consignes', 'Consignes du cours', coalesce(json_extract(m.student_content, '$.instructions'), '') || ' ' || coalesce(json_extract(m.student_content, '$.projectInstructions'), ''), m.id, null, null, m.id, null from module m where json_extract(m.student_content, '$.instructions') != '' or json_extract(m.student_content, '$.projectInstructions') != ''
			union all select 'Ressource', r.label, '', r.module_id, null, null, r.id, null from module_resource r
			union all select 'Exercice', json_extract(e.value, '$.title'), json_extract(e.value, '$.instructions'), m.id, null, null, json_extract(e.value, '$.id'), null from module m, json_each(m.student_content, '$.exercises') e
			union all select 'Document', json_extract(d.value, '$.title'), (select group_concat(json_extract(s.value, '$.markdown'), ' ') from json_each(d.value, '$.sections') s), m.id, null, null, json_extract(d.value, '$.id'), null from module m, json_each(m.student_content, '$.referenceDocuments') d
			union all select 'Dossier', a.title, json_extract(d.value, '$.instructions'), m.id, null, null, a.id, null from module m, json_each(m.student_content, '$.dossiers') d join assessment a on a.id = json_extract(d.value, '$.assessmentId') and a.module_id = m.id where a.retired_at is null
			union all select 'Évaluation', a.title, '', a.module_id, null, null, a.id, null from assessment a where a.retired_at is null
			union all select 'Soutenance', a.title, '', a.module_id, s.id, s.class_id, a.id, null from assessment a join scope s on s.module_id = a.module_id where a.kind = 'oral' and a.retired_at is null
			union all select 'Quiz', json_extract(q.content, '$.title'), '', q.module_id, s.id, s.class_id, q.id, null from quiz_draft q join scope s on s.id = q.context_id where q.archived = 0
			union all select 'Séance', lesson.title, lesson.recap || ' ' || lesson.to_do, s.module_id, s.id, s.class_id, lesson.id, null from lesson join scope s on s.id = lesson.context_id where ${activeLessonFilter}
			union all select 'Classe', c.name, c.academic_year, null, null, c.id, c.id, null from current_classes c
			union all select 'Étudiant', p.name, '', null, null, p.class_id, p.id, null from student p join current_classes c on c.id = p.class_id
			union all select 'Correction', p.name || ' · ' || a.title, '', s.module_id, s.id, s.class_id, a.id, p.id from correction k join scope s on s.id = k.context_id join student p on p.id = k.student_id and p.class_id = s.class_id join assessment a on a.id = k.assessment_id and a.retired_at is null
			union all select 'Proposition', p.name, '', s.module_id, s.id, s.class_id, v.id, p.id from correction_proposal v join scope s on s.id = v.context_id join student p on p.id = v.student_id and p.class_id = s.class_id where v.state = 'pending'
		), catalog as (
			select o.kind, o.title, o.item_id as itemId, o.student_id as studentId, m.id as moduleId, m.title as moduleTitle,
				s.id as contextId, c.id as classId, c.name as className, c.academic_year as academicYear,
				o.title || ' ' || o.kind || ' ' || coalesce(o.body, '') || ' ' || coalesce(m.title, '') || ' ' || coalesce(c.name, '') as text
			from objects o left join module m on m.id = o.module_id
			left join scope s on s.module_id = o.module_id and (o.context_id is null or s.id = o.context_id)
			left join class c on c.id = coalesce(o.class_id, s.class_id)
		)
		select kind, title, itemId, studentId, moduleId, moduleTitle, contextId, classId, className, academicYear
		from catalog where ${matches}
		order by (${titleMatches}) desc, (moduleId is ${moduleId || ''}) desc, (kind in ('Cours', 'Classe')) desc, title collate nocase, itemId
		limit 30`);
	return rows.map((row) => ({
		title: row.title,
		kind: row.kind,
		context: [
			row.moduleTitle !== row.title && row.moduleTitle,
			row.className !== row.title && row.className,
			row.academicYear
		]
			.filter(Boolean)
			.join(' · '),
		href: resultHref(row)
	}));
};
