<script lang="ts">
	import { mergeProps } from 'bits-ui';
	import { Button, type ButtonProps } from '#lib/components/ui/button/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';

	let { label, children, ...buttonProps }: ButtonProps & { label: string } = $props();
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			<Button {...mergeProps(buttonProps, props)} variant="outline" size="icon" aria-label={label}>
				{@render children?.()}
			</Button>
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content role="tooltip" sideOffset={6}>{label}</Tooltip.Content>
</Tooltip.Root>
