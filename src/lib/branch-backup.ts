import { sql } from "drizzle-orm";
import * as XLSX from "xlsx";
import { getTxDb } from "@/db";
import { exportRewards } from "./orders/rewards";
import { BRANCH_DISPLAY_NAME } from "./branch-config";
import { reports, type Archive, type Report, type Option } from "./backup-options";

const sheets: Record<Report, string[]> = {
	customers: ["customers", "customer_ledger_transactions"],
	groups: ["product_groups", "product_group_assignments", "order_group_discounts", "order_product_rewards"],
	vendors: ["vendors", "vendor_ledger_transactions"],
	sales: ["orders", "order_items", "order_group_discounts", "order_product_rewards", "sale_returns", "sale_return_items", "claim_items"],
	purchases: ["purchases", "purchase_items"],
	banking: ["bank_accounts", "bank_transactions"],
	cash: ["cash_register_sessions", "cash_register_entries", "cash_register_closing_history"],
	inventory: ["products", "product_groups", "product_group_assignments", "inventory_batches", "inventory_movements", "product_branch_stock", "product_price_history", "trade_schemes", "stock_transfers", "stock_transfer_items"],
	couriers: ["couriers", "courier_ledger_transactions", "courier_payment_allocations"],
	attendance: ["team_members", "attendance_records"],
};

const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
const tableName = (name: string) => sql`public.${sql.identifier(name)}`;


export type DateRange = { from: string; to: string } | null;
type Tx = Parameters<Parameters<ReturnType<typeof getTxDb>["transaction"]>[0]>[0];
type Column = { table_name: string; column_name: string; data_type: string };

const businessDates: Record<string, string> = {
	customer_ledger_transactions: "transaction_date", vendor_ledger_transactions: "transaction_date",
	bank_transactions: "transaction_date", courier_ledger_transactions: "transaction_date",
	branch_settlement_transactions: "transaction_date", purchases: "purchase_date",
	sale_returns: "return_date", claim_items: "claim_date", stock_transfers: "transfer_date",
	attendance_records: "attendance_date", team_members: "joined_date",
	cash_register_sessions: "register_date", cash_register_closing_history: "register_date",
	product_branch_stock: "updated_at", branch_nodes: "last_sync_time", inventory_batches: "received_at",
	rider_location_logs: "recorded_at", financial_audit_logs: "recorded_at",
};
const parents: Record<string, [string, string]> = {
	order_items: ["orders", "order_id"], purchase_items: ["purchases", "purchase_id"],
	order_group_discounts: ["orders", "order_id"],
	order_product_rewards: ["orders", "order_id"],
	sale_return_items: ["sale_returns", "return_id"], stock_transfer_items: ["stock_transfers", "transfer_id"],
	cash_register_entries: ["cash_register_sessions", "session_id"],
	courier_payment_allocations: ["courier_ledger_transactions", "settlement_id"],
};
const accounts: Record<string, [string, string][]> = {
	customers: [["customer_ledger_transactions", "customer_id"], ["orders", "customer_id"]],
	vendors: [["vendor_ledger_transactions", "vendor_id"], ["purchases", "vendor_id"]],
	bank_accounts: [["bank_transactions", "bank_account_id"]],
	couriers: [["courier_ledger_transactions", "courier_id"]],
	team_members: [["attendance_records", "employee_id"]],
	products: [["product_price_history", "product_id"], ["product_branch_stock", "product_id"]],
};

function where(name: string, range: DateRange) {
	if (!range || name === "product_groups") return sql.empty();
	function within(table: string) {
		const field = businessDates[table] || "created_at";
		const id = sql.identifier(field);
		if (field === "register_date" || field === "attendance_date") {
			return sql`${id} BETWEEN ${range!.from} AND ${range!.to}`;
		}
		return sql`${id} >= (${range!.from}::date - interval '5 hours')
			AND ${id} < (${range!.to}::date + interval '19 hours')`;
	}
	const parent = parents[name];
	if (parent) {
		const [table, fk] = parent;
		return sql` WHERE ${sql.identifier(fk)} IN (SELECT id FROM ${tableName(table)} WHERE ${within(table)})`;
	}
	const conditions = [within(name)];
	if (name === "products") conditions.push(within("product_branch_stock"));
	for (const [related, fk] of accounts[name] || []) {
		conditions.push(sql`id IN (SELECT ${sql.identifier(fk)} FROM ${tableName(related)} WHERE ${within(related)})`);
	}
	return sql` WHERE ${sql.join(conditions, sql` OR `)}`;
}


const privateTables = new Set(["account", "session", "verification", "rider_device_tokens", "idempotency_keys", "demo_users"]);
const sensitive = /password|token|secret|credential/i;

async function schema(tx: Tx) {
	const result = await tx.execute<Column>(sql`
		SELECT c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable, c.numeric_precision, c.numeric_scale
		FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
		WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
		ORDER BY c.table_name, c.ordinal_position`);
	return result.rows.filter(c => !privateTables.has(c.table_name) && !sensitive.test(c.column_name));
}

async function readSheets(tx: Tx, kind: Report, range: DateRange, columns: Column[]) {
	const book = XLSX.utils.book_new();
	if (kind === "groups") {
		const rewards = await exportRewards(tx, range);
		const rows = rewards.rows.map(r => [r.day,r.invoice,r.customer_id,r.customer_name,r.code,r.name,
			Number(r.gross),Number(r.discount),Number(r.refunded),Number(r.net),Number(r.rate),Number(r.points)]);
		const sheet = XLSX.utils.aoa_to_sheet([
			["Invoice date","Invoice","Customer ID","Customer","Group","Group name","Gross","Discount","Returns","Net sales","Reward %","Points"],
			...rows
		]);
		sheet["!cols"] = [18,20,20,32,12,24,16,16,16,16,14,14].map(wch => ({wch}));
		sheet["!autofilter"] = {ref:sheet["!ref"]!};
		XLSX.utils.book_append_sheet(book, sheet, "Customer points");
	}
	for (const name of sheets[kind]) {
		const fields = columns.filter(c => c.table_name === name);
		if (!fields.length && kind !== "groups" && sheets.groups.includes(name)) continue;
		if (!fields.length) throw new Error("Missing sheet");
		const rows = await tx.execute(sql`SELECT * FROM ${tableName(name)}${where(name, range)}`);
		const values = rows.rows.map(row => fields.map(({ column_name, data_type }) => {
			const value = row[column_name];
			if (value == null) return null;
			if (value instanceof Date) return value.toISOString();
			if (typeof value === "object") return JSON.stringify(value);
			if (data_type === "numeric" && String(value).replace(/\D/g, "").length <= 15) return Number(value);
			return value;
		}));
		const headers = fields.map(c => c.column_name.replaceAll("_", " ").replace(/^./, l => l.toUpperCase()));
		const sheet = XLSX.utils.aoa_to_sheet([headers, ...values]);
		sheet["!cols"] = headers.map(header => ({ wch: Math.max(18, header.length + 3) }));
		if (sheet["!ref"]) sheet["!autofilter"] = { ref: sheet["!ref"] };
		XLSX.utils.book_append_sheet(book, sheet, name.replaceAll("_", " "));
	}
	return XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
}

export function workbook(kind: Report, range: DateRange) {
	return getTxDb().transaction(async tx => readSheets(tx, kind, range, await schema(tx)), snapshot);
}

const sources: Record<Archive, [string, string][]> = {
	images: [["products", "image_url"]],
	slips: [["orders", "payment_proof_url"], ["customer_ledger_transactions", "proof_url"], ["vendor_ledger_transactions", "proof_attachment_url"]],
	bills: [["purchases", "bill_attachment_url"]],
};

async function linked(tx: Tx, kind: Archive | "all", range: DateRange) {
	const fields = kind === "all" ? Object.values(sources).flat() : sources[kind];
	const queries = fields.map(([table, column]) =>
		sql`SELECT ${sql.identifier(column)} AS url FROM ${tableName(table)}${where(table, range)}`);
	const refs = await tx.execute<{ url: string | null }>(sql.join(queries, sql` UNION `));
	return refs.rows.flatMap(({ url }) => url && url !== "/logo.png" ? [url] : []);
}

export function fileReferences(kind: Archive, range: DateRange) {
	return getTxDb().transaction(tx => linked(tx, kind, range), snapshot);
}

export function selectedRecords(options: Option[], range: DateRange, signal: AbortSignal) {
	return getTxDb().transaction(async tx => {
		const entries = new Map<string, Uint8Array>();
		const refs = new Set<string>();
		let columns: Column[] | undefined;
		for (const kind of options) {
			signal.throwIfAborted();
			if (Object.hasOwn(reports, kind)) {
				columns ??= await schema(tx);
				entries.set("reports/" + kind + ".xlsx", await readSheets(tx, kind as Report, range, columns));
			} else {
				for (const url of await linked(tx, kind as Archive, range)) refs.add(url);
			}
		}
		return { entries, refs: [...refs] };
	}, snapshot);
}

export function allRecords(range: DateRange, signal: AbortSignal) {
	return getTxDb().transaction(async tx => {
		const columns = await schema(tx);
		const entries = new Map<string, Uint8Array>();
		const tables: { name: string; rows: number }[] = [];
		for (const name of new Set(columns.map(c => c.table_name))) {
			signal.throwIfAborted();
			if (!/^\w+$/.test(name)) throw new Error("Unsupported table name");
			const fields = columns.filter(c => c.table_name === name).map(c => sql.identifier(c.column_name));
			const result = await tx.execute<{ data: string }>(sql`
				SELECT row_to_json(r)::text AS data FROM
				(SELECT ${sql.join(fields, sql`, `)} FROM ${tableName(name)}${where(name, range)}) r`);
			tables.push({ name, rows: result.rows.length });
			entries.set("tables/" + name + ".json", Buffer.from("[" + result.rows.map(r => r.data).join(",\n") + "]"));
		}
		for (const kind of Object.keys(reports) as Report[]) {
			signal.throwIfAborted();
			if (kind === "groups" && !sheets.groups.every(name => columns.some(c => c.table_name === name))) continue;
			entries.set("reports/" + kind + ".xlsx", await readSheets(tx, kind, range, columns));
		}
		const manifest = {
			branch: BRANCH_DISPLAY_NAME, created: new Date().toISOString(), range, timezone: "Asia/Karachi",
			notes: "Business records only. No login credentials or sessions. Account and stock balances are current.",
			tables, columns,
		};
		entries.set("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2)));
		return { entries, refs: await linked(tx, "all", range) };
	}, snapshot);
}
