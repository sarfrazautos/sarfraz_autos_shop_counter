import { claimPayment, paymentKeys, PaymentConflict } from '@/lib/payment-claims';
import { supplierPaymentIssue } from "@/lib/payment-checks";
import { receiptIssue } from "@/lib/payment-checks";
import { financialChange } from '@/lib/financial-history';
import { checkOpenDays, ClosedDay } from '@/lib/security/idempotency';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db, getTxDb } from '@/db';
import {
  bankAccounts,
  bankTransactions,
  customers,
  customerLedgerTransactions,
  vendors,
  vendorLedgerTransactions,
} from '@/schema';
import { asc, eq, sql } from 'drizzle-orm';
import { parseBackDateInput } from '@/lib/date-utils';
import { isAllowedBlobUrl } from '@/lib/purchases/purchase-validation';
import {
  recordBankTransaction,
  reverseBankTransactionsByReference,
} from '@/lib/bank-ledger';
import { rebuildVendorLedgerBalances } from '@/lib/vendors/recalculate-vendor-ledger';
import {
  buildReceiptDescription,
  isCustomerReceiptType,
  isOutflowType,
  modeFromReceiptType,
  modeFromVendorPaymentMode,
  parseReceiptDescription,
  roundMoney,
  vendorPaymentModeFromMode,
  type PaymentMode,
} from '@/lib/cash-receiving/receipt-meta';

const editReceiptSchema = z.object({
  amount: z.coerce
    .number()
    .finite()
    .positive('Enter an amount greater than zero')
    .max(100_000_000, 'Amount is too large'),
  transactionType: z.string().trim().min(1).max(50).optional(),
  paymentMode: z.enum(['Cash', 'Online / Bank', 'Cheque']).optional(),
  transactionDate: z.string().trim().max(30).nullable().optional(),
  description: z.string().trim().max(500).optional(),
  collectorName: z.string().trim().max(100).optional(),
  proofUrl: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .optional()
    .refine((v) => isAllowedBlobUrl(v), 'Invalid proof URL host'),
  bankAccountId: z.string().trim().max(50).nullable().optional(),
  chequeNumber: z.string().trim().max(80).nullable().optional(),
  chequeBank: z.string().trim().max(120).nullable().optional(),
  chequeDueDate: z.string().trim().max(30).nullable().optional(),
});

function toDateInputValue(date: Date): string {
  const pkt = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  return pkt.toISOString().split('T')[0];
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const body = await req.json();
    const parsedBody = editReceiptSchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        { success: false, error: parsedBody.error.issues[0]?.message || 'Invalid receipt payload' },
        { status: 400 }
      );
    }

    const input = parsedBody.data;
    const newAmount = roundMoney(input.amount);

    const hasExplicitDate =
      typeof input.transactionDate === 'string' && input.transactionDate.trim().length > 0;
    let parsedDate: Date | null = null;
    if (hasExplicitDate) {
      try {
        parsedDate = parseBackDateInput(input.transactionDate!.trim());
      } catch {
        return NextResponse.json({ success: false, error: 'Invalid receipt date' }, { status: 400 });
      }
    }

    const customerTx = await db.query.customerLedgerTransactions.findFirst({
      where: eq(customerLedgerTransactions.id, id),
    });

    if (customerTx) {
      return await updateCustomerReceipt({
        txId: id,
        customerTx,
        input,
        newAmount,
        effectiveDate: parsedDate ?? customerTx.transactionDate,
        actorEmail: authCheck.user.email,
      });
    }

    const vendorTx = await db.query.vendorLedgerTransactions.findFirst({
      where: eq(vendorLedgerTransactions.id, id),
    });

    if (vendorTx) {
      return await updateVendorPayout({
        txId: id,
        vendorTx,
        input,
        newAmount,
        effectiveDate: parsedDate ?? vendorTx.transactionDate,
        actorEmail: authCheck.user.email,
      });
    }

    return NextResponse.json({ success: false, error: 'Receipt not found' }, { status: 404 });
  } catch (error: unknown) {
    if (error instanceof PaymentConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    if (error instanceof ClosedDay) return error.response();
    console.error('PATCH /api/cash-receiving/[id] error:', error);
    const message = error instanceof Error ? error.message : 'Failed to update receipt';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

async function resolveBankAccountId(
  tx: Parameters<Parameters<ReturnType<typeof getTxDb>['transaction']>[0]>[0],
  txId: string,
  requestedBankId: string | null | undefined
): Promise<string | null> {
  if (requestedBankId) return requestedBankId;
  const linked = await tx
    .select({ bankAccountId: bankTransactions.bankAccountId })
    .from(bankTransactions)
    .where(eq(bankTransactions.referenceId, txId))
    .limit(1);
  return linked[0]?.bankAccountId ?? null;
}

async function updateCustomerReceipt(args: {
  txId: string;
  customerTx: typeof customerLedgerTransactions.$inferSelect;
  input: z.infer<typeof editReceiptSchema>;
  newAmount: number;
  effectiveDate: Date;
  actorEmail: string;
}) {
  const { txId, customerTx, input, newAmount, effectiveDate, actorEmail } = args;

  if (customerTx.orderId) {
    return NextResponse.json(
      {
        success: false,
        error: 'This receipt belongs to a sale order. Edit the order from the Orders screen instead.',
      },
      { status: 409 }
    );
  }
  if (customerTx.customerId === 'walkin') {
    return NextResponse.json(
      { success: false, error: 'Walk-in transactions cannot be edited from Cash Receiving.' },
      { status: 400 }
    );
  }
  if (!isCustomerReceiptType(customerTx.transactionType)) {
    return NextResponse.json(
      {
        success: false,
        error: `Ledger entry "${customerTx.transactionType}" cannot be edited from Cash Receiving.`,
      },
      { status: 409 }
    );
  }

  const nextType = input.transactionType?.trim() || customerTx.transactionType;
  if (!isCustomerReceiptType(nextType)) {
    return NextResponse.json(
      { success: false, error: `Receipt type "${nextType}" cannot be edited here.` },
      { status: 400 }
    );
  }

  const customer = await db.query.customers.findFirst({
    where: eq(customers.id, customerTx.customerId),
  });
  if (!customer) {
    return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });
  }

  const isOut = isOutflowType(nextType);
  const mode: PaymentMode = modeFromReceiptType(nextType);
  if ((input.paymentMode && input.paymentMode !== mode) || (mode === "Cash" && input.bankAccountId))
    return NextResponse.json({ success: false, error: 'Check the payment method.' }, { status: 400 });
  const finalType = nextType;

  const wantsBank = mode === 'Online / Bank' || mode === 'Cheque';
  const wantsCheque = mode === 'Cheque';
  const meta = parseReceiptDescription(customerTx.description);
  if (wantsBank) {
    const issue = receiptIssue(input.amount, input.bankAccountId,
      !isOut && !wantsCheque, input.proofUrl === undefined ? customerTx.proofUrl : input.proofUrl,
      wantsCheque ? (input.chequeNumber ?? meta.chequeNumber ?? '') : undefined);
    if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });
  }
  const keys = await paymentKeys(input.proofUrl === undefined ? customerTx.proofUrl : input.proofUrl,
    input.bankAccountId, wantsCheque ? input.chequeNumber ?? meta.chequeNumber : null);
  const result = await financialChange('Customer entry', txId, actorEmail, async (tx) => {
    await claimPayment(tx, txId, keys);
    await checkOpenDays(tx, customerTx.transactionDate, effectiveDate);
    await tx.execute(sql`SELECT id FROM customers WHERE id = ${customerTx.customerId} FOR UPDATE`);

    const bankAccountId = wantsBank
      ? await resolveBankAccountId(tx, txId, input.bankAccountId ?? null)
      : null;

    if (wantsBank && !bankAccountId) {
      throw new Error('Select the bank account for this online / cheque receipt.');
    }

    let bankLabel: string | null = null;
    if (wantsBank && bankAccountId) {
      const account = await tx.query.bankAccounts.findFirst({
        where: eq(bankAccounts.id, bankAccountId),
      });
      if (!account) throw new Error('Selected bank account not found.');
      bankLabel = `${account.bankName} - ${account.accountNumber}`;
    }

    const finalDescription = buildReceiptDescription({
      note: input.description ?? meta.note,
      bankLabel,
      chequeNumber: wantsCheque ? input.chequeNumber ?? meta.chequeNumber : null,
      chequeBank: wantsCheque ? input.chequeBank ?? meta.chequeBank : null,
      chequeDueDate: wantsCheque ? input.chequeDueDate ?? meta.chequeDueDate : null,
      createdBy: meta.createdBy,
      editedBy: actorEmail,
    });

    const proofUrl =
      input.proofUrl === undefined ? customerTx.proofUrl : input.proofUrl?.trim() || null;

    await tx
      .update(customerLedgerTransactions)
      .set({
        transactionType: finalType,
        debitAmount: (isOut ? newAmount : 0).toFixed(2),
        creditAmount: (isOut ? 0 : newAmount).toFixed(2),
        description: finalDescription,
        collectorName: input.collectorName?.trim() || customerTx.collectorName || 'Counter Cashier',
        proofUrl,
        transactionDate: effectiveDate,
      })
      .where(eq(customerLedgerTransactions.id, txId));

    // Rebuild every running balance for this khata, oldest first.
    const rows = await tx.query.customerLedgerTransactions.findMany({
      where: eq(customerLedgerTransactions.customerId, customerTx.customerId),
      orderBy: [asc(customerLedgerTransactions.transactionDate), asc(customerLedgerTransactions.id)],
    });

    let running = 0;
    let lastPaymentDate: Date | null = null;
    for (const row of rows) {
      running = roundMoney(running + Number(row.debitAmount || 0) - Number(row.creditAmount || 0));
      if (roundMoney(Number(row.runningBalance || 0)) !== running) {
        await tx
          .update(customerLedgerTransactions)
          .set({ runningBalance: running.toFixed(2) })
          .where(eq(customerLedgerTransactions.id, row.id));
      }
      if (Number(row.creditAmount || 0) > 0 && (!lastPaymentDate || row.transactionDate > lastPaymentDate)) {
        lastPaymentDate = row.transactionDate;
      }
    }

    await tx
      .update(customers)
      .set({ currentBalance: running.toFixed(2), lastPaymentDate })
      .where(eq(customers.id, customerTx.customerId));

    // Keep the bank ledger in step: remove the old link, then post the corrected one.
    await reverseBankTransactionsByReference(tx, txId);
    if (wantsBank && bankAccountId) {
      await recordBankTransaction(tx, {
        bankAccountId,
        sourceType: isOut ? 'Customer Refund' : 'Cash Receiving',
        referenceId: txId,
        voucherNumber: customerTx.voucherNumber,
        partyName: customer.name,
        description: isOut
          ? `Customer Payout (${customer.name}): corrected receipt`
          : `Customer Receipt (${customer.name}): corrected receipt`,
        inflowAmount: isOut ? 0 : newAmount,
        outflowAmount: isOut ? newAmount : 0,
        createdByUserId: actorEmail,
        transactionDate: effectiveDate,
      });
    }

    return { newBalance: running };
  });

  return NextResponse.json({
    success: true,
    data: {
      id: txId,
      transactionType: finalType,
      previousAmount: roundMoney(
        Number(isOut ? customerTx.debitAmount : customerTx.creditAmount) || 0
      ),
      newAmount,
      newBalance: result.newBalance,
      partyName: customer.name,
    },
    message: `Receipt corrected to Rs. ${newAmount.toLocaleString()}`,
  });
}

async function updateVendorPayout(args: {
  txId: string;
  vendorTx: typeof vendorLedgerTransactions.$inferSelect;
  input: z.infer<typeof editReceiptSchema>;
  newAmount: number;
  effectiveDate: Date;
  actorEmail: string;
}) {
  const { txId, vendorTx, input, newAmount, effectiveDate, actorEmail } = args;

  if (vendorTx.transactionType !== 'PAYMENT') {
    return NextResponse.json(
      { success: false, error: 'Only vendor payments can be edited from this screen.' },
      { status: 409 }
    );
  }
  if (vendorTx.purchaseId) {
    return NextResponse.json(
      {
        success: false,
        error: 'This payment is linked to a purchase bill. Edit the bill from Purchases instead.',
      },
      { status: 409 }
    );
  }

  const vendor = await db.query.vendors.findFirst({
    where: eq(vendors.id, vendorTx.vendorId),
  });
  if (!vendor) {
    return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
  }

  const mode: PaymentMode = input.paymentMode ?? modeFromVendorPaymentMode(vendorTx.paymentMode);
  const wantsBank = mode === 'Online / Bank' || mode === 'Cheque';
  const wantsCheque = mode === 'Cheque';
  const meta = parseReceiptDescription(vendorTx.description);

  const issue = supplierPaymentIssue(input.amount, mode, input.bankAccountId, input.chequeNumber ?? meta.chequeNumber);
  if (issue) return NextResponse.json({ success: false, error: issue }, { status: 400 });

  const keys = await paymentKeys(input.proofUrl === undefined ? vendorTx.proofAttachmentUrl : input.proofUrl,
    input.bankAccountId, wantsCheque ? input.chequeNumber ?? meta.chequeNumber : vendorTx.referenceNumber);
  const result = await financialChange('Supplier payment', txId, actorEmail, async (tx) => {
    await claimPayment(tx, txId, keys);
    await checkOpenDays(tx, vendorTx.transactionDate, effectiveDate);
    await tx.execute(sql`SELECT id FROM vendors WHERE id = ${vendorTx.vendorId} FOR UPDATE`);

    const bankAccountId = wantsBank
      ? await resolveBankAccountId(tx, txId, input.bankAccountId ?? null)
      : null;
    if (wantsBank && !bankAccountId) {
      throw new Error('Select the bank account this bank / cheque payout was debited from.');
    }

    let bankLabel: string | null = null;
    if (wantsBank && bankAccountId) {
      const account = await tx.query.bankAccounts.findFirst({
        where: eq(bankAccounts.id, bankAccountId),
      });
      if (!account) throw new Error('Selected bank account not found.');
      bankLabel = `${account.bankName} - ${account.accountNumber}`;
    }

    const finalDescription = buildReceiptDescription({
      note: input.description ?? meta.note,
      bankLabel,
      chequeNumber: wantsCheque ? input.chequeNumber ?? meta.chequeNumber : null,
      chequeBank: wantsCheque ? input.chequeBank ?? meta.chequeBank : null,
      chequeDueDate: wantsCheque ? input.chequeDueDate ?? meta.chequeDueDate : null,
      createdBy: meta.createdBy,
      editedBy: actorEmail,
    });

    const referenceNumber =
      wantsCheque && input.chequeNumber?.trim()
        ? input.chequeNumber.trim()
        : vendorTx.referenceNumber;

    await tx
      .update(vendorLedgerTransactions)
      .set({
        amount: newAmount.toFixed(2),
        paymentMode: vendorPaymentModeFromMode(mode),
        referenceNumber,
        description: finalDescription,
        proofAttachmentUrl:
          input.proofUrl === undefined ? vendorTx.proofAttachmentUrl : input.proofUrl?.trim() || null,
        transactionDate: effectiveDate,
      })
      .where(eq(vendorLedgerTransactions.id, txId));

    // Vendor balance = opening balance + bills - payments, so rebuild it from the ledger.
    const rows = await tx.query.vendorLedgerTransactions.findMany({
      where: eq(vendorLedgerTransactions.vendorId, vendorTx.vendorId),
      orderBy: [
        asc(vendorLedgerTransactions.transactionDate),
        asc(vendorLedgerTransactions.createdAt),
        asc(vendorLedgerTransactions.id),
      ],
    });

    let running = roundMoney(Number(vendor.openingBalance || 0));
    for (const row of rows) {
      const reduces =
        row.transactionType === 'PAYMENT' || row.transactionType === 'CREDIT_NOTE';
      running = roundMoney(running + (reduces ? -Number(row.amount || 0) : Number(row.amount || 0)));
      if (row.id === txId && running < 0) throw new Error('Payment exceeds the amount owed on that date.');
      if (roundMoney(Number(row.balanceAfter || 0)) !== running) {
        await tx
          .update(vendorLedgerTransactions)
          .set({ balanceAfter: running.toFixed(2) })
          .where(eq(vendorLedgerTransactions.id, row.id));
      }
    }

    if (running < 0) throw new Error('Payment exceeds the remaining supplier balance.');
    await tx
      .update(vendors)
      .set({ currentBalance: running.toFixed(2) })
      .where(eq(vendors.id, vendorTx.vendorId));

    await reverseBankTransactionsByReference(tx, txId);
    if (wantsBank && bankAccountId) {
      await recordBankTransaction(tx, {
        bankAccountId,
        sourceType: 'Vendor Payout',
        referenceId: txId,
        voucherNumber: referenceNumber || txId,
        partyName: vendor.name,
        description: `Vendor Payout (${vendor.name}): corrected receipt`,
        inflowAmount: 0,
        outflowAmount: newAmount,
        createdByUserId: actorEmail,
        transactionDate: effectiveDate,
      });
    }

    return { newBalance: running };
  });

  return NextResponse.json({
    success: true,
    data: {
      id: txId,
      transactionType: 'PAYMENT',
      previousAmount: roundMoney(Number(vendorTx.amount || 0)),
      newAmount,
      newBalance: result.newBalance,
      partyName: vendor.name,
    },
    message: `Vendor payout corrected to Rs. ${newAmount.toLocaleString()}`,
  });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(_req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;

    const customerTx = await db.query.customerLedgerTransactions.findFirst({
      where: eq(customerLedgerTransactions.id, id),
    });

    if (customerTx) {
      return NextResponse.json({
        success: true,
        data: {
          id: customerTx.id,
          partyType: 'Customer',
          partyId: customerTx.customerId,
          transactionType: customerTx.transactionType,
          amount: Number(
            isOutflowType(customerTx.transactionType)
              ? customerTx.debitAmount
              : customerTx.creditAmount
          ),
          description: customerTx.description,
          collectorName: customerTx.collectorName,
          proofUrl: customerTx.proofUrl,
          transactionDate: toDateInputValue(customerTx.transactionDate),
          editable: !customerTx.orderId,
        },
      });
    }

    const vendorTx = await db.query.vendorLedgerTransactions.findFirst({
      where: eq(vendorLedgerTransactions.id, id),
    });

    if (!vendorTx) {
      return NextResponse.json({ success: false, error: 'Receipt not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: vendorTx.id,
        partyType: 'Vendor',
        partyId: vendorTx.vendorId,
        transactionType: vendorTx.transactionType,
        amount: Number(vendorTx.amount),
        description: vendorTx.description,
        collectorName: 'Admin',
        proofUrl: vendorTx.proofAttachmentUrl,
        paymentMode: vendorTx.paymentMode,
        transactionDate: toDateInputValue(vendorTx.transactionDate),
        editable: vendorTx.transactionType === 'PAYMENT' && !vendorTx.purchaseId,
      },
    });
  } catch (error: unknown) {
    console.error('GET /api/cash-receiving/[id] error:', error);
    return NextResponse.json({ success: false, error: 'Failed to load receipt' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;

    const customerTx = await db.query.customerLedgerTransactions.findFirst({
      where: eq(customerLedgerTransactions.id, id),
    });

    if (customerTx) {
      if (customerTx.orderId) {
        return NextResponse.json(
          { success: false, error: 'Receipts linked to an order cannot be deleted directly. Edit or cancel the order instead.' },
          { status: 400 }
        );
      }
      if (customerTx.customerId === 'walkin') {
        return NextResponse.json(
          { success: false, error: 'Walk-in transactions cannot be deleted from Cash Receiving.' },
          { status: 400 }
        );
      }
      if (!isCustomerReceiptType(customerTx.transactionType)) {
        return NextResponse.json(
          { success: false, error: `Ledger entry "${customerTx.transactionType}" cannot be deleted here.` },
          { status: 409 }
        );
      }

      const customer = await db.query.customers.findFirst({
        where: eq(customers.id, customerTx.customerId),
      });
      if (!customer) {
        return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });
      }

      const result = await financialChange('Customer entry', id, authCheck.user.email, async (tx) => {
        await checkOpenDays(tx, customerTx.transactionDate);
        await tx.execute(sql`SELECT id FROM customers WHERE id = ${customerTx.customerId} FOR UPDATE`);
        await reverseBankTransactionsByReference(tx, id);
        await tx.delete(customerLedgerTransactions).where(eq(customerLedgerTransactions.id, id));

        const rows = await tx.query.customerLedgerTransactions.findMany({
          where: eq(customerLedgerTransactions.customerId, customerTx.customerId),
          orderBy: [asc(customerLedgerTransactions.transactionDate), asc(customerLedgerTransactions.id)],
        });

        let running = 0;
        let lastPaymentDate: Date | null = null;
        for (const row of rows) {
          running = roundMoney(running + Number(row.debitAmount || 0) - Number(row.creditAmount || 0));
          if (roundMoney(Number(row.runningBalance || 0)) !== running) {
            await tx
              .update(customerLedgerTransactions)
              .set({ runningBalance: running.toFixed(2) })
              .where(eq(customerLedgerTransactions.id, row.id));
          }
          if (Number(row.creditAmount || 0) > 0 && (!lastPaymentDate || row.transactionDate > lastPaymentDate)) {
            lastPaymentDate = row.transactionDate;
          }
        }

        await tx
          .update(customers)
          .set({
            currentBalance: running.toFixed(2),
            lastPaymentDate,
          })
          .where(eq(customers.id, customerTx.customerId));

        return { newBalance: running };
      });

      return NextResponse.json({
        success: true,
        data: {
          id,
          partyType: 'Customer',
          partyId: customerTx.customerId,
          partyName: customer.name,
          newBalance: result.newBalance,
        },
        message: `Receipt ${customerTx.voucherNumber} deleted and ${customer.name} balance updated to Rs. ${result.newBalance.toLocaleString()}`,
      });
    }

    const vendorTx = await db.query.vendorLedgerTransactions.findFirst({
      where: eq(vendorLedgerTransactions.id, id),
    });

    if (!vendorTx) {
      return NextResponse.json({ success: false, error: 'Receipt not found' }, { status: 404 });
    }

    if (vendorTx.transactionType !== 'PAYMENT' || vendorTx.purchaseId) {
      return NextResponse.json(
        { success: false, error: 'Only standalone vendor payouts can be deleted here.' },
        { status: 400 }
      );
    }

    const vendor = await db.query.vendors.findFirst({
      where: eq(vendors.id, vendorTx.vendorId),
    });
    if (!vendor) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }

    const result = await financialChange('Supplier payment', id, authCheck.user.email, async (tx) => {
      await checkOpenDays(tx, vendorTx.transactionDate);
      await tx.execute(sql`SELECT id FROM vendors WHERE id = ${vendorTx.vendorId} FOR UPDATE`);
      await reverseBankTransactionsByReference(tx, id);
      await tx.delete(vendorLedgerTransactions).where(eq(vendorLedgerTransactions.id, id));

      const newBalance = await rebuildVendorLedgerBalances(tx, vendorTx.vendorId);
      return { newBalance };
    });

    return NextResponse.json({
      success: true,
      data: {
        id,
        partyType: 'Vendor',
        partyId: vendorTx.vendorId,
        partyName: vendor.name,
        newBalance: result.newBalance,
      },
      message: `Vendor payout deleted and ${vendor.name} balance updated to Rs. ${result.newBalance.toLocaleString()}`,
    });
  } catch (error: unknown) {
    if (error instanceof ClosedDay) return error.response();
    console.error('DELETE /api/cash-receiving/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete receipt' },
      { status: 500 }
    );
  }
}
