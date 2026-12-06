import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@/db";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret || secret.trim().length < 16) {
	throw new Error("BETTER_AUTH_SECRET environment variable is required and must be at least 16 characters.");
}

const baseURL = process.env.BETTER_AUTH_URL || "http://localhost:3000";

export const auth = betterAuth({
	database: drizzleAdapter(db, {
		provider: "pg",
	}),
	emailAndPassword: {
		enabled: true,
		disableSignUp: true,
	},
	secret,
	baseURL,
	trustedOrigins: [baseURL],
});
