import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  orders,
  orderItems,
  products,
  productBranchStock,
  customers,
  customerLedgerTransactions,
  notifications,
  tradeSchemes,
  couriers,
  courierLedgerTransactions,
} from '@/schema';
import { sql, and, eq, ilike, desc, inArray } from 'drizzle-orm';
import { parseBackDateInput } from '@/lib/date-utils';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const pageSize = 12; // STRICT REQUIREMENT: 12 ITEMS PER PAGE
    const offset = (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim().replace(/^#/, '');
    const status = searchParams.get('status');
    const branchId = searchParams.get('branchId');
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

    // Fetch active trade schemes to reconstruct any free bonus units delivered
    const activeSchemes = await db.query.tradeSchemes.findMany({
      where: eq(tradeSchemes.status, 'Active'),
    });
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
            where: inArray(customerLedgerTransactions.orderId, orderIds),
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
        let freeQuantity = Number((i as any).freeQuantity) || 0;
        if (freeQuantity === 0) {
          const sch = schemeByProdId.get(i.productId);
          if (
            sch &&
            sch.schemeType === 'buy_x_get_y' &&
            sch.buyQuantity > 0 &&
            i.isSchemeApplied
          ) {
            freeQuantity = Math.floor(i.quantity / sch.buyQuantity) * sch.freeQuantity;
          }
        }

        return {
          name: i.productName,
          subLabel: `${i.sku} | ${i.bikeModel}`,
          quantity: i.quantity,
          rate: Number(i.unitRate),
          total: Number(i.lineTotal),
          freeQuantity: freeQuantity > 0 ? freeQuantity : undefined,
          isSchemeApplied: Boolean(i.isSchemeApplied),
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
        netBill: Number(o.totalAmount),
        openingBalance: (() => {
          const tx = txByOrderId.get(o.id);
          if (tx) {
            return Math.max(0, Number(tx.runningBalance || 0) - Number(tx.debitAmount || 0));
          }
          const cust = o.customerId ? custById.get(o.customerId) : undefined;
          return cust ? Math.max(0, Number(cust.currentBalance || 0)) : 0;
        })(),
        finalBalance: Number(o.netBalanceAdded || 0),
        status: o.orderStatus as 'Completed' | 'Pending' | 'In-Progress' | 'Cancelled',
        date: dateFormatted,
        dateTimeFull: `${dateFormatted.toUpperCase()} ${timeFormatted}`,
        paymentMethod:
          o.paymentMethod === 'Cash on Counter'
            ? 'Cash on Counter'
            : o.paymentMethod === 'Credit / Khata'
            ? 'On Credit / COD'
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
    const body = await req.json();
    const {
      customerId = 'CUST-001',
      customerName = 'Walk-in Retail Rider',
      customerPhone = '0300-0000000',
      customerCity = 'Karachi',
      branchId = 'main',
      orderType = 'Wholesale',
      paymentMethod = 'Cash on Counter',
      items = [],
      subtotalAmount = 0,
      discountAmount = 0,
      shippingCharges = 0,
      totalAmount = 0,
      cashReceived = 0,
      onlineReceived = 0,
      bankAccountId = null,
      bankAccountName = null,
      courierId = null,
      courierName = null,
      courierDeductionPercent = 0,
      courierDeductionAmount = 0,
      courierNetReceivable = 0,
      paymentProofUrl = null,
      changeReturned = 0,
      netBalanceAdded = 0,
      remarks = '',
      collectorName = 'Counter Cashier',
      createdByUserId = 'admin@sarfrazautos-counter.com',
      orderDate,
    } = body;

    const effectiveOrderDate = parseBackDateInput(orderDate);

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Order must contain at least one item' },
        { status: 400 }
      );
    }

    // Generate unique invoice number
    let invoiceNumber = `SA-${Math.floor(10000 + Math.random() * 90000)}`;
    let isUnique = false;
    while (!isUnique) {
      const existing = await db.query.orders.findFirst({
        where: eq(orders.invoiceNumber, invoiceNumber),
      });
      if (!existing) {
        isUnique = true;
      } else {
        invoiceNumber = `SA-${Math.floor(10000 + Math.random() * 90000)}`;
      }
    }

    const orderId = `ORD-${Date.now()}`;

    // Check if registered customer exists
    let targetCustomerId = customerId || 'walkin';
    const existingCust = customerId && customerId !== 'walkin'
      ? await db.query.customers.findFirst({
          where: eq(customers.id, customerId),
        })
      : null;

    if (existingCust) {
      targetCustomerId = existingCust.id;
    }

    // 1. Insert order
    await db.insert(orders).values({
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
      subtotalAmount: parseFloat(subtotalAmount).toFixed(2),
      discountAmount: parseFloat(discountAmount).toFixed(2),
      shippingCharges: parseFloat(shippingCharges).toFixed(2),
      totalAmount: parseFloat(totalAmount).toFixed(2),
      cashReceived: parseFloat(cashReceived).toFixed(2),
      onlineReceived: parseFloat(onlineReceived || 0).toFixed(2),
      bankAccountId: bankAccountId || null,
      bankAccountName: bankAccountName || null,
      courierId: courierId || null,
      courierName: courierName || null,
      courierDeductionPercent: parseFloat(String(courierDeductionPercent || 0)).toFixed(2),
      courierDeductionAmount: parseFloat(String(courierDeductionAmount || 0)).toFixed(2),
      courierNetReceivable: parseFloat(String(courierNetReceivable || 0)).toFixed(2),
      paymentProofUrl: paymentProofUrl || null,
      changeReturned: parseFloat(changeReturned).toFixed(2),
      netBalanceAdded: parseFloat(netBalanceAdded).toFixed(2),
      remarks,
      createdByUserId,
      createdAt: effectiveOrderDate,
    });

    // 2. Insert order items & adjust branch stock
    const itemRecords = [];
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      const itemId = `OI-${orderId}-${idx + 1}`;
      const qty = parseInt(it.quantity, 10) || 1;
      const unitRate = parseFloat(it.rate || it.unitRate || 0);
      const lineTotal = parseFloat(it.total || it.lineTotal || unitRate * qty);

      itemRecords.push({
        id: itemId,
        orderId,
        productId: it.productId || it.id || 'PRD-101',
        productName: it.name || it.productName || 'Auto Spare Part',
        sku: it.sku || 'SKU-GEN',
        bikeModel: it.bikeModel || 'Universal',
        category: it.category || 'Spare Parts',
        unitRate: unitRate.toFixed(2),
        pricingTier: it.pricingTier || orderType,
        isSchemeApplied: Boolean(it.isSchemeActive || it.isSchemeApplied),
        schemeRate: it.schemeRate ? parseFloat(it.schemeRate).toFixed(2) : null,
        quantity: qty,
        freeQuantity: parseInt(String(it.freeQuantity || 0), 10) || 0,
        lineTotal: lineTotal.toFixed(2),
      });

      // Stock adjustment if product ID exists
      if (it.productId || it.id) {
        const prodId = it.productId || it.id;
        const branchStockRecord = await db.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, prodId),
            eq(productBranchStock.branchId, branchId)
          ),
        });

        if (branchStockRecord) {
          const newQty = branchStockRecord.stockQuantity - qty;
          await db
            .update(productBranchStock)
            .set({ stockQuantity: newQty, updatedAt: new Date() })
            .where(eq(productBranchStock.id, branchStockRecord.id));

          // Also reduce total stock on product
          const allBS = await db.query.productBranchStock.findMany({
            where: eq(productBranchStock.productId, prodId),
          });
          const newTotalStock = allBS.reduce((sum, b) => sum + b.stockQuantity, 0);

          await db
            .update(products)
            .set({
              totalStock: newTotalStock,
              status: newTotalStock <= 0 ? 'Out of Stock' : newTotalStock <= 15 ? 'Low Stock' : 'In Stock',
              updatedAt: new Date(),
            })
            .where(eq(products.id, prodId));
        }
      }
    }

    if (itemRecords.length > 0) {
      await db.insert(orderItems).values(itemRecords);
    }

    // 3. Customer Ledger Khata Update if credit balance added
    const netBalNum = parseFloat(netBalanceAdded) || 0;
    if (netBalNum > 0 && existingCust) {
      const currentBal = Number(existingCust.currentBalance || 0);
      const updatedBal = currentBal + netBalNum;

      await db.insert(customerLedgerTransactions).values({
        id: `CLT-ORD-${orderId}`,
        customerId: existingCust.id,
        orderId,
        voucherNumber: invoiceNumber,
        transactionType: 'Sale Invoice',
        description: `Sale Invoice #${invoiceNumber} (${items.length} items)`,
        debitAmount: netBalNum.toFixed(2),
        creditAmount: '0.00',
        runningBalance: updatedBal.toFixed(2),
        collectorName: collectorName || 'Counter Cashier',
        proofUrl: paymentProofUrl || null,
        transactionDate: effectiveOrderDate,
      });

      await db
        .update(customers)
        .set({
          currentBalance: updatedBal.toFixed(2),
        })
        .where(eq(customers.id, existingCust.id));
    }

    // 4. Courier COD Ledger Update if dispatched via Courier (e.g. PostEx)
    const netCourierRec = parseFloat(String(courierNetReceivable || 0)) || 0;
    if (paymentMethod === 'COD / Courier' && courierId && netCourierRec > 0) {
      const courierRec = await db.query.couriers.findFirst({
        where: eq(couriers.id, courierId),
      });
      if (courierRec) {
        const curCourierBal = Number(courierRec.currentBalance || 0);
        const nextCourierBal = curCourierBal + netCourierRec;
        const dedPct = parseFloat(String(courierDeductionPercent || 0)) || 0;
        const dedAmt = parseFloat(String(courierDeductionAmount || 0)) || 0;

        await db.insert(courierLedgerTransactions).values({
          id: `CTX-ORD-${orderId}`,
          courierId: courierRec.id,
          orderId,
          invoiceNumber,
          transactionType: 'COD_DISPATCH',
          grossAmount: parseFloat(String(totalAmount || 0)).toFixed(2),
          deductionPercent: dedPct.toFixed(2),
          deductionAmount: dedAmt.toFixed(2),
          netAmount: netCourierRec.toFixed(2),
          runningBalance: nextCourierBal.toFixed(2),
          bankAccountName: null,
          description: `COD Invoice #${invoiceNumber} (${customerName}) — ${dedPct}% Tax/Fee Deducted`,
          transactionDate: effectiveOrderDate,
        });

        await db
          .update(couriers)
          .set({
            currentBalance: nextCourierBal.toFixed(2),
            updatedAt: new Date(),
          })
          .where(eq(couriers.id, courierRec.id));
      }
    }

    // 4. Notification
    await db.insert(notifications).values({
      id: `NOTIF-${Date.now()}`,
      title: `New Counter Order #${invoiceNumber}`,
      description: `Order created for ${customerName}. Amount: Rs. ${parseFloat(totalAmount).toLocaleString()}`,
      notificationType: 'orders',
      branchId,
      isRead: false,
      isUrgent: false,
      actionUrl: `/dashboard/orders?search=${invoiceNumber}`,
      actionLabel: 'View Order',
      createdAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      data: {
        orderId,
        invoiceNumber,
        totalAmount,
      },
      message: `Invoice #${invoiceNumber} generated successfully.`,
    });
  } catch (error) {
    console.error('POST /api/orders error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create counter order',
      },
      { status: 500 }
    );
  }
}
