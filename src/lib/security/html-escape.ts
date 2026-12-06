const HTML_ESCAPE_MAP: Record<string, string> = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	'"': "&quot;",
	"'": "&#39;",
	"`": "&#96;",
};

/**
 * Escapes untrusted / database strings before interpolating into HTML print documents.
 */
export function escapeHtml(value: unknown): string {
	if (value === null || value === undefined) return "";
	return String(value).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}
