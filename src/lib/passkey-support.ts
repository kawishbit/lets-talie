/**
 * Browser-side helpers for the passkey UI. Kept free of Vue so the login
 * form, the account page and the post-sign-in offer share one set of rules.
 */

/** True when the browser exposes WebAuthn at all (secure context required). */
export function passkeysSupported(): boolean {
	return (
		typeof window !== "undefined" &&
		window.isSecureContext &&
		typeof window.PublicKeyCredential === "function"
	);
}

/**
 * True when passkeys can be offered in the email field's autofill dropdown
 * (WebAuthn "conditional mediation"). 1Password's extension implements this
 * too, so its passkeys appear in the same dropdown.
 */
export async function conditionalUiAvailable(): Promise<boolean> {
	if (!passkeysSupported()) return false;
	const check = (
		PublicKeyCredential as unknown as {
			isConditionalMediationAvailable?: () => Promise<boolean>;
		}
	).isConditionalMediationAvailable;
	if (typeof check !== "function") return false;
	try {
		return await check.call(PublicKeyCredential);
	} catch {
		return false;
	}
}

type ClientError = { code?: string; message?: string; status?: number };

// The user closed the OS / 1Password / browser sheet, or a newer ceremony
// replaced this one (e.g. clicking the button while autofill was pending).
// Not worth an error message.
const SILENT_CODES = new Set([
	"AUTH_CANCELLED",
	"REGISTRATION_CANCELLED",
	"ERROR_CEREMONY_ABORTED",
	"ERROR_PASSKEY_AUTOFILL_ABORTED",
]);

/** Human message for a passkey error, or null when it should stay silent. */
export function passkeyErrorMessage(
	error: ClientError | null | undefined,
	action: "sign-in" | "register",
): string | null {
	if (!error) return null;
	const code = error.code ?? "";
	if (SILENT_CODES.has(code)) return null;

	switch (code) {
		case "SESSION_NOT_FRESH":
			return "For security, sign out and sign back in with an email code before adding a passkey.";
		case "PREVIOUSLY_REGISTERED":
		case "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED":
			return "That passkey is already registered for this account.";
		case "PASSKEY_NOT_FOUND":
			return "That passkey isn't registered with lets-talie anymore. Sign in with an email code, then add a new one.";
		case "ERROR_INVALID_RP_ID":
		case "ERROR_INVALID_DOMAIN":
			return "Passkeys aren't available on this address. Open lets-talie from its usual URL.";
	}

	if (error.status === 429) {
		return "Too many attempts. Wait a moment and try again.";
	}

	return action === "sign-in"
		? (error.message ??
				"Passkey sign-in failed. Try again or use an email code.")
		: (error.message ?? "Couldn't add the passkey. Please try again.");
}

const OFFER_DISMISSED_KEY = "passkey-offer-dismissed";

/** Whether the user already said "not now" to the post-sign-in offer. */
export function passkeyOfferDismissed(): boolean {
	try {
		return localStorage.getItem(OFFER_DISMISSED_KEY) === "1";
	} catch {
		return false;
	}
}

export function dismissPasskeyOffer(): void {
	try {
		localStorage.setItem(OFFER_DISMISSED_KEY, "1");
	} catch {
		// Private mode / blocked storage: the offer may show again, harmless.
	}
}
