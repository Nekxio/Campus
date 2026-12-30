<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import * as Sheet from '#lib/components/ui/sheet/index.js';

	let { children, wide = false }: { children: Snippet; wide?: boolean } = $props();
	const compact = new MediaQuery('(width < 40rem) and (height >= 30rem)');
</script>

<Sheet.Content
	side={compact.current ? 'bottom' : 'right'}
	class={[
		'min-h-0 gap-0 overflow-hidden pb-[env(safe-area-inset-bottom)] data-[side=bottom]:max-h-[85dvh] data-[side=right]:h-dvh data-[side=right]:w-full',
		wide ? 'data-[side=right]:sm:max-w-2xl' : 'data-[side=right]:sm:max-w-lg'
	]}
>
	{@render children()}
</Sheet.Content>
