import { db } from "@db/database";
import { user } from "@db/schema";
import type { CDPSession, Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { clearInbox, waitForLoginEmail } from "../helpers/mail";
import { expect, seedUser, test } from "./fixtures";

// E2E: real WebAuthn ceremonies against the running server, using Chromium's
// CDP virtual authenticator in place of 1Password / iCloud Keychain / Windows
// Hello. It behaves like a synced, discoverable-credential provider: no UI,
// user presence + verification auto-approved.

async function addVirtualAuthenticator(page: Page): Promise<CDPSession> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("WebAuthn.enable");
	await cdp.send("WebAuthn.addVirtualAuthenticator", {
		options: {
			protocol: "ctap2",
			transport: "internal",
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true,
		},
	});
	return cdp;
}

async function signInWithCode(page: Page, email: string) {
	await clearInbox();
	await page.goto("/login");
	await page.locator("#email").fill(email);
	await page.getByRole("button", { name: "Send login code" }).click();
	await expect(page.getByText("Check your inbox")).toBeVisible();
	const { otp } = await waitForLoginEmail(email);
	await page.locator("#otp").fill(otp);
	await page.getByRole("button", { name: "Sign in" }).click();
}

test("register a passkey after a code sign-in, then sign in with it", async ({
	page,
	context,
}) => {
	const { email } = await seedUser({ email: "e2e-passkey@test.dev" });
	await addVirtualAuthenticator(page);

	// 1. Email-code sign-in → one-time offer → register.
	await signInWithCode(page, email);
	await expect(page.getByText("Skip the code next time")).toBeVisible();
	await page.getByRole("button", { name: "Add a passkey" }).click();
	await page.waitForURL("/dashboard");

	// 2. It shows up on the account page.
	await page.goto("/account");
	await expect(page.getByRole("heading", { name: "Passkeys" })).toBeVisible();
	await expect(page.getByText(/This device only|Synced/)).toHaveCount(1);

	// 3. Sign out, then sign back in with the passkey alone (no email typed —
	//    proves the credential is discoverable).
	await context.clearCookies();
	await page.goto("/login");
	await page.getByRole("button", { name: "Sign in with a passkey" }).click();
	await page.waitForURL("/dashboard");
	await expect(page.getByText("Your balance")).toBeVisible();
});

test("passkeys can be renamed and removed from the account page", async ({
	page,
}) => {
	const { email } = await seedUser({ email: "e2e-passkey-manage@test.dev" });
	await addVirtualAuthenticator(page);
	await signInWithCode(page, email);
	await page.getByRole("button", { name: "Not now" }).click();
	await page.waitForURL("/dashboard");

	await page.goto("/account");
	await expect(page.getByText("No passkeys yet.")).toBeVisible();
	await page.getByRole("button", { name: "Add a passkey" }).click();
	await expect(page.getByText("Passkey added.")).toBeVisible();

	await page.getByRole("button", { name: /^Rename/ }).click();
	await page.getByLabel("Passkey name").fill("Work laptop");
	await page.getByRole("button", { name: "Save name" }).click();
	await expect(page.getByText("Work laptop")).toBeVisible();

	page.once("dialog", (d) => d.accept());
	await page.getByRole("button", { name: "Remove Work laptop" }).click();
	await expect(page.getByText("No passkeys yet.")).toBeVisible();
});

test("a deleted user cannot sign in with their passkey", async ({
	page,
	context,
}) => {
	const { id, email } = await seedUser({ email: "e2e-passkey-del@test.dev" });
	await addVirtualAuthenticator(page);
	await signInWithCode(page, email);
	await page.getByRole("button", { name: "Add a passkey" }).click();
	await page.waitForURL("/dashboard");

	await db.update(user).set({ deletedAt: new Date() }).where(eq(user.id, id));

	await context.clearCookies();
	await page.goto("/login");
	await page.getByRole("button", { name: "Sign in with a passkey" }).click();
	await expect(
		page.getByText("This account is no longer active."),
	).toBeVisible();
	await expect(page).toHaveURL(/\/login$/);
});
