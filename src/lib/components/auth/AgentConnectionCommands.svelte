<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { notify } from '#lib/client/notifications.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { mcpScopes } from '#lib/domain/remote-mcp.js';

	type ConnectionCommand = {
		key: string;
		description: string;
		value: string;
		agent: 'Codex' | 'Claude';
	};

	let { connection }: { connection: { name: string; url: string } } = $props();
	const id = $props.id();
	const endpoint = $derived("'" + connection.url.replaceAll("'", "'\\''") + "'");
	const commands: ConnectionCommand[] = $derived([
		{
			key: 'codex',
			description: 'Codex',
			agent: 'Codex',
			value: `codex mcp add ${connection.name} --url ${endpoint}`
		},
		{
			key: 'claude',
			description: 'Claude',
			agent: 'Claude',
			value: `claude mcp add --transport http --scope user ${connection.name} ${endpoint} && claude mcp login ${connection.name}`
		}
	]);
	const expanded: ConnectionCommand = $derived({
		key: 'codex-expanded',
		description: 'Codex pour demander tous les droits',
		agent: 'Codex',
		value: `codex mcp login ${connection.name} --scopes ${mcpScopes.join(',')}`
	});
	let copying = $state(false);
	let ready = $state(false);
	let failed = $state<string>();
	onMount(() => {
		ready = true;
	});

	const copyCommand = async (command: ConnectionCommand) => {
		if (copying) return;
		copying = true;
		try {
			await navigator.clipboard.writeText(command.value);
			failed = undefined;
			notify('Commande copiée', 'success', `${id}-copy`);
		} catch {
			failed = command.key;
			const field = document.getElementById(`${id}-${command.key}`);
			if (field instanceof HTMLTextAreaElement) {
				field.focus();
				field.select();
			}
		} finally {
			copying = false;
		}
	};
</script>

{#snippet agentIcon(agent: ConnectionCommand['agent'])}
	{#if agent === 'Codex'}
		<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true" data-icon="inline-start">
			<path
				clip-rule="evenodd"
				d="M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z"
			/>
		</svg>
	{:else}
		<svg viewBox="0 0 26 28" fill="currentColor" aria-hidden="true" data-icon="inline-start">
			<path
				d="M5.07306 17.7192L9.99106 14.9614L10.0721 14.7199L9.99106 14.5854H9.74786L8.92369 14.5352L6.11341 14.46L3.68143 14.3597L1.31701 14.2344L0.722529 14.109L0.168579 13.3694L0.222623 13.0059L0.722529 12.6675L1.43861 12.7301L3.0194 12.8429L5.39733 13.0059L7.11322 13.1062L9.66679 13.3694H10.0721L10.1262 13.2065L9.99106 13.1062L9.88297 13.0059L7.42397 11.3387L4.76231 9.58378L3.37068 8.56843L2.62758 8.05448L2.24927 7.57814L2.08714 6.52518L2.76269 5.77306L3.68143 5.83574L3.91112 5.89842L4.84338 6.61293L6.82949 8.15476L9.4236 10.0601L9.80191 10.3735L9.95424 10.2707L9.97755 10.198L9.80191 9.9097L8.39676 7.36504L6.89705 4.77024L6.2215 3.69221L6.04585 3.05291C5.97781 2.78463 5.93777 2.56267 5.93777 2.28826L6.70789 1.2353L7.14024 1.09741L8.18059 1.2353L8.61294 1.61136L9.26147 3.09052L10.3018 5.40954L11.9231 8.56843L12.396 9.50857L12.6527 10.3735L12.7473 10.6367H12.9094V10.4863L13.0445 8.70631L13.2877 6.52518L13.5309 3.71728L13.612 2.92756L14.0038 1.97488L14.7875 1.46093L15.3954 1.74925L15.8954 2.46376L15.8278 2.92756L15.5306 4.85799L14.9496 7.87899L14.5713 9.9097H14.7875L15.0442 9.64646L16.071 8.29265L17.7869 6.13659L18.5435 5.28419L19.4352 4.34404L20.0027 3.89277H21.0836L21.8672 5.07109L21.5159 6.28701L20.408 7.69096L19.4893 8.88181L18.172 10.6467L17.3545 12.0658L17.4278 12.1828L17.6248 12.166L20.5972 11.5267L22.205 11.2384L24.1235 10.9125L24.9882 11.3136L25.0828 11.7273L24.745 12.5672L22.6914 13.0686L20.2864 13.5575L16.7051 14.4005L16.6655 14.4324L16.7123 14.5018L18.3273 14.648L19.0164 14.6856H20.7053L23.8533 14.9238L24.6775 15.4628L25.1639 16.1272L25.0828 16.6411L23.8128 17.2804L22.1104 16.8793L18.1247 15.9266L16.7601 15.5882H16.5709V15.701L17.7058 16.8166L19.8 18.6969L22.4076 21.1288L22.5428 21.7304L22.205 22.2068L21.8537 22.1566L19.5568 20.4268L18.6651 19.6496L16.6655 17.9573H16.5304V18.1328L16.9897 18.8097L19.4352 22.4826L19.5568 23.6107L19.3812 23.9743L18.7462 24.1999L18.0571 24.0745L16.6114 22.0564L15.1387 19.8L13.9498 17.7693L13.8062 17.86L13.0986 25.4158L12.7743 25.8044L12.0177 26.0927L11.3827 25.6164L11.0449 24.8392L11.3827 23.2974L11.788 21.2917L12.1123 19.6997L12.4095 17.7192L12.5911 17.0575L12.575 17.0133L12.43 17.0376L10.9368 19.0855L8.66698 22.1566L6.87002 24.0745L6.43767 24.25L5.69457 23.8614L5.76212 23.172L6.18096 22.5578L8.66698 19.3989L10.1667 17.4309L11.1333 16.3012L11.1239 16.1378L11.0705 16.1332L4.46507 20.4393L3.28961 20.5897L2.7762 20.1134L2.84375 19.3362L3.08695 19.0855L5.07306 17.7192Z"
			/>
		</svg>
	{/if}
{/snippet}

{#snippet commandField(command: ConnectionCommand)}
	<div class="flex min-w-0 flex-col items-start gap-2">
		<Label for={`${id}-${command.key}`}>Commande {command.description}</Label>
		<Textarea
			id={`${id}-${command.key}`}
			value={command.value}
			readonly
			spellcheck={false}
			class="min-h-11 border-border font-mono wrap-anywhere"
		/>
		{#if ready}
			<Button
				variant="outline"
				class="h-auto min-h-11 max-w-full py-2 text-start whitespace-normal"
				disabled={copying}
				onclick={() => copyCommand(command)}
			>
				{@render agentIcon(command.agent)}
				Copier la commande {command.description}
			</Button>
		{/if}
		{#if failed === command.key}
			<p role="alert" class="text-sm text-destructive">
				Copie impossible. Copiez manuellement la commande sélectionnée.
			</p>
		{/if}
	</div>
{/snippet}

<div class="@container flex min-w-0 flex-col gap-3">
	<p class="max-w-prose text-sm leading-relaxed text-muted-foreground">
		Exécutez la commande dans un terminal équipé de Codex ou de Claude Code. Puis choisissez les droits à accorder dans
		Campus. Au premier accès, la lecture des modules suffit.
	</p>
	<div class="grid min-w-0 gap-4 @min-[40rem]:grid-cols-2">
		{#each commands as command (command.key)}
			{@render commandField(command)}
		{/each}
	</div>
	<details class="group min-w-0">
		<summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-sm font-medium">
			<ChevronDownIcon class="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
			Reconnecter Codex ou modifier ses droits
		</summary>
		<div class="mt-1 flex min-w-0 flex-col gap-3">
			<p class="max-w-prose text-sm leading-relaxed text-muted-foreground">
				Après expiration ou révocation, gardez la configuration existante. Cette commande ouvre une nouvelle demande de
				connexion dans le navigateur. Dans Campus, choisissez les droits utiles ou cochez « Tout autoriser ». Le
				maintien de l’accès après déconnexion se choisit séparément.
			</p>
			{@render commandField(expanded)}
		</div>
	</details>
</div>
