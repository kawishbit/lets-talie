import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { getAuthenticatorName, passkey } from "@better-auth/passkey";
import { db } from "@db/database";
import * as schema from "@db/schema";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { admin } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { demoLogin } from "./demo-auth";
import { renderPasswordlessEmail } from "./emails";
import { sendMail } from "./mailer";
import { passwordlessBundle } from "./passwordless";

const demoModeEnabled = process.env.PUBLIC_DEMO_MODE === "true";

/**
 * Refuse passkey sign-in for soft-deleted users. Banned users are already
 * rejected by the admin plugin's session hook, but `deletedAt` is app-owned.
 */
async function assertPasskeyOwnerActive(credentialID: string) {
	const [row] = await db
		.select({ deletedAt: schema.user.deletedAt })
		.from(schema.passkey)
		.innerJoin(schema.user, eq(schema.passkey.userId, schema.user.id))
		.where(eq(schema.passkey.credentialID, credentialID))
		.limit(1);
	if (!row || row.deletedAt) {
		throw new APIError("UNAUTHORIZED", {
			message: "This account is no longer active.",
		});
	}
}

export const auth = betterAuth({
	appName: "lets-talie",
	database: drizzleAdapter(db, {
		provider: "pg",
		schema,
	}),
	// Emit UUIDs for id columns so they match the native `uuid` type in the schema.
	// NB: must be a function, not the "uuid" string. With the Drizzle adapter
	// (supportsUUIDs = true), `generateId: "uuid"` makes Better Auth omit the id
	// and expect the DB to default it — but our uuid PKs have no default, so
	// inserts fail with a NOT NULL violation. A function forces Better Auth to
	// generate the id in code, matching how the app tables create ids.
	advanced: {
		database: {
			generateId: () => crypto.randomUUID(),
		},
	},
	user: {
		additionalFields: {
			accountBalance: {
				type: "string",
				defaultValue: "0.00",
			},
		},
	},
	plugins: [
		admin(),
		passkey({
			rpName: "lets-talie",
			// The RP ID must be the bare hostname the app (and installed PWA) is
			// served from. Defaults to the hostname of BETTER_AUTH_URL; override
			// only to share passkeys across subdomains (e.g. "example.com").
			rpID: process.env.PASSKEY_RP_ID || undefined,
			authenticatorSelection: {
				// Discoverable credentials are what make "Sign in with a passkey"
				// and autofill work without typing an email first. 1Password,
				// iCloud Keychain, Google Password Manager and Windows Hello all
				// create them. No `authenticatorAttachment`, so the browser offers
				// every provider — "platform" can hide 1Password and security keys.
				residentKey: "required",
				userVerification: "preferred",
			},
			registration: {
				// Label new passkeys by provider ("1Password", "iCloud Keychain", …)
				// when the client did not name them. Apple zeroes the AAGUID, so
				// those fall back to a generic label.
				afterVerification: ({ verification }) => ({
					name:
						getAuthenticatorName(verification.registrationInfo?.aaguid) ??
						"Passkey",
				}),
			},
			authentication: {
				afterVerification: ({ clientData }) =>
					assertPasskeyOwnerActive(clientData.id),
			},
		}),
		demoLogin({
			enabled: demoModeEnabled,
			userEmail: process.env.DEMO_USER_EMAIL,
		}),
		passwordlessBundle({
			disableSignUp: true,
			sendEmail: async ({
				to,
				otp,
				magicLinkUrl,
				expiresInSeconds,
				appName,
			}) => {
				await sendMail({
					to,
					subject: `Sign in to ${appName}`,
					html: renderPasswordlessEmail({
						otp,
						magicLinkUrl,
						expiresInSeconds,
						appName,
					}),
				});
			},
		}),
	],
});
