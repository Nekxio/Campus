<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import { teacherActivityLabels } from '#lib/domain/teacher-activity.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import CalendarConnection from '#lib/components/calendar/CalendarConnection.svelte';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';
	import { tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import TerminalIcon from '@lucide/svelte/icons/terminal';
	import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ApplicationGrant from '#lib/components/auth/ApplicationGrant.svelte';
	import AgentConnectionCommands from '#lib/components/auth/AgentConnectionCommands.svelte';
	import { page } from '$app/state';
	import { revokeConsentSchema } from '#lib/domain/remote-mcp.js';
	import { defaults, type SuperValidated } from 'sveltekit-superforms';
	import { zodClient as zod4Client } from 'sveltekit-superforms/adapters/zod4';
	import type { RevokeConsent } from '#lib/domain/remote-mcp.js';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	let removed = $state<string[]>([]);
	let message = $state('');
	const nativeSuccess = $derived(
		form && 'receipt' in form && form.receipt && 'revoked' in form.receipt
			? 'L’accès de l’application a été révoqué.'
			: ''
	);
	const reviewedForm = (id: string): SuperValidated<RevokeConsent> | undefined => {
		const checked = revokeConsentSchema.safeParse(form?.form?.data);
		if (!checked.success || checked.data.id !== id || !form?.form) return undefined;
		return {
			...defaults(checked.data, zod4Client(revokeConsentSchema)),
			id: form.form.id,
			posted: form.form.posted,
			valid: form.form.valid
		};
	};
	const applications = $derived(data.applications.filter((a) => !removed.includes(a.id)));
	type Activity = PageProps['data']['activity'][number];
	const activityActor = (entry: Activity) => {
		if (entry.kind === 'teacher') return 'Vous';
		const reference = entry.grantId?.slice(-8);
		if (entry.kind === 'key') return 'Clé agent · ' + reference;
		const application = data.applications.find((item) => item.activityGrantId === entry.grantId);
		return application?.name ?? 'Application · ' + entry.clientId + ' · ' + reference;
	};
	const revoked = async (id: string, name: string) => {
		removed = [...removed, id];
		message = 'L’accès accordé à ' + name + ' a été révoqué.';
		await tick();
		document.getElementById('applications-heading')?.focus();
		void invalidateAll();
	};
</script>

<ActionNotice {message} />
{#if nativeSuccess}<p role="status" class="mb-6 rounded-lg bg-muted p-4 text-sm">{nativeSuccess}</p>{/if}

<PageHead title="Applications connectées" description="Consulter les applications autorisées et gérer leurs accès." />
<div class="page-sections wrap-anywhere">
	<nav aria-label="Dans les applications">
		<a href="#authorized-applications-heading"><ShieldCheckIcon aria-hidden="true" />Autorisations</a>
		<a href="#assistant-connection-heading"><TerminalIcon aria-hidden="true" />Assistants</a>
		<a href="#school-calendar-heading"><CalendarDaysIcon aria-hidden="true" />Calendrier</a>
		<a href="#activity-heading"><HistoryIcon aria-hidden="true" />Activité</a>
	</nav>
	<div class={['permissions-desk', { connected: applications.length > 0 }]}>
		<section aria-labelledby="authorized-applications-heading" class="flex min-w-0 flex-col gap-4">
			<h2
				id="authorized-applications-heading"
				tabindex="-1"
				class={applications.length ? 'panel-title' : 'supporting-text'}
			>
				{applications.length ? 'Applications autorisées' : 'Aucune application autorisée'}
			</h2>
			{#each applications as application (application.id + ':' + application.reviewedVersion + ':' + (reviewedForm(application.id)?.data.reviewedVersion ?? ''))}<ApplicationGrant
					{application}
					latestActivity={data.activity.find((entry) => entry.grantId === application.activityGrantId)?.occurredAt}
					initialForm={reviewedForm(application.id)}
					initialIssue={reviewedForm(application.id) && form && 'message' in form ? form.message : ''}
					initialStale={!!reviewedForm(application.id) && page.status === 409}
					onRefresh={async () => {
						await invalidateAll();
						form = null;
					}}
					onRevoked={(name) => revoked(application.id, name)}
				/>
			{/each}
		</section>
		<WorkSurface aria-labelledby="assistant-connection-heading">
			<h2 id="assistant-connection-heading" tabindex="-1" class="panel-title">Connecter un assistant</h2>
			<AgentConnectionCommands connection={data.connection} />
		</WorkSurface>
	</div>
	<WorkSurface element="div">
		<CalendarConnection initial={data.calendar} />
	</WorkSurface>
	<WorkSurface aria-labelledby="activity-heading" class="flex min-w-0 flex-col gap-3">
		<h2 id="activity-heading" tabindex="-1" class="panel-title">Activité récente</h2>
		<p class="text-sm leading-relaxed text-muted-foreground">
			Jusqu’à 50 actions des 30 derniers jours, sans le contenu des modifications.
		</p>
		{#if data.activity.length}
			<ul role="list" class="divide-y divide-border">
				{#each data.activity as entry (entry.receipt)}
					<li>
						<details class="group">
							<summary>
								<span class="flex min-w-0 flex-col gap-1">
									<span class="font-medium">{teacherActivityLabels[entry.action]}</span>
									<span class="wrap-anywhere text-muted-foreground">{activityActor(entry)}</span>
								</span>
								<time class="text-muted-foreground tabular-nums" datetime={entry.occurredAt}
									>{formatLessonDate(entry.occurredAt)}</time
								>
								<span class={{ pending: entry.outcome !== 'succeeded' }}
									>{entry.outcome === 'succeeded' ? 'Terminée' : 'Finalisation en attente'}</span
								>
								<span class="inline-flex items-center gap-1 justify-self-end font-medium text-primary">
									Reçu<ChevronDownIcon class="size-4 group-open:rotate-180" aria-hidden="true" />
								</span>
							</summary>
							<p class="pb-4 text-sm text-muted-foreground">
								Numéro du reçu <code class="text-xs wrap-anywhere select-all">{entry.receipt}</code>
							</p>
						</details>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-muted-foreground">Aucune action récente.</p>
		{/if}
	</WorkSurface>
</div>

<style>
	nav {
		display: flex;
		flex-wrap: wrap;
		column-gap: 1.5rem;
	}
	nav a {
		display: inline-flex;
		min-height: 44px;
		align-items: center;
		gap: 0.5rem;
		color: var(--primary);
		cursor: pointer;
		font-size: 0.875rem;
		font-weight: 550;
		overflow-wrap: anywhere;
	}
	nav a:hover,
	summary:hover > span:last-child {
		text-decoration: underline;
		text-underline-offset: 0.22em;
	}
	nav :global(svg) {
		width: 1rem;
		height: 1rem;
		flex-shrink: 0;
	}
	.permissions-desk {
		display: grid;
		gap: 1rem;
		align-items: start;
		min-width: 0;
	}
	summary {
		cursor: pointer;
		list-style: none;
		display: grid;
		overflow-wrap: anywhere;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 0.75rem;
		row-gap: 0.25rem;
		padding-block: 0.75rem;
		font-size: 0.875rem;
	}
	summary > span:first-child,
	summary > time {
		grid-column: 1/-1;
	}
	.pending {
		font-weight: 600;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	@container account (min-width: 49rem) {
		.connected {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
			gap: 1.5rem;
		}
		summary {
			grid-template-columns: minmax(0, 1fr) 11rem 10rem 4.5rem;
			column-gap: 1.25rem;
		}
		summary > span:first-child,
		summary > time {
			grid-column: auto;
		}
	}
	@container account (max-width: 34rem) {
		nav {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: 0.5rem;
		}
	}
	@container account (max-width: 17rem) {
		nav,
		summary {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
