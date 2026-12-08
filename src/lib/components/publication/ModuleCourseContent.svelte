<script lang="ts">
	import CourseMarkdown from './CourseMarkdown.svelte';
	import { formatTeachingDate, formatTeachingTime } from '#lib/teaching/calendar.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import CourseAssignments from './CourseAssignments.svelte';
	import CourseDossierRubric from './CourseDossierRubric.svelte';
	import CourseReferenceDocument from './CourseReferenceDocument.svelte';
	import CourseWorkshops from './CourseWorkshops.svelte';
	import {
		formatCourseDeadline,
		isUpcomingLesson,
		publicRubricTotals,
		referenceInSupportSelection,
		type CourseReferenceDocumentData,
		type CourseSupportSelection
	} from './course-presentation.js';
	import {
		courseLocation,
		courseReferenceRowId,
		type CourseHref,
		type CourseLinkClick,
		type CourseLocation
	} from './course-navigation.js';
	import {
		courseLessonRecap,
		courseDownloadFile,
		gradingRulesAnchor,
		hasGeneralCourseNotes,
		otherDeadlinesAnchor,
		pdfLayoutAnchor,
		resolveCourseReference,
		type CourseDeadline,
		type CourseDossier,
		type CourseReader
	} from './course-reader.js';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';
	import ContentCard from '#lib/components/shared/ContentCard.svelte';
	import CourseCode from './CourseCode.svelte';
	import {
		anchorCourseMarkdown,
		createCourseCodePart,
		getCourseCode,
		type CourseBlock
	} from './exercise-instructions.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import LinkIcon from '@lucide/svelte/icons/link';
	import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { PublicationSnapshot } from '#lib/domain/publication.js';
	import type { CourseDestination, CourseReaderReferences, CourseReference } from '#lib/domain/course-reader-config.js';
	import type { Resource } from '#lib/domain/contracts.js';

	let {
		snapshot,
		idPrefix,
		renderedAt,
		onlySection,
		course,
		references,
		location,
		href,
		anchorId,
		onCourseLink,
		updateSupports
	}: {
		snapshot: PublicationSnapshot;
		idPrefix: string;
		renderedAt: number;
		onlySection: 'supports' | 'dossiers' | 'ressources' | 'suivi';
		course: CourseReader;
		references: CourseReaderReferences;
		location: CourseLocation;
		href: CourseHref;
		anchorId: (anchor: string) => string;
		onCourseLink: CourseLinkClick;
		updateSupports: (selection: CourseSupportSelection, replace: boolean) => Promise<void>;
	} = $props();

	let exerciseTab = $state('instructions');
	let correctionConfirmationOpen = $state(false);
	const selectExerciseTab = (value: string) => {
		if (value === 'solution' && exerciseTab !== 'solution') correctionConfirmationOpen = true;
		else exerciseTab = value;
	};
	const selectedExercise = $derived(
		snapshot.studentContent.exercises.find((exercise) => exercise.id === location.exercise)
	);
	const selectedReference = $derived(course.referenceDocuments.find(({ id }) => id === location.document));
	const exerciseDocument = $derived(anchorCourseMarkdown(selectedExercise?.instructions ?? '')[0]);
	const hasCorrection = $derived(Boolean(selectedExercise?.solution.trim() || selectedExercise?.code.trim()));
	const exerciseLinks = $derived(
		snapshot.resources.filter((resource) => selectedExercise?.resourceIds?.includes(resource.id))
	);
	$effect(() => {
		if (selectedExercise?.id) {
			exerciseTab = 'instructions';
			correctionConfirmationOpen = false;
		}
	});
	const selectedDossier = $derived(course.dossiers.find((dossier) => dossier.id === location.dossier));
	const dossierAssessmentIds = $derived(new Set(course.dossiers.map((dossier) => dossier.id)));
	const dossierResourceIds = $derived(
		new Set(course.dossiers.flatMap((dossier) => dossier.resources.map(({ id }) => id)))
	);
	const standaloneRubrics = $derived(
		snapshot.rubric.filter((rubric) => !rubric.assessmentId || !dossierAssessmentIds.has(rubric.assessmentId))
	);
	const quizRubrics = $derived(standaloneRubrics.filter(({ kind }) => kind === 'quiz'));
	const standaloneDeadlines = $derived(course.deadlines.filter(({ dossier }) => !dossier));
	const courseLinks = $derived(snapshot.resources.filter((link) => link.kind === 'course'));
	const assignmentLinks = $derived(
		snapshot.resources.filter(
			(link) => !dossierResourceIds.has(link.id) && (link.kind === 'instructions' || link.kind === 'rubric')
		)
	);
	const hasGeneralNotes = $derived(hasGeneralCourseNotes(snapshot));
	const selectedLesson = $derived(course.lessons.find((note) => note.id === location.lesson));
	const lessonExercises = $derived(
		(selectedLesson?.exerciseIds ?? []).flatMap((id) => {
			const exercise = snapshot.studentContent.exercises.find((item) => item.id === id);
			return exercise ? [exercise] : [];
		})
	);

	const referenceLink = (reference: CourseReferenceDocumentData) => {
		const dossier = course.dossiers.find(({ id }) => id === location.documentOrigin);
		if (dossier)
			return {
				url: href({ tab: 'dossiers', dossier: dossier.id, section: 'consignes' }),
				label: `Retour au ${dossier.shortTitle}`
			};
		const preserveSupports =
			location.documentOrigin === 'supports' && referenceInSupportSelection(reference, location.supports);
		return {
			url: href(
				{ tab: 'supports', anchor: courseReferenceRowId(idPrefix, reference.id) },
				{ clearSupports: !preserveSupports }
			),
			label: 'Retour aux supports'
		};
	};
	const contentHref = (destination: CourseDestination) =>
		href(destination, {
			documentOrigin:
				onlySection === 'dossiers'
					? selectedDossier?.id
					: destination.document === selectedReference?.id
						? location.documentOrigin
						: undefined
		});

	const resolveLink = (link: string) => {
		let target: CourseDestination;
		if (link.startsWith('#')) {
			// A bare anchor belongs to the current document, except for the common PDF layout.
			const anchor = link.slice(1);
			target =
				anchor === pdfLayoutAnchor
					? { tab: 'dossiers', dossier: selectedDossier?.id, anchor }
					: {
							tab: onlySection,
							dossier: onlySection === 'dossiers' ? selectedDossier?.id : undefined,
							document: selectedReference?.id,
							exercise: onlySection === 'supports' && !selectedReference ? selectedExercise?.id : undefined,
							lesson: onlySection === 'suivi' ? location.lesson : undefined,
							anchor
						};
		} else {
			const { tab, dossier, exercise, document, lesson, section, anchor } = courseLocation(
				new URL(link, 'https://course.invalid')
			);
			if (!tab) return;
			target = { tab, dossier, exercise, document, lesson, section, anchor };
		}
		const destination = resolveCourseReference(target, course, snapshot);
		return destination ? contentHref(destination) : undefined;
	};
	const downloadForSection = (dossier: CourseDossier, anchor: string) => {
		const download = dossier.reference?.sectionDownloads?.[anchor];
		if (!download) return;
		const file = courseDownloadFile(snapshot.resources, download.filename);
		return file ? { label: download.label, url: file.url } : undefined;
	};
	const resourceAction = (link: Resource) => {
		if (link.kind === 'instructions') return 'Lire la consigne';
		if (link.kind === 'rubric') return 'Lire le barème';
		return /\.pdf$/i.test(new URL(link.url).pathname) ? 'Ouvrir le PDF' : 'Ouvrir le support';
	};
	const workshopLinks = $derived(
		selectedExercise
			? [
					...(selectedExercise.links ?? []).map(({ label, target }): CourseReference => ({
						label,
						target:
							target.kind === 'reference'
								? { tab: 'supports', document: target.documentId, anchor: target.sectionId }
								: { tab: 'dossiers', dossier: target.assessmentId, section: target.section }
					})),
					...(references.exerciseLinks?.[selectedExercise.id] ?? [])
				]
			: undefined
	);
</script>

{#snippet crossLinks(links?: CourseReference[])}
	{@const destinations = new Map(
		(links ?? []).flatMap(({ label, target }) => {
			const destination = resolveCourseReference(target, course, snapshot);
			if (!destination) return [];
			const url = contentHref(destination);
			return [[JSON.stringify([label, url]), { url, label }]] as const;
		})
	)}
	{#if destinations.size}
		<div class="course-links">
			{#each destinations as [key, { url, label }] (key)}
				<Button href={url} onclick={onCourseLink} variant="link" class="min-h-11 px-0 underline underline-offset-4">
					{label}
				</Button>
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet resourceLinks(links: (Resource & { description?: string })[])}
	<ul class="resource-list">
		{#each links as link (link.id)}
			<li class="resource-row">
				{#if link.kind === 'resource' || onlySection === 'ressources'}
					<!-- The public projection supplies validated external HTTPS links. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={link.url}
						target="_blank"
						rel="noreferrer"
						class="inline-resource focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						<ExternalLinkIcon class="size-4 shrink-0" aria-hidden="true" />
						<span>{link.label}</span><span class="sr-only"> · lien externe, nouvel onglet</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{#if link.description}<p class="text-sm text-muted-foreground">{link.description}</p>{/if}
				{:else}
					<div class="flex w-full flex-wrap items-center justify-between gap-x-4">
						<span class="font-medium">{link.label}</span>
						<Button href={link.url} target="_blank" rel="noreferrer" variant="outline" class="min-h-11">
							{resourceAction(link)}<ExternalLinkIcon data-icon="inline-end" aria-hidden="true" />
							<span class="sr-only"> · {link.label} · lien externe, nouvel onglet</span>
						</Button>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet lessonDateTime(value: string)}
	<time class="tabular-nums" datetime={value}>{formatTeachingDate(value)} · {formatTeachingTime(value)}</time>
{/snippet}

{#snippet instructionText(document: CourseBlock[], title: string)}
	<div class="instruction-block">
		<h4 class="item-title">{title}</h4>
		<div class="instruction-copy">
			<CourseMarkdown {document} headingLevel={5} {anchorId} {resolveLink} {onCourseLink} />
		</div>
	</div>
{/snippet}

{#snippet submissionInstructions(submission: NonNullable<CourseDossier['submission']>)}
	{@const { body, platform, assignmentLabel, assignmentUrl } = submission}
	{#if assignmentLabel}<p class="font-medium">{assignmentLabel}</p>{/if}
	<CourseMarkdown text={body} headingLevel={5} {resolveLink} {onCourseLink} />
	{#if assignmentUrl}
		<Button
			href={assignmentUrl}
			target="_blank"
			rel="noreferrer"
			variant="link"
			class="w-fit px-0 underline underline-offset-4"
		>
			{platform ? `Ouvrir le devoir dans ${platform}` : 'Ouvrir le devoir'}<ExternalLinkIcon
				data-icon="inline-end"
				aria-hidden="true"
			/>
			<span class="sr-only"> · lien externe, nouvel onglet</span>
		</Button>
	{/if}
{/snippet}

{#snippet deadlineDetails(deadline: CourseDeadline, inDossier = false)}
	{@const showStandaloneDetails = !deadline.dossier && deadline.submission.details.length > 0}
	{@const showDetails = showStandaloneDetails || inDossier || (!deadline.submission.file && !deadline.submission.pages)}
	<div class="deadline-meta">
		{#if !inDossier}<h3 class="item-title">{deadline.label}</h3>{/if}
		<time class="font-medium tabular-nums" datetime={deadline.dueAt}>{formatCourseDeadline(deadline.dueAt)}</time>
	</div>
	{#if deadline.dossier?.submission}
		{@render submissionInstructions(deadline.dossier.submission)}
	{:else}
		{#if !showStandaloneDetails}
			{#if deadline.submission.file}<p>
					Nom du fichier <code class="rounded-sm bg-muted px-1 text-sm">{deadline.submission.file}</code>
				</p>{/if}
			{#if deadline.submission.pages}<p>Longueur du corps · {deadline.submission.pages}</p>{/if}
			{#if deadline.submission.teamsName}
				<p>Déposer le PDF dans le devoir Teams « {deadline.submission.teamsName} ».</p>
			{:else if deadline.submission.teamsInstruction && !showDetails}
				<p>{deadline.submission.teamsInstruction}</p>
			{:else if deadline.submission.teams && !deadline.submission.teamsInstruction}
				<p>Déposer un seul PDF dans le devoir créé à cet effet sur Teams.</p>
			{/if}
		{/if}
		{#if deadline.submission.teamsUrl}
			<Button
				href={deadline.submission.teamsUrl}
				target="_blank"
				rel="noreferrer"
				variant="link"
				class="w-fit px-0 underline underline-offset-4"
			>
				Ouvrir le devoir dans Teams<ExternalLinkIcon data-icon="inline-end" aria-hidden="true" />
				<span class="sr-only"> · lien externe, nouvel onglet</span>
			</Button>
		{/if}
		{#if showDetails}
			{#if deadline.submission.details.length}
				<div class="instruction-copy">
					<CourseMarkdown
						document={deadline.submission.details}
						headingLevel={inDossier ? 5 : 4}
						{resolveLink}
						{onCourseLink}
					/>
				</div>
			{:else if !deadline.submission.file && !deadline.submission.pages && !deadline.submission.teamsName && !deadline.submission.teamsUrl}
				<p class="empty-copy">Les modalités de remise ne sont pas précisées.</p>
			{/if}
		{/if}
	{/if}
{/snippet}

{#snippet rubricGroups(assessment: PublicationSnapshot['rubric'][number])}
	<div class="rubric-groups">
		{#each assessment.groups as group, groupIndex (groupIndex)}
			<div class="rubric-group">
				<h4 class="rubric-line-heading font-medium">{group.title}</h4>
				<ul class="flex flex-col gap-3">
					{#each group.lines as line, lineIndex (lineIndex)}
						<li class="flex flex-col gap-1">
							<p class="rubric-line-heading">
								<span class="font-medium">{line.label}</span>
								<span class="rubric-maximum">Max. {line.maxPoints} point{line.maxPoints !== 1 ? 's' : ''}</span>
							</p>
							{#if line.description?.trim()}
								<div class="min-w-0 text-sm text-muted-foreground">
									<CourseMarkdown text={line.description} headingLevel={5} compact />
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/each}
	</div>
{/snippet}

{#snippet rubricSection(assessment: PublicationSnapshot['rubric'][number])}
	{@const quizLabel =
		assessment.kind === 'quiz' &&
		quizRubrics.length === 1 &&
		assessment.groups.flatMap(({ lines }) => lines).length === 3
			? 'Barèmes des quiz'
			: undefined}
	<section class="rubric-section" aria-label={quizLabel ?? `Grille vierge · ${assessment.title}`}>
		<details class="rubric-disclosure">
			<summary>
				<h3 class="rubric-summary-title">{quizLabel ?? `${assessment.title} · grille vierge`}</h3>
				{#if !quizLabel}
					{@const { points } = publicRubricTotals(assessment)}
					<span class="rubric-maximum">Max. {points} point{points !== 1 ? 's' : ''}</span>
				{/if}
				<ChevronDownIcon class="rubric-chevron size-4 shrink-0" aria-hidden="true" />
			</summary>
			{@render rubricGroups(assessment)}
		</details>
	</section>
{/snippet}

{#snippet dossierInstructions(dossier: CourseDossier)}
	{@const { subjectReference } = dossier}
	{@const introLinks = dossier.reference?.introLinks ?? []}
	{#if !dossier.subject.length && !subjectReference && !dossier.instructions.length}
		<p class="empty-copy">Le sujet n’est pas encore indiqué.</p>
	{/if}
	{#if dossier.subject.length}
		<CourseMarkdown document={dossier.subject} headingLevel={5} {anchorId} {resolveLink} {onCourseLink} />
	{/if}
	{@render crossLinks(
		subjectReference
			? [
					{
						label: subjectReference.label,
						target: { tab: 'supports', document: subjectReference.documentId, anchor: subjectReference.sectionId }
					},
					...introLinks
				]
			: introLinks
	)}
	<CourseMarkdown document={dossier.instructions} headingLevel={5} {anchorId} {resolveLink} {onCourseLink}>
		{#snippet afterSection(anchor)}
			{@const download = downloadForSection(dossier, anchor)}
			{#if download}
				<Button
					href={download.url}
					target="_blank"
					rel="noreferrer"
					variant="link"
					class="w-fit px-0 underline underline-offset-4"
				>
					{download.label}<ExternalLinkIcon data-icon="inline-end" aria-hidden="true" />
					<span class="sr-only"> · lien externe, nouvel onglet</span>
				</Button>
			{/if}
			{@render crossLinks(dossier.reference?.sectionLinks?.[anchor])}
		{/snippet}
	</CourseMarkdown>
{/snippet}

{#snippet dossierRubric(dossier: CourseDossier)}
	<CourseDossierRubric {dossier} {resolveLink} {onCourseLink} />
	{#if dossier.rubricNotes.length}
		<CourseMarkdown document={dossier.rubricNotes} headingLevel={5} {anchorId} {resolveLink} {onCourseLink} />
	{:else if !dossier.rubric && !dossier.instructionsSupplement.length}
		<p class="empty-copy">Les critères ne sont pas encore indiqués.</p>
	{/if}
	{#if dossier.instructionsSupplement.length}
		<CourseMarkdown
			document={dossier.instructionsSupplement}
			headingLevel={5}
			{anchorId}
			{resolveLink}
			{onCourseLink}
		/>
	{/if}
{/snippet}

{#snippet dossierSubmission(dossier: CourseDossier)}
	{@const deadline = course.deadlines.find((entry) => entry.dossier?.id === dossier.id)}
	{#if deadline}
		{@render deadlineDetails(deadline, true)}
	{:else}
		<p class="empty-copy">L’échéance n’est pas encore indiquée.</p>
		{#if dossier.submission}
			{@render submissionInstructions(dossier.submission)}
		{/if}
	{/if}
{/snippet}

{#snippet dossierFiles(dossier: CourseDossier)}
	{@render resourceLinks(dossier.resources)}
{/snippet}

{#snippet dossierGuidance()}
	{#if course.gradingRules || quizRubrics.length}
		<details open={location.anchor === gradingRulesAnchor} class="grading-rules min-w-0 rounded-lg border px-4">
			<summary
				id={anchorId(gradingRulesAnchor)}
				class="layout-summary min-h-11 cursor-pointer py-3 font-semibold focus-visible:outline-2 focus-visible:outline-ring"
			>
				Règles de notation et de retard
			</summary>
			<div class="flex min-w-0 flex-col gap-3 pb-3">
				{#if course.gradingRules}
					<CourseMarkdown document={course.gradingRules} headingLevel={4} {anchorId} {resolveLink} {onCourseLink} />
				{/if}
				{#each quizRubrics as assessment, index (assessment.assessmentId ?? index)}
					{@render rubricSection(assessment)}
				{/each}
			</div>
		</details>
	{/if}
	{#if course.layout}
		{@const templateUrl = course.guidance?.templateUrl ?? references.pdfTemplate}
		<details open={location.anchor === pdfLayoutAnchor} class="pdf-layout min-w-0 rounded-lg border px-4">
			<summary
				id={anchorId(pdfLayoutAnchor)}
				class="layout-summary min-h-11 cursor-pointer py-3 font-semibold focus-visible:outline-2 focus-visible:outline-ring"
			>
				Mise en page du PDF
			</summary>
			<div class="flex min-w-0 flex-col gap-3 pb-3">
				<CourseMarkdown document={course.layout} headingLevel={4} {anchorId} {resolveLink} {onCourseLink} />
				{#if templateUrl}
					<Button
						href={templateUrl}
						download="gabarit-dossier.docx"
						variant="link"
						class="min-h-11 w-fit px-0 underline underline-offset-4"
					>
						Télécharger le gabarit de dossier (.docx)
					</Button>
				{/if}
			</div>
		</details>
	{/if}
{/snippet}

{#snippet moduleInstructions()}
	{#if assignmentLinks.length}{@render resourceLinks(assignmentLinks)}{/if}
	{#if course.standaloneInstructions.length}
		<div class="instruction-block instruction-copy">
			<CourseMarkdown
				document={course.standaloneInstructions}
				headingLevel={3}
				{anchorId}
				{resolveLink}
				{onCourseLink}
			/>
		</div>
	{/if}
	{#if course.projectInstructions.length}
		<div class="instruction-block">
			<h3 class="item-title">Consignes du projet</h3>
			<CourseMarkdown document={course.projectInstructions} {anchorId} {resolveLink} {onCourseLink} />
		</div>
	{/if}
	{#each standaloneRubrics.filter(({ kind }) => kind !== 'quiz') as assessment, index (assessment.assessmentId ?? index)}
		{@render rubricSection(assessment)}
	{/each}
	{#if standaloneDeadlines.length}
		<div class="deadlines">
			<h3 id={anchorId(otherDeadlinesAnchor)} tabindex="-1" class="scroll-mt-6 item-title">Autres échéances</h3>
			{#each standaloneDeadlines as deadline (deadline)}
				<article class="deadline">{@render deadlineDetails(deadline)}</article>
			{/each}
		</div>
	{/if}
	{#if !assignmentLinks.length && !course.instructions.length && !course.projectInstructions.length && !snapshot.rubric.length && !course.dossiers.length && !standaloneDeadlines.length && !course.guidance}
		<p class="empty-copy">Aucune consigne ni aucun barème n’est indiqué pour le moment.</p>
	{/if}
{/snippet}

{#snippet sectionHeading(icon: typeof BookOpenIcon, title: string, hidden = false)}
	{@const Icon = icon}
	<h2
		id={`${idPrefix}-${onlySection}-title`}
		tabindex="-1"
		class={hidden ? 'sr-only' : 'course-section-heading section-title'}
	>
		<Icon aria-hidden="true" />{title}
	</h2>
{/snippet}

<div class="course-document">
	<section
		id={`${idPrefix}-${onlySection}`}
		aria-labelledby={`${idPrefix}-${onlySection}-title`}
		tabindex="-1"
		class="course-section"
	>
		{#if onlySection === 'supports'}
			{@render sectionHeading(BookOpenIcon, 'Supports du cours', !!(selectedExercise || selectedReference))}
			<div class="section-body">
				{#if selectedReference}
					<CourseReferenceDocument
						reference={selectedReference}
						{idPrefix}
						documentOrigin={location.documentOrigin}
						returnLink={referenceLink(selectedReference)}
						{href}
						{onCourseLink}
						{anchorId}
						{resolveLink}
					/>
				{:else if selectedExercise}
					<Button variant="ghost" class="w-fit px-0" href={href({ tab: 'supports' })} onclick={onCourseLink}>
						<ArrowLeftIcon data-icon="inline-start" aria-hidden="true" /> Retour aux supports
					</Button>
					<WorkSurface element="div" padding={false} class="course-detail">
						<h3
							id={`${idPrefix}-exercise-title`}
							tabindex="-1"
							class="panel-title focus-visible:outline-2 focus-visible:outline-ring"
						>
							{selectedExercise.title}
						</h3>
						<p class="mt-2 text-sm text-muted-foreground">Exercice non noté</p>
						{@render crossLinks(workshopLinks)}
						{#if hasCorrection}
							<Tabs.Root bind:value={() => exerciseTab, selectExerciseTab} activationMode="manual" class="mt-6">
								<Tabs.List aria-label="Contenu de l’exercice" variant="line" class="w-full gap-6">
									<Tabs.Trigger value="instructions" class="flex-none px-0 data-active:font-semibold"
										>Énoncé</Tabs.Trigger
									>
									<Tabs.Trigger value="solution" class="flex-none px-0 data-active:font-semibold">Corrigé</Tabs.Trigger>
								</Tabs.List>
								<Tabs.Content value="instructions" class="pt-3 text-base leading-relaxed">
									<CourseMarkdown document={exerciseDocument} {anchorId} {resolveLink} {onCourseLink} />
								</Tabs.Content>
								<Tabs.Content value="solution" class="pt-3 text-base leading-relaxed">
									{#if selectedExercise.solution.trim()}<CourseMarkdown text={selectedExercise.solution} />{/if}
									{#if selectedExercise.code.trim()}
										<div class={{ 'mt-4': Boolean(selectedExercise.solution.trim()) }}>
											<CourseCode
												label={`Code de l’exercice · ${selectedExercise.title}`}
												languageLabel="Code complémentaire"
												block={getCourseCode(
													createCourseCodePart(
														selectedExercise.code,
														/^\s*<(?:!doctype\s+html|html)\b/i.test(selectedExercise.code) ? 'html' : ''
													)
												)}
											/>
										</div>
									{/if}
								</Tabs.Content>
							</Tabs.Root>
						{:else}
							<div class="mt-6">
								<CourseMarkdown document={exerciseDocument} {anchorId} {resolveLink} {onCourseLink} />
							</div>
						{/if}
						{#if exerciseLinks.length}
							<section class="mt-6 flex flex-col gap-2" aria-label="Ressources de l’atelier">
								<h4 class="item-title">Ressources de l’atelier</h4>
								{@render resourceLinks(exerciseLinks)}
							</section>
						{/if}
					</WorkSurface>
				{:else if courseLinks.length || snapshot.studentContent.exercises.length || course.referenceDocuments.length}
					<CourseWorkshops
						{snapshot}
						{courseLinks}
						{idPrefix}
						selection={location.supports}
						onSelectionChange={updateSupports}
						{href}
						{onCourseLink}
					/>
				{:else}
					<p class="empty-copy">Aucun support de cours n’est indiqué pour le moment.</p>
				{/if}
			</div>
		{:else if onlySection === 'dossiers'}
			{@render sectionHeading(ListChecksIcon, 'Dossiers et remises')}
			<div class="section-body">
				<CourseAssignments
					dossiers={course.dossiers}
					selected={selectedDossier}
					part={location.section}
					{idPrefix}
					{href}
					{onCourseLink}
					instructions={dossierInstructions}
					rubric={dossierRubric}
					submission={dossierSubmission}
					files={dossierFiles}
					guidance={dossierGuidance}
				>
					{@render moduleInstructions()}
				</CourseAssignments>
			</div>
		{:else if onlySection === 'ressources'}
			{@render sectionHeading(LinkIcon, 'Ressources complémentaires')}
			<div class="section-body">
				{#each course.resourceGroups as group (group.anchor)}
					<div>
						<h3 id={anchorId(group.anchor)} tabindex="-1" class="scroll-mt-6 item-title">
							{group.title}
						</h3>
						{@render resourceLinks(group.resources)}
					</div>
				{/each}
				{#if course.resources.length}
					{@render resourceLinks(course.resources)}
				{:else if !course.resourceGroups.length}
					<p class="empty-copy">Aucune ressource complémentaire n’est indiquée pour le moment.</p>
				{/if}
			</div>
		{:else}
			{@const showLesson = selectedLesson || (location.lesson === 'general' && hasGeneralNotes)}
			{@render sectionHeading(NotebookPenIcon, 'Vu en cours / à faire', !!showLesson)}
			<div class="section-body">
				{#if showLesson}
					{@const recap = selectedLesson ? courseLessonRecap(selectedLesson) : snapshot.recap}
					{@const toDo = selectedLesson?.toDo ?? snapshot.toDo}
					{@const [recapDocument, toDoDocument] = anchorCourseMarkdown(recap, toDo)}
					{@const planned = selectedLesson && isUpcomingLesson(selectedLesson, renderedAt)}
					<Button href={href({ tab: 'suivi' })} onclick={onCourseLink} variant="ghost" class="w-fit px-0">
						<ArrowLeftIcon data-icon="inline-start" aria-hidden="true" /> Retour aux séances
					</Button>
					<WorkSurface element="div" padding={false} class="course-detail flex min-w-0 flex-col gap-4">
						<h3 id={`${idPrefix}-lesson-detail-title`} tabindex="-1" class="lesson-detail-title panel-title">
							{selectedLesson?.label ?? 'Récapitulatif général'}
						</h3>
						{#if selectedLesson?.startsAt}
							<p class="text-sm text-muted-foreground">
								{planned ? 'Prévue le ' : ''}{@render lessonDateTime(selectedLesson.startsAt)}
							</p>
						{/if}
						{#if recap.trim()}{@render instructionText(recapDocument, planned ? 'Programme' : 'Vu en cours')}{/if}
						{#if toDo.trim()}{@render instructionText(toDoDocument, 'À faire')}{/if}
						{#if selectedLesson}{@render crossLinks(references.lessonLinks?.[selectedLesson.id])}{/if}
						{#if lessonExercises.length}
							<section class="flex flex-col gap-2">
								<h4 class="item-title">Ateliers de cette séance</h4>
								<ul class="flex flex-col gap-1">
									{#each lessonExercises as exercise (exercise.id)}
										<li>
											<Button
												href={href({ tab: 'supports', exercise: exercise.id })}
												onclick={onCourseLink}
												variant="link"
												class="min-h-11 px-0 text-left underline underline-offset-4">{exercise.title}</Button
											>
										</li>
									{/each}
								</ul>
							</section>
						{/if}
					</WorkSurface>
				{:else if course.lessons.length || hasGeneralNotes}
					<div class="lesson-grid">
						{#each course.lessons as note, index (note.id)}
							<ContentCard
								kind="link"
								id={`${idPrefix}-lesson-card-${note.id}`}
								title={note.label}
								tone="practice"
								metadataAtBottom
								href={href({ tab: 'suivi', lesson: note.id })}
								onclick={onCourseLink}
							>
								{#snippet metadata()}
									<span class="lesson-metadata">
										<span class="tabular-nums"
											>Séance {index + 1}{isUpcomingLesson(note, renderedAt) ? ' · Prévue' : ''}</span
										>
										{#if note.startsAt}{@render lessonDateTime(note.startsAt)}{/if}
									</span>
								{/snippet}
							</ContentCard>
						{/each}
						{#if hasGeneralNotes}
							<ContentCard
								kind="link"
								id={`${idPrefix}-lesson-card-general`}
								title="Récapitulatif général"
								tone="practice"
								href={href({ tab: 'suivi', lesson: 'general' })}
								onclick={onCourseLink}
							/>
						{/if}
					</div>
				{:else}
					<p class="empty-copy">Aucun récapitulatif ni travail à faire n’est indiqué pour le moment.</p>
				{/if}
			</div>
		{/if}
	</section>
</div>

{#if hasCorrection}
	<AlertDialog.Root bind:open={correctionConfirmationOpen}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>Voir le corrigé ?</AlertDialog.Title>
				<AlertDialog.Description>
					Prenez le temps de chercher par vous-même avant de consulter le corrigé. Vous pourrez revenir à l’énoncé
					ensuite.
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>Retour</AlertDialog.Cancel>
				<AlertDialog.Action
					onclick={() => {
						exerciseTab = 'solution';
						correctionConfirmationOpen = false;
					}}>Voir le corrigé</AlertDialog.Action
				>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}

<style>
	/* Anchor navigation focuses headings as soon as their disclosure opens. */
	.grading-rules[open]::details-content,
	.pdf-layout[open]::details-content {
		transition: none;
	}

	.course-document {
		min-width: 0;
		font-size: 1rem;
		line-height: 1.625;
		overflow-wrap: anywhere;
	}
	.course-section {
		scroll-margin-top: 1.5rem;
	}
	.resource-list {
		display: flex;
		min-width: 0;
		flex-direction: column;
	}
	.resource-row {
		display: flex;
		min-width: 0;
		min-height: 3.75rem;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 1rem 0;
	}
	.inline-resource {
		display: inline-flex;
		min-width: 0;
		min-height: 2.75rem;
		align-items: center;
		gap: 0.5rem;
		border-radius: var(--radius-sm);
		font-size: 0.875rem;
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.lesson-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-auto-rows: 1fr;
		gap: 1rem;
	}
	.lesson-metadata {
		display: flex;
		flex-direction: column;
		gap: 0 0.75rem;
	}
	@container card-header (min-width: 14rem) {
		.lesson-metadata {
			flex-direction: row;
			flex-wrap: wrap;
		}
	}
	.lesson-detail-title:focus-visible {
		outline: 2px solid var(--ring);
		outline-offset: 2px;
	}
	.lesson-detail-title {
		overflow-wrap: anywhere;
	}
	.deadlines {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
	}
	.deadline {
		padding-bottom: 1.25rem;
		border-bottom: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.deadlines > .deadline:last-child {
		border-bottom: 0;
	}
	.deadline-meta {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.empty-copy {
		color: var(--muted-foreground);
	}
	.section-title {
		margin-bottom: 1.25rem;
		font-size: 1.25rem;
		line-height: 1.333;
	}
	.section-body {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 1rem;
	}
	.course-section-heading {
		font: 450 clamp(1.8rem, 2.5vw, 2.7rem)/1.12 var(--font-display, var(--font-ui));
		letter-spacing: -0.025em;
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
	}
	.course-section-heading :global(svg) {
		display: none;
		width: var(--icon-size);
		height: var(--icon-size);
		flex-shrink: 0;
		align-self: flex-start;
		margin-top: 0.25rem;
		color: var(--primary);
	}
	.instruction-block {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.75rem;
	}
	.instruction-block + .instruction-block {
		margin-top: 0.75rem;
	}
	.instruction-copy {
		color: var(--foreground);
		min-width: 0;
		font-weight: 400;
		text-wrap: pretty;
	}
	.section-body > p,
	.deadline > p {
		max-width: 70ch;
	}
	.rubric-section {
		min-width: 0;
		border-top: 1px solid var(--border);
	}
	.rubric-disclosure summary {
		display: flex;
		min-height: 2.75rem;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		padding-block: 1rem;
		border-radius: var(--radius-sm);
		list-style: none;
		transition: color var(--motion-fast) var(--ease-work);
	}
	.rubric-disclosure summary::-webkit-details-marker {
		display: none;
	}
	.rubric-summary-title {
		flex: 1 1 12rem;
		font-size: 1rem;
		font-weight: 600;
		text-wrap: pretty;
	}
	.rubric-disclosure :global(.rubric-chevron) {
		color: var(--primary);
		margin-inline-start: auto;
	}
	.rubric-disclosure[open] :global(.rubric-chevron) {
		transform: rotate(180deg);
	}
	.rubric-disclosure summary:focus-visible {
		color: var(--primary);
	}
	@media (hover: hover) {
		.rubric-disclosure summary:hover {
			color: var(--primary);
		}
	}
	.rubric-groups {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding-bottom: 0.5rem;
	}
	.rubric-group > ul > li {
		padding-bottom: 0.75rem;
		border-bottom: 1px solid var(--border);
	}
	.rubric-group:last-child > ul > li:last-child {
		border-bottom: 0;
	}
	.rubric-group {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.75rem;
	}
	.rubric-group + .rubric-group {
		margin-top: 0.5rem;
	}
	@media (prefers-reduced-motion: no-preference) {
		.course-document :global(.course-detail) {
			opacity: 1;
			transform: translateX(0);
			transition:
				opacity var(--motion-panel) var(--ease-work),
				transform var(--motion-panel) var(--ease-work);
		}
		.rubric-disclosure :global(.rubric-chevron) {
			transition: transform var(--motion-fast) var(--ease-work);
		}
		@starting-style {
			.course-document :global(.course-detail) {
				opacity: 0.65;
				transform: translateX(6px);
			}
		}
	}
	.rubric-line-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.25rem 1rem;
	}
	.rubric-maximum {
		flex-shrink: 0;
		color: var(--muted-foreground);
		font-size: 0.875rem;
		font-variant-numeric: tabular-nums;
	}
	.course-document :global(pre) {
		max-width: 100%;
		overscroll-behavior-inline: contain;
		background: var(--muted);
	}

	.course-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1.25rem;
		margin-block-start: 0.25rem;
	}
	.course-section h2,
	.lesson-detail-title,
	.layout-summary {
		scroll-margin-block-start: 1.5rem;
	}
	.resource-row + .resource-row {
		border-top: 1px solid var(--border);
	}
	.resource-row {
		flex-direction: column;
		align-items: flex-start;
		gap: 0;
		padding: 0.5rem 0;
	}
	.inline-resource {
		color: var(--primary);
		font-size: 1rem;
	}
	.layout-summary {
		color: var(--primary);
	}
	@media (hover: hover) {
		.inline-resource:hover {
			text-decoration-thickness: 2px;
		}
	}

	.course-document :global(.course-detail) {
		max-width: 68ch;
		background: transparent;
	}
	.course-document :global(.course-detail h3) {
		font-family: var(--font-display, var(--font-ui));
		font-size: clamp(1.45rem, 2.1vw, 2.05rem);
		font-weight: 500;
		line-height: 1.2;
	}
	.lesson-grid :global([data-slot='card']) {
		border-radius: 0;
		border: 0;
		border-bottom: 1px solid var(--border);
		background: transparent;
		box-shadow: none;
	}
</style>
