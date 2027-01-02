import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { BRANCH_DISPLAY_NAME } from "@/lib/branch-config";
import { archives, reports, validSelection, type Archive, type Report } from "@/lib/backup-options";
import { allRecords, fileReferences, selectedRecords, workbook } from "@/lib/branch-backup";
import { fileArchive } from "@/lib/backup-files";

export const maxDuration = 300;

function failure(error: string, status = 400) {
	return NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
	const auth = await requireAdmin(req);
	if (auth.errorResponse) return auth.errorResponse;
	if (req.headers.get("content-type") !== "application/json" ||
		(req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin")) {
		return failure("Use the Backup & Export page.", 403);
	}
	const body = await req.json().catch(() => null);
	const kind = body?.kind;
	if (typeof kind !== "string") return failure("Choose a download.");
	const { from, to } = body;
	const valid = (date: unknown): date is string => typeof date === "string" &&
		/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
		new Date(date).toISOString().slice(0, 10) === date;
	const range = from === undefined && to === undefined ? null : { from, to };
	if (range && (!valid(from) || !valid(to) || from > to)) return failure("Select a valid start and end date.");
	const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });

	try {
		let content: BodyInit;
		let extension = "zip";
		if (Object.hasOwn(reports, kind)) {
			extension = "xlsx";
			content = new Uint8Array(await workbook(kind as Report, range));
		} else if (kind === "all" || kind === "selected" || Object.hasOwn(archives, kind)) {
			if (kind === "selected" && (!validSelection(body.selected) || !body.selected.length)) {
				return failure("Select at least one valid report or file group.");
			}
			const { refs, entries } = kind === "all" ? await allRecords(range, req.signal)
				: kind === "selected" ? await selectedRecords(body.selected, range, req.signal)
				: { refs: await fileReferences(kind as Archive, range), entries: undefined };
			if (!refs.length && !entries?.size) return failure("No linked files for this period.", 404);
			const archive = fileArchive(kind === "selected" ? "all" : kind as Archive | "all", refs, req.signal, entries);
			if (!archive) return failure("No supported files found. Check this branch's storage settings.", 422);
			headers.set("X-Skipped-Links", String(archive.skipped));
			content = archive.stream;
		} else {
			return failure("Unknown download.");
		}
		const branch = BRANCH_DISPLAY_NAME.replace(/^branch (\d+)$/i, "B$1").replace(/[^a-z0-9_-]+/gi, "-");
		const stamp = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Karachi", hour12: false })
			.replace(" ", "_").replaceAll(":", "-");
		headers.set("Content-Disposition", `attachment; filename="${branch}_${stamp}_${kind}.${extension}"`);
		headers.set("Content-Type", extension === "zip" ? "application/zip" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
		return new Response(content, { headers });
	} catch {
		return failure("Could not prepare this download. Please retry.", 500);
	}
}
