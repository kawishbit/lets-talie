<script setup lang="ts">
	import { onMounted, ref } from "vue";
	import IconKeyRound from "~icons/lucide/key-round";
	import { authClient } from "../lib/auth-client";
	import {
		conditionalUiAvailable,
		dismissPasskeyOffer,
		passkeyErrorMessage,
		passkeyOfferDismissed,
		passkeysSupported,
	} from "../lib/passkey-support";

	const email = ref("");
	const otp = ref("");
	const loading = ref(false);
	const step = ref<"email" | "otp" | "offer-passkey">("email");
	const error = ref("");
	const demoLoading = ref(false);
	// Set on mount, not during SSR, so hydration markup matches.
	const canUsePasskeys = ref(false);
	const passkeyLoading = ref(false);

	const isDemoMode = import.meta.env.PUBLIC_DEMO_MODE === "true";

	function goToDashboard() {
		window.location.href = "/dashboard";
	}

	/**
	 * Passkey autofill: the browser (or 1Password's extension) lists saved
	 * passkeys in the email field's dropdown. The promise stays pending until
	 * the user picks one, or until a modal passkey request aborts it.
	 */
	async function startPasskeyAutofill() {
		if (isDemoMode || !(await conditionalUiAvailable())) return;
		const result = await authClient.signIn.passkey({ autoFill: true });
		if (result?.data) {
			goToDashboard();
			return;
		}
		const message = passkeyErrorMessage(result?.error, "sign-in");
		if (message && step.value === "email") error.value = message;
	}

	onMounted(() => {
		canUsePasskeys.value = !isDemoMode && passkeysSupported();
		void startPasskeyAutofill();
	});

	async function handlePasskeySignIn() {
		passkeyLoading.value = true;
		error.value = "";

		// Starting a modal request aborts the pending autofill request (the
		// WebAuthn client allows only one at a time), so 1Password / the OS
		// sheet can take over.
		const result = await authClient.signIn.passkey();

		if (result?.data) {
			goToDashboard();
			return;
		}

		passkeyLoading.value = false;
		error.value = passkeyErrorMessage(result?.error, "sign-in") ?? "";
		// Re-arm autofill so the dropdown still offers passkeys after a cancel.
		void startPasskeyAutofill();
	}

	/**
	 * After an email-code sign-in, offer to add a passkey once — only when the
	 * browser supports it, the user has none yet, and they haven't said no.
	 */
	async function shouldOfferPasskey(): Promise<boolean> {
		if (!canUsePasskeys.value || passkeyOfferDismissed()) return false;
		const { data } = await authClient.passkey.listUserPasskeys();
		return Array.isArray(data) && data.length === 0;
	}

	async function handleAddPasskey() {
		passkeyLoading.value = true;
		error.value = "";
		const result = await authClient.passkey.addPasskey();
		passkeyLoading.value = false;
		if (result?.data) {
			goToDashboard();
			return;
		}
		error.value = passkeyErrorMessage(result?.error, "register") ?? "";
	}

	function handleSkipPasskey() {
		dismissPasskeyOffer();
		goToDashboard();
	}

	async function handleDemoLogin() {
		demoLoading.value = true;
		error.value = "";

		const res = await fetch("/api/auth/demo-login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		});

		if (res.ok) {
			goToDashboard();
			return;
		}

		const data = await res.json().catch(() => ({}));
		error.value = data.error ?? "Demo login is unavailable right now.";
		demoLoading.value = false;
	}

	async function handleEmailSubmit() {
		if (!email.value.trim()) return;
		loading.value = true;
		error.value = "";

		const result = await authClient.passwordlessBundle.request({
			email: email.value.trim(),
			callbackURL: "/dashboard",
			errorCallbackURL: "/login?error",
		});

		loading.value = false;

		if (result.error) {
			error.value =
				result.error.message ?? "Something went wrong. Please try again.";
		} else {
			step.value = "otp";
		}
	}

	async function handleOtpSubmit() {
		if (!otp.value.trim()) return;
		loading.value = true;
		error.value = "";

		const result = await authClient.passwordlessBundle.verifyOtp({
			email: email.value.trim(),
			otp: otp.value.trim(),
		});

		if (result.error) {
			loading.value = false;
			error.value = result.error.message ?? "Invalid code. Please try again.";
			return;
		}

		const offer = await shouldOfferPasskey().catch(() => false);
		loading.value = false;
		if (offer) {
			step.value = "offer-passkey";
		} else {
			goToDashboard();
		}
	}

	function handleBack() {
		step.value = "email";
		otp.value = "";
		error.value = "";
	}
</script>

<template>
	<div v-if="isDemoMode" class="flex flex-col gap-4">
		<div
			class="bg-(--color-badge-positive-bg) rounded-2xl px-6 py-5 text-center"
		>
			<p class="font-[540] text-base mb-1">This is a read-only demo</p>
			<p class="text-sm text-label font-[330]">
				Sign in instantly as a seeded demo account. Nothing you do here is
				saved.
			</p>
		</div>

		<p v-if="error" class="text-sm text-red-600">{{ error }}</p>

		<button
			type="button"
			:disabled="demoLoading"
			@click="handleDemoLogin"
			class="w-full bg-ink text-canvas py-3 rounded-full text-[15px] font-[480] tracking-[-0.01em] hover:opacity-80 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
		>
			{{ demoLoading ? 'Signing in…' : 'Continue as Demo' }}
		</button>
	</div>

	<form
		v-else-if="step === 'email'"
		@submit.prevent="handleEmailSubmit"
		class="flex flex-col gap-4"
	>
		<div class="flex flex-col gap-1.5">
			<label for="email" class="text-sm font-medium">Email address</label>
			<input
				id="email"
				v-model="email"
				type="email"
				autocomplete="username webauthn"
				placeholder="you@example.com"
				required
				:disabled="loading"
				class="w-full px-4 py-3 rounded-xl border border-hairline text-sm outline-none focus:border-ink transition-colors disabled:opacity-50 bg-input-bg"
			>
		</div>

		<p v-if="error" class="text-sm text-red-600">{{ error }}</p>

		<button
			type="submit"
			:disabled="loading || !email.trim()"
			class="w-full bg-ink text-canvas py-3 rounded-full text-[15px] font-[480] tracking-[-0.01em] hover:opacity-80 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
		>
			{{ loading ? 'Sending…' : 'Send login code' }}
		</button>

		<template v-if="canUsePasskeys">
			<div
				class="flex items-center gap-3 text-xs text-muted font-mono uppercase tracking-widest"
				aria-hidden="true"
			>
				<span class="h-px flex-1 bg-hairline"></span>
				or
				<span class="h-px flex-1 bg-hairline"></span>
			</div>

			<button
				type="button"
				:disabled="passkeyLoading || loading"
				@click="handlePasskeySignIn"
				class="w-full flex items-center justify-center gap-2 border border-hairline py-3 rounded-full text-[15px] font-[480] tracking-[-0.01em] hover:bg-surface transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
			>
				<IconKeyRound class="w-4 h-4" aria-hidden="true" />
				{{ passkeyLoading ? 'Waiting for passkey…' : 'Sign in with a passkey' }}
			</button>
		</template>
	</form>

	<div v-else-if="step === 'offer-passkey'" class="flex flex-col gap-4">
		<div class="bg-(--color-block-mint) rounded-2xl px-6 py-5 text-center">
			<p class="font-[540] text-base mb-1">Skip the code next time</p>
			<p class="text-sm text-label font-[330]">
				Add a passkey and sign in with Face ID, Touch ID, Windows Hello or a
				password manager like 1Password.
			</p>
		</div>

		<p v-if="error" class="text-sm text-red-600">{{ error }}</p>

		<button
			type="button"
			:disabled="passkeyLoading"
			@click="handleAddPasskey"
			class="w-full bg-ink text-canvas py-3 rounded-full text-[15px] font-[480] tracking-[-0.01em] hover:opacity-80 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
		>
			{{ passkeyLoading ? 'Waiting for passkey…' : 'Add a passkey' }}
		</button>

		<button
			type="button"
			:disabled="passkeyLoading"
			@click="handleSkipPasskey"
			class="text-sm text-label font-[330] hover:text-ink transition-colors cursor-pointer disabled:opacity-40"
		>
			Not now
		</button>
	</div>

	<form v-else @submit.prevent="handleOtpSubmit" class="flex flex-col gap-4">
		<div
			class="bg-(--color-badge-positive-bg) rounded-2xl px-6 py-5 text-center"
		>
			<p class="font-[540] text-base mb-1">Check your inbox</p>
			<p class="text-sm text-label font-[330]">
				We sent a 6-digit code and a magic link to
				<strong class="font-medium">{{ email }}</strong>.
			</p>
		</div>

		<div class="flex flex-col gap-1.5">
			<label for="otp" class="text-sm font-medium">Enter your code</label>
			<input
				id="otp"
				v-model="otp"
				type="text"
				inputmode="numeric"
				autocomplete="one-time-code"
				placeholder="123456"
				maxlength="6"
				required
				:disabled="loading"
				class="w-full px-4 py-3 rounded-xl border border-hairline text-sm outline-none focus:border-ink transition-colors disabled:opacity-50 bg-input-bg tracking-[0.2em] text-center font-medium"
			>
		</div>

		<p v-if="error" class="text-sm text-red-600">{{ error }}</p>

		<button
			type="submit"
			:disabled="loading || otp.trim().length < 6"
			class="w-full bg-ink text-canvas py-3 rounded-full text-[15px] font-[480] tracking-[-0.01em] hover:opacity-80 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
		>
			{{ loading ? 'Verifying…' : 'Sign in' }}
		</button>

		<button
			type="button"
			@click="handleBack"
			class="text-sm text-label font-[330] hover:text-ink transition-colors cursor-pointer"
		>
			Use a different email
		</button>
	</form>
</template>
