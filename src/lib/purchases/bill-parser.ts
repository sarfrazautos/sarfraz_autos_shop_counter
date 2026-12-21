export interface ParsedBillItem {
	productName: string;
	sku: string;
	bikeModel: string;
	listPrice: number;
	discountPercent: number;
	purchaseRate: number;
	quantity: number;
	freeQuantity: number;
	lineTotal: number;
	needsReview?: boolean;
}

export interface ParsedBillResult {
	invoiceNumber?: string;
	purchaseDate?: string; // YYYY-MM-DD
	grossTotal?: number;
	discountAmount?: number;
	discountPercent?: number;
	biltyAmount?: number;
	netTotal?: number;
	remarks?: string;
	items: ParsedBillItem[];
}

const MONTHS: Record<string, string> = {
	jan: "01",
	feb: "02",
	mar: "03",
	apr: "04",
	may: "05",
	jun: "06",
	jul: "07",
	aug: "08",
	sep: "09",
	oct: "10",
	nov: "11",
	dec: "12",
};

export function normalizeParsedDate(raw: string): string | undefined {
	const cleaned = raw.trim();
	if (!cleaned) return undefined;

	// YYYY-MM-DD
	if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
		return cleaned;
	}

	// DD-MMM-YYYY or DD/MMM/YYYY (e.g. 28-Nov-2026)
	const mmmMatch = cleaned.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,9})[-/\s](\d{2,4})$/);
	if (mmmMatch) {
		const day = mmmMatch[1].padStart(2, "0");
		const mon = MONTHS[mmmMatch[2].slice(0, 3).toLowerCase()];
		let year = mmmMatch[3];
		if (year.length === 2) year = `20${year}`;
		if (mon) return `${year}-${mon}-${day}`;
	}

	// DD-MM-YYYY or DD/MM/YYYY
	const dmyMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
	if (dmyMatch) {
		const day = dmyMatch[1].padStart(2, "0");
		const mon = dmyMatch[2].padStart(2, "0");
		let year = dmyMatch[3];
		if (year.length === 2) year = `20${year}`;
		return `${year}-${mon}-${day}`;
	}

	return undefined;
}

function parseNum(val: unknown): number {
	if (typeof val === "number") return Number.isFinite(val) ? val : 0;
	const str = String(val ?? "")
		.replace(/,/g, "")
		.replace(/Rs\.?/gi, "")
		.replace(/%/g, "")
		.trim();
	const n = parseFloat(str);
	return Number.isFinite(n) ? n : 0;
}

const KNOWN_MODEL_TOKENS = /^(CD\s*-?\s*70\w*|CG\s*-?\s*125\w*|CB\s*-?\s*150\w*|UD\s*70\w*|GS\s*150\w*|YBR\w*|125[-\w]*|70[-\w]*|EURO[-\w]*|PRIDOR|DELUXE|UNIVERSAL|UNI|FIT\s*150|EV|CNG)$/i;

function extractLeadingSkuAndModel(rawDesc: string): { sku: string; productName: string; bikeModel: string } {
	let desc = rawDesc.trim();
	let sku = "";

	// Optional leading supplier part code e.g. 20-0204-01, 19-0303-01, AB-1234
	const skuMatch = desc.match(/^([A-Za-z0-9]{1,8}(?:[-/][A-Za-z0-9]{1,10})+)\s+(.+)$/);
	if (skuMatch) {
		sku = skuMatch[1].trim();
		desc = skuMatch[2].trim();
	}

	let bikeModel = "Universal";
	const tokens = desc.split(/\s+/);
	if (tokens.length > 1 && KNOWN_MODEL_TOKENS.test(tokens[tokens.length - 1])) {
		bikeModel = tokens.pop() || "Universal";
		desc = tokens.join(" ");
	}

	return { sku, productName: desc, bikeModel };
}

/**
 * Parse raw text extracted from a supplier PDF (HARR Sale Order, TST Sales Order, or similar auto-parts bills).
 */
export function parsePdfBillText(rawText: string): ParsedBillResult {
	const lines = rawText
		.split(/\r?\n/)
		.map((l) => l.replace(/\s+/g, " ").trim())
		.filter(Boolean);

	const result: ParsedBillResult = { items: [] };

	for (const line of lines) {
		if (!result.invoiceNumber) {
			const invMatch = line.match(
				/(?:SO\s*#|Order\s*(?:No\.?|#)|Invoice\s*(?:No\.?|#)|Bill\s*(?:No\.?|#))\s*[:.]?\s*([A-Za-z0-9-]+)/i
			);
			if (invMatch && !/^0+$/.test(invMatch[1])) {
				result.invoiceNumber = invMatch[1].trim();
			}
		}

		if (!result.purchaseDate) {
			const dateMatch = line.match(
				/(?:Order\s*)?Date(?:d)?\s*[:.]?\s*(\d{1,2}[-/][A-Za-z]{3,9}[-/]\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}-\d{2}-\d{2})/i
			);
			if (dateMatch) {
				result.purchaseDate = normalizeParsedDate(dateMatch[1]);
			}
		}

		if (!result.remarks) {
			const remMatch = line.match(/^Remarks\s*[:.]\s*(.+)$/i);
			if (remMatch) {
				result.remarks = remMatch[1].trim();
			}
		}

		const gTotalMatch = line.match(/^(?:G\.?\s*Total|Gross\s*Total|Sub\s*Total)\s+([\d,]+\.\d+|[\d,]+)$/i);
		if (gTotalMatch) {
			result.grossTotal = parseNum(gTotalMatch[1]);
		}

		const discMatch = line.match(/^Discount\s+([\d,]+\.\d+|[\d,]+)$/i);
		if (discMatch) {
			result.discountAmount = parseNum(discMatch[1]);
		}

		const biltyMatch = line.match(/^Bilty\s+([\d,]+\.\d+|[\d,]+)$/i);
		if (biltyMatch) {
			result.biltyAmount = parseNum(biltyMatch[1]);
		}

		const netTotalMatch = line.match(/^(?:Net\s*Total|Grand\s*Total|Total\s*Amount|Total)\s+(?:\d[\d,]*\s+)?([\d,]+\.\d+|[\d,]+)$/i);
		if (netTotalMatch) {
			result.netTotal = parseNum(netTotalMatch[1]);
		}

		// Format 1 (HARR): <sr> <name...> <model?> <buyQty> <foc> <totalQty> <rate> <amount>
		// Must have pure integers AND buyQty + foc === totalQty (prevents integer prices becoming FOC!)
		const harrMatch = line.match(
			/^(\d{1,3})\s+(.+?)\s+(\d[\d,]*)\s+(\d[\d,]*)\s+(\d[\d,]*)\s+([\d,]+\.\d+|[\d,]+)\s+([\d,]+\.\d+|[\d,]+)$/
		);
		if (
			harrMatch &&
			Math.round(parseNum(harrMatch[3])) + Math.round(parseNum(harrMatch[4])) ===
				Math.round(parseNum(harrMatch[5]))
		) {
			const { sku, productName, bikeModel } = extractLeadingSkuAndModel(harrMatch[2]);
			const buyQty = Math.round(parseNum(harrMatch[3]));
			const foc = Math.round(parseNum(harrMatch[4]));
			const rate = parseNum(harrMatch[6]);
			const amount = parseNum(harrMatch[7]);

			result.items.push({
				productName,
				sku,
				bikeModel,
				listPrice: rate,
				discountPercent: 0,
				purchaseRate: rate,
				quantity: buyQty,
				freeQuantity: foc,
				lineTotal: amount > 0 ? amount : Math.round(rate * buyQty * 100) / 100,
			});
			continue;
		}

		// Format 2 (TST Sales Order): <sr> <code?> <name...> <model?> <qty> <price> <disc%> <nRate> <amount>
		const tstMatch = line.match(
			/^(\d{1,4})\s+(.+?)\s+(\d[\d,]*)\s+([\d,]+\.\d+|[\d,]+)\s+([\d,]+\.\d+|[\d,]+)\s+([\d,]+\.\d+|[\d,]+)\s+([\d,]+\.\d+|[\d,]+)$/
		);
		if (tstMatch) {
			const { sku, productName, bikeModel } = extractLeadingSkuAndModel(tstMatch[2]);
			const qty = Math.round(parseNum(tstMatch[3]));
			const price = parseNum(tstMatch[4]);
			const discPct = parseNum(tstMatch[5]);
			const nRate = parseNum(tstMatch[6]);
			const amount = parseNum(tstMatch[7]);
			const purchaseRate =
				nRate > 0
					? nRate
					: discPct > 0
					? Number((price * (1 - discPct / 100)).toFixed(2))
					: price;

			result.items.push({
				productName,
				sku,
				bikeModel,
				listPrice: price,
				discountPercent: discPct,
				purchaseRate,
				quantity: qty,
				freeQuantity: 0,
				lineTotal: amount > 0 ? amount : Math.round(purchaseRate * qty * 100) / 100,
			});
			continue;
		}

		// Format 2b (TST Sales Order without leading Sr.): <code> <name...> <model?> <qty> <price> <disc%> <nRate> <amount>
		const tstNoSrMatch = line.match(
			/^([A-Za-z0-9]{1,8}(?:[-/][A-Za-z0-9]{1,10})+)\s+(.+?)\s+(\d[\d,]*)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+|[\d,]+)$/
		);
		if (tstNoSrMatch) {
			const sku = tstNoSrMatch[1].trim();
			const { productName, bikeModel } = extractLeadingSkuAndModel(tstNoSrMatch[2]);
			const qty = Math.round(parseNum(tstNoSrMatch[3]));
			const price = parseNum(tstNoSrMatch[4]);
			const discPct = parseNum(tstNoSrMatch[5]);
			const nRate = parseNum(tstNoSrMatch[6]);
			const amount = parseNum(tstNoSrMatch[7]);
			const purchaseRate =
				nRate > 0
					? nRate
					: discPct > 0
					? Number((price * (1 - discPct / 100)).toFixed(2))
					: price;

			result.items.push({
				productName,
				sku,
				bikeModel,
				listPrice: price,
				discountPercent: discPct,
				purchaseRate,
				quantity: qty,
				freeQuantity: 0,
				lineTotal: amount > 0 ? amount : Math.round(purchaseRate * qty * 100) / 100,
			});
			continue;
		}

		// Format 3 (4 numeric columns at end): <sr> <name...> <qty> <free> <rate> <amount>
		const fourColMatch = line.match(
			/^(\d{1,3})\s+(.+?)\s+(\d[\d,]*)\s+(\d[\d,]*)\s+([\d,]+\.\d+|[\d,]+)\s+([\d,]+\.\d+|[\d,]+)$/
		);
		if (fourColMatch) {
			const { sku, productName, bikeModel } = extractLeadingSkuAndModel(fourColMatch[2]);
			const qty = Math.round(parseNum(fourColMatch[3]));
			const free = Math.round(parseNum(fourColMatch[4]));
			const rate = parseNum(fourColMatch[5]);
			const amount = parseNum(fourColMatch[6]);

			result.items.push({
				productName,
				sku,
				bikeModel,
				listPrice: rate,
				discountPercent: 0,
				purchaseRate: rate,
				quantity: qty,
				freeQuantity: free,
				lineTotal: amount > 0 ? amount : Math.round(rate * qty * 100) / 100,
			});
			continue;
		}

		// Format 4 (3 numeric columns at end): <sr> <code?> <name...> <qty> <rate> <amount>
		const threeColMatch = line.match(
			/^(\d{1,4})\s+(.+?)\s+(\d[\d,]*)\s+([\d,]+\.\d+|[\d,]+)\s+([\d,]+\.\d+|[\d,]+)$/
		);
		if (threeColMatch) {
			const { sku, productName, bikeModel } = extractLeadingSkuAndModel(threeColMatch[2]);
			const qty = Math.round(parseNum(threeColMatch[3]));
			const rate = parseNum(threeColMatch[4]);
			const amount = parseNum(threeColMatch[5]);

			result.items.push({
				productName,
				sku,
				bikeModel,
				listPrice: rate,
				discountPercent: 0,
				purchaseRate: rate,
				quantity: qty,
				freeQuantity: 0,
				lineTotal: amount > 0 ? amount : Math.round(rate * qty * 100) / 100,
			});
			continue;
		}
	}

	// If the bill only prints G.Total and Net Total, derive the missing discount
	if (!result.discountAmount && result.grossTotal && result.netTotal) {
		const diff = result.grossTotal - result.netTotal;
		if (diff > 0) result.discountAmount = Number(diff.toFixed(2));
	}

	if (result.grossTotal && result.discountAmount && result.grossTotal > 0) {
		result.discountPercent = Number(((result.discountAmount / result.grossTotal) * 100).toFixed(2));
	}

	return result;
}

const HEADER_KEYWORDS = [
	"item",
	"product",
	"description",
	"part",
	"model",
	"bike",
	"buyqty",
	"buy qty",
	"qty",
	"quantity",
	"foc",
	"free",
	"bonus",
	"rate",
	"list",
	"price",
	"cp",
	"amount",
	"total",
	"sku",
	"code",
	"d%",
	"disc",
];

const SUMMARY_ROW_PREFIXES = [
	"g.total",
	"g total",
	"gross total",
	"grand total",
	"grand qty",
	"total ",
	"total:",
	"discount",
	"bilty",
	"net total",
	"net due",
	"previous balance",
	"cash receipt",
	"final balance",
	"debt age",
	"remarks",
	"prepared by",
	"authorized by",
	"page ",
];

/**
 * Parse a 2D matrix of rows from an Excel/CSV sheet (handles iLovePDF conversions with top metadata & bottom totals).
 */
export function parseExcelMatrix(matrix: unknown[][]): ParsedBillResult {
	const result: ParsedBillResult = { items: [] };
	if (!matrix || matrix.length === 0) return result;

	// 1. Find the header row (highest keyword match score in top 40 rows)
	let headerIdx = 0;
	let bestScore = -1;
	const scanLimit = Math.min(40, matrix.length);
	for (let r = 0; r < scanLimit; r++) {
		const row = matrix[r] || [];
		const cells = row.map((c) => String(c ?? "").toLowerCase().trim()).filter(Boolean);
		if (cells.length < 2) continue;

		let score = 0;
		for (const cell of cells) {
			if (HEADER_KEYWORDS.some((kw) => cell.includes(kw))) {
				score += 1;
			}
		}
		if (score > bestScore) {
			bestScore = score;
			headerIdx = r;
		}
	}

	// Scan metadata rows above headerIdx
	for (let r = 0; r < headerIdx; r++) {
		const joined = (matrix[r] || []).map((c) => String(c ?? "").trim()).filter(Boolean).join(" ");
		if (!joined) continue;
		if (!result.invoiceNumber) {
			const invMatch = joined.match(/(?:SO\s*#|Invoice\s*(?:No\.?|#)|Bill\s*(?:No\.?|#))\s*[:.]?\s*([A-Za-z0-9-]+)/i);
			if (invMatch && !/^0+$/.test(invMatch[1])) {
				result.invoiceNumber = invMatch[1].trim();
			}
		}
		if (!result.purchaseDate) {
			const dateMatch = joined.match(
				/Date(?:d)?\s*[:.]?\s*(\d{1,2}[-/][A-Za-z]{3,9}[-/]\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}-\d{2}-\d{2})/i
			);
			if (dateMatch) {
				result.purchaseDate = normalizeParsedDate(dateMatch[1]);
			}
		}
	}

	const headerRow = (matrix[headerIdx] || []).map((c) => String(c ?? "").toLowerCase().replace(/\s+/g, " ").trim());

	const findCol = (targets: string[], exclude: string[] = []): number => {
		// Exact match first, then includes
		for (let i = 0; i < headerRow.length; i++) {
			const h = headerRow[i];
			if (!h || exclude.some((ex) => h.includes(ex))) continue;
			if (targets.some((t) => h === t)) return i;
		}
		for (let i = 0; i < headerRow.length; i++) {
			const h = headerRow[i];
			if (!h || exclude.some((ex) => h.includes(ex))) continue;
			if (targets.some((t) => h.includes(t))) return i;
		}
		return -1;
	};

	const colName = findCol(["item name", "product name", "product", "item", "description", "part name", "name"], ["customer", "vendor"]);
	const colSku = findCol(["sku", "item code", "part no", "code"]);
	const colModel = findCol(["model", "bike", "vehicle"]);
	const colBuyQty = findCol(["buy qty", "buyqty", "billed qty", "qty", "quantity", "units"], ["total", "net", "free"]);
	const colFree = findCol(["foc", "free", "bonus", "scheme"]);
	const netRateTargets = [
		"n. rate",
		"n.rate",
		"net rate",
		"net price",
		"n rate",
		"f.rate",
		"f rate",
		"frate",
		"final rate",
		"final price",
		"net cost",
	];
	const colRate = findCol(
		["list p", "list price", "rate", "cost", "unit price", "price", "cp"],
		["n. rate", "n.rate", "net rate", "net price", "n rate", "f.rate", "f rate", "final rate", "net cost"]
	);
	const colNetRate = findCol(netRateTargets);
	const colDisc = findCol(
		["d%", "disc%", "disc %", "discount %", "discount%", "disc percent"],
		["amount", "amt", "rs", "pkr", "value"]
	);
	const colAmount = findCol(["amount", "line total", "total"], ["qty", "totalqty", "total qty"]);

	for (let r = headerIdx + 1; r < matrix.length; r++) {
		const row = matrix[r] || [];
		const nonEmpty = row.map((c) => String(c ?? "").trim()).filter(Boolean);
		if (nonEmpty.length === 0) continue;

		const rowTextLower = nonEmpty.join(" ").toLowerCase();

		// Stop/extract summary rows
		if (
			rowTextLower === "total" ||
			SUMMARY_ROW_PREFIXES.some((p) => rowTextLower.startsWith(p))
		) {
			const nums = nonEmpty
				.filter((c) => !c.trim().endsWith("%"))
				.map((c) => parseNum(c))
				.filter((n) => n > 0);
			const lastNum = nums[nums.length - 1];
			if (rowTextLower.includes("g.total") || rowTextLower.includes("gross")) {
				if (lastNum) result.grossTotal = lastNum;
			} else if (rowTextLower.startsWith("discount")) {
				if (lastNum) result.discountAmount = lastNum;
			} else if (rowTextLower.startsWith("bilty")) {
				if (lastNum) result.biltyAmount = lastNum;
			} else if (rowTextLower.startsWith("total") || rowTextLower.startsWith("net total")) {
				if (lastNum) result.netTotal = lastNum;
			} else if (rowTextLower.startsWith("remarks")) {
				result.remarks = nonEmpty.join(" ").replace(/^remarks\s*[:.]?\s*/i, "").trim();
			}
			continue;
		}

		// Skip repeated header rows from multi-page iLovePDF exports
		if (colName >= 0 && String(row[colName] ?? "").toLowerCase().trim() === headerRow[colName]) {
			continue;
		}

		const productName = colName >= 0 ? String(row[colName] ?? "").trim() : "";
		if (!productName) continue;

		const sku = colSku >= 0 ? String(row[colSku] ?? "").trim() : "";
		const bikeModel = colModel >= 0 ? String(row[colModel] ?? "").trim() || "Universal" : "Universal";
		const quantity = colBuyQty >= 0 ? Math.max(0, Math.round(parseNum(row[colBuyQty]))) : 0;
		const freeQuantity = colFree >= 0 ? Math.max(0, Math.round(parseNum(row[colFree]))) : 0;
		const listPrice = colRate >= 0 ? parseNum(row[colRate]) : 0;
		const netRate = colNetRate >= 0 ? parseNum(row[colNetRate]) : 0;
		const parsedAmount = colAmount >= 0 ? parseNum(row[colAmount]) : 0;

		// Some bills print only the line amount; recover the unit rate from it.
		const rateFromAmount =
			listPrice <= 0 && parsedAmount > 0 && quantity > 0 ? parsedAmount / quantity : 0;
		const baseRate = listPrice > 0 ? listPrice : rateFromAmount;

		let discountPercent = colDisc >= 0 ? parseNum(row[colDisc]) : 0;
		// No discount column, but the row already shows a final/charged rate
		// (e.g. "Price" + "F.Rate"): the difference *is* the line discount.
		if (discountPercent <= 0 && netRate > 0 && baseRate > 0 && netRate < baseRate) {
			discountPercent = Number((((baseRate - netRate) / baseRate) * 100).toFixed(2));
		}

		const effectiveRate =
			netRate > 0
				? netRate
				: discountPercent > 0
				? Number((baseRate * (1 - discountPercent / 100)).toFixed(2))
				: baseRate;
		const lineTotal =
			parsedAmount > 0
				? parsedAmount
				: Number((effectiveRate * quantity).toFixed(2));

		result.items.push({
			productName,
			sku,
			bikeModel,
			listPrice: Number(baseRate.toFixed(2)),
			discountPercent,
			purchaseRate: effectiveRate,
			quantity,
			freeQuantity,
			lineTotal,
			needsReview: quantity <= 0 || baseRate <= 0,
		});
	}

	// Bills exported from a PDF often keep the totals block inside one multi-line
	// cell, e.g. "Gross Amount 1,228,841.86\nDiscount 147,461.00\nNet Amount 1,081,380.86".
	// Read those lines explicitly so the printed totals are never lost.
	for (const row of matrix) {
		for (const cell of row || []) {
			const text = String(cell ?? "");
			if (!/gross|total|discount|net|bilty/i.test(text)) continue;
			for (const rawLine of text.split(/\r?\n/)) {
				const line = rawLine.trim();
				if (!line) continue;
				const amountMatch = line.match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*$/);
				if (!amountMatch) continue;
				const value = Number(amountMatch[1].replace(/,/g, ""));
				if (!Number.isFinite(value) || value <= 0) continue;

				if (/^(?:g\.?\s*total|gross)/i.test(line)) {
					if (result.grossTotal === undefined) result.grossTotal = value;
				} else if (/^(?:discount|less\b|bill discount)/i.test(line)) {
					if (result.discountAmount === undefined) result.discountAmount = value;
				} else if (/^(?:net|total\b)/i.test(line)) {
					if (result.netTotal === undefined) result.netTotal = value;
				} else if (/^bilty/i.test(line)) {
					if (result.biltyAmount === undefined) result.biltyAmount = value;
				}
			}
		}
	}

	// If the bill only prints G.Total and Net Total, derive the missing discount
	if (!result.discountAmount && result.grossTotal && result.netTotal) {
		const diff = result.grossTotal - result.netTotal;
		if (diff > 0) result.discountAmount = Number(diff.toFixed(2));
	}

	if (result.grossTotal && result.discountAmount && result.grossTotal > 0) {
		result.discountPercent = Number(((result.discountAmount / result.grossTotal) * 100).toFixed(2));
	}

	return result;
}
