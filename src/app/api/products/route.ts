import { catalogGroups, groupsReady } from "@/lib/orders/group-storage";
import crypto from 'node:crypto';
import { assignGroup, currentGroup } from '@/lib/product-groups';
import { requireAdmin, requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db, getTxDb } from '@/db';
import { products, tradeSchemes } from '@/schema';
import { inArray, sql, and, eq, ilike, desc } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['counter', 'orders', 'sale-returns']);
    if (authCheck.errorResponse) return authCheck.errorResponse;
    const isAdmin = authCheck.user.userType === 'admin';

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const isAll = searchParams.get('all') === 'true';
    const limitParam = searchParams.get('limit');
    const pageSize = isAll ? 5000 : (limitParam ? Math.max(1, parseInt(limitParam, 10)) : 12);
    const offset = isAll ? 0 : (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim();
    const category = searchParams.get('category');
    const bikeModel = searchParams.get('bikeModel');
    const status = searchParams.get('status');

    const conditions = [];
    const group = isAdmin ? searchParams.get("group") : null;
    const groupCode = currentGroup(sql`${products.id}`);
    if (group && group !== "all") conditions.push(group === "none" ? sql`${groupCode} is null` : sql`${groupCode} = ${group}`);

    if (isAdmin && searchParams.has('facets')) {
      const [categories, models] = await Promise.all([
        db.selectDistinct({ value: products.category }).from(products).orderBy(products.category),
        db.selectDistinct({ value: products.bikeModel }).from(products).orderBy(products.bikeModel),
      ]);
      return NextResponse.json({ categories: categories.map(c => c.value).filter(Boolean), models: models.map(m => m.value).filter(Boolean) });
    }
    const ids = searchParams.getAll('id');
    const skus = searchParams.getAll('sku');
    if (ids.length) conditions.push(inArray(products.id, ids));
    if (skus.length) conditions.push(inArray(sql`lower(trim(${products.sku}))`, skus.map(s => s.trim().toLowerCase())));
    const pricing = isAdmin && searchParams.has("pricing");
    if (pricing) {
      const brand = searchParams.get("brand");
      const type = searchParams.get("type");
      if (brand && brand !== "all") conditions.push(sql`strpos(lower(${products.name}),lower(${brand}))>0`);
      if (type && type !== "all") conditions.push(inArray(products.listingType,[type,"Both"]));
      for (const key of ["min","max"]) {
        const price = searchParams.get(key);
        if (price && Number.isFinite(Number(price))) conditions.push(key==="min"
          ? sql`${products.wholesalePrice} >= ${price}::numeric` : sql`${products.wholesalePrice} <= ${price}::numeric`);
      }
      if (search) conditions.push(sql`strpos(lower(concat_ws(chr(10),${products.name},${products.sku},${products.bikeModel},${products.category})),lower(${search}))>0`);
    } else if (search) {
      const tokens = search.split(/\s+/).filter(Boolean);
      if (tokens.length > 0) {
        const tokenConditions = tokens.map(
          (t) =>
            sql`(${products.name} ILIKE ${`%${t}%`} OR ${products.sku} ILIKE ${`%${t}%`} OR ${products.bikeModel} ILIKE ${`%${t}%`})`
        );
        conditions.push(and(...tokenConditions));
      }
    }

    if (category && category !== 'all' && category !== 'All') {
      conditions.push(eq(products.category, category));
    }

    if (bikeModel && bikeModel !== 'all' && bikeModel !== 'All' && bikeModel !== 'All Models') {
      conditions.push(eq(products.bikeModel, bikeModel));
    }

    const shopQuantity = products.totalStock;

    if (status && status !== 'all' && status !== 'All') {
        if (status === 'Out of Stock') {
          conditions.push(sql`${shopQuantity} <= 0`);
        } else if (status === 'Low Stock') {
          conditions.push(sql`${shopQuantity} > 0 AND ${shopQuantity} <= ${products.lowStockThreshold}`);
        } else if (status === 'In Stock') {
          conditions.push(sql`${shopQuantity} > ${products.lowStockThreshold}`);
        }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // 1. Catalog-wide aggregates for the stats cards (respects active filters including branchId)
    const statsResult = await db
      .select({
        totalCount: sql<number>`count(*)`,
        totalUnits: sql<number>`coalesce(sum(${shopQuantity}), 0)`,
        lowStockCount: sql<number>`count(*) filter (where ${shopQuantity} <= ${products.lowStockThreshold})`,
        totalValue: sql<number>`coalesce(sum(${products.wholesalePrice} * ${shopQuantity}), 0)`,
      })
      .from(products)
      .where(whereClause);

    const stats = {
      totalCount: Number(statsResult[0]?.totalCount || 0),
      totalUnits: Number(statsResult[0]?.totalUnits || 0),
      lowStockCount: Number(statsResult[0]?.lowStockCount || 0),
      totalValue: Number(statsResult[0]?.totalValue || 0),
    };

    const totalCount = stats.totalCount;
    const totalPages = Math.ceil(totalCount / pageSize);

    const searchPhrase = search ? `%${search}%` : null;
    const soldVolumeExpr = sql`COALESCE((SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.product_id = ${products.id}), 0)`;
    const searchOrder = searchPhrase
      ? [
          desc(products.isPinned),
          sql`CASE
            WHEN ${products.sku} ILIKE ${search} OR ${products.name} ILIKE ${search} THEN 0
            WHEN ${products.name} ILIKE ${`${search}%`} OR ${products.sku} ILIKE ${`${search}%`} THEN 1
            WHEN ${products.name} ILIKE ${searchPhrase} OR ${products.sku} ILIKE ${searchPhrase} THEN 2
            ELSE 3
          END`,
          sql`CASE
            WHEN ${products.bikeModel} ILIKE '%CD70%' OR ${products.bikeModel} ILIKE '%CD 70%' OR ${products.name} ILIKE '%CD70%' THEN 0
            WHEN ${products.bikeModel} ILIKE '%CG125%' OR ${products.bikeModel} ILIKE '%CG 125%' OR ${products.name} ILIKE '%CG125%' THEN 1
            ELSE 2
          END`,
          desc(soldVolumeExpr),
          products.name,
        ]
      : [desc(products.isPinned), desc(products.createdAt)];

    // 2. Fetch items for current page with branch stocks, ranked by name/SKU relevance when searching
    const productRows = await db.query.products.findMany({
      where: whereClause,
      limit: pageSize,
      offset: offset,
      orderBy: [...searchOrder, products.id],
      with: {
        tradeSchemes: {
          where: eq(tradeSchemes.status, 'Active'),
        },
      },
    });

    const codes = new Map(group && productRows.length ? (await db.execute<{id:string;code:string|null}>(sql`
      select id,${groupCode} as code from products where ${inArray(products.id,productRows.map(p=>p.id))}`)).rows.map(p=>[p.id,p.code]) : []);
    // Format for frontend
    const counter = searchParams.has("counterGroups") && productRows.length && await groupsReady(db)
      ? await catalogGroups(db, productRows.map(p => p.id)) : null;
    const formatted = productRows.map((p) => {

      const activeScheme = p.tradeSchemes?.[0]
        ? {
            id: p.tradeSchemes[0].id,
            title: p.tradeSchemes[0].title,
            schemeType: p.tradeSchemes[0].schemeType as 'buy_x_get_y' | 'net_rate',
            buyQuantity: p.tradeSchemes[0].buyQuantity,
            freeQuantity: p.tradeSchemes[0].freeQuantity,
            netSchemeRate: p.tradeSchemes[0].netSchemeRate ? Number(p.tradeSchemes[0].netSchemeRate) : null,
            applicableTier: p.tradeSchemes[0].applicableTier,
            status: p.tradeSchemes[0].status,
          }
        : null;


      return {
        id: p.id,
        sku: p.sku,
        ...(counter ? {offerGroup: counter.get(p.id) ?? null} : {}),
        ...(group ? {groupCode:codes.get(p.id) ?? "none"} : {}),
        name: p.name,
        brand: p.brand,
        category: p.category,
        type: p.listingType,
        bikeModel: p.bikeModel,
        price: Number(p.wholesalePrice),
        ...(isAdmin ? { costPrice: Number(p.costPrice) } : {}),
        retailPrice: Number(p.retailPrice),
        totalStock: p.totalStock,
        lowStockThreshold: p.lowStockThreshold,
        unit: p.unit,
        imageUrl: p.imageUrl || '/logo.png',
        status: p.totalStock <= 0 ? 'Out of Stock' : p.totalStock <= p.lowStockThreshold ? 'Low Stock' : 'In Stock',
        isPinned: Boolean(p.isPinned),
        isFixedRate: Boolean(p.isFixedRate),
        updatedAt: p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Recent',
        tradeScheme: activeScheme,
      };
    });

    return NextResponse.json({
      success: true,
      data: formatted,
      stats: isAdmin ? stats : { ...stats, totalValue: 0 },
      pagination: {
        currentPage: page, page,
        pageSize,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error('GET /api/products error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const {
      name,
      sku,
      brand = 'Crown',
      category,
      listingType,
      type,
      bikeModel,
      costPrice = 0,
      retailPrice = 0,
      wholesalePrice = 0,
      totalStock = 0,
      lowStockThreshold = 15,
      unit = 'Pcs',
      imageUrl = '/logo.png',
      isFixedRate = false,
    } = body;

    const resolvedListingType = listingType || type || 'Wholesale';
    const productId = `PRD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const productSku = sku || `CRN-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    const count = Number(totalStock);
    if (!Number.isInteger(count) || count < 0)
      return NextResponse.json({ success: false, error: 'Enter a whole shop quantity.' }, { status: 400 });
    await getTxDb().transaction(async (db) => {
      // 1. Insert product
      await db.insert(products).values({
        id: productId,
        sku: productSku,
        name,
        brand: typeof brand === 'string' && brand.trim() ? brand.trim() : 'Crown',
        category,
        listingType: resolvedListingType,
        bikeModel,
        costPrice: String(costPrice),
        retailPrice: String(retailPrice),
        wholesalePrice: String(wholesalePrice),
        totalStock: count,
        lowStockThreshold: Number(lowStockThreshold),
        unit,
        imageUrl,
        status: count === 0 ? 'Out of Stock' : count <= Number(lowStockThreshold) ? 'Low Stock' : 'In Stock',
        isFixedRate: Boolean(isFixedRate),
      });
      await assignGroup(db,[productId],body.groupCode);
    });

    return NextResponse.json({
      success: true,
      message: 'Product created successfully',
      data: { id: productId, sku: productSku },
    });
  } catch (error) {
    console.error('POST /api/products error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create product' },
      { status: 500 }
    );
  }
}
