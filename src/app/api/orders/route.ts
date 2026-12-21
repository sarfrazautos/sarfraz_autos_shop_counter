import crypto from 'node:crypto';
import { requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db, getTxDb } from '@/db';
import {
  orders,
  orderItems,
  products,
  productBranchStock,
  branches,
  customers,
  customerLedgerTransactions,
  notifications,
  tradeSchemes,
  couriers,
  courierLedgerTransactions,
} from '@/schema';
import { sql, and, eq, ilike, desc, inArray } from 'drizzle-orm';
import { parseBackDateInput } from '@/lib/date-utils';
import { createOrderSchema } from '@/lib/orders/order-validation';
import { recordBankTransaction } from '@/lib/bank-ledger';
import { rebuildCustomerLedgerBalances } from '@/lib/customers/recalculate-customer-ledger';

const orderIdempotencyCache = new Map<string, { payload: Record<string, unknown>; expiresAt: number }>();

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, ['orders', 'counter', 'sale-returns']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = 12; // STRICT REQUIREMENT: 12 ITEMS PER PAGE
    const offset = (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim().replace(/^#/, '');
    const status = searchParams.get('status');
    const requestedBranchId = searchParams.get('branchId');
    const branchId =
      authCheck.user.userType === 'staff' ? authCheck.user.branchId : requestedBranchId;
    const orderType = searchParams.get('type');

    const conditions = [];

    if (search) {
      conditions.push(
        sql`(${orders.invoiceNumber} ILIKE ${`%${search}%`} OR ${orders.customerName} ILIKE ${`%${search}%`} OR ${orders.customerPhone} ILIKE ${`%${search}%`})`
      );
    }

    if (status && status !== 'all' && status !== 'All') {
      conditions.push(eq(orders.orderStatus, status));
    }

    if (branchId && branchId !== 'all' && branchId !== 'All') {
      conditions.push(eq(orders.branchId, branchId));
    }

    if (orderType && orderType !== 'all' && orderType !== 'All') {
      conditions.push(eq(orders.orderType, orderType));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Total Count
    const countResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(orders)
      .where(whereClause);

    const totalCount = Number(countResult[0]?.count || 0);
    const totalPages = Math.ceil(totalCount / pageSize);

    // Fetch 12 orders with items and branch
    const orderRows = await db.query.orders.findMany({
      where: whereClause,
      limit: pageSize,
      offset: offset,
      orderBy: [desc(orders.createdAt)],
      with: {
        items: true,
        branch: true,
      },
    });

    // Fetch active trade schemes only for products present on this page
    const orderProductIds = Array.from(
      new Set(orderRows.flatMap((o) => o.items.map((i) => i.productId)).filter(Boolean))
    );
    const activeSchemes =
      orderProductIds.length > 0
        ? await db.query.tradeSchemes.findMany({
            where: and(
              eq(tradeSchemes.status, 'Active'),
              inArray(tradeSchemes.productId, orderProductIds)
            ),
          })
        : [];
    const schemeByProdId = new Map(activeSchemes.map((s) => [s.productId, s]));

    // Fetch ledger transactions for these orders and customer balances so Opening Balance is accurate on re-print
    const orderIds = orderRows.map((o) => o.id);
    const customerIds = Array.from(
      new Set(
        orderRows
          .map((o) => o.customerId)
          .filter((cid): cid is string => Boolean(cid && cid !== 'walkin'))
      )
    );

    const [orderLedgerTxs, orderCustomers] = await Promise.all([
      orderIds.length > 0
        ? db.query.customerLedgerTransactions.findMany({
            where: and(
              inArray(customerLedgerTransactions.orderId, orderIds),
              eq(customerLedgerTransactions.transactionType, 'Sale Invoice')
            ),
          })
        : Promise.resolve([]),
      customerIds.length > 0
        ? db.query.customers.findMany({
            where: inArray(customers.id, customerIds),
          })
        : Promise.resolve([]),
    ]);

    const txByOrderId = new Map(orderLedgerTxs.map((tx) => [tx.orderId, tx]));
    const custById = new Map(orderCustomers.map((c) => [c.id, c]));

    const formatted = orderRows.map((o) => {
      const itemsList = o.items.map((i) => {
        const freeQuantity = Number((i as { freeQuantity?: number }).freeQuantity) || 0;
        const sch = schemeByProdId.get(i.productId);
        const standardRate = sch?.netSchemeRate ? Number(i.unitRate) : Number(i.unitRate);
        return {
          id: i.id,
          productId: i.productId,
          name: i.productName,
          subLabel: `${i.sku} | ${i.bikeModel}`,
          quantity: i.quantity,
          rate: Number(i.unitRate),
          standardRate,
          pricingTier: i.pricingTier,
          total: Number(i.lineTotal),
          freeQuantity: freeQuantity > 0 ? freeQuantity : undefined,
          isSchemeApplied: Boolean(i.isSchemeApplied),
          isFixedRate: Boolean((i as { isFixedRate?: boolean }).isFixedRate),
          tradeScheme: sch
            ? {
                id: sch.id,
                title: sch.title,
                schemeType: sch.schemeType,
                buyQuantity: sch.buyQuantity,
                freeQuantity: sch.freeQuantity,
                netSchemeRate: sch.netSchemeRate ? Number(sch.netSchemeRate) : null,
                applicableTier: sch.applicableTier,
                status: sch.status,
              }
            : null,
        };
      });

      const totalQuantity = o.items.reduce((sum, item) => sum + item.quantity, 0);

      const d = o.createdAt;
      const dateFormatted = d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const timeFormatted = d.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const branchId = o.branchId || 'main';
      const branchShortName =
        o.branch?.shortName ||
        (branchId === 'main'
          ? 'Saddar Main'
          : branchId === 'branch-2'
          ? 'Gulshan Branch'
          : branchId === 'branch-3'
          ? 'DHA Branch'
          : 'Saddar Main');

      const branchName =
        o.branch?.name ||
        (branchId === 'main'
          ? '1st Branch (Saddar - Main Counter)'
          : branchId === 'branch-2'
          ? '2nd Branch (Gulshan-e-Iqbal Counter)'
          : branchId === 'branch-3'
          ? '3rd Branch (DHA Phase 2 Counter)'
          : 'Saddar Main Counter');

      const godownName =
        o.branchId === 'main'
          ? 'SADDAR MAIN WORKSHOP'
          : o.branchId === 'branch-2'
          ? 'GULSHAN AUTO HUB'
          : 'DHA EXPRESS COUNTER';

      return {
        id: `#${o.invoiceNumber}`,
        invoiceNumber: o.invoiceNumber,
        customerId: o.customerId || null,
        customerName: o.customerName,
        customerCity: o.customerCity,
        customerAddress: `${o.customerCity}, Pakistan`,
        customerPhone: o.customerPhone || 'N/A',
        branchId,
        branchName,
        branchShortName,
        branchAddress: o.branch?.address || null,
        branchPhone: o.branch?.phone || null,
        items: itemsList,
        totalQuantity,
        type: o.orderType as 'Wholesale' | 'Retail' | 'Both',
        subtotalAmount: Number(o.subtotalAmount || o.totalAmount),
        discountAmount: Number(o.discountAmount || 0),
        totalAmount: Number(o.subtotalAmount || o.totalAmount),
        shippingCharges: Number(o.shippingCharges || 0),
        cashReceived: Number(o.cashReceived || 0),
        changeReturned: Number(o.changeReturned || 0),
        netBill: Number(o.totalAmount),
        openingBalance: (() => {
          const tx = txByOrderId.get(o.id);
          if (tx) {
            return Number(
              (Number(tx.runningBalance || 0) - Number(tx.debitAmount || 0) + Number(tx.creditAmount || 0)).toFixed(2)
            );
          }
          const cust = o.customerId ? custById.get(o.customerId) : undefined;
          return cust ? Number((Number(cust.currentBalance || 0) - Number(o.netBalanceAdded || 0)).toFixed(2)) : 0;
        })(),
        finalBalance: Number(o.netBalanceAdded || 0),
        status: o.orderStatus as 'Completed' | 'Pending' | 'In-Progress' | 'Cancelled',
        date: dateFormatted,
        dateTimeFull: `${dateFormatted.toUpperCase()} ${timeFormatted}`,
        paymentMethod:
          o.paymentMethod === 'Cash on Counter'
            ? 'Cash on Counter'
            : o.paymentMethod === 'Credit / Khata' || o.paymentMethod === 'On Credit / COD'
            ? 'On Credit / COD'
            : o.paymentMethod === 'COD / Courier'
            ? 'COD / Courier'
            : o.paymentMethod === 'Split (Cash + Online)'
            ? 'Split (Cash + Online)'
            : 'Online Transfer',
        paymentProofUrl: o.paymentProofUrl || null,
        onlineReceived: Number(o.onlineReceived || 0),
        bankAccountId: o.bankAccountId || null,
        bankAccountName: o.bankAccountName || null,
        godown: godownName,
        remarks: o.remarks || '',
      };
    });

    return NextResponse.json({
      success: true,
      data: formatted,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.error('GET /api/orders error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch orders' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requirePermission(req, 'counter');
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const idempotencyKey = req.headers.get('idempotency-key')?.trim();
    if (idempotencyKey) {
      const cached = orderIdempotencyCache.get(idempotencyKey);
      if (cached && cached.expiresAt > Date.now()) {
        return NextResponse.json(cached.payload);
      }
    }

    const body = await req.json();
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { success: false, error: firstIssue?.message || 'Invalid order payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const {
      customerId,
      branchId: requestedBranchId,
      orderType,
      paymentMethod,
      items,
      discountAmount,
      shippingCharges,
      cashReceived,
      onlineReceived,
      bankAccountId,
      bankAccountName,
      courierId,
      courierDeductionPercent,
      paymentProofUrl,
      remarks,
      collectorName,
      orderDate,
    } = parsed.data;

    const branchId =
      authCheck.user.userType === 'staff' ? authCheck.user.branchId : requestedBranchId;

    const createdByUserId = authCheck.user.email;
    const effectiveOrderDate = parseBackDateInput(orderDate);

    // 1. Pre-flight verify Branch & Customer
    const [branchRecord, existingCust] = await Promise.all([
      db.query.branches.findFirst({ where: eq(branches.id, branchId) }),
      customerId !== 'walkin'
        ? db.query.customers.findFirst({ where: eq(customers.id, customerId) })
        : Promise.resolve(null),
    ]);

    if (!branchRecord) {
      return NextResponse.json({ success: false, error: 'Selected branch does not exist' }, { status: 400 });
    }
    if (customerId !== 'walkin' && !existingCust) {
      return NextResponse.json({ success: false, error: 'Selected customer does not exist' }, { status: 404 });
    }

    const targetCustomerId = existingCust ? existingCust.id : 'walkin';
    const customerName = existingCust ? existingCust.name : 'Walk-in Retail Rider';
    const customerPhone = existingCust ? existingCust.phone : '0300-0000000';
    const customerCity = existingCust ? existingCust.city : 'Karachi';

    // 2. Load DB Products, Active Trade Schemes, and Branch Stock
    const productIds = Array.from(
      new Set(items.map((it) => (it.productId || it.id) as string).filter(Boolean))
    );

    const [dbProducts, activeSchemes, branchStocks] = await Promise.all([
      db.select().from(products).where(inArray(products.id, productIds)),
      db.select().from(tradeSchemes).where(and(inArray(tradeSchemes.productId, productIds), eq(tradeSchemes.status, 'Active'))),
      db
        .select()
        .from(productBranchStock)
        .where(and(inArray(productBranchStock.productId, productIds), eq(productBranchStock.branchId, branchId))),
    ]);

    const productMap = new Map(dbProducts.map((p) => [p.id, p]));
    const schemeMap = new Map(activeSchemes.map((s) => [s.productId, s]));
    const stockMap = new Map(branchStocks.map((s) => [s.productId, s]));

    // Validate all products exist
    for (const prodId of productIds) {
      if (!productMap.has(prodId)) {
        return NextResponse.json(
          { success: false, error: `Unknown product ID: ${prodId}` },
          { status: 400 }
        );
      }
    }

    // 3. Recompute line items & subtotal server-side from catalog + trade schemes
    const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const invoiceNumber = `SA-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    let computedSubtotal = 0;
    const stockNeededByProduct = new Map<string, number>();

    const itemRecords = items.map((it, idx) => {
      const prodId = (it.productId || it.id) as string;
      const dbProd = productMap.get(prodId)!;
      const scheme = schemeMap.get(prodId);

      const useRetail = orderType === 'Retail' || it.pricingTier === 'Retail';
      const baseRate = useRetail
        ? Number(dbProd.retailPrice)
        : Number(dbProd.wholesalePrice || dbProd.retailPrice);

      const wantsScheme = Boolean(it.isSchemeApplied || it.isSchemeActive) && Boolean(scheme);
      let effectiveUnitRate = baseRate;
      const isAdminUser = authCheck.user.userType === 'admin';
      let freeQty = isAdminUser ? Math.max(0, Math.round(Number(it.freeQuantity) || 0)) : 0;
      let schemeRateStr: string | null = null;
      let pricingTierLabel = useRetail ? 'Retail' : 'Wholesale';

      const isAdminOverride =
        isAdminUser &&
        typeof it.unitRate === 'number' &&
        Number.isFinite(it.unitRate) &&
        it.unitRate > 0;

      if (isAdminOverride) {
        effectiveUnitRate = Number(it.unitRate!.toFixed(2));
        if (it.pricingTier === 'Net Scheme') {
          pricingTierLabel = 'Net Scheme';
          schemeRateStr = effectiveUnitRate.toFixed(2);
          freeQty = 0;
        } else if (wantsScheme && scheme?.schemeType === 'buy_x_get_y' && freeQty === 0) {
          const buyQty = Math.max(1, Number(scheme.buyQuantity) || 10);
          const bonusPerSet = Math.max(0, Number(scheme.freeQuantity) || 0);
          freeQty = Math.floor(it.quantity / buyQty) * bonusPerSet;
          schemeRateStr = effectiveUnitRate.toFixed(2);
        }
      } else if (wantsScheme && scheme) {
        if (scheme.schemeType === 'net_rate' && scheme.netSchemeRate && it.quantity >= Math.max(1, Number(scheme.buyQuantity) || 1)) {
          effectiveUnitRate = Number(scheme.netSchemeRate);
          schemeRateStr = effectiveUnitRate.toFixed(2);
          pricingTierLabel = 'Net Scheme';
          freeQty = 0;
        } else if (scheme.schemeType === 'buy_x_get_y') {
          const buyQty = Math.max(1, Number(scheme.buyQuantity) || 10);
          const bonusPerSet = Math.max(0, Number(scheme.freeQuantity) || 0);
          if (it.pricingTier === 'Net Scheme') {
            effectiveUnitRate = Number(((baseRate * buyQty) / (buyQty + bonusPerSet)).toFixed(2));
            schemeRateStr = effectiveUnitRate.toFixed(2);
            pricingTierLabel = 'Net Scheme';
            freeQty = 0;
          } else {
            if (freeQty === 0) {
              freeQty = Math.floor(it.quantity / buyQty) * bonusPerSet;
            }
            schemeRateStr = effectiveUnitRate.toFixed(2);
          }
        } else if (scheme.schemeType === 'flat_discount' && scheme.netSchemeRate) {
          effectiveUnitRate = Number(scheme.netSchemeRate);
          schemeRateStr = effectiveUnitRate.toFixed(2);
        }
      }

      const lineTotal = Number((effectiveUnitRate * it.quantity).toFixed(2));
      computedSubtotal = Number((computedSubtotal + lineTotal).toFixed(2));

      const totalDeductForLine = it.quantity + freeQty;
      stockNeededByProduct.set(prodId, (stockNeededByProduct.get(prodId) || 0) + totalDeductForLine);

      return {
        id: `OI-${orderId}-${idx + 1}`,
        orderId,
        productId: dbProd.id,
        productName: dbProd.name,
        sku: dbProd.sku,
        bikeModel: dbProd.bikeModel,
        category: dbProd.category,
        unitRate: effectiveUnitRate.toFixed(2),
        pricingTier: pricingTierLabel,
        isSchemeApplied: Boolean(wantsScheme || freeQty > 0),
        schemeRate: schemeRateStr,
        quantity: it.quantity,
        freeQuantity: freeQty,
        isFixedRate: Boolean(it.isFixedRate),
        lineTotal: lineTotal.toFixed(2),
      };
    });

    // 4. Allow minus/negative branch stock so counter sales are never blocked before purchase entry
    // 5. Server-side totals, payment, and balance math
    const cleanDiscount = Number(discountAmount.toFixed(2));
    if (cleanDiscount > computedSubtotal) {
      return NextResponse.json(
        { success: false, error: 'Discount amount cannot exceed order subtotal.' },
        { status: 400 }
      );
    }

    if (authCheck.user.userType === 'staff' && cleanDiscount > 0) {
      const allowedPct = existingCust
        ? Math.min(100, Math.max(0, Number(existingCust.defaultDiscountPercent || 0)))
        : 0;
      const discountableSubtotal = itemRecords.reduce(
        (sum, r) => (r.isFixedRate ? sum : sum + Number(r.lineTotal)),
        0
      );
      const maxAllowedDiscount = Number(((discountableSubtotal * allowedPct) / 100).toFixed(2));
      if (cleanDiscount > maxAllowedDiscount + 0.01) {
        return NextResponse.json(
          {
            success: false,
            error: `Staff discount cannot exceed customer default discount (${allowedPct}% = Rs. ${maxAllowedDiscount.toLocaleString()}).`,
          },
          { status: 403 }
        );
      }
    }

    const cleanShipping = Number(shippingCharges.toFixed(2));
    const computedTotal = Math.max(0, Number((computedSubtotal - cleanDiscount + cleanShipping).toFixed(2)));
    const isCodCourier = paymentMethod === 'COD / Courier' && Boolean(courierId);
    const isCreditOrCod = paymentMethod === 'Credit / Khata' || paymentMethod === 'On Credit / COD' || isCodCourier;
    const isCashOnly = paymentMethod === 'Cash on Counter' || paymentMethod === 'Cash';
    const isOnlineOnly = paymentMethod === 'Online Transfer';
    const cleanCash = isCreditOrCod || isOnlineOnly ? 0 : Number(cashReceived.toFixed(2));
    const cleanOnline = isCreditOrCod || isCashOnly ? 0 : Number(onlineReceived.toFixed(2));
    const totalPaid = Number((cleanCash + cleanOnline).toFixed(2));

    const computedChange = totalPaid > computedTotal ? Number((totalPaid - computedTotal).toFixed(2)) : 0;
    let computedNetBalanceAdded =
      isCodCourier
        ? 0
        : totalPaid < computedTotal
        ? Number((computedTotal - totalPaid).toFixed(2))
        : 0;

    if (targetCustomerId === 'walkin' && !isCodCourier) {
      if (computedNetBalanceAdded > 1) {
        return NextResponse.json(
          { success: false, error: 'Walk-in customers must pay the full order amount.' },
          { status: 400 }
        );
      }
      computedNetBalanceAdded = 0;
    }

    // Courier validation if COD
    let courierRec: typeof couriers.$inferSelect | null = null;
    let computedCourierDeduction = 0;
    let computedCourierNet = 0;
    if (paymentMethod === 'COD / Courier' && courierId) {
      const foundCourier = await db.query.couriers.findFirst({ where: eq(couriers.id, courierId) });
      if (!foundCourier) {
        return NextResponse.json({ success: false, error: 'Selected courier does not exist' }, { status: 404 });
      }
      courierRec = foundCourier;
      computedCourierDeduction = Number(((computedTotal * courierDeductionPercent) / 100).toFixed(2));
      computedCourierNet = Math.max(0, Number((computedTotal - computedCourierDeduction).toFixed(2)));
    }

    // 6. Execute all writes atomically in a real ACID transaction (allows minus stock)
    await getTxDb().transaction(async (tx) => {
      for (const [prodId, needed] of stockNeededByProduct.entries()) {
        if (stockMap.has(prodId)) {
          await tx
            .update(productBranchStock)
            .set({
              stockQuantity: sql`${productBranchStock.stockQuantity} - ${needed}`,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(productBranchStock.productId, prodId),
                eq(productBranchStock.branchId, branchId)
              )
            );
        } else {
          await tx.insert(productBranchStock).values({
            id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
            productId: prodId,
            branchId,
            stockQuantity: -needed,
            updatedAt: new Date(),
          });
        }

        await tx
          .update(products)
          .set({
            totalStock: sql`${products.totalStock} - ${needed}`,
            updatedAt: new Date(),
          })
          .where(eq(products.id, prodId));
      }

      await tx.insert(orders).values({
        id: orderId,
        invoiceNumber,
        customerId: targetCustomerId,
        customerName,
        customerPhone,
        customerCity,
        branchId,
        orderType,
        orderStatus: 'Completed',
        paymentMethod,
        subtotalAmount: computedSubtotal.toFixed(2),
        discountAmount: cleanDiscount.toFixed(2),
        shippingCharges: cleanShipping.toFixed(2),
        totalAmount: computedTotal.toFixed(2),
        cashReceived: cleanCash.toFixed(2),
        onlineReceived: cleanOnline.toFixed(2),
        bankAccountId: bankAccountId || null,
        bankAccountName: bankAccountName || null,
        courierId: courierRec ? courierRec.id : null,
        courierName: courierRec ? courierRec.name : null,
        courierDeductionPercent: courierDeductionPercent.toFixed(2),
        courierDeductionAmount: computedCourierDeduction.toFixed(2),
        courierNetReceivable: computedCourierNet.toFixed(2),
        paymentProofUrl: paymentProofUrl || null,
        changeReturned: computedChange.toFixed(2),
        netBalanceAdded: computedNetBalanceAdded.toFixed(2),
        remarks,
        createdByUserId,
        createdAt: effectiveOrderDate,
      });

      await tx.insert(orderItems).values(itemRecords);

      if (cleanOnline > 0 && bankAccountId) {
        await recordBankTransaction(tx, {
          bankAccountId,
          sourceType: 'POS Sale',
          referenceId: orderId,
          voucherNumber: invoiceNumber,
          partyName: customerName,
          description: `Counter POS Online Payment — Inv #${invoiceNumber}`,
          inflowAmount: cleanOnline,
          outflowAmount: 0,
          createdByUserId,
          transactionDate: effectiveOrderDate,
        });
      }

      const effectivePaidOnOrder = Math.min(totalPaid, computedTotal);

      if (targetCustomerId === 'walkin') {
        await tx
          .insert(customers)
          .values({
            id: 'walkin',
            name: 'Walk-in Retail Rider',
            phone: '0300-0000000',
            city: 'Karachi',
            customerType: 'Retail',
            paymentMethod: 'Cash',
            openingBalance: '0.00',
            currentBalance: '0.00',
          })
          .onConflictDoNothing();

        await tx.insert(customerLedgerTransactions).values({
          id: `CLT-${crypto.randomUUID().slice(0, 12)}`,
          customerId: 'walkin',
          orderId,
          voucherNumber: invoiceNumber,
          transactionType: 'Sale Invoice',
          description: `Walk-in Sale Invoice #${invoiceNumber} (${items.length} items) [by ${createdByUserId}]`,
          debitAmount: computedTotal.toFixed(2),
          creditAmount: computedTotal.toFixed(2),
          runningBalance: '0.00',
          collectorName: collectorName || 'Counter Cashier',
          proofUrl: paymentProofUrl || null,
          transactionDate: effectiveOrderDate,
        });
      } else if (existingCust) {
        let postCustBal = Number(existingCust.currentBalance ?? 0);
        if (computedNetBalanceAdded > 0) {
          const updatedCust = await tx
            .update(customers)
            .set({
              currentBalance: sql`${customers.currentBalance} + ${computedNetBalanceAdded.toFixed(2)}::numeric`,
            })
            .where(eq(customers.id, existingCust.id))
            .returning({ currentBalance: customers.currentBalance });

          postCustBal = Number(updatedCust[0]?.currentBalance ?? 0);
        }

        const ledgerCredit = isCodCourier ? computedTotal : effectivePaidOnOrder;
        await tx.insert(customerLedgerTransactions).values({
          id: `CLT-${crypto.randomUUID().slice(0, 12)}`,
          customerId: existingCust.id,
          orderId,
          voucherNumber: invoiceNumber,
          transactionType: 'Sale Invoice',
          description: `${isCodCourier ? 'COD ' : ''}Sale Invoice #${invoiceNumber} (${items.length} items) [by ${createdByUserId}]`,
          debitAmount: computedTotal.toFixed(2),
          creditAmount: ledgerCredit.toFixed(2),
          runningBalance: postCustBal.toFixed(2),
          collectorName: collectorName || 'Counter Cashier',
          proofUrl: paymentProofUrl || null,
          transactionDate: effectiveOrderDate,
        });

        if (orderDate) {
          await rebuildCustomerLedgerBalances(tx, existingCust.id);
        }
      }

      if (courierRec && computedCourierNet > 0) {
        const updatedCourier = await tx
          .update(couriers)
          .set({
            currentBalance: sql`${couriers.currentBalance} + ${computedCourierNet.toFixed(2)}::numeric`,
            updatedAt: new Date(),
          })
          .where(eq(couriers.id, courierRec.id))
          .returning({ currentBalance: couriers.currentBalance });

        const nextCourierBal = Number(updatedCourier[0]?.currentBalance ?? 0);

        await tx.insert(courierLedgerTransactions).values({
          id: `CTX-${crypto.randomUUID().slice(0, 12)}`,
          courierId: courierRec.id,
          orderId,
          invoiceNumber,
          transactionType: 'COD_DISPATCH',
          grossAmount: computedTotal.toFixed(2),
          deductionPercent: courierDeductionPercent.toFixed(2),
          deductionAmount: computedCourierDeduction.toFixed(2),
          netAmount: computedCourierNet.toFixed(2),
          runningBalance: nextCourierBal.toFixed(2),
          bankAccountName: null,
          description: `COD Invoice #${invoiceNumber} (${customerName}) — ${courierDeductionPercent}% Tax/Fee Deducted`,
          transactionDate: effectiveOrderDate,
        });
      }

      await tx.insert(notifications).values({
        id: `NOTIF-${crypto.randomUUID().slice(0, 12)}`,
        title: `New Counter Order #${invoiceNumber}`,
        description: `Order created for ${customerName}. Amount: Rs. ${computedTotal.toLocaleString()}`,
        notificationType: 'orders',
        branchId,
        isRead: false,
        isUrgent: false,
        actionUrl: `/dashboard/orders?search=${invoiceNumber}`,
        actionLabel: 'View Order',
        createdAt: new Date(),
      });
    });

    const responsePayload = {
      success: true,
      data: {
        orderId,
        invoiceNumber,
        subtotalAmount: computedSubtotal,
        discountAmount: cleanDiscount,
        shippingCharges: cleanShipping,
        totalAmount: computedTotal,
        changeReturned: computedChange,
        netBalanceAdded: computedNetBalanceAdded,
      },
      message: `Invoice #${invoiceNumber} generated successfully.`,
    };

    if (idempotencyKey) {
      orderIdempotencyCache.set(idempotencyKey, {
        payload: responsePayload,
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
    }

    return NextResponse.json(responsePayload);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Insufficient stock for')) {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    }
    console.error('POST /api/orders error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to create counter order. Please try again.',
      },
      { status: 500 }
    );
  }
}
