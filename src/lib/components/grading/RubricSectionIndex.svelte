<script lang="ts">
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';

	let {
		sections,
		onJump
	}: {
		sections: { id: string; title: string; maximum: string }[];
		onJump: (id: string) => void;
	} = $props();

	const destinations = $derived([
		...sections,
		{ id: 'rubric-calculation', title: 'Calcul des résultats', maximum: '' },
		{ id: 'echeances', title: 'Dates de remise', maximum: '' }
	]);
</script>

<nav aria-label="Dans le barème" class={['min-w-0 border-b pb-3', { long: sections.length > 6 }]}>
	<div class="links flex min-w-0 flex-wrap gap-x-6 gap-y-1">
		{#each destinations as item (item.id)}
			<a
				href={'#' + item.id}
				class="inline-flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 text-sm font-medium wrap-anywhere underline-offset-4 hover:underline"
				onclick={(event) => {
					if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
					event.preventDefault();
					onJump(item.id);
				}}
			>
				{item.title}
				{#if item.maximum}<span class="text-muted-foreground tabular-nums">{item.maximum}</span>{/if}
			</a>
		{/each}
	</div>
	<div class="jump min-w-0">
		<NativeSelect.Root
			aria-label="Dans le barème"
			class="w-full"
			onchange={(event) => {
				onJump(event.currentTarget.value);
				event.currentTarget.value = '';
			}}
		>
			<NativeSelect.Option value="">Aller à une section…</NativeSelect.Option>
			{#each destinations as item (item.id)}
				<NativeSelect.Option value={item.id}>{item.title}{item.maximum ? ' · ' + item.maximum : ''}</NativeSelect.Option
				>
			{/each}
		</NativeSelect.Root>
	</div>
</nav>

<style>
	.jump,
	.long .links {
		display: none;
	}
	.long .jump {
		display: block;
	}
	@container rubric (max-width: 40rem) {
		.links {
			display: none;
		}
		.jump {
			display: block;
		}
	}
</style>
