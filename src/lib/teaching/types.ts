import type { consentLabels } from '../domain/quiz-email.js';
import type { CourseReaderReferences } from '../domain/course-reader-config.js';
import type { Preparation, Resource } from '../domain/contracts.js';
import type { StudentContent } from '../domain/pedagogy.js';

export type ClassSummary = {
	id: string;
	name: string;
	academicYear: string;
	revision: number;
	studentCount: number;
	moduleCount: number;
};
export type StudentRecord = { id: string; name: string; revision: number; position: number };
export type ModuleSummary = {
	id: string;
	title: string;
	description: string;
	revision: number;
	resourceCount: number;
	needsReview?: boolean;
	paused?: boolean;
	agentChanges?: string[];
	classes: { id: string; name: string; academicYear: string }[];
};
export type ClassDetail = ClassSummary & {
	students: StudentRecord[];
	modules: ModuleSummary[];
	studentErasurePending: number;
	quizEmailStatuses?: Record<string, { email: string; status: keyof typeof consentLabels; suppressed: boolean }>;
	quizEmailRequests?: { id: string; email: string }[];
};
export type ClassesData = {
	classes: ClassSummary[];
	selected: ClassDetail | null;
	modules: ModuleSummary[];
};
export type LessonDraft = {
	id: string;
	title: string;
	startsAt: string;
	endsAt: string;
	recap: string;
	toDo: string;
	exerciseIds?: string[];
	stepId?: string | null;
};
export type ContextDraft = {
	id: string;
	classId: string;
	expectedRevision?: number;
	lessons: LessonDraft[];
};
export type ModuleDraft = {
	title: string;
	description: string;
	objectives: string[];
	sourcePath: string;
	preparation: Preparation;
	studentContent?: StudentContent;
	reader?: CourseReaderReferences;
	resources: Resource[];
	contexts: ContextDraft[];
};
export type ModuleDetail = ModuleDraft & {
	id: string;
	revision: number;
	needsReview?: boolean;
	agentChanges?: string[];
	paused?: boolean;
};
export type EditorData = {
	classes: ClassSummary[];
	module: ModuleDetail | null;
	publication?: {
		context: import('../domain/publication.js').PublicationContext;
		publicPath: string | null;
		continuous: boolean;
		changes: number | null;
	} | null;
	planQuizzes?: { id: string; title: string; lessonId: string | null }[];
	dossierAssessments?: { id: string; title: string; contextId: string | null; dueAt: string | null }[];
	managedLessons?: {
		id: string;
		status: 'active' | 'cancelled' | 'missing' | 'disconnected';
	}[];
};
export type HomeTask = {
	kind: 'correction' | 'retake' | 'proposal' | 'check';
	count: number;
	moduleId: string;
	moduleTitle: string;
	className: string;
	year?: string;
	title: string;
	href: string;
};
export type HomeData = {
	tasks?: HomeTask[];
	inProgress?: boolean;
	modules: (Pick<ModuleSummary, 'id' | 'title' | 'paused'> & { classes: { name: string }[] })[];
	classes?: { id: string; name: string }[];
	upcomingDeadlines?: {
		id: string;
		assessmentId?: string;
		title: string;
		dueAt: string;
		contextId: string;
		moduleId: string;
		moduleTitle: string;
		className: string;
		classId: string;
	}[];
	calendar: {
		month: string;
		lessonDates: string[];
		lessonTimes?: Record<
			string,
			{
				startsAt: string;
				endsAt: string;
				id?: string;
				title?: string;
				moduleId?: string;
				moduleTitle?: string;
				contextId?: string;
				classId?: string;
				className?: string;
			}[]
		>;
	};
	nextLesson: {
		id?: string;
		moduleId: string;
		contextId?: string;
		classId?: string;
		moduleTitle: string;
		className: string;
		academicYear: string;
		title: string;
		startsAt: string;
		endsAt: string;
	} | null;
};
export function emptyModule(): ModuleDraft {
	return {
		title: '',
		description: '',
		objectives: [],
		sourcePath: '',
		preparation: { framing: '', nextSteps: '', sourceLinks: [] },
		studentContent: { instructions: '', projectInstructions: '', exercises: [] },
		resources: [],
		contexts: []
	};
}
export function editableModule(module: ModuleDetail | null): ModuleDraft {
	if (!module) return emptyModule();
	const { title, description, objectives, sourcePath, preparation, studentContent, reader, resources, contexts } =
		module;
	return structuredClone({
		title,
		description,
		objectives,
		sourcePath,
		preparation,
		studentContent: studentContent ?? { instructions: '', projectInstructions: '', exercises: [] },
		...(reader && { reader }),
		resources,
		contexts
	});
}
