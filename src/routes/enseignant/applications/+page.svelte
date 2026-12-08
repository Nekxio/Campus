<script lang="ts">
	import PageHead from '#lib/components/shared/PageHead.svelte';
	import ActionNotice from '#lib/components/ActionNotice.svelte';
	import { teacherActivityLabels } from '#lib/domain/teacher-activity.js';
	import { formatLessonDate } from '#lib/teaching/calendar.js';
	import CalendarConnection from '#lib/components/calendar/CalendarConnection.svelte';
	import WorkSurface from '#lib/components/shared/WorkSurface.svelte';
	import { tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import ApplicationGrant from '#lib/components/auth/ApplicationGrant.svelte';
	import AgentConnectionCommands from '#lib/components/auth/AgentConnectionCommands.svelte';
	import { page } from '$app/state';
	import { revokeConsentSchema } from '#lib/domain/remote-mcp.js';
	import { defaults, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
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
		message = 'L’accès de ' + name + ' a été révoqué.';
		await tick();
		document.getElementById('applications-heading')?.focus();
		void invalidateAll();
	};
</script>

<ActionNotice message={message || nativeSuccess} />
{#if nativeSuccess}<p role="status" class="mb-6 rounded-lg bg-muted p-4 text-sm">{nativeSuccess}</p>{/if}

<PageHead title="Applications connectées" description="Consulter les applications autorisées et gérer leurs accès." />
<div class="page-sections">
	<header>
		<h2 id="applications-heading" tabindex="-1" class="section-title">Applications connectées</h2>
		<p class="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
			Connectez un assistant, consultez ses droits ou gérez votre calendrier.
		</p>
	</header>
	<div class="permissions-desk">
		<div class="grants-and-activity">
			<WorkSurface aria-labelledby="authorized-applications-heading" class="flex min-w-0 flex-col gap-5">
				<div class="flex min-w-0 flex-col gap-3">
					<h3 id="authorized-applications-heading" class="panel-title">Applications autorisées</h3>
					<p class="max-w-prose text-sm leading-relaxed text-muted-foreground">
						Cette liste affiche les droits accordés dans Campus. Pour vérifier que votre assistant peut les utiliser,
						demandez-lui de lire vos modules.
					</p>
				</div>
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
					/>{:else}<Empty.Root class="rounded-container bg-muted p-(--space-content)"
						><Empty.Header
							><Empty.Title role="heading" aria-level={3}>Aucune application autorisée</Empty.Title><Empty.Description
								>Connectez Codex ou Claude pour retrouver les droits accordés ici.</Empty.Description
							></Empty.Header
						></Empty.Root
					>{/each}
				<section aria-labelledby="grant-guidance" class="applications-guidance">
					<h3 id="grant-guidance">Vos autorisations</h3>
					<p class="text-sm leading-relaxed text-muted-foreground">
						Ces autorisations concernent les applications externes. Votre clé d’accès reste le moyen de vous connecter à
						Campus.
					</p>
					<p>
						Une révocation retire les droits de l’application. Elle conserve vos modules, vos notes et votre session.
					</p>
				</section>
			</WorkSurface>
			<WorkSurface aria-labelledby="activity-heading" class="flex min-w-0 flex-col gap-3">
				<h3 id="activity-heading" class="panel-title">Activité récente</h3>
				<p class="text-sm leading-relaxed text-muted-foreground">
					Jusqu’à 50 actions des 30 derniers jours. Les contenus modifiés ne figurent pas dans cette liste.
				</p>
				{#if data.activity.length}
					<ul role="list" class="divide-y divide-border">
						{#each data.activity as entry (entry.receipt)}
							<li class="grid min-w-0 gap-1 py-3 text-sm sm:grid-cols-2 sm:gap-x-5">
								<p class="font-medium">{teacherActivityLabels[entry.action]}</p>
								<p class="wrap-anywhere text-muted-foreground">{activityActor(entry)}</p>
								<p class="text-muted-foreground">
									<time datetime={entry.occurredAt}>{formatLessonDate(entry.occurredAt)}</time>
									<span aria-hidden="true"> · </span>
									{entry.outcome === 'succeeded' ? 'Terminée' : 'Finalisation en attente'}
								</p>
								<p class="wrap-anywhere text-muted-foreground">Reçu <code>{entry.receipt}</code></p>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-muted-foreground">Aucune action récente.</p>
				{/if}
			</WorkSurface>
		</div>
		<aside aria-labelledby="assistant-connection-heading">
			<WorkSurface element="div"
				><div class="flex min-w-0 flex-col gap-3">
					<h3 id="assistant-connection-heading" class="panel-title">Connecter un assistant</h3>
					<AgentConnectionCommands connection={data.connection} />
				</div></WorkSurface
			>
		</aside>
	</div>
	<WorkSurface element="div">
		<CalendarConnection initial={data.calendar} />
	</WorkSurface>
</div>

<style>
	.applications-guidance {
		display: flex;
		flex-direction: column;
		gap: var(--space-label);
	}
	.applications-guidance h3 {
		font-size: 1rem;
		font-weight: 600;
	}
	.applications-guidance p {
		color: var(--muted-foreground);
		font-size: 0.875rem;
		line-height: 1.65;
	}
	.permissions-desk,
	.grants-and-activity {
		display: grid;
		gap: 1.25rem;
		align-items: start;
		min-width: 0;
	}
	.permissions-desk aside {
		min-width: 0;
	}
	@media (min-width: 75rem) {
		.permissions-desk {
			grid-template-columns: minmax(0, 1.35fr) minmax(17rem, 0.9fr);
		}
		.permissions-desk aside {
			position: sticky;
			top: calc(var(--workspace-band-height) + 1rem);
		}
	}
</style>
