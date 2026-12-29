<script lang="ts">
	let {
		kind,
		size = 'medium'
	}: { kind: 'course' | 'reference' | 'class' | 'quiz'; size?: 'small' | 'medium' | 'large' } = $props();
</script>

<span class="teaching-object" data-kind={kind} data-size={size} aria-hidden="true"></span>

<style>
	.teaching-object {
		display: block;
		flex: none;
		width: var(--object-size, 4.25rem);
		aspect-ratio: 1;
		background: url('../../assets/teaching-objects.webp') no-repeat 0 0 / 200% 200%;
	}
	.teaching-object[data-kind='course'] {
		filter: hue-rotate(235deg) saturate(1.5);
	}
	.teaching-object[data-kind='reference'] {
		background-position: 100% 0;
	}
	.teaching-object[data-kind='class'] {
		background-position: 0 100%;
		filter: hue-rotate(46deg) saturate(1.35);
	}
	.teaching-object[data-kind='quiz'] {
		background-position: 100% 100%;
	}
	.teaching-object[data-size='small'] {
		--object-size: 2.6rem;
	}
	.teaching-object[data-size='large'] {
		--object-size: clamp(5rem, 10vw, 8.5rem);
	}
	@media (forced-colors: active) {
		.teaching-object {
			display: none;
		}
	}
</style>
