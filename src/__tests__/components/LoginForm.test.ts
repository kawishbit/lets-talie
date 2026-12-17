import LoginForm from "@components/LoginForm.vue";
import { authClient } from "@lib/auth-client";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lib/auth-client", () => ({
	authClient: {
		passwordlessBundle: {
			request: vi.fn(),
			verifyOtp: vi.fn(),
		},
		signIn: { passkey: vi.fn() },
		passkey: { addPasskey: vi.fn(), listUserPasskeys: vi.fn() },
	},
}));

const mockRequest = vi.mocked(authClient.passwordlessBundle.request);
const mockVerifyOtp = vi.mocked(authClient.passwordlessBundle.verifyOtp);
const mockSignInPasskey = vi.mocked(authClient.signIn.passkey);
const mockAddPasskey = vi.mocked(authClient.passkey.addPasskey);
const mockListPasskeys = vi.mocked(authClient.passkey.listUserPasskeys);

/** Pretend the browser supports WebAuthn (jsdom doesn't). */
function stubWebAuthn({ conditional = false } = {}) {
	vi.stubGlobal("isSecureContext", true);
	vi.stubGlobal(
		"PublicKeyCredential",
		Object.assign(() => {}, {
			isConditionalMediationAvailable: () => Promise.resolve(conditional),
		}),
	);
}

function stubLocation() {
	const location = { href: "" };
	vi.stubGlobal("location", location);
	return location;
}

beforeEach(() => {
	vi.stubEnv("PUBLIC_DEMO_MODE", "false");
	vi.clearAllMocks();
	localStorage.clear();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("LoginForm", () => {
	it("renders the email input and submit button", () => {
		const wrapper = mount(LoginForm);
		expect(wrapper.find("#email").exists()).toBe(true);
		expect(wrapper.find('button[type="submit"]').exists()).toBe(true);
	});

	it("disables the submit button while the email request is in flight", async () => {
		let resolveRequest: (v: unknown) => void = () => {};
		mockRequest.mockReturnValue(
			new Promise((resolve) => {
				resolveRequest = resolve;
			}) as never,
		);

		const wrapper = mount(LoginForm);
		await wrapper.find("#email").setValue("user@example.com");
		await wrapper.find("form").trigger("submit.prevent");

		expect(
			wrapper.find('button[type="submit"]').attributes("disabled"),
		).toBeDefined();

		resolveRequest({ error: null });
		await flushPromises();
	});

	it("shows an error message when the email request fails", async () => {
		mockRequest.mockResolvedValue({
			error: { message: "Email not found" },
		} as never);

		const wrapper = mount(LoginForm);
		await wrapper.find("#email").setValue("user@example.com");
		await wrapper.find("form").trigger("submit.prevent");
		await flushPromises();

		expect(wrapper.text()).toContain("Email not found");
		// Stays on the email step
		expect(wrapper.find("#email").exists()).toBe(true);
	});

	it("advances to the OTP step on a successful email request", async () => {
		mockRequest.mockResolvedValue({ error: null } as never);

		const wrapper = mount(LoginForm);
		await wrapper.find("#email").setValue("user@example.com");
		await wrapper.find("form").trigger("submit.prevent");
		await flushPromises();

		expect(wrapper.find("#otp").exists()).toBe(true);
		expect(wrapper.find("#email").exists()).toBe(false);
	});

	it("shows an error message when OTP verification fails", async () => {
		mockRequest.mockResolvedValue({ error: null } as never);
		mockVerifyOtp.mockResolvedValue({
			error: { message: "Invalid code" },
		} as never);

		const wrapper = mount(LoginForm);
		await wrapper.find("#email").setValue("user@example.com");
		await wrapper.find("form").trigger("submit.prevent");
		await flushPromises();

		await wrapper.find("#otp").setValue("123456");
		await wrapper.find("form").trigger("submit.prevent");
		await flushPromises();

		expect(wrapper.text()).toContain("Invalid code");
	});

	it('"Use a different email" resets back to the email step', async () => {
		mockRequest.mockResolvedValue({ error: null } as never);

		const wrapper = mount(LoginForm);
		await wrapper.find("#email").setValue("user@example.com");
		await wrapper.find("form").trigger("submit.prevent");
		await flushPromises();

		await wrapper.find('button[type="button"]').trigger("click");

		expect(wrapper.find("#email").exists()).toBe(true);
	});

	it("renders the demo-mode CTA instead of the form when PUBLIC_DEMO_MODE is true", async () => {
		vi.stubEnv("PUBLIC_DEMO_MODE", "true");
		const wrapper = mount(LoginForm);

		expect(wrapper.text()).toContain("Continue as Demo");
		expect(wrapper.find("#email").exists()).toBe(false);
	});

	describe("passkeys", () => {
		it("hides the passkey button when the browser lacks WebAuthn", async () => {
			const wrapper = mount(LoginForm);
			await flushPromises();
			expect(wrapper.text()).not.toContain("Sign in with a passkey");
		});

		it("marks the email field for passkey autofill", () => {
			const wrapper = mount(LoginForm);
			expect(wrapper.find("#email").attributes("autocomplete")).toBe(
				"username webauthn",
			);
		});

		it("signs in with a passkey and redirects to the dashboard", async () => {
			stubWebAuthn();
			const location = stubLocation();
			mockSignInPasskey.mockResolvedValue({ data: { session: {} } } as never);

			const wrapper = mount(LoginForm);
			await flushPromises();
			const button = wrapper
				.findAll("button")
				.find((b) => b.text().includes("Sign in with a passkey"));
			expect(button).toBeDefined();
			await button?.trigger("click");
			await flushPromises();

			expect(mockSignInPasskey).toHaveBeenCalledWith();
			expect(location.href).toBe("/dashboard");
		});

		it("stays quiet when the user cancels the passkey prompt", async () => {
			stubWebAuthn();
			mockSignInPasskey.mockResolvedValue({
				data: null,
				error: { code: "AUTH_CANCELLED", message: "Auth cancelled" },
			} as never);

			const wrapper = mount(LoginForm);
			await flushPromises();
			const button = wrapper
				.findAll("button")
				.find((b) => b.text().includes("Sign in with a passkey"));
			await button?.trigger("click");
			await flushPromises();

			expect(wrapper.find(".text-red-600").exists()).toBe(false);
		});

		it("starts autofill sign-in when conditional UI is available", async () => {
			stubWebAuthn({ conditional: true });
			mockSignInPasskey.mockReturnValue(new Promise(() => {}) as never);

			mount(LoginForm);
			await flushPromises();

			expect(mockSignInPasskey).toHaveBeenCalledWith({ autoFill: true });
		});

		async function signInWithCode() {
			mockRequest.mockResolvedValue({ error: null } as never);
			mockVerifyOtp.mockResolvedValue({ error: null } as never);
			const wrapper = mount(LoginForm);
			await flushPromises();
			await wrapper.find("#email").setValue("user@example.com");
			await wrapper.find("form").trigger("submit.prevent");
			await flushPromises();
			await wrapper.find("#otp").setValue("123456");
			await wrapper.find("form").trigger("submit.prevent");
			await flushPromises();
			return wrapper;
		}

		it("offers to add a passkey after a code sign-in when the user has none", async () => {
			stubWebAuthn();
			const location = stubLocation();
			mockListPasskeys.mockResolvedValue({ data: [] } as never);
			mockAddPasskey.mockResolvedValue({ data: { id: "pk1" } } as never);

			const wrapper = await signInWithCode();
			expect(wrapper.text()).toContain("Skip the code next time");
			expect(location.href).toBe("");

			const add = wrapper
				.findAll("button")
				.find((b) => b.text().includes("Add a passkey"));
			await add?.trigger("click");
			await flushPromises();

			expect(mockAddPasskey).toHaveBeenCalled();
			expect(location.href).toBe("/dashboard");
		});

		it("remembers 'Not now' and skips the offer next time", async () => {
			stubWebAuthn();
			const location = stubLocation();
			mockListPasskeys.mockResolvedValue({ data: [] } as never);

			const wrapper = await signInWithCode();
			const skip = wrapper
				.findAll("button")
				.find((b) => b.text().includes("Not now"));
			await skip?.trigger("click");
			expect(location.href).toBe("/dashboard");

			location.href = "";
			await signInWithCode();
			expect(location.href).toBe("/dashboard");
		});

		it("skips the offer when the user already has a passkey", async () => {
			stubWebAuthn();
			const location = stubLocation();
			mockListPasskeys.mockResolvedValue({ data: [{ id: "pk1" }] } as never);

			await signInWithCode();
			expect(location.href).toBe("/dashboard");
		});
	});
});
