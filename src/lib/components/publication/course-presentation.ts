import type { PublicationSnapshot } from '#lib/domain/publication.js';
import type { Resource } from '#lib/domain/contracts.js';
import { formatTeachingDate, formatTeachingTime } from '#lib/teaching/calendar.js';

type Deadline = PublicationSnapshot['deadlines'][number];
type Exercise = PublicationSnapshot['studentContent']['exercises'][number];
type Lesson = PublicationSnapshot['lessonNotes'][number];
export type CourseReferenceDocumentData = NonNullable<
	PublicationSnapshot['studentContent']['referenceDocuments']
>[number];
const semesters = ['S1', 'S2'] as const;
type Semester = (typeof semesters)[number];
type Workshop = {
	kind: 'workshop';
	id: string;
	title: string;
	semester?: Semester | null;
	lesson?: Lesson;
	lessonPosition: number;
};
type ExternalDocument = { kind: 'document'; id: string; title: string; url: string };
type ReferenceDocument = Pick<CourseReferenceDocumentData, 'id' | 'title' | 'semester'> & { kind: 'reference' };
type CourseSupport = ExternalDocument | ReferenceDocument | Workshop;
export type CourseSupportScope = 'all' | 'documents' | 'workshops' | Semester | `lesson:${string}`;
export type CourseSupportSelection = { query: string; scope: CourseSupportScope; page: number };
const supportsPerPage = 6;

export const formatCourseDeadline = (value: string) =>
	`${formatTeachingDate(value).replace(/^1 /, '1er ')}, ${formatTeachingTime(value)}`;

export const isUpcomingLesson = (lesson: { startsAt?: string; endsAt?: string }, now: number) => {
	const time = lesson.endsAt ?? lesson.startsAt;
	return Boolean(time && Date.parse(time) > now);
};

export const publicRubricTotals = (assessment: PublicationSnapshot['rubric'][number]) => {
	const lines = assessment.groups.flatMap((group) => group.lines);
	return { criteria: lines.length, points: lines.reduce((total, line) => total + line.maxPoints, 0) };
};

const compareLessons = (left: Lesson, right: Lesson) =>
	Date.parse(left.startsAt) - Date.parse(right.startsAt) || left.id.localeCompare(right.id);

const compareWorkshops = (left: Workshop, right: Workshop) => {
	if (left.lesson && right.lesson)
		return compareLessons(left.lesson, right.lesson) || left.lessonPosition - right.lessonPosition;
	return Number(!left.lesson) - Number(!right.lesson);
};

export const buildCourseSupports = (
	links: readonly Resource[],
	exercises: readonly Exercise[],
	lessons: readonly Lesson[],
	references: readonly CourseReferenceDocumentData[] = []
): CourseSupport[] => {
	const assignments = new Map<string, { lesson: Lesson; position: number }>();
	for (const lesson of lessons) {
		lesson.exerciseIds?.forEach((id, position) => assignments.set(id, { lesson, position }));
	}
	const documents = links.map<ExternalDocument>(({ id, label, url }) => ({ kind: 'document', id, title: label, url }));
	const publishedReferences = references
		.filter(({ status }) => status === 'published')
		.map<ReferenceDocument>(({ id, title, semester }) => ({ kind: 'reference', id, title, semester }));
	const workshops = exercises
		.map<Workshop>(({ id, title, semester }) => {
			const assignment = assignments.get(id);
			return {
				kind: 'workshop',
				id,
				title,
				semester: semester ?? assignment?.lesson.semester,
				lesson: assignment?.lesson,
				lessonPosition: assignment?.position ?? 0
			};
		})
		.sort(compareWorkshops);
	return [...documents, ...publishedReferences, ...workshops];
};

export const courseSupportFilters = (supports: readonly CourseSupport[]) => {
	const workshops = supports.filter((support) => support.kind === 'workshop');
	const semesterSupports = supports.filter((support) => support.kind !== 'document');
	const lessons = new Map<string, Lesson>();
	for (const { lesson } of workshops) {
		if (lesson) lessons.set(lesson.id, lesson);
	}
	return {
		hasTypes: workshops.length > 0 && workshops.length < supports.length,
		semesters: semesters.filter(
			(semester) =>
				semesterSupports.some((support) => support.semester === semester) &&
				semesterSupports.some((support) => support.semester !== semester)
		),
		lessons: [...lessons.values()].sort(compareLessons)
	};
};

const normalizeSearch = (text: string) =>
	text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLocaleLowerCase('fr');

const matchesScope = (support: CourseSupport, scope: CourseSupportScope) => {
	if (scope === 'all') return true;
	if (support.kind === 'document') return scope === 'documents';
	if (scope === support.semester) return true;
	if (support.kind === 'reference') return scope === 'documents';
	return scope === 'workshops' || (support.lesson && scope === `lesson:${support.lesson.id}`);
};

const matchesSupport = (support: CourseSupport, scope: CourseSupportScope, search: string) =>
	matchesScope(support, scope) &&
	(!search ||
		normalizeSearch(support.title).includes(search) ||
		(support.kind === 'workshop' && support.lesson && normalizeSearch(support.lesson.label).includes(search)));

export const referenceInSupportSelection = (
	reference: CourseReferenceDocumentData,
	{ query, scope }: CourseSupportSelection
) => matchesSupport({ ...reference, kind: 'reference' }, scope, normalizeSearch(query.trim()));

export const pageCourseSupports = (
	supports: readonly CourseSupport[],
	{ query, scope, page }: CourseSupportSelection
) => {
	const search = normalizeSearch(query.trim());
	const matches = supports.filter((support) => matchesSupport(support, scope, search));
	const workshops = matches.filter((support) => support.kind === 'workshop');
	const total = workshops.length;
	const pageCount = Math.max(1, Math.ceil(total / supportsPerPage));
	const currentPage = Math.min(Math.max(page, 1), pageCount);
	const offset = (currentPage - 1) * supportsPerPage;
	return {
		items: workshops.slice(offset, offset + supportsPerPage),
		documents: matches.filter((support) => support.kind === 'document'),
		references: matches.filter((support) => support.kind === 'reference'),
		hasScheduledWorkshops: workshops.some(({ lesson }) => lesson),
		page: currentPage,
		pageCount,
		first: total ? offset + 1 : 0,
		last: Math.min(offset + supportsPerPage, total),
		total
	};
};

export function selectRailDeadline<T extends Deadline>(deadlines: readonly T[], renderedAt: number): T | null {
	const orderedDeadlines = [...deadlines].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
	return (
		orderedDeadlines.find((deadline) => Date.parse(deadline.dueAt) >= renderedAt) ?? orderedDeadlines.at(-1) ?? null
	);
}
