<script lang="ts">
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	let {
		section,
		sections,
		onSelect,
		retainActionPointer
	}: {
		section: string;
		sections: { value: string; label: string }[];
		onSelect: (value: string) => Promise<void>;
		retainActionPointer: (event: PointerEvent) => void;
	} = $props();
	const descriptions: Record<string, string> = {
		information: 'Identité et objectifs',
		preparation: 'Dossier source et liens privés',
		resources: 'Supports, consignes, exercices',
		planning: 'Association et séances'
	};
</script>

<div class="task-navigation">
	<div class="desktop-sections">
		<h2>Préparation</h2>
		<Tabs.List aria-label="Sections du cours" class="w-full gap-1">
			{#each sections as item (item.value)}
				<Tabs.Trigger
					value={item.value}
					onpointerdown={retainActionPointer}
					class="min-h-16 w-full whitespace-normal text-foreground"
				>
					<span class="task-label">{item.label}<span>{descriptions[item.value]}</span></span>
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
	</div>
	<div class="mobile-sections">
		<Field.FieldGroup>
			<Field.Field>
				<Field.FieldLabel for="module-section">Section du cours</Field.FieldLabel>
				<NativeSelect.Root
					id="module-section"
					value={section}
					onchange={(event) => onSelect(event.currentTarget.value)}
					class="w-full"
				>
					{#each sections as item (item.value)}<NativeSelect.Option value={item.value}>{item.label}</NativeSelect.Option
						>{/each}
				</NativeSelect.Root>
			</Field.Field>
		</Field.FieldGroup>
	</div>
</div>

<style>
	.task-navigation {
		min-width: 0;
	}
	.desktop-sections {
		display: none;
	}
	.task-label {
		display: grid;
		gap: 0.14rem;
		text-align: left;
	}
	.task-label > span {
		font-size: 0.8rem;
		font-weight: 400;
		color: var(--muted-foreground);
	}
	:global([data-state='active']) .task-label > span {
		color: inherit;
	}
	@media (min-width: 64rem) {
		.task-navigation {
			position: sticky;
			top: 5rem;
		}
		.desktop-sections {
			display: block;
		}
		.mobile-sections {
			display: none;
		}
		.desktop-sections h2 {
			margin-bottom: 0.65rem;
			font-size: 0.98rem;
			font-weight: 650;
		}
		.desktop-sections :global([data-slot='tabs-list']) {
			display: grid;
			gap: 3px;
			align-items: stretch;
			width: 100%;
			height: auto;
			background: none;
			border: 0;
			border-radius: 0;
			padding: 0;
		}
		.desktop-sections :global([data-slot='tabs-trigger']) {
			justify-content: flex-start;
			align-items: center;
			height: auto;
			min-height: 3.4rem;
			padding: 0.5rem 0.65rem;
			background: transparent;
			color: var(--foreground);
			font-size: 0.91rem;
			box-shadow: none;
			border: 0;
		}
		.desktop-sections :global([data-slot='tabs-trigger'][data-state='active']),
		.desktop-sections :global([data-slot='tabs-trigger'][data-active]) {
			background: var(--accent);
			color: var(--accent-foreground);
			font-weight: 650;
		}
		.desktop-sections :global([data-slot='tabs-trigger']:hover) {
			background: var(--muted);
		}
	}
</style>
