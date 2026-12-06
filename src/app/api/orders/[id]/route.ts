import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  orders,
  orderItems,
  tradeSchemes,
  customers,
  customerLedgerTransactions,
  products,
  productBranchStock,
  couriers,
  courierLedgerTransactions,
} from '@/schema';
import { and, asc, eq, or } from 'drizzle-orm';
import type { OrderRecord } from '@/components/Orders/types';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    // Strip '#' if provided
    const cleanId = id.replace(/^#/, '');

    const order = await db.query.orders.findFirst({
      where: (table, { or, eq }) => or(eq(table.id, cleanId), eq(table.invoiceNumber, cleanId)),
      with: {
        items: true,
        branch: true,
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    const o = order;

    // Fetch active trade schemes to reconstruct any free bonus units delivered
    const [activeSchemes, ledgerTx, custRec] = await Promise.all([
      db.query.tradeSchemes.findMany({
        where: eq(tradeSchemes.status, 'Active'),
      }),
      db.query.customerLedgerTransactions.findFirst({
        where: eq(customerLedgerTransactions.orderId, o.id),
      }),
      o.customerId && o.customerId !== 'walkin'
        ? db.query.customers.findFirst({
            where: eq(customers.id, o.customerId),
          })
        : Promise.resolve(null),
    ]);
    const schemeByProdId = new Map(activeSchemes.map((s) => [s.productId, s]));
    const openingBalance = ledgerTx
      ? Math.max(0, Number(ledgerTx.runningBalance || 0) - Number(ledgerTx.debitAmount || 0))
      : custRec
      ? Math.max(0, Number(custRec.currentBalance || 0))
      : 0;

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
        id: i.id,
        productId: i.productId,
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

    const formatted: OrderRecord = {
      id: `#${o.invoiceNumber}`,
      invoiceNumber: o.invoiceNumber,
      customerId: o.customerId || null,
      customerName: o.customerName,
      customerCity: o.customerCity,
      customerAddress: `${o.customerCity}, Pakistan`,
      customerPhone: o.customerPhone || 'N/A',
      branchId: o.branchId,
      branchName: o.branch?.name || '1st Branch (Saddar - Main Counter)',
      branchShortName: o.branch?.shortName || 'Saddar Main',
      items: itemsList,
      totalQuantity,
      type: (o.orderType as any) || 'Wholesale',
      subtotalAmount: Number(o.subtotalAmount || o.totalAmount),
      totalAmount: Number(o.subtotalAmount || o.totalAmount),
      discountAmount: Number(o.discountAmount || 0),
      shippingCharges: Number(o.shippingCharges || 0),
      cashReceived: Number(o.cashReceived || 0),
      onlineReceived: Number(o.onlineReceived || 0),
      netBill: Number(o.totalAmount),
      openingBalance,
      finalBalance: Number(o.netBalanceAdded || 0),
      status: (o.orderStatus as any) || 'Completed',
      date: dateFormatted,
      dateTimeFull: `${dateFormatted.toUpperCase()} ${timeFormatted}`,
      paymentMethod: o.paymentMethod,
      paymentProofUrl: o.paymentProofUrl,
      godown: o.branch?.name?.toUpperCase() || 'SADDAR MAIN WORKSHOP',
      remarks: o.remarks || '',
    };

    return NextResponse.json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    console.error('GET /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch order details' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const cleanId = id.replace(/^#/, '');
    const body = await req.json();

    const existing = await db.query.orders.findFirst({
      where: (table, { or, eq }) => or(eq(table.id, cleanId), eq(table.invoiceNumber, cleanId)),
      with: { items: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    const updatePayload: Record<string, any> = {};
    if (body.customerId !== undefined) updatePayload.customerId = body.customerId || 'walkin';
    if (body.customerName !== undefined) updatePayload.customerName = body.customerName;
    if (body.customerPhone !== undefined) updatePayload.customerPhone = body.customerPhone;
    if (body.customerCity !== undefined) updatePayload.customerCity = body.customerCity;
    if (body.orderType !== undefined) updatePayload.orderType = body.orderType;
    if (body.orderStatus !== undefined) updatePayload.orderStatus = body.orderStatus;
    else if (body.status !== undefined) updatePayload.orderStatus = body.status;
    if (body.paymentMethod !== undefined) updatePayload.paymentMethod = body.paymentMethod;
    if (body.subtotalAmount !== undefined) updatePayload.subtotalAmount = String(body.subtotalAmount);
    if (body.discountAmount !== undefined) updatePayload.discountAmount = String(body.discountAmount);
    if (body.shippingCharges !== undefined) updatePayload.shippingCharges = String(body.shippingCharges);
    if (body.totalAmount !== undefined) updatePayload.totalAmount = String(body.totalAmount);
    if (body.cashReceived !== undefined) updatePayload.cashReceived = String(body.cashReceived);
    if (body.onlineReceived !== undefined) updatePayload.onlineReceived = String(body.onlineReceived);
    if (body.changeReturned !== undefined) updatePayload.changeReturned = String(body.changeReturned);
    if (body.netBalanceAdded !== undefined) updatePayload.netBalanceAdded = String(body.netBalanceAdded);
    if (body.remarks !== undefined) updatePayload.remarks = body.remarks;
    if (body.paymentProofUrl !== undefined) updatePayload.paymentProofUrl = body.paymentProofUrl || null;
    if (body.bankAccountId !== undefined) updatePayload.bankAccountId = body.bankAccountId || null;
    if (body.bankAccountName !== undefined) updatePayload.bankAccountName = body.bankAccountName || null;

    if (Object.keys(updatePayload).length > 0) {
      await db
        .update(orders)
        .set(updatePayload)
        .where(eq(orders.id, existing.id));
    }

    // Synchronize Customer Khata Ledger if customerId or balance changed
    const targetCustomerId =
      body.customerId !== undefined ? body.customerId || 'walkin' : existing.customerId;
    const newNetBalance =
      body.netBalanceAdded !== undefined
        ? Number(body.netBalanceAdded) || 0
        : Number(existing.netBalanceAdded || 0);
    const itemsCount = Array.isArray(body.items) ? body.items.length : existing.items.length;

    const existingLedgerTx = await db.query.customerLedgerTransactions.findFirst({
      where: eq(customerLedgerTransactions.orderId, existing.id),
    });

    // If order previously had a ledger entry on a DIFFERENT customer, reverse it from old customer
    if (existingLedgerTx && existingLedgerTx.customerId !== targetCustomerId) {
      const oldCust = await db.query.customers.findFirst({
        where: eq(customers.id, existingLedgerTx.customerId),
      });
      if (oldCust) {
        const reversedBal = Math.max(
          0,
          Number(oldCust.currentBalance || 0) - Number(existingLedgerTx.debitAmount || 0)
        );
        await db
          .update(customers)
          .set({ currentBalance: reversedBal.toFixed(2) })
          .where(eq(customers.id, oldCust.id));
      }
      await db
        .delete(customerLedgerTransactions)
        .where(eq(customerLedgerTransactions.id, existingLedgerTx.id));
    }

    // Apply or update ledger entry on the target registered Khata customer
    const targetCust =
      targetCustomerId && targetCustomerId !== 'walkin'
        ? await db.query.customers.findFirst({
            where: eq(customers.id, targetCustomerId),
          })
        : null;

    if (targetCust) {
      const sameCustTx =
        existingLedgerTx && existingLedgerTx.customerId === targetCust.id
          ? existingLedgerTx
          : null;

      if (sameCustTx) {
        const oldDebit = Number(sameCustTx.debitAmount || 0);
        const diff = newNetBalance - oldDebit;
        const updatedCustBal = Math.max(0, Number(targetCust.currentBalance || 0) + diff);

        await db
          .update(customers)
          .set({ currentBalance: updatedCustBal.toFixed(2) })
          .where(eq(customers.id, targetCust.id));

        if (newNetBalance > 0) {
          await db
            .update(customerLedgerTransactions)
            .set({
              debitAmount: newNetBalance.toFixed(2),
              runningBalance: updatedCustBal.toFixed(2),
              description: `Sale Invoice #${existing.invoiceNumber} (${itemsCount} items)`,
              proofUrl:
                body.paymentProofUrl !== undefined
                  ? body.paymentProofUrl || null
                  : existing.paymentProofUrl,
            })
            .where(eq(customerLedgerTransactions.id, sameCustTx.id));
        } else {
          await db
            .delete(customerLedgerTransactions)
            .where(eq(customerLedgerTransactions.id, sameCustTx.id));
        }
      } else if (newNetBalance > 0) {
        const currentBal = Number(targetCust.currentBalance || 0);
        const updatedBal = currentBal + newNetBalance;

        await db.insert(customerLedgerTransactions).values({
          id: `CLT-ORD-${existing.id}-${Date.now()}`,
          customerId: targetCust.id,
          orderId: existing.id,
          voucherNumber: existing.invoiceNumber,
          transactionType: 'Sale Invoice',
          description: `Sale Invoice #${existing.invoiceNumber} (${itemsCount} items)`,
          debitAmount: newNetBalance.toFixed(2),
          creditAmount: '0.00',
          runningBalance: updatedBal.toFixed(2),
          collectorName: 'Counter Cashier',
          proofUrl:
            body.paymentProofUrl !== undefined
              ? body.paymentProofUrl || null
              : existing.paymentProofUrl,
          transactionDate: new Date(),
        });

        await db
          .update(customers)
          .set({ currentBalance: updatedBal.toFixed(2) })
          .where(eq(customers.id, targetCust.id));
      }
    }

    // If items were updated
    if (Array.isArray(body.items) && body.items.length > 0) {
      const existingItemIds = new Set(existing.items.map((i) => i.id));
      const submittedItemIds = new Set(body.items.filter((i: any) => i.id).map((i: any) => i.id));

      // 1. Delete removed items
      for (const oldItem of existing.items) {
        if (!submittedItemIds.has(oldItem.id)) {
          await db.delete(orderItems).where(eq(orderItems.id, oldItem.id));
        }
      }

      // 2. Update existing or insert newly added items
      for (let idx = 0; idx < body.items.length; idx++) {
        const item = body.items[idx];
        const qty = Number(item.quantity) || 1;
        const freeQty = Math.max(0, parseInt(String(item.freeQuantity || 0), 10) || 0);
        const rate = Number(item.rate ?? item.unitRate) || 0;
        const lineTotal = qty * rate;
        const schemeApplied = Boolean(item.isSchemeApplied) || freeQty > 0;

        if (item.id && existingItemIds.has(item.id)) {
          await db
            .update(orderItems)
            .set({
              quantity: qty,
              freeQuantity: freeQty,
              isSchemeApplied: schemeApplied,
              unitRate: String(rate),
              lineTotal: String(lineTotal),
              productName: item.name || undefined,
            })
            .where(eq(orderItems.id, item.id));
        } else {
          // Newly added item
          const newItemId = `OI-${existing.id}-${Date.now().toString().slice(-4)}-${idx + 1}`;
          await db.insert(orderItems).values({
            id: newItemId,
            orderId: existing.id,
            productId: item.productId || 'PRD-CUSTOM',
            productName: item.name || 'Custom Spare Part',
            sku: item.sku || 'SKU-CUSTOM',
            bikeModel: item.bikeModel || 'Universal',
            category: item.category || 'Spare Parts',
            unitRate: String(rate),
            pricingTier: existing.orderType || 'Wholesale',
            isSchemeApplied: schemeApplied,
            quantity: qty,
            freeQuantity: freeQty,
            lineTotal: String(lineTotal),
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: `Order #${existing.invoiceNumber} successfully updated`,
    });
  } catch (error) {
    console.error('PATCH /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update order' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const cleanId = id.replace(/^#/, '');

    const order = await db.query.orders.findFirst({
      where: (table, { or, eq }) => or(eq(table.id, cleanId), eq(table.invoiceNumber, cleanId)),
      with: {
        items: true,
        branch: true,
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    // 1. Restore branch stock & totalStock if order was not already Cancelled
    if (order.orderStatus !== 'Cancelled' && order.items.length > 0) {
      const targetBranchId = order.branchId || 'main';
      for (const item of order.items) {
        if (!item.productId || item.productId === 'PRD-CUSTOM') continue;
        const restoreQty = (Number(item.quantity) || 0) + (Number(item.freeQuantity) || 0);
        if (restoreQty <= 0) continue;

        const branchRow = await db.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, item.productId),
            eq(productBranchStock.branchId, targetBranchId)
          ),
        });
        if (branchRow) {
          await db
            .update(productBranchStock)
            .set({
              stockQuantity: branchRow.stockQuantity + restoreQty,
              updatedAt: new Date(),
            })
            .where(eq(productBranchStock.id, branchRow.id));
        }

        const prodRow = await db.query.products.findFirst({
          where: eq(products.id, item.productId),
        });
        if (prodRow) {
          const nextTotal = prodRow.totalStock + restoreQty;
          await db
            .update(products)
            .set({
              totalStock: nextTotal,
              status:
                nextTotal <= 0
                  ? 'Out of Stock'
                  : nextTotal <= prodRow.lowStockThreshold
                  ? 'Low Stock'
                  : 'In Stock',
              updatedAt: new Date(),
            })
            .where(eq(products.id, prodRow.id));
        }
      }
    }

    // 2. Remove linked customer ledger transactions and recalculate customer balance
    if (order.customerId && order.customerId !== 'walkin') {
      await db
        .delete(customerLedgerTransactions)
        .where(
          and(
            eq(customerLedgerTransactions.customerId, order.customerId),
            or(
              eq(customerLedgerTransactions.orderId, order.id),
              and(
                eq(customerLedgerTransactions.voucherNumber, order.invoiceNumber),
                eq(customerLedgerTransactions.transactionType, 'Sale Invoice')
              )
            )
          )
        );

      const remainingTxs = await db.query.customerLedgerTransactions.findMany({
        where: eq(customerLedgerTransactions.customerId, order.customerId),
        orderBy: [asc(customerLedgerTransactions.transactionDate)],
      });

      let running = 0;
      for (const tx of remainingTxs) {
        running = running + Number(tx.debitAmount || 0) - Number(tx.creditAmount || 0);
        await db
          .update(customerLedgerTransactions)
          .set({ runningBalance: running.toFixed(2) })
          .where(eq(customerLedgerTransactions.id, tx.id));
      }

      await db
        .update(customers)
        .set({ currentBalance: running.toFixed(2) })
        .where(eq(customers.id, order.customerId));
    }

    // 3. Remove linked courier ledger entries if COD
    if (order.courierId) {
      await db
        .delete(courierLedgerTransactions)
        .where(eq(courierLedgerTransactions.orderId, order.id));

      const remainingCourierTxs = await db.query.courierLedgerTransactions.findMany({
        where: eq(courierLedgerTransactions.courierId, order.courierId),
        orderBy: [asc(courierLedgerTransactions.transactionDate)],
      });
      let courierBal = 0;
      for (const ctx of remainingCourierTxs) {
        if (ctx.transactionType === 'SETTLEMENT') {
          courierBal = courierBal - Number(ctx.grossAmount || ctx.netAmount || 0);
        } else {
          courierBal = courierBal + Number(ctx.netAmount || 0);
        }
        await db
          .update(courierLedgerTransactions)
          .set({ runningBalance: courierBal.toFixed(2) })
          .where(eq(courierLedgerTransactions.id, ctx.id));
      }
      await db
        .update(couriers)
        .set({ currentBalance: courierBal.toFixed(2), updatedAt: new Date() })
        .where(eq(couriers.id, order.courierId));
    }

    // 4. Delete order (cascade deletes order items)
    await db.delete(orders).where(eq(orders.id, order.id));

    return NextResponse.json({
      success: true,
      message: `Order #${order.invoiceNumber} successfully deleted`,
    });
  } catch (error) {
    console.error('DELETE /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete order' },
      { status: 500 }
    );
  }
}
