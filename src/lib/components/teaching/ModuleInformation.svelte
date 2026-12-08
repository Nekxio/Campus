<script lang="ts">
	import type { Snippet } from 'svelte';
	import SectionHeader from '#lib/components/shared/SectionHeader.svelte';
	import * as Field from '#lib/components/ui/field/index.js';
	let {
		moduleId,
		moduleName,
		optionalInformation
	}: {
		moduleId: string | null;
		moduleName: Snippet;
		optionalInformation: Snippet<[boolean]>;
	} = $props();
</script>

<SectionHeader
	title="Informations"
	description={moduleId
		? 'Le titre et la description figurent sur la page étudiante lorsque son partage est actif.'
		: 'Seul le nom est nécessaire pour créer le cours.'}
/>
<div class="mt-6 min-w-0">
	<Field.FieldGroup class="min-w-0 gap-6">
		{@render moduleName()}
		{@render optionalInformation(false)}
	</Field.FieldGroup>
</div>
