<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CourseMarkdown from './CourseMarkdown.svelte';
	import type { CourseLinkClick } from './course-navigation.js';
	import type { CourseDossier } from './course-reader.js';

	let {
		dossier,
		resolveLink,
		onCourseLink
	}: {
		dossier: CourseDossier;
		resolveLink: (link: string) => string | undefined;
		onCourseLink: CourseLinkClick;
	} = $props();
</script>

{#if dossier.rubric}
	{@const { groups } = dossier.rubric}
	<p class="text-sm font-medium tabular-nums">
		{dossier.totals.criteria} critère{dossier.totals.criteria !== 1 ? 's' : ''}
		· {dossier.totals.points} point{dossier.totals.points !== 1 ? 's' : ''}
	</p>
	<ul class="min-w-0 divide-y border-y">
		{#each groups as group, index (group)}
			{@const points = group.lines.reduce((total, line) => total + line.maxPoints, 0)}
			{@const duplicateTitle = groups.some((other, otherIndex) => otherIndex !== index && other.title === group.title)}
			<li class="flex min-w-0 flex-col gap-2 py-4">
				<h5 class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-semibold wrap-anywhere">
					<span>{group.title}</span>
					<span class="shrink-0 text-sm font-normal text-muted-foreground tabular-nums">
						{points} point{points !== 1 ? 's' : ''}
					</span>
				</h5>
				{#if group.summary?.trim()}
					<CourseMarkdown text={group.summary} headingLevel={6} compact {resolveLink} {onCourseLink} />
				{/if}
				{#if group.lines.length}
					<details class="criteria-details min-w-0">
						<summary
							aria-label={`Voir les critères détaillés · ${group.title}${duplicateTitle ? ` (${index + 1})` : ''}`}
							class="flex min-h-11 w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-control text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
						>
							<span>Voir les critères détaillés</span>
							<ChevronDownIcon class="size-4 shrink-0" aria-hidden="true" />
						</summary>
						<ul class="divide-y border-t">
							{#each group.lines as line (line)}
								<li class="flex min-w-0 flex-col gap-1 py-3 last:pb-0">
									<p class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm wrap-anywhere">
										<span class="font-medium">{line.label}</span>
										<span class="shrink-0 text-muted-foreground tabular-nums">
											Max. {line.maxPoints} point{line.maxPoints !== 1 ? 's' : ''}
										</span>
									</p>
									{#if line.description?.trim()}
										<div class="text-sm text-muted-foreground">
											<CourseMarkdown text={line.description} headingLevel={6} compact {resolveLink} {onCourseLink} />
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					</details>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.criteria-details[open] > summary :global(svg) {
		transform: rotate(180deg);
	}
</style>
