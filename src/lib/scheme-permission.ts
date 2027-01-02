export const SCHEME_OVERRIDE = "manual-scheme-override";
export const GROUP_OVERRIDE = "group-discount-override";
export const VIEW_POINTS = "view-reward-points";
export const counterOptions = [SCHEME_OVERRIDE, GROUP_OVERRIDE, VIEW_POINTS] as const;
export function isCounterOption(key:string) {
	return counterOptions.some(option => option === key);
}

export function counterAccess(user: {userType:string; allowedPages?:string[]}, option:typeof counterOptions[number]) {
	return user.userType === "admin" || (user.userType === "staff" &&
		!!user.allowedPages?.includes("counter") && user.allowedPages.includes(option));
}

export function canOverrideScheme(user?: { userType: string; allowedPages?: string[] }) {
	return !!user && counterAccess(user, SCHEME_OVERRIDE);
}
