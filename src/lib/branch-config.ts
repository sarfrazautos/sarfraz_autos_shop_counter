const rawBranchEnv = (process.env.NEXT_PUBLIC_BRANCH_NAME || "").trim();

function formatBranchName(raw: string): string {
	if (!raw) return "";
	return raw
		.replace(/[-_]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.split(" ")
		.map((part) => {
			if (!part) return part;
			// Preserve all-caps acronyms like DHA or HQ
			if (part.length <= 4 && part === part.toUpperCase()) return part;
			return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
		})
		.join(" ");
}

export const RAW_BRANCH_NAME = rawBranchEnv;
export const HAS_BRANCH_NAME_ENV = rawBranchEnv.length > 0;
export const BRANCH_LABEL = formatBranchName(rawBranchEnv);
export const BRANCH_DISPLAY_NAME = BRANCH_LABEL || "Main Branch";

// Each deployment uses one local storage key. Transfer labels identify separate shops.
export const SHOP_LABEL = rawBranchEnv.toLowerCase() === "branch-1" ? "Branch 1 (Saddar)" : BRANCH_DISPLAY_NAME;
export function isLocalShop(label: string) {
	const normalize = (value: string) => value.trim().toLowerCase().replace(/[-_ ]+/g, " ");
	return [BRANCH_DISPLAY_NAME, SHOP_LABEL].some(name => normalize(name) === normalize(label));
}

export const BRAND_NAME = "Sarfraz Autos";
export const BRAND_NAME_UPPER = "SARFRAZ AUTOS";
export const BRAND_NAME_WITH_BRANCH = BRANCH_LABEL
	? `${BRAND_NAME} — ${BRANCH_LABEL}`
	: BRAND_NAME;
export const BRAND_HEADER_WITH_BRANCH = BRANCH_LABEL
	? `${BRAND_NAME_UPPER} — ${BRANCH_LABEL.toUpperCase()}`
	: BRAND_NAME_UPPER;

export function resolveBranchLabel(fallback?: string | null): string {
	if (BRANCH_LABEL) return BRANCH_LABEL;
	return fallback?.trim() || "Main Branch";
}
