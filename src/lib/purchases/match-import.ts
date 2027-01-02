import { db } from "@/db"
import { products } from "@/schema"
import { desc, inArray, sql } from "drizzle-orm"

export type ImportProduct = Pick<typeof products.$inferSelect,"id"|"sku"|"name"|"bikeModel"|"isFixedRate">
type BillLine = { productName: string; sku?: string }

const MATCH_STOP_WORDS = new Set([
	"crown",
	"set",
	"kit",
	"pcs",
	"pc",
	"with",
	"for",
	"and",
	"the",
	"of",
	"new",
	"honda",
	"yamaha",
	"suzuki",
	"tvs",
	"universal",
	"uni",
	"type",
	"model",
	"auto",
	"parts",
	"spare",
	"genuine",
	"oem",
	"no",
	"crlf",
]);

function normalizePartName(value: string): string {
	return value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

function significantTokens(value: string): string[] {
	return normalizePartName(value)
		.split(" ")
		.filter((t) => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
}

/**
 * Match a bill line to a catalog product.
 *
 * Only exact SKU / exact name, or a *full* token containment in one direction is accepted.
 * This stops two different parts (e.g. clutch plate vs pressure plate) from silently
 * being linked to the same catalog product - which used to overwrite one cost price with
 * the other item's rate.
 */
function matchCatalogProduct(
	item: { productName: string; sku?: string; bikeModel?: string },
	catalog: ImportProduct[]
): ImportProduct | undefined {
	if (!catalog || catalog.length === 0) return undefined;
	const skuClean = (item.sku || "").trim().toLowerCase();
	if (skuClean) {
		const bySku = catalog.find((p) => p.sku.toLowerCase() === skuClean);
		if (bySku) return bySku;
	}

	const nameClean = normalizePartName(item.productName || "");
	if (!nameClean) return undefined;

	const exactName = catalog.find((p) => normalizePartName(p.name) === nameClean);
	if (exactName) return exactName;

	const itemTokens = significantTokens(item.productName || "");
	if (itemTokens.length === 0) return undefined;

	let bestMatch: ImportProduct | undefined;
	let bestScore = 0;

	for (const p of catalog) {
		const productTokens = significantTokens(`${p.name} ${p.bikeModel || ""}`);
		if (productTokens.length === 0) continue;

		const everyItemWordOnProduct = itemTokens.every((t) => productTokens.includes(t));
		const everyProductWordOnBill =
			productTokens.length >= 2 && productTokens.every((t) => itemTokens.includes(t));

		if (!everyItemWordOnProduct && !everyProductWordOnBill) continue;

		const score = itemTokens.filter((t) => productTokens.includes(t)).length;
		if (score > bestScore) {
			bestScore = score;
			bestMatch = p;
		}
	}

	return bestScore > 0 ? bestMatch : undefined;
}


export async function matchImport(items: BillLine[]) {
  const columns = { id: products.id, sku: products.sku, name: products.name,
    bikeModel: products.bikeModel, isFixedRate: products.isFixedRate }
  const skus = [...new Set(items.map(i=>i.sku?.trim().toLowerCase()).filter((s): s is string=>!!s))]
  const byCode = new Map<string,ImportProduct>()
  for(let i=0;i<skus.length;i+=100) {
    const rows = await db.select(columns).from(products)
      .where(inArray(sql`lower(${products.sku})`,skus.slice(i,i+100)))
      .orderBy(desc(products.isPinned),desc(products.createdAt),products.id)
    for(const row of rows) if(!byCode.has(row.sku.toLowerCase())) byCode.set(row.sku.toLowerCase(),row)
  }
  const matches = items.map(i=>byCode.get(i.sku?.trim().toLowerCase() ?? ""))
  const missing = items.flatMap((item,i)=>matches[i] ? [] : [{item,i}])
  if(!missing.length) return matches
  const words = [...new Set(missing.flatMap(({item})=>normalizePartName(item.productName || "").split(" ").filter(Boolean)))]
  if(!words.length) return matches
  const related = sql`regexp_split_to_array(lower(${products.name}||' '||${products.bikeModel}), '[^a-z0-9]+') && string_to_array(${words.join(" ")},' ')`
  for(let offset=0; ; offset+=250) {
    const rows: ImportProduct[] = await db.select(columns).from(products)
      .where(related).orderBy(desc(products.isPinned),desc(products.createdAt),products.id).limit(250).offset(offset)
    for(const {item,i} of missing) {
      const previous = matches[i]
      matches[i] = matchCatalogProduct(item, previous ? [previous,...rows] : rows)
    }
    if(rows.length<250) return matches
  }
}
