import crypto from 'node:crypto';
import { requireAdmin, requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { products, productBranchStock, tradeSchemes } from '@/schema';
import { sql, and, eq, ilike, desc } from 'drizzle-orm';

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
    const branchId = searchParams.get('branchId');

    const conditions = [];

    if (search) {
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

    const hasBranchFilter = Boolean(branchId && branchId !== 'all');
    const branchQtyExpr = hasBranchFilter
      ? sql`COALESCE((SELECT pbs.stock_quantity FROM product_branch_stock pbs WHERE pbs.product_id = ${products.id} AND pbs.branch_id = ${branchId} LIMIT 1), 0)`
      : products.totalStock;

    if (status && status !== 'all' && status !== 'All') {
      if (hasBranchFilter) {
        if (status === 'Out of Stock') {
          conditions.push(sql`${branchQtyExpr} <= 0`);
        } else if (status === 'Low Stock') {
          conditions.push(sql`${branchQtyExpr} > 0 AND ${branchQtyExpr} <= ${products.lowStockThreshold}`);
        } else if (status === 'In Stock') {
          conditions.push(sql`${branchQtyExpr} > ${products.lowStockThreshold}`);
        }
      } else {
        conditions.push(eq(products.status, status));
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // 1. Catalog-wide aggregates for the stats cards (respects active filters including branchId)
    const statsResult = await db
      .select({
        totalCount: sql<number>`count(*)`,
        totalUnits: sql<number>`coalesce(sum(${branchQtyExpr}), 0)`,
        lowStockCount: sql<number>`count(*) filter (where ${branchQtyExpr} <= ${products.lowStockThreshold})`,
        totalValue: sql<number>`coalesce(sum(${products.wholesalePrice} * ${branchQtyExpr}), 0)`,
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
      orderBy: searchOrder,
      with: {
        branchStock: true,
        tradeSchemes: {
          where: eq(tradeSchemes.status, 'Active'),
        },
      },
    });

    // Format for frontend
    const formatted = productRows.map((p) => {
      const branchStockList = p.branchStock.map((bs) => ({
        branchId: bs.branchId as 'main' | 'branch-2' | 'branch-3',
        branchName:
          bs.branchId === 'main'
            ? '1st Branch (Saddar)'
            : bs.branchId === 'branch-2'
            ? '2nd Branch (Gulshan)'
            : '3rd Branch (DHA)',
        stock: bs.stockQuantity,
      }));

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

      // If filtered by a specific branch
      if (branchId && branchId !== 'all') {
        const specificBranchStock = branchStockList.find((b) => b.branchId === branchId)?.stock ?? 0;
        return {
          id: p.id,
          sku: p.sku,
          name: p.name,
          brand: p.brand,
          category: p.category,
          type: p.listingType,
          bikeModel: p.bikeModel,
          price: Number(p.wholesalePrice),
          ...(isAdmin ? { costPrice: Number(p.costPrice) } : {}),
          retailPrice: Number(p.retailPrice),
          totalStock: p.totalStock,
          branchSpecificStock: specificBranchStock,
          lowStockThreshold: p.lowStockThreshold,
          unit: p.unit,
          imageUrl: p.imageUrl || '/logo.png',
          status: p.status,
          isPinned: Boolean(p.isPinned),
          isFixedRate: Boolean(p.isFixedRate),
          updatedAt: p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Recent',
          branches: branchStockList,
          tradeScheme: activeScheme,
        };
      }

      return {
        id: p.id,
        sku: p.sku,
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
        status: p.status,
        isPinned: Boolean(p.isPinned),
        isFixedRate: Boolean(p.isFixedRate),
        updatedAt: p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Recent',
        branches: branchStockList,
        tradeScheme: activeScheme,
      };
    });

    return NextResponse.json({
      success: true,
      data: formatted,
      stats: isAdmin ? stats : { ...stats, totalValue: 0 },
      pagination: {
        currentPage: page,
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
      status = 'In Stock',
      isFixedRate = false,
      saddarStock,
      gulshanStock,
      dhaStock,
    } = body;

    const resolvedListingType = listingType || type || 'Wholesale';
    const productId = `PRD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const productSku = sku || `CRN-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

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
      totalStock: Number(totalStock),
      lowStockThreshold: Number(lowStockThreshold),
      unit,
      imageUrl,
      status: Number(totalStock) === 0 ? 'Out of Stock' : Number(totalStock) <= Number(lowStockThreshold) ? 'Low Stock' : status,
      isFixedRate: Boolean(isFixedRate),
    });

    // 2. Insert branch stocks
    const b1 = saddarStock !== undefined ? Number(saddarStock) : Math.ceil(Number(totalStock) / 3);
    const b2 = gulshanStock !== undefined ? Number(gulshanStock) : Math.floor(Number(totalStock) / 3);
    const b3 = dhaStock !== undefined ? Number(dhaStock) : Number(totalStock) - b1 - b2;

    await db.insert(productBranchStock).values([
      {
        id: `pbs_${productId}_main`,
        productId,
        branchId: 'main',
        stockQuantity: Math.max(0, b1),
      },
      {
        id: `pbs_${productId}_branch-2`,
        productId,
        branchId: 'branch-2',
        stockQuantity: Math.max(0, b2),
      },
      {
        id: `pbs_${productId}_branch-3`,
        productId,
        branchId: 'branch-3',
        stockQuantity: Math.max(0, b3),
      },
    ]);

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
