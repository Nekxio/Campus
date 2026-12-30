import { externalLinkSchema, type Resource } from '#lib/domain/contracts.js';
import {
	readerIdentityMaps,
	publicCourseReaderSchema,
	remapCourseReader,
	visibleCourseSnapshot,
	type CourseDestination,
	type CourseReaderReferences,
	type CourseReference
} from '#lib/domain/course-reader-config.js';
import { complementaryResources, type PublicationSnapshot } from '#lib/domain/publication.js';
import { publicRubricTotals } from './course-presentation.js';
import { formatTeachingTime } from '#lib/teaching/calendar.js';
import {
	anchorCourseMarkdown,
	parseCourseMarkdown,
	parseInlineExerciseText,
	type CourseBlock
} from './exercise-instructions.js';

type Rubric = PublicationSnapshot['rubric'][number];
type Deadline = PublicationSnapshot['deadlines'][number];
type Submission = NonNullable<NonNullable<PublicationSnapshot['studentContent']['dossiers']>[number]['submission']>;
type Heading = Extract<CourseBlock, { kind: 'heading' }>;
type ReaderResource = Resource & { description?: string };
export const pdfLayoutAnchor = 'mise-en-page-du-pdf';
export const gradingRulesAnchor = 'evaluation-du-semestre';
export const otherDeadlinesAnchor = 'echeances';

const plainText = (text: string) =>
	parseInlineExerciseText(text)
		.map((part) => part.text)
		.join('');
const normalize = (text: string) => plainText(text).trim().toLocaleLowerCase('fr');
const isHeading = (block: CourseBlock): block is Heading => block.kind === 'heading';

const readDocument = (text: string, headings?: Readonly<Record<string, string>>) =>
	parseCourseMarkdown(text).map((block) =>
		isHeading(block) && !block.anchor && headings && Object.hasOwn(headings, block.text)
			? { ...block, anchor: headings[block.text] }
			: block
	);

const readGuidanceDocument = (text: string) =>
	// The panel summaries own these stable destinations.
	parseCourseMarkdown(text).map((block) =>
		isHeading(block) && (block.anchor === gradingRulesAnchor || block.anchor === pdfLayoutAnchor)
			? { ...block, anchor: undefined }
			: block
	);

const linkPdfLayout = (text: string) =>
	text
		.replace(/(?<!\[)\bconsignes de mise en page\b(?!\])/gi, (label) => `[${label}](#${pdfLayoutAnchor})`)
		.replace(/(?<!\[)« Mise en page du PDF »(?!\])/g, (label) => `[${label}](#${pdfLayoutAnchor})`);

export const documentHasAnchor = (blocks: readonly CourseBlock[], anchor: string) =>
	blocks.some((block) => isHeading(block) && block.anchor === anchor);

const markdownHasAnchor = (anchor: string, ...texts: string[]) =>
	anchorCourseMarkdown(...texts).some((document) => documentHasAnchor(document, anchor));

const findSection = (blocks: CourseBlock[], matches: (heading: Heading) => boolean) => {
	const start = blocks.findIndex((block) => isHeading(block) && matches(block));
	if (start === -1) return;
	const heading = blocks[start] as Heading;
	const next = blocks.findIndex((block, index) => index > start && isHeading(block) && block.level <= heading.level);
	const end = next === -1 ? blocks.length : next;
	return { start, end, heading, body: blocks.slice(start + 1, end) };
};

const isRubricHeading = (heading: Heading) =>
	heading.anchor === 'bareme' ||
	/^(?:barème(?: du dossier| historique| indicatif| textuel)?(?: s[12])?|grille d[’']évaluation)$/.test(
		normalize(heading.text)
	);
const isPiecesHeading = (heading: Heading) =>
	heading.anchor === 'pieces' || /^les (cinq|5) pièces à remettre$/.test(normalize(heading.text));

const mergeCriterionDescription = (description: string, details: string[]) => {
	let merged = description;
	for (const text of details.filter(Boolean)) {
		if (!merged.trim()) {
			merged = text;
			continue;
		}
		const paragraphs = merged.split(/\r?\n\s*\r?\n/);
		if (paragraphs.some((paragraph) => paragraph.includes(text))) continue;
		const prefix = paragraphs.findIndex((paragraph) => text.startsWith(paragraph.trim() + ' '));
		if (prefix !== -1) {
			const supplement = text.slice(paragraphs[prefix].trim().length).trim().replace(/\.$/, '');
			if (!paragraphs.some((paragraph) => paragraph.includes(supplement))) paragraphs[prefix] = text;
			merged = paragraphs.join('\n\n');
		} else merged += `\n\n${text}`;
	}
	return merged;
};

const integrateRubric = (rubric: Rubric, blocks: CourseBlock[]) => {
	const descriptions = new Map<string, string[]>();
	const counts = new Map<string, number>();
	for (const { lines } of rubric.groups) {
		for (const { label } of lines) {
			const key = normalize(label);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
	}
	const notes: CourseBlock[] = [];
	for (const block of blocks) {
		if (
			isHeading(block) &&
			rubric.groups.some(
				({ title }) => normalize(title) === normalize(block.text).replace(/\s*(?:[·–—-]\s*)?\d+ points?$/, '')
			)
		)
			continue;
		if (block.kind !== 'table') {
			notes.push(block);
			continue;
		}
		const columns = block.columns.map(({ text }) => normalize(text));
		const criterion = columns.findIndex((column) => column === 'critère' || column === 'critères');
		const points = columns.findIndex((column) => column === 'points' || column === 'point');
		if (criterion < 0 || points < 0) {
			notes.push(block);
			continue;
		}
		for (const row of block.rows) {
			const key = normalize(row[criterion]);
			const details = row.filter((_, index) => index !== criterion && index !== points);
			if (counts.get(key) === 1) {
				descriptions.set(key, [...(descriptions.get(key) ?? []), ...details]);
			} else {
				notes.push({ kind: 'paragraph', text: [`**${row[criterion]}**`, ...details].filter(Boolean).join('\n') });
			}
		}
	}
	return {
		rubric: {
			...rubric,
			groups: rubric.groups.map((group) => ({
				...group,
				lines: group.lines.map((line) => ({
					...line,
					description: mergeCriterionDescription(line.description, descriptions.get(normalize(line.label)) ?? [])
				}))
			}))
		},
		notes
	};
};

export const prepareDossier = (text: string, rubric: Rubric, headings?: Readonly<Record<string, string>>) => {
	let instructions = readDocument(text, headings);
	const rubricSection = findSection(instructions, isRubricHeading);
	const structured = publicRubricTotals(rubric).criteria > 0;
	if (rubricSection)
		instructions = instructions.toSpliced(rubricSection.start, rubricSection.end - rubricSection.start);
	const pieces = findSection(instructions, isPiecesHeading);
	if (pieces) {
		const start = instructions.findIndex((block) => isHeading(block) && block.level <= pieces.heading.level);
		instructions = [
			...instructions.slice(0, start),
			pieces.heading,
			...pieces.body.map((block): CourseBlock => (block.kind === 'table' ? { ...block, stacked: true } : block)),
			...instructions.slice(start, pieces.start),
			...instructions.slice(pieces.end)
		];
	}
	const body = rubricSection?.body ?? [];
	const merged = structured ? integrateRubric(rubric, body) : null;
	return { instructions, rubric: merged?.rubric, rubricNotes: merged?.notes ?? body };
};

const listItems = (blocks: CourseBlock[]) =>
	blocks.flatMap((block) =>
		block.kind === 'list' ? block.items : block.kind === 'paragraph' ? block.text.split('\n') : []
	);

const submissionFile = (text: string) => {
	const filename = plainText(text).trim();
	return /^[^/\\\r\n]+\.pdf$/i.test(filename) ? filename : undefined;
};

const directTeamsLink = (text: string | undefined): string | undefined => {
	if (!text) return undefined;
	const link = externalLinkSchema.safeParse(text);
	if (!link.success) return undefined;
	const { hostname, pathname } = new URL(link.data);
	return ['teams.microsoft.com', 'teams.cloud.microsoft'].includes(hostname) && /^\/l\/[^/]+\/[^/]/.test(pathname)
		? link.data
		: undefined;
};

const configuredSubmission = (submission: Submission, hasLayout: boolean): Submission | undefined => {
	const assignmentUrl = /^(?:microsoft )?teams$/i.test(submission.platform ?? '')
		? directTeamsLink(submission.assignmentUrl)
		: submission.assignmentUrl;
	if (!submission.body.trim() && !submission.assignmentLabel && !assignmentUrl) return;
	return { ...submission, body: hasLayout ? linkPdfLayout(submission.body) : submission.body, assignmentUrl };
};

const submissionFor = (deadline: Deadline, semester: string | undefined, commonItems: string[], hasLayout: boolean) => {
	const readDetails = readDocument(deadline.submissionInstructions);
	const entries = listItems(readDetails);
	const field = (label: string) =>
		entries
			.map((item) => item.match(/^\*\*(.+?)\*\*\s*[:·–—-]\s*(.+)$/))
			.find((match) => match && normalize(match[1]) === label)?.[2];
	const common = semester
		? commonItems.map((item) => item.split(/\s+·\s+/)).find(([label]) => plainText(label) === semester)
		: undefined;
	const file = submissionFile(field('nom du fichier') ?? common?.[1] ?? '');
	const pages = field('longueur du corps') ?? common?.[2];
	const teamsField = field('devoir teams');
	const teamsInstruction = entries.find((item) => /^Déposer\b.*\bsur Teams[.!]?$/i.test(item.trim()));
	const teamsLink = teamsField ? parseInlineExerciseText(teamsField).find((part) => part.kind === 'link') : undefined;
	const linkedAction = entries
		.flatMap(parseInlineExerciseText)
		.filter((part) => part.kind === 'link')
		.find((part) => part.text === 'Ouvrir le devoir dans Teams');
	const linkLayout = (text: string) => (hasLayout ? linkPdfLayout(text) : text);
	const details = readDetails.map((block): CourseBlock => {
		if (block.kind === 'list') return { ...block, items: block.items.map(linkLayout) };
		return block.kind === 'paragraph' ? { ...block, text: linkLayout(block.text) } : block;
	});
	return {
		file,
		pages,
		details,
		teamsInstruction,
		teamsName: teamsField ? plainText(teamsField) : undefined,
		teamsUrl: directTeamsLink(teamsLink?.href ?? linkedAction?.href),
		teams: !!(teamsField || common)
	};
};

const watchGroup = (snapshot: PublicationSnapshot, references: CourseReaderReferences, resources: ReaderResource[]) => {
	const group = references.watchResources;
	const lesson = snapshot.lessonNotes.find(({ id }) => id === group?.lessonId);
	if (!group || !lesson) return;
	const byUrl = new Map(resources.map((resource) => [new URL(resource.url).href, resource]));
	const links = new Map<string, ReaderResource>();
	for (const part of listItems(readDocument(`${lesson.recap}\n\n${lesson.toDo}`)).flatMap(parseInlineExerciseText)) {
		if (part.kind !== 'link') continue;
		const external = externalLinkSchema.safeParse(part.href);
		if (!external.success) continue;
		const url = external.data;
		links.set(url, byUrl.get(url) ?? { id: url, label: part.text, url, kind: 'resource' });
	}
	return links.size ? { ...group, resources: [...links.values()] } : undefined;
};

export const buildCourseReader = (snapshot: PublicationSnapshot, references: CourseReaderReferences) => {
	let instructions = readDocument(snapshot.studentContent.instructions, references.moduleHeadings);
	const projectInstructions = readDocument(snapshot.studentContent.projectInstructions, references.moduleHeadings);
	const guidance = snapshot.studentContent.dossierGuidance;
	const note = references.assessmentNote;
	if (
		note &&
		!guidance?.gradingRules &&
		!snapshot.studentContent.instructions.includes(note.text) &&
		snapshot.lessonNotes.some((lesson) => lesson.id === note.lessonId && lesson.recap.includes(note.text))
	) {
		const evaluation = findSection(instructions, (heading) => heading.anchor === note.anchor);
		instructions = instructions.toSpliced(evaluation?.end ?? instructions.length, 0, {
			kind: 'paragraph',
			text: note.text
		});
	}
	const layoutSection = findSection(instructions, (heading) => heading.anchor === pdfLayoutAnchor);
	const gradingRulesSection = findSection(instructions, (heading) => heading.anchor === gradingRulesAnchor);
	const layout = guidance?.pdfLayout ? readGuidanceDocument(guidance.pdfLayout) : layoutSection?.body;
	const gradingRules = guidance?.gradingRules ? readGuidanceDocument(guidance.gradingRules) : gradingRulesSection?.body;
	const hasLayout = Boolean(layout);
	const referenceDocuments = (snapshot.studentContent.referenceDocuments ?? []).filter(
		({ status }) => status === 'published'
	);
	const commonItems = listItems(findSection(instructions, (heading) => heading.anchor === 'remise-teams')?.body ?? []);
	const dossiers = (snapshot.studentContent.dossiers ?? [])
		.flatMap((dossier) => {
			const assessment = snapshot.rubric.find((rubric) => rubric.assessmentId === dossier.assessmentId);
			if (!assessment) return [];
			const reference = references.dossiers?.[dossier.assessmentId];
			const semester = dossier.semester ?? reference?.semester;
			const prepared = prepareDossier(dossier.instructions, assessment, reference?.headings);
			return [
				{
					...prepared,
					subject: parseCourseMarkdown(dossier.subject ?? ''),
					subjectReference: dossier.subjectReference,
					instructionsSupplement: parseCourseMarkdown(dossier.instructionsSupplement ?? ''),
					submission: dossier.submission && configuredSubmission(dossier.submission, hasLayout),
					semester,
					id: dossier.assessmentId,
					title: assessment.title,
					shortTitle: semester ? `dossier ${semester}` : 'dossier',
					totals: publicRubricTotals(assessment),
					deadline: snapshot.deadlines.find((deadline) => deadline.assessmentId === dossier.assessmentId),
					resources: snapshot.resources.filter((resource) => dossier.resourceIds.includes(resource.id)),
					reference
				}
			];
		})
		.sort((first, second) => (first.semester ?? 'S3').localeCompare(second.semester ?? 'S3'));
	const deadlines = snapshot.deadlines.map((deadline) => {
		const dossier = dossiers.find(({ id }) => id === deadline.assessmentId);
		return {
			...deadline,
			submission: submissionFor(deadline, dossier?.semester, commonItems, hasLayout),
			dossier
		};
	});
	const complementary = complementaryResources(snapshot).map((resource) => ({
		...resource,
		description: references.resourceDescriptions?.[resource.id]
	}));
	const legacyWatch = watchGroup(snapshot, references, complementary);
	const resourceGroups =
		snapshot.studentContent.resourceGroups?.map(({ id, label, resourceIds }) => ({
			anchor: id,
			title: label,
			resources: complementary.filter((resource) => resourceIds.includes(resource.id))
		})) ?? (legacyWatch ? [legacyWatch] : []);
	const groupedIds = new Set(resourceGroups.flatMap((group) => group.resources.map(({ id }) => id)));
	const resources = complementary.filter((resource) => !groupedIds.has(resource.id));
	const lessons = snapshot.lessonNotes.filter(
		(lesson) => lesson.recap.trim() || lesson.toDo.trim() || lesson.exerciseIds?.length
	);
	return {
		instructions,
		projectInstructions,
		layout,
		gradingRules,
		standaloneInstructions: instructions.filter((_, index) =>
			[layoutSection, gradingRulesSection].every((section) => !section || index < section.start || index >= section.end)
		),
		guidance,
		referenceDocuments,
		dossiers,
		deadlines,
		resources,
		resourceGroups,
		lessons
	};
};

export type CourseReader = ReturnType<typeof buildCourseReader>;
export type CourseDossier = CourseReader['dossiers'][number];
export type CourseDeadline = CourseReader['deadlines'][number];

export const courseLessonRecap = ({ recap, startsAt }: { recap: string; startsAt?: string }) => {
	if (!startsAt) return recap;
	const schedule = /^\s*(\d{1,2} h(?: \d{2})?) à \d{1,2} h(?: \d{2})?\.\s*/.exec(recap);
	const shortTime = (time: string) => time.replace(/^0/, '').replace(/ h 00$/, ' h');
	return schedule && shortTime(schedule[1]) === shortTime(formatTeachingTime(startsAt))
		? recap.slice(schedule[0].length)
		: recap;
};

export const hasGeneralCourseNotes = ({ recap, toDo }: Pick<PublicationSnapshot, 'recap' | 'toDo'>) =>
	Boolean(recap.trim() || toDo.trim());

export const resolveCourseReference = (
	target: CourseReference['target'],
	course: CourseReader,
	snapshot: PublicationSnapshot
): CourseDestination | undefined => {
	if ('exerciseAnchor' in target) {
		const matches = snapshot.studentContent.exercises.filter((exercise) =>
			documentHasAnchor(readDocument(exercise.instructions), target.exerciseAnchor)
		);
		return matches.length === 1 ? { tab: 'supports', exercise: matches[0].id } : undefined;
	}
	if (target.exercise && !snapshot.studentContent.exercises.some(({ id }) => id === target.exercise)) return;
	if (target.lesson === 'general' && !hasGeneralCourseNotes(snapshot)) return;
	if (target.lesson && target.lesson !== 'general' && !course.lessons.some(({ id }) => id === target.lesson)) return;
	if (target.document) {
		const reference = course.referenceDocuments.find(({ id }) => id === target.document);
		if (!reference) return;
		const { anchor } = target;
		// The rendered section replaces its first Markdown heading's anchor with the section ID.
		if (
			anchor &&
			!reference.sections.some(({ id }) => id === anchor) &&
			!reference.sections.some(({ markdown }) => documentHasAnchor(parseCourseMarkdown(markdown).slice(1), anchor))
		)
			return;
	}
	if (
		target.anchor &&
		!target.document &&
		!target.exercise &&
		!target.dossier &&
		(target.tab === 'dossiers' || target.tab === 'supports')
	) {
		const { anchor } = target;
		for (const reference of course.referenceDocuments) {
			const section = reference.sections.find(({ legacyAnchors }) => legacyAnchors?.includes(anchor));
			if (section) return { tab: 'supports', document: reference.id, anchor: section.id };
		}
	}
	const { anchor } = target;
	if (
		target.tab === 'dossiers' &&
		((anchor === pdfLayoutAnchor && course.layout) ||
			(anchor === gradingRulesAnchor && course.gradingRules) ||
			(anchor === otherDeadlinesAnchor && course.deadlines.some(({ dossier }) => !dossier)))
	)
		return target;
	const guidanceHasAnchor =
		target.tab === 'dossiers' &&
		anchor &&
		[course.layout, course.gradingRules].some((document) => document && documentHasAnchor(document, anchor));
	if (target.dossier) {
		const dossier = course.dossiers.find(({ id }) => id === target.dossier);
		if (!dossier || (target.section === 'fichiers' && !dossier.resources.length)) return;
		if (
			anchor &&
			!guidanceHasAnchor &&
			![dossier.subject, dossier.instructions, dossier.rubricNotes, dossier.instructionsSupplement].some((document) =>
				documentHasAnchor(document, anchor)
			)
		)
			return;
	} else if (anchor && target.tab === 'dossiers') {
		if (
			!guidanceHasAnchor &&
			!documentHasAnchor(course.standaloneInstructions, anchor) &&
			!documentHasAnchor(course.projectInstructions, anchor)
		)
			return;
	} else if (target.tab === 'ressources') {
		if (!course.resourceGroups.length && !course.resources.length) return;
		if (target.anchor && !course.resourceGroups.some(({ anchor }) => anchor === target.anchor))
			return { tab: 'ressources' };
	}
	return target;
};

export const courseDownloadFile = (resources: PublicationSnapshot['resources'], filename: string) =>
	resources.find(({ url, label }) => label.trim() === filename || new URL(url).pathname.split('/').at(-1) === filename);

const filterRecord = <T>(record: Record<string, T> | undefined, keep: (key: string, value: T) => boolean) => {
	const entries = Object.entries(record ?? {}).filter(([key, value]) => keep(key, value));
	return entries.length ? Object.fromEntries(entries) : undefined;
};

export const projectCourseReader = (
	snapshot: PublicationSnapshot,
	reader: CourseReaderReferences
): PublicationSnapshot => {
	const visible = visibleCourseSnapshot(snapshot, reader.hiddenResourceIds);
	if (!Object.keys(reader).some((key) => key !== 'hiddenResourceIds')) return visible;
	const content = visible.studentContent;
	const scoped = remapCourseReader(reader, readerIdentityMaps(content, visible.resources, visible.lessonNotes));
	const course = buildCourseReader(visible, scoped);
	const resolveLinks = (links?: CourseReference[]) => {
		const resolved = links?.flatMap(({ label, target }) => {
			const destination = resolveCourseReference(target, course, visible);
			if (
				!destination ||
				destination.tab === 'quiz' ||
				(destination.tab === 'objectives' && !visible.objectives.length)
			)
				return [];
			if ('anchor' in target && target.anchor && !destination.anchor) return [];
			const { anchor } = destination;
			if (anchor && destination.tab === 'supports' && !destination.document) {
				const exercise = content.exercises.find(({ id }) => id === destination.exercise);
				if (!exercise || !markdownHasAnchor(anchor, exercise.instructions)) return [];
			}
			if (anchor && destination.tab === 'suivi') {
				const lesson =
					destination.lesson === 'general' ? visible : course.lessons.find(({ id }) => id === destination.lesson);
				if (!lesson || !markdownHasAnchor(anchor, courseLessonRecap(lesson), lesson.toDo)) return [];
			}
			return [{ label, target: destination }];
		});
		return resolved?.length ? resolved : undefined;
	};
	const resolveMap = (links: Record<string, CourseReference[]> | undefined, available?: (key: string) => boolean) => {
		const entries = Object.entries(links ?? {}).flatMap(([key, value]) => {
			const resolved = (!available || available(key)) && resolveLinks(value);
			return resolved ? [[key, resolved] as const] : [];
		});
		return entries.length ? Object.fromEntries(entries) : undefined;
	};
	const matchingHeadings = (headings: Record<string, string> | undefined, ...texts: string[]) => {
		const labels = new Set(
			texts.flatMap((text) =>
				parseCourseMarkdown(text)
					.filter(isHeading)
					.map(({ text }) => text)
			)
		);
		return filterRecord(headings, (key) => labels.has(key));
	};
	const dossiers = Object.fromEntries(
		course.dossiers.flatMap((dossier) => {
			const authored = (content.dossiers ?? []).find(({ assessmentId }) => assessmentId === dossier.id);
			if (!dossier.reference || !authored) return [];
			const { headings, semester, introLinks, sectionLinks, sectionDownloads } = dossier.reference;
			const hasAnchor = (anchor: string) => documentHasAnchor(dossier.instructions, anchor);
			const metadata = {
				semester: authored.semester ? undefined : semester,
				headings: matchingHeadings(headings, authored.instructions),
				introLinks: resolveLinks(introLinks),
				sectionLinks: resolveMap(sectionLinks, hasAnchor),
				sectionDownloads: filterRecord(
					sectionDownloads,
					(anchor, { filename }) => hasAnchor(anchor) && Boolean(courseDownloadFile(visible.resources, filename))
				)
			};
			return Object.values(metadata).some((value) => value !== undefined) ? [[dossier.id, metadata]] : [];
		})
	);
	const assessmentNote = scoped.assessmentNote;
	const activeNote =
		assessmentNote &&
		!course.guidance?.gradingRules &&
		!content.instructions.includes(assessmentNote.text) &&
		course.lessons.some(({ id, recap }) => id === assessmentNote.lessonId && recap.includes(assessmentNote.text));
	const metadata = {
		moduleHeadings: matchingHeadings(scoped.moduleHeadings, content.instructions, content.projectInstructions),
		dossiers: Object.keys(dossiers).length ? dossiers : undefined,
		pdfTemplate: course.layout && !course.guidance?.templateUrl ? scoped.pdfTemplate : undefined,
		assessmentNote: activeNote ? assessmentNote : undefined,
		watchResources:
			course.resourceGroups.some(({ anchor }) => anchor === scoped.watchResources?.anchor) && !content.resourceGroups
				? scoped.watchResources
				: undefined,
		resourceDescriptions: filterRecord(scoped.resourceDescriptions, (id) =>
			complementaryResources(visible).some((resource) => resource.id === id)
		),
		exerciseLinks: resolveMap(scoped.exerciseLinks),
		lessonLinks: resolveMap(scoped.lessonLinks, (id) => course.lessons.some((lesson) => lesson.id === id))
	};
	const editorial = Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== undefined));
	return Object.keys(editorial).length ? { ...visible, reader: publicCourseReaderSchema.parse(editorial) } : visible;
};
