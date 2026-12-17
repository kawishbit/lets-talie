<script setup lang="ts">
	import { formatDate } from "@utils/date.ts";
	import { onMounted, ref } from "vue";
	import IconCheck from "~icons/lucide/check";
	import IconKeyRound from "~icons/lucide/key-round";
	import IconPencil from "~icons/lucide/pencil";
	import IconPlus from "~icons/lucide/plus";
	import IconTrash2 from "~icons/lucide/trash-2";
	import IconX from "~icons/lucide/x";
	import { authClient } from "../lib/auth-client";
	import {
		passkeyErrorMessage,
		passkeysSupported,
	} from "../lib/passkey-support";

	export interface PasskeyItem {
		id: string;
		name: string | null;
		backedUp: boolean;
		createdAt: string | null;
	}

	const props = defineProps<{
		initialPasskeys: PasskeyItem[];
		readOnly: boolean;
	}>();

	const passkeys = ref<PasskeyItem[]>(props.initialPasskeys);
	const supported = ref(true);
	const adding = ref(false);
	const busyId = ref<string | null>(null);
	const editingId = ref<string | null>(null);
	const editName = ref("");
	const error = ref("");
	const notice = ref("");

	onMounted(() => {
		supported.value = passkeysSupported();
	});

	async function reload() {
		const { data } = await authClient.passkey.listUserPasskeys();
		if (!Array.isArray(data)) return;
		passkeys.value = data.map((p) => ({
			id: p.id,
			name: p.name ?? null,
			backedUp: p.backedUp,
			createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : null,
		}));
	}

	async function addPasskey() {
		adding.value = true;
		error.value = "";
		notice.value = "";
		const result = await authClient.passkey.addPasskey();
		adding.value = false;
		if (result?.data) {
			notice.value = "Passkey added. You can use it next time you sign in.";
			await reload();
			return;
		}
		error.value = passkeyErrorMessage(result?.error, "register") ?? "";
	}

	function startRename(p: PasskeyItem) {
		editingId.value = p.id;
		editName.value = p.name ?? "";
		error.value = "";
	}

	function cancelRename() {
		editingId.value = null;
		editName.value = "";
	}

	async function saveRename(p: PasskeyItem) {
		const name = editName.value.trim();
		if (!name || name === p.name) {
			cancelRename();
			return;
		}
		busyId.value = p.id;
		const { error: err } = await authClient.passkey.updatePasskey({
			id: p.id,
			name,
		});
		busyId.value = null;
		if (err) {
			error.value = err.message ?? "Couldn't rename the passkey.";
			return;
		}
		p.name = name;
		cancelRename();
	}

	async function removePasskey(p: PasskeyItem) {
		const label = p.name || "this passkey";
		if (
			!confirm(
				`Remove ${label}? You won't be able to sign in with it anymore. Also delete it from your password manager or device so it stops being offered.`,
			)
		) {
			return;
		}
		busyId.value = p.id;
		error.value = "";
		notice.value = "";
		const { error: err } = await authClient.passkey.deletePasskey({ id: p.id });
		busyId.value = null;
		if (err) {
			error.value = err.message ?? "Couldn't remove the passkey.";
			return;
		}
		passkeys.value = passkeys.value.filter((x) => x.id !== p.id);
	}
</script>

<template>
	<section class="rounded-3xl border border-hairline px-5 py-6 xs:px-8 xs:py-8">
		<div
			class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6"
		>
			<div>
				<h2 class="text-xl font-[540] tracking-[-0.02em] mb-1">Passkeys</h2>
				<p class="text-sm text-muted font-[330] max-w-md">
					Sign in without an email code using Face ID, Touch ID, Windows Hello
					or a password manager such as 1Password.
				</p>
			</div>
			<button
				v-if="!readOnly && supported"
				type="button"
				:disabled="adding"
				@click="addPasskey"
				class="inline-flex items-center justify-center gap-1.5 bg-ink text-(--color-canvas) px-4 py-2 rounded-full text-sm font-[480] tracking-[-0.01em] hover:opacity-80 transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
			>
				<IconPlus class="w-4 h-4" aria-hidden="true" />
				{{ adding ? 'Waiting for passkey…' : 'Add a passkey' }}
			</button>
		</div>

		<p
			v-if="!supported"
			class="text-sm text-label font-[330] mb-4 bg-surface rounded-xl px-4 py-3"
		>
			This browser doesn't support passkeys. Try a recent version of Safari,
			Chrome, Edge or Firefox.
		</p>
		<p
			v-if="readOnly"
			class="text-sm text-label font-[330] mb-4 bg-surface rounded-xl px-4 py-3"
		>
			Passkeys can't be added to the demo account.
		</p>
		<p v-if="error" class="text-sm text-red-600 mb-4" role="alert">
			{{ error }}
		</p>
		<p v-if="notice" class="text-sm text-green-700 mb-4" role="status">
			{{ notice }}
		</p>

		<p
			v-if="passkeys.length === 0"
			class="text-sm text-muted font-[330] py-6 text-center border-t border-hairline"
		>
			No passkeys yet.
		</p>

		<ul v-else class="border-t border-hairline">
			<li
				v-for="p in passkeys"
				:key="p.id"
				class="flex items-center gap-3 py-3 border-b border-hairline last:border-0"
			>
				<span
					class="w-9 h-9 rounded-full bg-surface flex items-center justify-center shrink-0 text-label"
					aria-hidden="true"
				>
					<IconKeyRound class="w-4 h-4" />
				</span>

				<form
					v-if="editingId === p.id"
					class="flex-1 flex items-center gap-2 min-w-0"
					@submit.prevent="saveRename(p)"
				>
					<input
						v-model="editName"
						type="text"
						maxlength="64"
						aria-label="Passkey name"
						class="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-hairline text-sm outline-none focus:border-ink transition-colors bg-input-bg"
						@keydown.esc="cancelRename"
					>
					<button
						type="submit"
						:disabled="busyId === p.id"
						aria-label="Save name"
						class="p-1.5 rounded-full border border-hairline hover:bg-surface transition-colors cursor-pointer"
					>
						<IconCheck class="w-4 h-4" aria-hidden="true" />
					</button>
					<button
						type="button"
						aria-label="Cancel rename"
						class="p-1.5 rounded-full border border-hairline hover:bg-surface transition-colors cursor-pointer"
						@click="cancelRename"
					>
						<IconX class="w-4 h-4" aria-hidden="true" />
					</button>
				</form>

				<template v-else>
					<div class="flex-1 min-w-0">
						<p class="text-sm font-[450] truncate">
							{{ p.name || 'Passkey' }}
						</p>
						<p class="text-xs text-muted font-[330]">
							{{ p.backedUp ? 'Synced' : 'This device only' }}
							<template v-if="p.createdAt">
								· Added {{ formatDate(p.createdAt) }}</template
							>
						</p>
					</div>
					<div v-if="!readOnly" class="flex items-center gap-1 shrink-0">
						<button
							type="button"
							:disabled="busyId === p.id"
							:aria-label="`Rename ${p.name || 'passkey'}`"
							class="p-1.5 rounded-full hover:bg-surface transition-colors cursor-pointer text-muted disabled:opacity-40"
							@click="startRename(p)"
						>
							<IconPencil class="w-4 h-4" aria-hidden="true" />
						</button>
						<button
							type="button"
							:disabled="busyId === p.id"
							:aria-label="`Remove ${p.name || 'passkey'}`"
							class="p-1.5 rounded-full hover:bg-surface transition-colors cursor-pointer text-red-600 disabled:opacity-40"
							@click="removePasskey(p)"
						>
							<IconTrash2 class="w-4 h-4" aria-hidden="true" />
						</button>
					</div>
				</template>
			</li>
		</ul>
	</section>
</template>
