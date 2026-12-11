<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { notify } from '#lib/client/notifications.js';
	import { focusFirstInvalidField } from '#lib/client/form-feedback.js';
	import { z } from 'zod';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import MailIcon from '@lucide/svelte/icons/mail';
	import ClipboardIcon from '@lucide/svelte/icons/clipboard-paste';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import UsersIcon from '@lucide/svelte/icons/users';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Form from '#lib/components/ui/form/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { type rosterImportReviewSchema, studentDeleteSchema, studentNameSchema } from '#lib/domain/teaching.js';
	import {
		reviewRosterImport,
		rosterHomonymNames,
		rosterNameKey,
		studentRosterMarker
	} from '#lib/domain/roster-import.js';
	import { TeachingRequestError } from '#lib/teaching/api.js';
	import { createFormActionTransport } from '#lib/teaching/form-actions.js';
	import {
		identityResponse,
		rosterReceiptSchema,
		studentErasureReceiptSchema
	} from '#lib/teaching/action-responses.js';
	import type { ClassDetail, StudentRecord } from '#lib/teaching/types.js';
	import { consentLabels } from '#lib/domain/quiz-email.js';
	import QuizEmailClass from './QuizEmailClass.svelte';
	import ClassMutationFeedback from './ClassMutationFeedback.svelte';
	import PrivacyNotice from '#lib/components/legal/PrivacyNotice.svelte';

	let {
		record,
		onSaved,
		onReload
	}: {
		record: ClassDetail;
		onSaved: (message: string) => Promise<boolean>;
		onReload: () => Promise<void>;
	} = $props();
	let search = $state({ classId: '', value: '' });
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const searchQuery = $derived(search.classId === record.id ? search.value : '');
	const visibleStudents = $derived(
		record.students.filter((student) =>
			student.name.toLocaleLowerCase('fr').includes(searchQuery.trim().toLocaleLowerCase('fr'))
		)
	);
	type Editor = 'add' | 'edit' | 'import';
	const homonymNames = $derived(rosterHomonymNames(record.students.map(({ name }) => name)));
	const hasUnmatchedAddresses = $derived(Boolean(record.quizEmailRequests?.length));
	const rosterName = (student: StudentRecord) =>
		homonymNames.has(rosterNameKey(student.name))
			? `${student.name}, repère ${studentRosterMarker(student.id)}`
			: student.name;
	type ImportReview = z.infer<typeof rosterImportReviewSchema>;
	type Draft = {
		class: ClassDetail;
		student: StudentRecord | null;
		name: string;
		emailRequestId: string;
		source: string;
		approvedHomonymLines: number[];
		importReview: ImportReview | null;
		saveUnconfirmed: boolean;
	};
	// Page-local only: never persist roster data in browser storage or an SSR singleton.
	const retainedDrafts: Record<string, Draft | undefined> = Object.create(null);
	let editorKey = $state('');
	let editorCommitted = false;
	function retainEditor(open: boolean) {
		if (open || !editor || !openedClass || editorCommitted) return;
		if (studentDirty || $importData.source.trim() || saveUnconfirmed) {
			retainedDrafts[editorKey] = {
				class: openedClass,
				student: openedStudent,
				name: $studentData.name,
				emailRequestId: $studentData.emailRequestId,
				source: $importData.source,
				approvedHomonymLines: [...approvedHomonymLines],
				importReview,
				saveUnconfirmed
			};
		} else delete retainedDrafts[editorKey];
	}
	function discardEditorDraft() {
		editorCommitted = true;
		delete retainedDrafts[editorKey];
	}

	let editor = $state<Editor | null>(null);
	let editorOpen = $state(false);
	let attachAddress = $state(false);
	let editorOpener: HTMLElement | null = null;
	let completeEditorClose: (() => void) | undefined;
	let openedClass = $state.raw<ClassDetail | null>(null);
	let openedStudent = $state.raw<StudentRecord | null>(null);
	const studentSchema = z.strictObject({
		name: studentNameSchema,
		emailRequestId: z.union([z.literal(''), z.uuid()])
	});
	const studentForm = superForm(defaults({ name: '', emailRequestId: '' }, zod4Client(studentSchema)), {
		id: 'class-student-name',
		validators: zod4Client(studentSchema),
		dataType: 'json',
		invalidateAll: false,
		applyAction: 'never',
		resetForm: false,
		taintedMessage: false
	});
	const { form: studentData, errors: studentErrors } = studentForm;
	const attachedEmail = $derived(openedClass?.quizEmailStatuses?.[openedStudent?.id ?? '']?.email);
	const studentDirty = $derived(
		attachAddress ? Boolean($studentData.emailRequestId) : $studentData.name !== (openedStudent?.name ?? '')
	);
	const emailRequests = $derived(openedClass?.quizEmailRequests ?? []);
	let approvedHomonymLines = $state<number[]>([]);
	let importReview: ImportReview | null = null;
	const resetImportReview = () => {
		approvedHomonymLines = [];
		importReview = null;
	};
	const importSchema = z.strictObject({
		source: z
			.string()
			.min(1, 'Ajoutez au moins un nom.')
			.max(200000, 'La liste est trop volumineuse.')
			.superRefine((value, ctx) => {
				if (!value.trim()) {
					ctx.addIssue({ code: 'custom', message: 'Ajoutez au moins un nom.' });
					return;
				}
				const result = reviewRosterImport(
					value,
					openedClass?.students.map((student) => student.name) ?? [],
					approvedHomonymLines
				);
				if (result.errors.length)
					ctx.addIssue({ code: 'custom', message: 'Corrigez les erreurs de la liste ci-dessous.' });
				else if (!result.entries.length) ctx.addIssue({ code: 'custom', message: 'Aucun nouveau nom à ajouter.' });
			}),
		file: z.custom<File | null>(
			(value) => value === null || (typeof File !== 'undefined' && value instanceof File && value.size <= 200000),
			'Choisissez un fichier de 200 Ko maximum. La liste déjà saisie est conservée.'
		)
	});
	const importForm = superForm(defaults({ source: '', file: null }, zod4Client(importSchema)), {
		id: 'class-roster-import',
		validators: zod4Client(importSchema),
		dataType: 'json',
		invalidateAll: false,
		applyAction: 'never',
		resetForm: false,
		taintedMessage: false
	});
	const { form: importData, errors: importErrors } = importForm;
	const studentTransport = createFormActionTransport(studentForm);
	const importTransport = createFormActionTransport(importForm);
	const deleteForm = superForm(
		defaults({ confirm: true, expectedRevision: 0, classRevision: 0 }, zod4Client(studentDeleteSchema)),
		{
			id: 'class-student-delete',
			dataType: 'json',
			applyAction: 'never',
			invalidateAll: false,
			resetForm: false,
			taintedMessage: false
		}
	);
	const deleteTransport = createFormActionTransport(deleteForm);
	const enhanceEditor = (element: HTMLFormElement) =>
		(editor === 'import' ? importTransport : studentTransport).enhance(element);
	const submitEditor = (event: SubmitEvent & { currentTarget: HTMLFormElement }) =>
		(editor === 'import' ? importTransport : studentTransport).handleSubmit(save)(event);
	let pending = $state(false);
	let validating = false;
	let saveUnconfirmed = $state(false);
	const canSaveStudent = $derived(editor !== 'edit' || studentDirty || saveUnconfirmed);
	let readingFile = $state(false);
	let error = $state.raw<TeachingRequestError | null>(null);
	let deleteOpen = $state(false);
	let deleteClass = $state.raw<ClassDetail | null>(null);
	let deleteStudent = $state.raw<StudentRecord | null>(null);
	let deleting = $state(false);
	let deleteError = $state.raw<TeachingRequestError | null>(null);
	let resumeError = $state('');
	const preview = $derived(
		$importData.source.trim()
			? reviewRosterImport(
					$importData.source,
					openedClass?.students.map((student) => student.name) ?? [],
					approvedHomonymLines
				)
			: { entries: [], duplicateRows: [], errors: [], skipped: 0 }
	);

	const initials = (value: string) => {
		const parts = value.trim().split(/\s+/);
		return [parts[0], parts.length > 1 ? parts.at(-1) : undefined]
			.filter((part) => part !== undefined)
			.map((part) => Array.from(part)[0])
			.join('')
			.toLocaleUpperCase('fr');
	};

	function showEditor(mode: Editor, opener: HTMLElement, student: StudentRecord | null = null, attach = false) {
		editorOpener = opener;
		attachAddress = attach;
		editorKey = `${record.id}:${attach ? 'attach-address' : mode}:${student?.id ?? ''}`;
		editorCommitted = false;
		const retained = retainedDrafts[editorKey];
		saveUnconfirmed = retained?.saveUnconfirmed ?? false;
		approvedHomonymLines = retained?.approvedHomonymLines ?? [];
		importReview = retained?.importReview ?? null;
		openedClass = retained?.class ?? record;
		openedStudent = retained?.student ?? student;
		studentForm.reset({
			id: student ? `class-student-${record.id}-${student.id}` : `class-student-${record.id}-new`,
			data: {
				name: retained?.name ?? student?.name ?? '',
				emailRequestId: retained?.emailRequestId ?? ''
			}
		});
		importForm.reset({
			id: `class-roster-import-${record.id}`,
			data: { source: retained?.source ?? '', file: null }
		});
		error = null;
		editor = mode;
		editorOpen = true;
	}

	function closeEditor() {
		if (pending || readingFile) return;
		editorOpen = false;
	}

	async function restoreEditorFocus(event: Event) {
		event.preventDefault();
		const opener = editorOpener;
		const complete = completeEditorClose;
		completeEditorClose = undefined;
		await tick();
		if (!editorOpen && !complete && opener?.isConnected) opener.focus({ preventScroll: true });
		complete?.();
	}

	const readFile = async (event: Event & { currentTarget: HTMLInputElement }) => {
		const input = event.currentTarget;
		const file = input.files?.[0];
		if (!file) return;
		$importData.file = file;
		$importErrors.file = undefined;
		if (file.size > 200000) {
			await importForm.validate('file', { update: true });
			notify('Choisissez un fichier de 200 Ko maximum. La liste déjà saisie est conservée.', 'error');
			input.value = '';
			return;
		}
		readingFile = true;
		try {
			const source = await file.text();
			resetImportReview();
			$importData.source = source;
			error = null;
			const validated = await importForm.validateForm({ update: true });
			if (!validated.valid) notify('Vérifiez les erreurs de la liste importée.', 'error');
		} catch {
			$importErrors.file = ['Le fichier ne peut pas être lu. Réessayez ou collez la liste.'];
			notify($importErrors.file[0], 'error');
		} finally {
			readingFile = false;
			input.value = '';
		}
	};

	const save = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
		event.preventDefault();
		const formElement = event.currentTarget;
		if (validating || pending || readingFile || !openedClass || !editor || !canSaveStudent) return;
		error = null;
		validating = true;
		try {
			let validName = '';
			let validSource = '';
			let emailRequestId: string | undefined;
			if (editor === 'import') {
				const validated = await importForm.validateForm({ update: true });
				if (!validated.valid) {
					notify('Vérifiez les champs indiqués. Vos saisies sont conservées.', 'error');
					await focusFirstInvalidField(formElement);
					return;
				}
				validSource = validated.data.source;
			} else {
				const validated = await studentForm.validateForm({ update: true });
				if (!validated.valid) {
					notify('Vérifiez les champs indiqués. Vos saisies sont conservées.', 'error');
					await focusFirstInvalidField(formElement);
					return;
				}
				validName = validated.data.name;
				if (attachAddress) emailRequestId = validated.data.emailRequestId;
			}
			pending = true;
			let message;
			if (editor === 'edit' && openedStudent) {
				await studentTransport.submit(
					'/enseignant/classes?/updateStudent',
					{
						classId: openedClass.id,
						studentId: openedStudent.id,
						name: validName,
						...(emailRequestId ? { emailRequestId } : {}),
						expectedRevision: openedStudent.revision,
						classRevision: openedClass.revision
					},
					identityResponse(openedStudent.id)
				);
				message = emailRequestId ? 'L’adresse a été rattachée.' : 'La fiche de l’étudiant a été enregistrée.';
			} else if (editor === 'import') {
				importReview ??= {
					requestId: crypto.randomUUID(),
					approvedHomonymLines: [...approvedHomonymLines].sort((a, b) => a - b),
					selectedLines: preview.entries.map(({ line }) => line)
				};
				const result = await importTransport.submit(
					'/enseignant/classes?/importStudents',
					{
						classId: openedClass.id,
						kind: 'import',
						source: validSource,
						expectedRevision: openedClass.revision,
						review: importReview
					},
					rosterReceiptSchema.parse
				);
				message = `${result.added} étudiant${result.added > 1 ? 's' : ''} ajouté${result.added > 1 ? 's' : ''}.`;
				if (result.skipped)
					message += ` ${result.skipped} doublon${result.skipped > 1 ? 's' : ''} ignoré${result.skipped > 1 ? 's' : ''}.`;
			} else {
				await studentTransport.submit(
					'/enseignant/classes?/addStudent',
					{
						classId: openedClass.id,
						kind: 'add',
						name: validName,
						expectedRevision: openedClass.revision
					},
					rosterReceiptSchema.parse
				);
				message = 'L’étudiant a été ajouté à la classe.';
			}
			discardEditorDraft();
			const opener = editorOpener;
			const studentId = openedStudent?.id;
			const closed = new Promise<void>((resolve) => {
				completeEditorClose = resolve;
			});
			editorOpen = false;
			// Let the modal release its focus trap before the parent can focus a refresh failure.
			await closed;
			const refreshed = await onSaved(message);
			await tick();
			if (refreshed) {
				const target = opener?.isConnected ? opener : studentId && document.getElementById('student-' + studentId);
				if (target) target.focus({ preventScroll: true });
			}
		} catch (cause) {
			error =
				cause instanceof TeachingRequestError
					? cause
					: new TeachingRequestError(0, 'Enregistrement indisponible. Réessayez.');
			if (editor === 'edit' && !error.decodedServerError) saveUnconfirmed = true;
			if (editor === 'import') $importErrors.source = error.fields.source ? [error.fields.source] : undefined;
			else {
				$studentErrors.name = error.fields.name ? [error.fields.name] : undefined;
				$studentErrors.emailRequestId = error.fields.emailRequestId ? [error.fields.emailRequestId] : undefined;
			}
		} finally {
			validating = false;
			pending = false;
		}
	};

	let deleteOpener: HTMLElement | null = null;
	const showDelete = (student: StudentRecord, opener: HTMLElement) => {
		deleteOpener = opener;
		deleteClass = record;
		deleteStudent = student;
		deleteError = null;
		deleteOpen = true;
	};

	async function remove(event: MouseEvent) {
		event.preventDefault();
		if (deleting || !deleteStudent || !deleteClass) return;
		deleting = true;
		deleteError = null;
		try {
			const { remaining } = await deleteTransport.submit(
				'/enseignant/classes?/removeStudent',
				{
					classId: deleteClass.id,
					studentId: deleteStudent.id,
					confirm: true,
					expectedRevision: deleteStudent.revision,
					classRevision: deleteClass.revision
				},
				studentErasureReceiptSchema.parse
			);
			deleteOpen = false;
			deleteClass = null;
			deleteStudent = null;
			await onSaved(
				remaining
					? 'L’effacement a commencé. Des salles de quiz restent à traiter.'
					: 'L’étudiant et ses données ont été effacés.'
			);
			await tick();
			document.getElementById('roster-title')?.focus();
		} catch (cause) {
			deleteError =
				cause instanceof TeachingRequestError
					? cause
					: new TeachingRequestError(0, 'Suppression indisponible. Réessayez.');
		} finally {
			deleting = false;
		}
	}

	const resumeErasure = async () => {
		if (deleting) return;
		resumeError = '';
		deleting = true;
		try {
			const { remaining } = await deleteTransport.submit(
				'/enseignant/classes?/resumeStudentErasure',
				{ classId: record.id },
				studentErasureReceiptSchema.parse
			);
			await onSaved(
				remaining ? 'Des effacements restent en cours. Vous pouvez les poursuivre.' : 'Les effacements sont terminés.'
			);
			if (!remaining) {
				await tick();
				document.getElementById('roster-title')?.focus();
			}
		} catch {
			resumeError = 'La reprise de l’effacement est indisponible. Réessayez.';
		} finally {
			deleting = false;
		}
	};

	async function reloadEditor() {
		await onReload();
		await tick();
		discardEditorDraft();
		editorOpen = false;
	}
	async function reloadDelete() {
		await onReload();
		deleteOpen = false;
	}
</script>

<form method="POST" use:deleteTransport.enhance class="hidden" aria-hidden="true"></form>

<section aria-labelledby="roster-title" class="roster-content min-w-0">
	<div class="mb-2 flex items-center gap-3">
		<h3 id="roster-title" tabindex="-1" class="text-lg font-semibold tracking-tight">Étudiants</h3>
		<span class="text-sm text-muted-foreground tabular-nums">{record.students.length}</span>
	</div>
	<p class="text-sm text-muted-foreground">Une liste commune à tous les modules de l’année.</p>
	{#if record.studentErasurePending}
		<Alert.Root class="mt-4">
			<Alert.Title>Effacement de données en cours</Alert.Title>
			<Alert.Description>
				<p>{record.studentErasurePending} effacement(s) à terminer dans les salles de quiz.</p>
				{#if resumeError}<p role="alert">{resumeError}</p>{/if}
				<Button variant="outline" class="min-h-11" disabled={deleting} onclick={resumeErasure}>
					{deleting ? 'Effacement…' : 'Poursuivre les effacements'}
				</Button>
			</Alert.Description>
		</Alert.Root>
	{/if}
	<div class="roster-actions my-4 flex flex-wrap justify-end gap-2">
		<Button variant="outline" class="min-h-11" onclick={(event) => showEditor('import', event.currentTarget)}>
			<ClipboardIcon data-icon="inline-start" aria-hidden="true" />Importer une liste
		</Button>
		<Button class="min-h-11" onclick={(event) => showEditor('add', event.currentTarget)}>
			<PlusIcon data-icon="inline-start" aria-hidden="true" />Ajouter un étudiant
		</Button>
	</div>
	{#if record.students.length}
		<Field.FieldGroup class="mb-4">
			<Field.Field
				><Field.FieldLabel for="roster-search">Rechercher un étudiant</Field.FieldLabel><Input
					id="roster-search"
					type="search"
					bind:value={() => searchQuery, (value) => (search = { classId: record.id, value: String(value ?? '') })}
					placeholder="Nom de l’étudiant…"
				/></Field.Field
			>
		</Field.FieldGroup>
		{#if !visibleStudents.length}<Empty.Root
				><Empty.Header
					><Empty.Title>Aucun étudiant trouvé</Empty.Title><Empty.Description
						>Essayez un autre nom dans cette classe.</Empty.Description
					></Empty.Header
				><Empty.Content
					><Button variant="outline" onclick={() => (search = { classId: record.id, value: '' })}
						>Effacer la recherche</Button
					></Empty.Content
				></Empty.Root
			>{/if}
		<p class="mb-3 text-sm text-muted-foreground" role="status">
			{visibleStudents.length} sur {record.students.length} étudiant{record.students.length > 1 ? 's' : ''}
		</p>
		<div class="roster-table overflow-hidden rounded-lg bg-card">
			<Table.Root class="table-fixed" aria-label={`Étudiants de ${record.name}, ${record.academicYear}`}>
				<Table.Header>
					<Table.Row class="bg-muted/40">
						<Table.Head class="w-14"><span class="sr-only">Initiales</span></Table.Head>
						<Table.Head class="px-2 sm:px-3">Nom de l’étudiant</Table.Head>
						<Table.Head class={hasUnmatchedAddresses ? 'w-36 sm:w-40' : 'w-24 sm:w-28'}>
							<span class="sr-only">Actions</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each visibleStudents as student (student.id)}
						{@const mail = record.quizEmailStatuses?.[student.id]}
						{@const mailStatus = mail?.suppressed
							? 'Envois suspendus'
							: mail?.status === 'unsubscribed'
								? consentLabels[mail.status]
								: null}
						<Table.Row id={'student-' + student.id} tabindex={-1}>
							<Table.Cell class="py-1">
								<Avatar.Root class="size-7" aria-hidden="true"
									><Avatar.Fallback>{initials(student.name)}</Avatar.Fallback></Avatar.Root
								>
							</Table.Cell>
							<Table.Cell class="px-2 py-2 wrap-anywhere whitespace-normal sm:px-3">
								<span class="font-medium">{student.name}</span>
								{#if homonymNames.has(rosterNameKey(student.name))}
									<span class="ml-1.5 inline-block text-xs text-muted-foreground tabular-nums"
										>{studentRosterMarker(student.id)}</span
									>
								{/if}
								{#if record.quizEmailStatuses}
									<span class="block text-xs text-muted-foreground">{mail?.email ?? 'Adresse e-mail manquante'}</span>
									{#if mail?.email && mailStatus}
										<span class="block text-xs text-muted-foreground">{mailStatus}</span>
									{/if}
								{/if}
							</Table.Cell>
							<Table.Cell class="p-1 sm:p-2">
								<div class="flex items-center justify-end sm:gap-1">
									<Button
										variant="ghost"
										size="icon"
										disabled={!ready}
										aria-label={`Modifier ${rosterName(student)}`}
										onclick={(event) => showEditor('edit', event.currentTarget, student)}
									>
										<PencilIcon aria-hidden="true" />
									</Button>
									{#if hasUnmatchedAddresses}
										<Button
											variant="ghost"
											size="icon"
											disabled={!ready}
											title="Rattacher une adresse"
											aria-label={`Rattacher une adresse à ${rosterName(student)}`}
											onclick={(event) => showEditor('edit', event.currentTarget, student, true)}
										>
											<MailIcon aria-hidden="true" />
										</Button>
									{/if}
									<Button
										variant="destructive-ghost"
										size="icon"
										aria-label={`Supprimer ${rosterName(student)}`}
										onclick={(event) => showDelete(student, event.currentTarget)}
									>
										<TrashIcon aria-hidden="true" />
									</Button>
								</div>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{:else}
		<Empty.Root class="rounded-container bg-muted p-(--space-content)">
			<Empty.Header>
				<Empty.Media variant="icon"><UsersIcon aria-hidden="true" /></Empty.Media>
				<Empty.Title>Aucun étudiant dans cette classe</Empty.Title>
				<Empty.Description>Importez une liste ou ajoutez le premier étudiant de {record.name}.</Empty.Description>
			</Empty.Header>
		</Empty.Root>
	{/if}
	<p class="mt-3 text-xs text-muted-foreground">Import par copier-coller ou fichier CSV. Aucun compte étudiant.</p>
	{#if record.quizEmailStatuses}
		{#key record.id}<QuizEmailClass {record} />{/key}
	{/if}
</section>

<Dialog.Root
	bind:open={editorOpen}
	onOpenChange={retainEditor}
	onOpenChangeComplete={(value) => {
		if (!value && !editorOpen) {
			retainEditor(false);
			editor = null;
		}
	}}
>
	{#if editor}
		<Dialog.Content
			showCloseButton={false}
			class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
			onCloseAutoFocus={restoreEditorFocus}
			onOpenAutoFocus={async (event) => {
				if (!attachAddress) return;
				event.preventDefault();
				await tick();
				if (editorOpen) document.getElementById('student-email-request')?.focus({ preventScroll: true });
			}}
			onEscapeKeydown={(event) => {
				if (pending || readingFile) event.preventDefault();
			}}
			onInteractOutside={(event) => {
				if (pending || readingFile) event.preventDefault();
			}}
		>
			<Dialog.Header>
				<Dialog.Title
					>{editor === 'import'
						? 'Importer les étudiants'
						: editor === 'edit'
							? attachAddress
								? 'Rattacher une adresse'
								: 'Modifier l’étudiant'
							: 'Ajouter un étudiant'}</Dialog.Title
				>
				<Dialog.Description class="wrap-anywhere">
					{editor === 'import'
						? 'Vérifiez les noms avant de les ajouter à la liste commune de la classe.'
						: attachAddress && openedStudent
							? rosterName(openedStudent)
							: `Liste de ${openedClass?.name} · ${openedClass?.academicYear}.`}
				</Dialog.Description>
			</Dialog.Header>
			{#key editorKey}
				<form
					method="POST"
					novalidate
					use:enhanceEditor
					onsubmit={submitEditor}
					class="flex flex-col gap-6"
					aria-busy={pending || readingFile}
				>
					<PrivacyNotice>
						Les noms sont utilisés pour le suivi de la classe, la notation et les quiz. Limitez la liste aux étudiants
						concernés.
					</PrivacyNotice>
					<Field.FieldGroup>
						{#if editor === 'import'}
							<Field.Field
								data-invalid={!!$importErrors.source?.length || preview.errors.length > 0}
								data-disabled={pending || readingFile}
							>
								<Form.Field form={importForm} name="source">
									<Form.Control id="roster-source">
										{#snippet children({ props })}
											<Form.Label>Liste des étudiants</Form.Label>
											<Textarea
												{...props}
												bind:value={$importData.source}
												aria-required="true"
												required
												rows={6}
												maxlength={200000}
												class="max-h-56 min-h-36"
												disabled={pending || readingFile}
												oninput={(event) => {
													resetImportReview();
													$importData.file = null;
													$importErrors.file = undefined;
													void importForm.validate('source', {
														value: event.currentTarget.value,
														update: true
													});
												}}
												placeholder="Un nom complet par ligne"
											/>
										{/snippet}
									</Form.Control>
									<Form.Description
										>Un nom par ligne, ou un CSV avec « nom complet » ou « prénom » et « nom » en en-tête. Virgule,
										point-virgule et tabulation sont acceptés.</Form.Description
									>
									<Form.FieldErrors aria-live="polite" />
								</Form.Field>
							</Field.Field>
							<Field.Field data-invalid={!!$importErrors.file?.length} data-disabled={pending || readingFile}>
								<Form.Field form={importForm} name="file">
									<Form.Control id="roster-file">
										{#snippet children({ props })}
											<Form.Label>Ou choisir un fichier CSV (optionnel)</Form.Label>
											<Input
												{...props}
												type="file"
												required={false}
												aria-required={false}
												accept=".csv,.tsv,text/csv,text/tab-separated-values"
												class="min-h-11"
												onchange={readFile}
												disabled={pending || readingFile}
											/>
										{/snippet}
									</Form.Control>
									<Form.Description
										>200 Ko maximum. Le fichier est lu sur cet appareil ; seuls les noms confirmés seront enregistrés.</Form.Description
									>
									<Form.FieldErrors aria-live="polite" />
								</Form.Field>
							</Field.Field>
						{:else if !attachAddress}
							<Field.Field data-invalid={!!$studentErrors.name?.length} data-disabled={pending}>
								<Form.Field form={studentForm} name="name">
									<Form.Control id="student-name">
										{#snippet children({ props })}
											<Form.Label>Nom complet</Form.Label>
											<Input
												{...props}
												bind:value={$studentData.name}
												aria-required="true"
												required
												maxlength={200}
												class="min-h-11"
												disabled={pending}
												oninput={(event) => {
													if ($studentErrors.name?.length)
														void studentForm.validate('name', {
															value: event.currentTarget.value,
															update: true
														});
												}}
												autocomplete="off"
											/>
										{/snippet}
									</Form.Control>
									<Form.Description
										>Ce nom est partagé par les modules de la classe. Le repère affiché dans la classe permet de
										distinguer les homonymes.</Form.Description
									>
									<Form.FieldErrors aria-live="polite" />
								</Form.Field>
							</Field.Field>
						{:else}
							<Field.Field data-invalid={!!$studentErrors.emailRequestId?.length}>
								<Form.Field form={studentForm} name="emailRequestId">
									<Form.Control id="student-email-request">
										{#snippet children({ props })}
											<Form.Label>Adresse à rattacher</Form.Label>
											<select
												{...props}
												bind:value={$studentData.emailRequestId}
												class="min-h-11 w-full rounded-md border bg-background px-2"
												disabled={pending}
											>
												<option value="">Choisir parmi les demandes de la classe</option>
												{#each emailRequests as request (request.id)}
													<option value={request.id}>{request.email}</option>
												{/each}
											</select>
										{/snippet}
									</Form.Control>
									{#if attachedEmail}
										<Form.Description>La demande choisie remplacera l’adresse actuelle.</Form.Description>
									{/if}
									<Form.FieldErrors aria-live="polite" />
								</Form.Field>
							</Field.Field>
						{/if}
					</Field.FieldGroup>
					{#if editor === 'import' && $importData.source.trim()}
						{#if preview.errors.length}
							<Alert.Root variant="destructive" role="alert">
								<Alert.Title>Corrigez la liste avant l’import</Alert.Title>
								<Alert.Description
									><ul class="flex max-h-36 list-disc flex-col gap-1 overflow-y-auto pl-4">
										{#each preview.errors as item (item.line)}<li>
												Ligne {item.line} : {item.message}
											</li>{/each}
									</ul>
									<p>Aucun étudiant ne sera ajouté tant qu’une erreur reste présente.</p></Alert.Description
								>
							</Alert.Root>
						{/if}
						<div class="flex flex-col gap-3">
							<p class="text-sm font-medium" role="status">
								{preview.entries.length} nom{preview.entries.length > 1 ? 's' : ''} à ajouter · {preview.skipped} doublon{preview.skipped >
								1
									? 's'
									: ''} ignoré{preview.skipped > 1 ? 's' : ''}
							</p>
							{#if preview.entries.length}
								<ul aria-label="Noms à ajouter" class="max-h-48 overflow-y-auto rounded-xl border px-4 py-2">
									{#each preview.entries as item (item.line)}<li class="py-1 text-sm break-words">
											{item.name}
										</li>{/each}
								</ul>
							{:else if !preview.errors.length}
								<p class="text-sm text-muted-foreground">Aucun nouveau nom à ajouter.</p>
							{/if}
							{#if preview.duplicateRows.length}
								<fieldset class="flex flex-col gap-2">
									<legend class="text-sm font-medium">Homonymes à vérifier</legend>
									<p id="roster-homonym-help" class="text-sm text-muted-foreground">
										Ces lignes sont ignorées par défaut. Cochez uniquement celles qui désignent une autre personne.
									</p>
									<div class="max-h-44 overflow-y-auto rounded-xl border px-3" aria-describedby="roster-homonym-help">
										{#each preview.duplicateRows as { line, name } (line)}
											<Field.Field orientation="horizontal" class="min-h-11 items-center gap-2">
												<Checkbox
													id={`roster-homonym-${line}`}
													disabled={pending || readingFile}
													checked={approvedHomonymLines.includes(line)}
													onCheckedChange={(checked) => {
														importReview = null;
														approvedHomonymLines = checked
															? [...approvedHomonymLines, line]
															: approvedHomonymLines.filter((entry) => entry !== line);
														void importForm.validate('source', { update: 'errors' });
													}}
												/>
												<Field.FieldLabel for={`roster-homonym-${line}`} class="min-h-11 items-center break-words">
													Ajouter {name} comme homonyme (ligne {line})
												</Field.FieldLabel>
											</Field.Field>
										{/each}
									</div>
								</fieldset>
							{/if}
						</div>
					{/if}
					<ClassMutationFeedback {error} {pending} onReload={reloadEditor} />
					<p role="status" class="sr-only">
						{readingFile ? 'Lecture du fichier…' : pending ? 'Enregistrement en cours…' : ''}
					</p>
					<p class="text-xs text-muted-foreground">Fermer conserve votre saisie pendant cette visite de la page.</p>
					<Dialog.Footer>
						<Button variant="outline" class="min-h-11" disabled={pending || readingFile} onclick={closeEditor}
							>Fermer</Button
						>
						<Button type="submit" class="min-h-11" disabled={pending || readingFile || !canSaveStudent}>
							{pending
								? 'Enregistrement…'
								: editor === 'import'
									? preview.entries.length
										? `Ajouter ${preview.entries.length} étudiant${preview.entries.length > 1 ? 's' : ''}`
										: 'Importer les étudiants'
									: editor === 'edit'
										? attachAddress
											? 'Rattacher l’adresse'
											: 'Enregistrer'
										: 'Ajouter l’étudiant'}
						</Button>
					</Dialog.Footer>
				</form>
			{/key}
		</Dialog.Content>
	{/if}
</Dialog.Root>

<AlertDialog.Root bind:open={deleteOpen}>
	<AlertDialog.Content
		class="max-h-[calc(100dvh-2rem)] overflow-y-auto"
		onCloseAutoFocus={async (event) => {
			event.preventDefault();
			await tick();
			if (deleteOpener?.isConnected) deleteOpener.focus();
			else document.getElementById('roster-title')?.focus();
		}}
		onEscapeKeydown={(event) => {
			if (deleting) event.preventDefault();
		}}
	>
		<AlertDialog.Header>
			<AlertDialog.Title class="wrap-anywhere"
				>Supprimer {deleteStudent ? rosterName(deleteStudent) : ''} ?</AlertDialog.Title
			>
			<AlertDialog.Description>
				Campus effacera définitivement cet étudiant de la classe, ainsi que ses notes, corrections, commentaires,
				remises et inscriptions aux oraux enregistrés dans Campus. Ses accès, réponses et résultats seront aussi effacés
				des salles de quiz en cours et passées. Les modules et les données des autres étudiants restent disponibles.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<ClassMutationFeedback error={deleteError} pending={deleting} onReload={reloadDelete} />
		<p class="sr-only" role="status">{deleting ? 'Suppression en cours…' : ''}</p>
		<AlertDialog.Footer>
			<AlertDialog.Cancel class="min-h-11" disabled={deleting}>Annuler</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" class="min-h-11" disabled={deleting} onclick={remove}
				>{deleting ? 'Suppression…' : 'Supprimer définitivement'}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	.roster-content :global([data-slot='table-head']) {
		background: var(--muted);
	}
	.roster-content :global([data-slot='avatar-fallback']) {
		border-radius: var(--radius);
	}
	@media (max-width: 39.99rem) {
		.roster-actions :global([data-slot='button']) {
			flex: 1;
		}
		.roster-content :global([data-slot='table-head']:first-child),
		.roster-content :global([data-slot='table-cell']:first-child) {
			display: none;
		}
	}
</style>
