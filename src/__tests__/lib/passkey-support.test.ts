import { passkeyErrorMessage } from "@lib/passkey-support";
import { describe, expect, it } from "vitest";

describe("passkeyErrorMessage", () => {
	it("returns null for no error", () => {
		expect(passkeyErrorMessage(null, "sign-in")).toBeNull();
	});

	it.each([
		"AUTH_CANCELLED",
		"REGISTRATION_CANCELLED",
		"ERROR_CEREMONY_ABORTED",
		"ERROR_PASSKEY_AUTOFILL_ABORTED",
	])("stays silent for user cancellation (%s)", (code) => {
		expect(passkeyErrorMessage({ code }, "sign-in")).toBeNull();
	});

	it("explains a stale session when registering", () => {
		expect(
			passkeyErrorMessage({ code: "SESSION_NOT_FRESH" }, "register"),
		).toMatch(/sign back in/);
	});

	it("explains a passkey already saved for this account", () => {
		expect(
			passkeyErrorMessage(
				{ code: "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" },
				"register",
			),
		).toMatch(/already registered/);
	});

	it("explains a passkey that was removed server-side", () => {
		expect(
			passkeyErrorMessage({ code: "PASSKEY_NOT_FOUND" }, "sign-in"),
		).toMatch(/isn't registered/);
	});

	it("falls back to the server message, then a generic one", () => {
		expect(passkeyErrorMessage({ code: "X", message: "Boom" }, "sign-in")).toBe(
			"Boom",
		);
		expect(passkeyErrorMessage({ code: "X" }, "register")).toMatch(
			/Couldn't add/,
		);
	});
});
