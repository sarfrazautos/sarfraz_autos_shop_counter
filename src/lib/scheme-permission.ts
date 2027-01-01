export const SCHEME_OVERRIDE = "manual-scheme-override";

export function canOverrideScheme(user?: { userType: string; allowedPages?: string[] }) {
	return user?.userType === "admin" || Boolean(
		user?.userType === "staff" &&
		user.allowedPages?.includes("counter") &&
		user.allowedPages.includes(SCHEME_OVERRIDE)
	);
}
