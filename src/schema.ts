import { relations, sql } from 'drizzle-orm';
import {
  pgTable, primaryKey, check, type AnyPgColumn,
  text,
  timestamp,
  boolean,
  index,
  uniqueIndex,
  numeric,
  integer,
  date,
  varchar,
  serial,
  bigserial,
  bigint,
  jsonb,
} from 'drizzle-orm/pg-core';

// --------------------------------------------------------------------------
// 1. RE-EXPORT BETTER AUTH TABLES & DEMO TABLE
// --------------------------------------------------------------------------
export * from './auth-schema';

export const productGroups = pgTable("product_groups", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  active: boolean("active").default(true).notNull(),
  discount: numeric("discount",{precision:5,scale:2}).default("0").notNull(),
  reward: numeric("reward",{precision:5,scale:2}).default("0").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, t=>[
  check("product_groups_code_check",sql`${t.code} ~ '^[A-Z]{1,4}$'`),
  check("product_groups_name_check",sql`length(trim(${t.name})) between 1 and 60`),
  check("product_groups_discount_check",sql`${t.discount} between 0 and 100`),
  check("product_groups_reward_check",sql`${t.reward} between 0 and 100`),
]);

export const productGroupAssignments = pgTable("product_group_assignments", {
  id: bigserial("id",{mode:"bigint"}).primaryKey(),
  productId: text("product_id").notNull(),
  groupCode: text("group_code").references(()=>productGroups.code),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, t=>[index("group_product_latest").on(t.productId,t.id.desc())]);

export const inventoryBatches = pgTable('inventory_batches', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  productId: text('product_id').notNull(),
  source: text('source').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
  quantity: integer('quantity').notNull(),
  remaining: integer('remaining').notNull(),
  cost: numeric('cost', { precision: 16, scale: 6 }),
}, t => [
  check('inventory_batches_cost_check', sql`${t.cost} is null or ${t.cost} >= 0`),
  index('fifo_open').on(t.productId,t.id).where(sql`${t.remaining} <> 0`),
  index('fifo_receipts').on(t.source,t.productId),
]);

export const inventoryMovements = pgTable('inventory_movements', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  batchId: bigint('batch_id', { mode: 'bigint' }).notNull().references(() => inventoryBatches.id),
  document: text('document').notNull(),
  line: text('line').notNull(),
  originalSale: text('original_sale'),
  quantity: integer('quantity').notNull(),
  reversed: boolean('reversed').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).default(sql`clock_timestamp()`).notNull(),
}, t => [
  index('fifo_document').on(t.document,t.line).where(sql`not ${t.reversed}`),
  index('fifo_returns').on(t.originalSale,t.batchId).where(sql`not ${t.reversed}`),
]);

export const demoUsers = pgTable('demo_users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// --------------------------------------------------------------------------
// 2. MULTI-BRANCH CONFIGURATION
// --------------------------------------------------------------------------
export const branches = pgTable('branches', {
  id: varchar('id', { length: 50 }).primaryKey(), // 'main', 'branch-2', 'branch-3'
  name: varchar('name', { length: 255 }).notNull(),
  shortName: varchar('short_name', { length: 100 }).notNull(),
  address: text('address').notNull(),
  phone: varchar('phone', { length: 50 }).notNull(),
  managerName: varchar('manager_name', { length: 150 }).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// --------------------------------------------------------------------------
// 3. PRODUCTS & INVENTORY MANAGEMENT
// --------------------------------------------------------------------------
export const products = pgTable(
  'products',
  {
    id: varchar('id', { length: 50 }).primaryKey(), // 'PRD-101'
    sku: varchar('sku', { length: 100 }).notNull().unique(), // 'CRN-CD70-PST'
    name: varchar('name', { length: 255 }).notNull(),
    brand: varchar('brand', { length: 100 }).default('Crown').notNull(),
    category: varchar('category', { length: 100 }).notNull(),
    listingType: varchar('listing_type', { length: 30 }).default('Wholesale').notNull(), // 'Wholesale' | 'Retail' | 'Both'
    bikeModel: varchar('bike_model', { length: 100 }).notNull(),
    costPrice: numeric('cost_price', { precision: 10, scale: 2 }).default('0.00').notNull(),
    retailPrice: numeric('retail_price', { precision: 10, scale: 2 }).default('0.00').notNull(),
    wholesalePrice: numeric('wholesale_price', { precision: 10, scale: 2 }).default('0.00').notNull(),
    totalStock: integer('total_stock').default(0).notNull(),
    lowStockThreshold: integer('low_stock_threshold').default(15).notNull(),
    unit: varchar('unit', { length: 30 }).default('Pcs').notNull(),
    imageUrl: text('image_url').default('/logo.png').notNull(),
    status: varchar('status', { length: 30 }).default('In Stock').notNull(), // 'In Stock' | 'Low Stock' | 'Out of Stock'
    isPinned: boolean('is_pinned').default(false).notNull(),
    isFixedRate: boolean('is_fixed_rate').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('products_sku_idx').on(table.sku),
    index('products_category_idx').on(table.category),
    index('products_bike_model_idx').on(table.bikeModel),
    index('products_status_idx').on(table.status),
  ]
);

export const orderGroupDiscounts = pgTable('order_group_discounts', {
  lineId: text('line_id').primaryKey(),
  orderId: varchar('order_id',{length:50}).notNull().references(() => orders.id,{onDelete:'cascade'}),
  code: text('code').notNull(),
  name: text('name').notNull(),
  percent: numeric('percent',{precision:5,scale:2}).notNull(),
  eligible: boolean('eligible').notNull(),
  gross: numeric('gross',{precision:16,scale:2}).notNull(),
  discount: numeric('discount',{precision:16,scale:2}).notNull(),
}, t => [
  index('order_group_invoice').on(t.orderId),
  check('group_percent',sql`${t.percent} between 0 and 100`),
  check('group_amount',sql`${t.gross} >= 0 and ${t.discount} between 0 and ${t.gross}`),
  check('group_eligible',sql`${t.eligible} or ${t.discount} = 0`),
]);

export const productBranchStock = pgTable(
  'product_branch_stock',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    stockQuantity: integer('stock_quantity').default(0).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('pbs_product_branch_idx').on(table.productId, table.branchId),
    uniqueIndex('uq_pbs_product_branch').on(table.productId, table.branchId),
  ]
);

export const productPriceHistory = pgTable('product_price_history', {
  id: varchar('id', { length: 100 }).primaryKey(),
  productId: varchar('product_id', { length: 50 })
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  oldCostPrice: numeric('old_cost_price', { precision: 10, scale: 2 }),
  newCostPrice: numeric('new_cost_price', { precision: 10, scale: 2 }),
  oldWholesalePrice: numeric('old_wholesale_price', { precision: 10, scale: 2 }).notNull(),
  newWholesalePrice: numeric('new_wholesale_price', { precision: 10, scale: 2 }).notNull(),
  oldRetailPrice: numeric('old_retail_price', { precision: 10, scale: 2 }).notNull(),
  newRetailPrice: numeric('new_retail_price', { precision: 10, scale: 2 }).notNull(),
  reason: text('reason'),
  changedByUserId: text('changed_by_user_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// --------------------------------------------------------------------------
// 4. TRADE PROMOTIONAL SCHEMES
// --------------------------------------------------------------------------
export const tradeSchemes = pgTable(
  'trade_schemes',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    schemeType: varchar('scheme_type', { length: 50 }).notNull(), // 'buy_x_get_y' | 'net_rate'
    buyQuantity: integer('buy_quantity').default(1).notNull(),
    freeQuantity: integer('free_quantity').default(0).notNull(),
    netSchemeRate: numeric('net_scheme_rate', { precision: 10, scale: 2 }),
    applicableTier: varchar('applicable_tier', { length: 50 }).default('Wholesale Only').notNull(),
    validFrom: timestamp('valid_from').notNull(),
    validTo: timestamp('valid_to').notNull(),
    status: varchar('status', { length: 30 }).default('Active').notNull(), // 'Active' | 'Paused' | 'Expired'
    remarks: text('remarks'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('trade_schemes_product_idx').on(table.productId),
    index('trade_schemes_status_idx').on(table.status),
  ]
);

// --------------------------------------------------------------------------
// 5. CUSTOMERS & WHOLESALE DEALERS
// --------------------------------------------------------------------------
export const customers = pgTable(
  'customers',
  {
    id: varchar('id', { length: 50 }).primaryKey(), // 'CUST-002'
    name: varchar('name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 50 }).notNull().unique(),
    city: varchar('city', { length: 100 }).default('Karachi').notNull(),
    route: varchar('route', { length: 150 }).default('Saddar Counter').notNull(),
    salesman: varchar('salesman', { length: 100 }).default('Counter Cashier').notNull(),
    customerType: varchar('customer_type', { length: 50 }).default('Wholesale Dealer').notNull(),
    paymentMethod: varchar('payment_method', { length: 50 }).default('Credit / Khata').notNull(),
    openingBalance: numeric('opening_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    currentBalance: numeric('current_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    creditLimit: numeric('credit_limit', { precision: 12, scale: 2 }).default('100000.00').notNull(),
    defaultDiscountPercent: numeric('default_discount_percent', { precision: 5, scale: 2 }).default('0.00').notNull(),
    lastPaymentDate: timestamp('last_payment_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('customers_phone_idx').on(table.phone),
    index('customers_route_idx').on(table.route),
  ]
);

// --------------------------------------------------------------------------
// 6. SALES ORDERS & INVOICES
// --------------------------------------------------------------------------
export const orders = pgTable(
  'orders',
  {
    id: varchar('id', { length: 50 }).primaryKey(), // 'ORD-9842'
    invoiceNumber: varchar('invoice_number', { length: 50 }).notNull().unique(), // 'SA-64276'
    customerId: varchar('customer_id', { length: 50 }).notNull().default('walkin'),
    customerName: varchar('customer_name', { length: 255 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 50 }),
    customerCity: varchar('customer_city', { length: 100 }).default('Karachi').notNull(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    orderType: varchar('order_type', { length: 30 }).default('Wholesale').notNull(), // 'Wholesale' | 'Retail'
    orderStatus: varchar('order_status', { length: 30 }).default('Completed').notNull(), // 'Completed' | 'Pending' | 'In-Progress' | 'Cancelled'
    paymentMethod: varchar('payment_method', { length: 50 }).default('Cash on Counter').notNull(),
    subtotalAmount: numeric('subtotal_amount', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 10, scale: 2 }).default('0.00').notNull(),
    shippingCharges: numeric('shipping_charges', { precision: 10, scale: 2 }).default('0.00').notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    cashReceived: numeric('cash_received', { precision: 12, scale: 2 }).default('0.00').notNull(),
    onlineReceived: numeric('online_received', { precision: 12, scale: 2 }).default('0.00').notNull(),
    bankAccountId: varchar('bank_account_id', { length: 50 }),
    bankAccountName: varchar('bank_account_name', { length: 150 }),
    courierId: varchar('courier_id', { length: 50 }),
    courierName: varchar('courier_name', { length: 120 }),
    courierDeductionPercent: numeric('courier_deduction_percent', { precision: 5, scale: 2 }).default('0.00').notNull(),
    courierDeductionAmount: numeric('courier_deduction_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    courierNetReceivable: numeric('courier_net_receivable', { precision: 12, scale: 2 }).default('0.00').notNull(),
    paymentProofUrl: text('payment_proof_url'),
    changeReturned: numeric('change_returned', { precision: 10, scale: 2 }).default('0.00').notNull(),
    netBalanceAdded: numeric('net_balance_added', { precision: 12, scale: 2 }).default('0.00').notNull(),
    remarks: text('remarks'),
    createdByUserId: text('created_by_user_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_invoice_idx').on(table.invoiceNumber),
    index('orders_customer_idx').on(table.customerId),
    index('orders_branch_idx').on(table.branchId),
    index('orders_status_idx').on(table.orderStatus),
    index('orders_created_at_idx').on(table.createdAt),
  ]
);

export const orderProductRewards = pgTable("order_product_rewards", {
  orderId: varchar("order_id",{length:50}).notNull().references(() => orders.id,{onDelete:"cascade"}),
  productId: varchar("product_id",{length:50}).notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  rate: numeric("rate",{precision:5,scale:2}).notNull(),
}, t => [
  primaryKey({columns:[t.orderId,t.productId]}),
  check("reward_rate",sql`${t.rate} between 0 and 100`),
]);

export const orderItems = pgTable(
  'order_items',
  {
    saleUnitCost: numeric('sale_unit_cost', { precision: 10, scale: 2 }),
    id: varchar('id', { length: 100 }).primaryKey(),
    orderId: varchar('order_id', { length: 50 })
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 50 }).notNull(),
    productName: varchar('product_name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 100 }).notNull(),
    bikeModel: varchar('bike_model', { length: 100 }).notNull(),
    category: varchar('category', { length: 100 }).notNull(),
    unitRate: numeric('unit_rate', { precision: 10, scale: 2 }).notNull(),
    pricingTier: varchar('pricing_tier', { length: 30 }).default('Wholesale').notNull(),
    isSchemeApplied: boolean('is_scheme_applied').default(false).notNull(),
    schemeRate: numeric('scheme_rate', { precision: 10, scale: 2 }),
    quantity: integer('quantity').notNull(),
    freeQuantity: integer('free_quantity').default(0).notNull(),
    isFixedRate: boolean('is_fixed_rate').default(false).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [
    index('order_items_order_idx').on(table.orderId),
    index('order_items_product_idx').on(table.productId),
  ]
);

// --------------------------------------------------------------------------
// 7. CUSTOMER LEDGER TRANSACTIONS (KHATA)
// --------------------------------------------------------------------------
export const customerLedgerTransactions = pgTable(
  'customer_ledger_transactions',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    customerId: varchar('customer_id', { length: 50 })
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    orderId: varchar('order_id', { length: 50 })
      .references(() => orders.id, { onDelete: 'set null' }),
    branchId: varchar('branch_id', { length: 50 })
      .references(() => branches.id, { onDelete: 'set null' }),
    voucherNumber: varchar('voucher_number', { length: 100 }).notNull().unique(),
    transactionType: varchar('transaction_type', { length: 50 }).notNull(), // 'Sale Invoice' | 'Cash Recovery' | 'Bank Transfer' | 'Return Adjustment' | 'Opening Balance'
    description: text('description').notNull(),
    debitAmount: numeric('debit_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    creditAmount: numeric('credit_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    runningBalance: numeric('running_balance', { precision: 12, scale: 2 }).notNull(),
    collectorName: varchar('collector_name', { length: 100 }),
    proofUrl: text('proof_url'),
    transactionDate: timestamp('transaction_date').defaultNow().notNull(),
  },
  (table) => [
    index('clt_customer_idx').on(table.customerId),
    index('clt_voucher_idx').on(table.voucherNumber),
    index('clt_date_idx').on(table.transactionDate),
  ]
);

// --------------------------------------------------------------------------
// 8. TEAM MEMBERS & EMPLOYEES
// --------------------------------------------------------------------------
export const teamMembers = pgTable(
  'team_members',
  {
    id: varchar('id', { length: 50 }).primaryKey(), // 'mem-1'
    name: varchar('name', { length: 255 }).notNull(),
    role: varchar('role', { length: 150 }).notNull(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    phone: varchar('phone', { length: 50 }).notNull(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    avatarUrl: text('avatar_url'),
    status: varchar('status', { length: 30 }).default('active').notNull(), // 'active' | 'on-duty' | 'on-leave'
    joinedDate: timestamp('joined_date').defaultNow().notNull(),
  },
  (table) => [index('team_branch_idx').on(table.branchId)]
);

// --------------------------------------------------------------------------
// 9. ATTENDANCE LOGGING
// --------------------------------------------------------------------------
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    employeeId: varchar('employee_id', { length: 50 })
      .notNull()
      .references(() => teamMembers.id, { onDelete: 'restrict' }),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    attendanceDate: date('attendance_date').notNull(),
    status: varchar('status', { length: 30 }).default('present').notNull(), // 'present' | 'late' | 'half-day' | 'absent' | 'on-leave'
    checkInTime: varchar('check_in_time', { length: 20 }).default('--').notNull(),
    checkOutTime: varchar('check_out_time', { length: 20 }).default('--').notNull(),
    shiftTiming: varchar('shift_timing', { length: 50 }).default('09:00 AM - 07:00 PM').notNull(),
    overtimeHours: numeric('overtime_hours', { precision: 4, scale: 2 }).default('0.00').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('att_employee_date_idx').on(table.employeeId, table.attendanceDate),
    uniqueIndex('uq_attendance_emp_date').on(table.employeeId, table.attendanceDate),
    index('att_branch_idx').on(table.branchId),
  ]
);

// --------------------------------------------------------------------------
// 10. DELIVERY RIDERS & GPS FLEET TRACKING
// --------------------------------------------------------------------------
export const deliveryRiders = pgTable(
  'delivery_riders',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 50 }).notNull().unique(),
    vehicleNumber: varchar('vehicle_number', { length: 50 }).notNull(),
    currentStatus: varchar('current_status', { length: 30 }).default('offline').notNull(), // 'idle' | 'en_route_delivery' | 'offline'
    currentLatitude: numeric('current_latitude', { precision: 10, scale: 6 }).default('24.860700').notNull(),
    currentLongitude: numeric('current_longitude', { precision: 10, scale: 6 }).default('67.001100').notNull(),
    activeOrderId: varchar('active_order_id', { length: 50 })
      .references(() => orders.id, { onDelete: 'set null' }),
    lastPingAt: timestamp('last_ping_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('riders_status_idx').on(table.currentStatus)]
);

export const riderLocationLogs = pgTable(
  'rider_location_logs',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    riderId: varchar('rider_id', { length: 50 })
      .notNull()
      .references(() => deliveryRiders.id, { onDelete: 'cascade' }),
    latitude: numeric('latitude', { precision: 10, scale: 6 }).notNull(),
    longitude: numeric('longitude', { precision: 10, scale: 6 }).notNull(),
    speedKmh: numeric('speed_kmh', { precision: 5, scale: 2 }),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (table) => [index('rll_rider_time_idx').on(table.riderId, table.recordedAt)]
);

// --------------------------------------------------------------------------
// 11. NOTIFICATIONS & SYSTEM HEALTH
// --------------------------------------------------------------------------
export const notifications = pgTable(
  'notifications',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
    notificationType: varchar('notification_type', { length: 50 }).notNull(), // 'orders' | 'stock' | 'attendance' | 'pricing' | 'system'
    branchId: varchar('branch_id', { length: 50 }).references(() => branches.id),
    isRead: boolean('is_read').default(false).notNull(),
    isUrgent: boolean('is_urgent').default(false).notNull(),
    actionUrl: text('action_url'),
    actionLabel: varchar('action_label', { length: 100 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notif_type_idx').on(table.notificationType),
    index('notif_read_idx').on(table.isRead),
    index('notif_created_at_idx').on(table.createdAt),
  ]
);

export const branchNodes = pgTable('branch_nodes', {
  id: varchar('id', { length: 50 }).primaryKey(), // 'main', 'branch-2', 'branch-3'
  branchId: varchar('branch_id', { length: 50 })
    .notNull()
    .references(() => branches.id),
  counterName: varchar('counter_name', { length: 150 }).notNull(),
  ipAddress: varchar('ip_address', { length: 50 }).notNull(),
  pingLatencyMs: integer('ping_latency_ms').default(15).notNull(),
  status: varchar('status', { length: 30 }).default('online').notNull(), // 'online' | 'degraded' | 'offline'
  lastSyncTime: timestamp('last_sync_time').defaultNow().notNull(),
  syncHealth: varchar('sync_health', { length: 50 }).default('Fully Operational').notNull(),
});

// --------------------------------------------------------------------------
// 12. BANK ACCOUNTS CONFIGURATION (ONLINE / SPLIT PAYMENTS)
// --------------------------------------------------------------------------
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: varchar('id', { length: 50 }).primaryKey(), // 'BANK-001'
    bankName: varchar('bank_name', { length: 100 }).notNull(), // 'Meezan Bank' | 'HBL' | 'JazzCash' etc.
    accountTitle: varchar('account_title', { length: 150 }).notNull(), // 'Sarfraz Autos'
    accountNumber: varchar('account_number', { length: 100 }).notNull(), // '0102-0105488172'
    branchName: varchar('branch_name', { length: 150 }), // 'Saddar Branch Karachi'
    iban: varchar('iban', { length: 100 }), // 'PK36MEZN...'
    isActive: boolean('is_active').default(true).notNull(),
    currentBalance: numeric('current_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('bank_accounts_active_idx').on(table.isActive),
  ]
);

// 12b. BANK TRANSACTIONS (PER-BANK LEDGER: INFLOWS & OUTFLOWS)
export const bankTransactions = pgTable(
  'bank_transactions',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    bankAccountId: varchar('bank_account_id', { length: 50 })
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    sourceType: varchar('source_type', { length: 40 }).notNull(), // 'POS Sale' | 'Cash Receiving' | 'Vendor Payout' | 'Customer Refund' | 'Manual Adjustment'
    referenceId: varchar('reference_id', { length: 100 }),
    voucherNumber: varchar('voucher_number', { length: 60 }),
    partyName: varchar('party_name', { length: 255 }),
    description: text('description').notNull(),
    inflowAmount: numeric('inflow_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    outflowAmount: numeric('outflow_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    runningBalance: numeric('running_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    createdByUserId: varchar('created_by_user_id', { length: 120 }).default('Admin').notNull(),
    transactionDate: timestamp('transaction_date').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('bank_tx_account_idx').on(table.bankAccountId),
    index('bank_tx_date_idx').on(table.transactionDate),
    index('bank_tx_ref_idx').on(table.referenceId),
  ]
);

// --------------------------------------------------------------------------
// 13. RELATIONS DEFINITIONS (DRIZZLE ORM)
// --------------------------------------------------------------------------
export const productsRelations = relations(products, ({ many }) => ({
  branchStock: many(productBranchStock),
  priceHistory: many(productPriceHistory),
  tradeSchemes: many(tradeSchemes),
  orderItems: many(orderItems),
}));

export const tradeSchemesRelations = relations(tradeSchemes, ({ one }) => ({
  product: one(products, {
    fields: [tradeSchemes.productId],
    references: [products.id],
  }),
}));

export const productBranchStockRelations = relations(productBranchStock, ({ one }) => ({
  product: one(products, {
    fields: [productBranchStock.productId],
    references: [products.id],
  }),
  branch: one(branches, {
    fields: [productBranchStock.branchId],
    references: [branches.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  branch: one(branches, {
    fields: [orders.branchId],
    references: [branches.id],
  }),
  bankAccount: one(bankAccounts, {
    fields: [orders.bankAccountId],
    references: [bankAccounts.id],
  }),
  items: many(orderItems),
  ledgerTransaction: one(customerLedgerTransactions),
}));

export const bankAccountsRelations = relations(bankAccounts, ({ many }) => ({
  orders: many(orders),
  transactions: many(bankTransactions),
}));

export const bankTransactionsRelations = relations(bankTransactions, ({ one }) => ({
  bankAccount: one(bankAccounts, {
    fields: [bankTransactions.bankAccountId],
    references: [bankAccounts.id],
  }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

export const customersRelations = relations(customers, ({ many }) => ({
  orders: many(orders),
  transactions: many(customerLedgerTransactions),
}));

export const customerLedgerTransactionsRelations = relations(customerLedgerTransactions, ({ one }) => ({
  customer: one(customers, {
    fields: [customerLedgerTransactions.customerId],
    references: [customers.id],
  }),
  order: one(orders, {
    fields: [customerLedgerTransactions.orderId],
    references: [orders.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one, many }) => ({
  branch: one(branches, {
    fields: [teamMembers.branchId],
    references: [branches.id],
  }),
  attendance: many(attendanceRecords),
}));

export const attendanceRecordsRelations = relations(attendanceRecords, ({ one }) => ({
  employee: one(teamMembers, {
    fields: [attendanceRecords.employeeId],
    references: [teamMembers.id],
  }),
  branch: one(branches, {
    fields: [attendanceRecords.branchId],
    references: [branches.id],
  }),
}));

export const deliveryRidersRelations = relations(deliveryRiders, ({ one, many }) => ({
  activeOrder: one(orders, {
    fields: [deliveryRiders.activeOrderId],
    references: [orders.id],
  }),
  logs: many(riderLocationLogs),
}));

// --------------------------------------------------------------------------
// 13. VENDORS & PURCHASES (INWARD STOCK & SUPPLIER KHATA)
// --------------------------------------------------------------------------
export const vendors = pgTable(
  'vendors',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    contactPerson: varchar('contact_person', { length: 150 }),
    phone: varchar('phone', { length: 50 }).notNull(),
    email: varchar('email', { length: 100 }),
    city: varchar('city', { length: 100 }).default('Karachi').notNull(),
    address: text('address'),
    openingBalance: numeric('opening_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    currentBalance: numeric('current_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    status: varchar('status', { length: 30 }).default('Active').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('vendors_name_idx').on(table.name),
    index('vendors_phone_idx').on(table.phone),
  ]
);

export const purchases = pgTable(
  'purchases',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    invoiceNumber: varchar('invoice_number', { length: 100 }).notNull(),
    vendorId: varchar('vendor_id', { length: 50 })
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    vendorName: varchar('vendor_name', { length: 255 }).notNull(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    subtotalAmount: numeric('subtotal_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    discountMode: varchar('discount_mode', { length: 20 }).default('percent').notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    balanceDue: numeric('balance_due', { precision: 12, scale: 2 }).default('0.00').notNull(),
    paymentStatus: varchar('payment_status', { length: 30 }).default('Unpaid').notNull(),
    billAttachmentUrl: text('bill_attachment_url'),
    remarks: text('remarks'),
    purchaseDate: timestamp('purchase_date').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('purchases_vendor_idx').on(table.vendorId),
    uniqueIndex('uq_purchases_vendor_invoice').on(table.vendorId, table.invoiceNumber),
    index('purchases_branch_idx').on(table.branchId),
    index('purchases_date_idx').on(table.purchaseDate),
  ]
);

export const purchaseItems = pgTable(
  'purchase_items',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    purchaseId: varchar('purchase_id', { length: 50 })
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id),
    productName: varchar('product_name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 100 }).notNull(),
    bikeModel: varchar('bike_model', { length: 100 }).default('Universal').notNull(),
    purchaseRate: numeric('purchase_rate', { precision: 10, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull(),
    freeQuantity: integer('free_quantity').default(0).notNull(),
    isNetScheme: boolean('is_net_scheme').default(false).notNull(),
    isFixedRate: boolean('is_fixed_rate').default(false).notNull(),
    schemeNote: varchar('scheme_note', { length: 100 }),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [
    index('purchase_items_purchase_idx').on(table.purchaseId),
    index('purchase_items_product_idx').on(table.productId),
  ]
);

export const vendorLedgerTransactions = pgTable(
  'vendor_ledger_transactions',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    vendorId: varchar('vendor_id', { length: 50 })
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    purchaseId: varchar('purchase_id', { length: 50 }).references(() => purchases.id, { onDelete: 'set null' }),
    branchId: varchar('branch_id', { length: 50 }).references(() => branches.id, { onDelete: 'set null' }),
    transactionType: varchar('transaction_type', { length: 30 }).notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    balanceAfter: numeric('balance_after', { precision: 12, scale: 2 }).notNull(),
    paymentMode: varchar('payment_mode', { length: 50 }).default('Cash').notNull(),
    referenceNumber: varchar('reference_number', { length: 100 }),
    proofAttachmentUrl: text('proof_attachment_url'),
    description: text('description').notNull(),
    transactionDate: timestamp('transaction_date').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('vendor_ledger_vendor_idx').on(table.vendorId),
    index('vendor_ledger_date_idx').on(table.transactionDate),
  ]
);

export const vendorsRelations = relations(vendors, ({ many }) => ({
  purchases: many(purchases),
  transactions: many(vendorLedgerTransactions),
}));

export const purchasesRelations = relations(purchases, ({ one, many }) => ({
  vendor: one(vendors, {
    fields: [purchases.vendorId],
    references: [vendors.id],
  }),
  branch: one(branches, {
    fields: [purchases.branchId],
    references: [branches.id],
  }),
  items: many(purchaseItems),
  ledgerTransaction: one(vendorLedgerTransactions),
}));

export const purchaseItemsRelations = relations(purchaseItems, ({ one }) => ({
  purchase: one(purchases, {
    fields: [purchaseItems.purchaseId],
    references: [purchases.id],
  }),
  product: one(products, {
    fields: [purchaseItems.productId],
    references: [products.id],
  }),
}));

export const vendorLedgerTransactionsRelations = relations(vendorLedgerTransactions, ({ one }) => ({
  vendor: one(vendors, {
    fields: [vendorLedgerTransactions.vendorId],
    references: [vendors.id],
  }),
  purchase: one(purchases, {
    fields: [vendorLedgerTransactions.purchaseId],
    references: [purchases.id],
  }),
}));

// 13. COURIER / COD SERVICES & LEDGER (PostEx, TCS, Leopards, etc.)
export const couriers = pgTable(
  'couriers',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    contactPhone: varchar('contact_phone', { length: 50 }),
    defaultDeductionPercent: numeric('default_deduction_percent', { precision: 5, scale: 2 }).default('4.00').notNull(),
    currentBalance: numeric('current_balance', { precision: 12, scale: 2 }).default('0.00').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('couriers_active_idx').on(table.isActive)]
);

export const courierLedgerTransactions = pgTable(
  'courier_ledger_transactions',
  {
    returnId: varchar('return_id', { length: 50 }).unique().references((): AnyPgColumn => saleReturns.id),
    originalTransactionId: varchar('original_transaction_id', { length: 100 }).references((): AnyPgColumn => courierLedgerTransactions.id),
    adjustmentReason: text('adjustment_reason'),
    id: varchar('id', { length: 100 }).primaryKey(),
    courierId: varchar('courier_id', { length: 50 })
      .notNull()
      .references(() => couriers.id, { onDelete: 'restrict' }),
    orderId: varchar('order_id', { length: 50 }),
    invoiceNumber: varchar('invoice_number', { length: 100 }).notNull(),
    transactionType: varchar('transaction_type', { length: 30 }).notNull(), // 'COD_DISPATCH' | 'SETTLEMENT' | 'COD_RETURN'
    grossAmount: numeric('gross_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    deductionPercent: numeric('deduction_percent', { precision: 5, scale: 2 }).default('0.00').notNull(),
    deductionAmount: numeric('deduction_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    netAmount: numeric('net_amount', { precision: 12, scale: 2 }).notNull(),
    runningBalance: numeric('running_balance', { precision: 12, scale: 2 }).notNull(),
    bankAccountName: varchar('bank_account_name', { length: 150 }),
    description: text('description').notNull(),
    transactionDate: timestamp('transaction_date').defaultNow().notNull(),
  },
  (table) => [
    index('courier_tx_courier_idx').on(table.courierId),
    index('courier_tx_date_idx').on(table.transactionDate),
  ]
);

export const couriersRelations = relations(couriers, ({ many }) => ({
  transactions: many(courierLedgerTransactions),
}));

export const courierLedgerTransactionsRelations = relations(courierLedgerTransactions, ({ one }) => ({
  courier: one(couriers, {
    fields: [courierLedgerTransactions.courierId],
    references: [couriers.id],
  }),
}));

// 14. BRANCH-TO-BRANCH STOCK TRANSFERS (With Purchase Cost Valuation & Settlement)
export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    transferNumber: varchar('transfer_number', { length: 50 }).notNull().unique(),
    fromBranchId: varchar('from_branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    toBranchId: varchar('to_branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    totalItems: integer('total_items').default(0).notNull(),
    totalQuantity: integer('total_quantity').default(0).notNull(),
    totalValue: numeric('total_value', { precision: 12, scale: 2 }).default('0.00').notNull(),
    remarks: text('remarks'),
    transferredBy: varchar('transferred_by', { length: 120 }).default('Admin').notNull(),
    transferDate: timestamp('transfer_date').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('stock_transfers_from_idx').on(table.fromBranchId),
    index('stock_transfers_to_idx').on(table.toBranchId),
    index('stock_transfers_date_idx').on(table.transferDate),
  ]
);

export const stockTransferItems = pgTable(
  'stock_transfer_items',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    transferId: varchar('transfer_id', { length: 50 })
      .notNull()
      .references(() => stockTransfers.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id),
    productName: varchar('product_name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 100 }).notNull(),
    bikeModel: varchar('bike_model', { length: 100 }).notNull(),
    quantity: integer('quantity').notNull(),
    freeQuantity: integer('free_quantity').default(0).notNull(),
    unitCost: numeric('unit_cost', { precision: 10, scale: 2 }).default('0.00').notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).default('0.00').notNull(),
  },
  (table) => [index('stock_transfer_items_transfer_idx').on(table.transferId)]
);

export const stockTransfersRelations = relations(stockTransfers, ({ one, many }) => ({
  fromBranch: one(branches, {
    fields: [stockTransfers.fromBranchId],
    references: [branches.id],
  }),
  toBranch: one(branches, {
    fields: [stockTransfers.toBranchId],
    references: [branches.id],
  }),
  items: many(stockTransferItems),
}));

export const stockTransferItemsRelations = relations(stockTransferItems, ({ one }) => ({
  transfer: one(stockTransfers, {
    fields: [stockTransferItems.transferId],
    references: [stockTransfers.id],
  }),
  product: one(products, {
    fields: [stockTransferItems.productId],
    references: [products.id],
  }),
}));

// 15. DAY-END CASH REGISTER & CASH-IN-HAND TRACKING
export const cashRegisterSessions = pgTable(
  'cash_register_sessions',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    registerDate: varchar('register_date', { length: 20 }).notNull(), // YYYY-MM-DD
    openingCash: numeric('opening_cash', { precision: 12, scale: 2 }).default('0.00').notNull(),
    actualCountedCash: numeric('actual_counted_cash', { precision: 12, scale: 2 }),
    expectedClosingCash: numeric('expected_closing_cash', { precision: 12, scale: 2 }).default('0.00').notNull(),
    difference: numeric('difference', { precision: 12, scale: 2 }).default('0.00').notNull(),
    status: varchar('status', { length: 20 }).default('Open').notNull(), // 'Open' | 'Closed'
    notes: text('notes'),
    openedBy: varchar('opened_by', { length: 120 }).default('Admin').notNull(),
    closedBy: varchar('closed_by', { length: 120 }),
    closedAt: timestamp('closed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('cash_reg_branch_date_idx').on(table.branchId, table.registerDate),
    uniqueIndex('uq_cash_reg_branch_date').on(table.branchId, table.registerDate),
  ]
);

export const cashRegisterEntries = pgTable(
  'cash_register_entries',
  {
    id: varchar('id', { length: 80 }).primaryKey(),
    sessionId: varchar('session_id', { length: 50 })
      .notNull()
      .references(() => cashRegisterSessions.id, { onDelete: 'cascade' }),
    entryType: varchar('entry_type', { length: 20 }).notNull(), // 'CASH_IN' | 'EXPENSE' | 'CASH_OUT'
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    description: text('description').notNull(),
    recordedBy: varchar('recorded_by', { length: 120 }).default('Admin').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('cash_reg_entries_session_idx').on(table.sessionId)]
);

export const cashRegisterSessionsRelations = relations(cashRegisterSessions, ({ one, many }) => ({
  branch: one(branches, {
    fields: [cashRegisterSessions.branchId],
    references: [branches.id],
  }),
  entries: many(cashRegisterEntries),
}));

export const cashRegisterEntriesRelations = relations(cashRegisterEntries, ({ one }) => ({
  session: one(cashRegisterSessions, {
    fields: [cashRegisterEntries.sessionId],
    references: [cashRegisterSessions.id],
  }),
}));

// 16. INTER-BRANCH SETTLEMENT LEDGER (Receivable / Payable & Payments Between Branches)
export const branchSettlementTransactions = pgTable(
  'branch_settlement_transactions',
  {
    id: varchar('id', { length: 80 }).primaryKey(),
    fromBranchId: varchar('from_branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    toBranchId: varchar('to_branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    transferId: varchar('transfer_id', { length: 50 }).references(() => stockTransfers.id, {
      onDelete: 'set null',
    }),
    transactionType: varchar('transaction_type', { length: 20 }).notNull(), // 'TRANSFER' | 'PAYMENT'
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paymentMode: varchar('payment_mode', { length: 50 }).default('Stock Valuation').notNull(),
    referenceNumber: varchar('reference_number', { length: 100 }),
    notes: text('notes'),
    transactionDate: timestamp('transaction_date').defaultNow().notNull(),
    createdByUserId: varchar('created_by_user_id', { length: 120 }).default('Admin').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('branch_settle_pair_idx').on(table.fromBranchId, table.toBranchId),
    index('branch_settle_date_idx').on(table.transactionDate),
  ]
);

export const branchSettlementTransactionsRelations = relations(
  branchSettlementTransactions,
  ({ one }) => ({
    fromBranch: one(branches, {
      fields: [branchSettlementTransactions.fromBranchId],
      references: [branches.id],
    }),
    toBranch: one(branches, {
      fields: [branchSettlementTransactions.toBranchId],
      references: [branches.id],
    }),
    transfer: one(stockTransfers, {
      fields: [branchSettlementTransactions.transferId],
      references: [stockTransfers.id],
    }),
  })
);

// 17. SALE RETURNS (Customer Returned Goods -> Stock IN + Ledger Credit / Refund)
export const saleReturns = pgTable(
  'sale_returns',
  {
    id: varchar('id', { length: 50 }).primaryKey(),
    courierCollectionStatus: varchar('courier_collection_status', { length: 32 }),
    refundResponsibility: varchar('refund_responsibility', { length: 20 }),
    courierAdjustmentAmount: numeric('courier_adjustment_amount', { precision: 12, scale: 2 }),
    returnNumber: varchar('return_number', { length: 50 }).notNull().unique(),
    orderId: varchar('order_id', { length: 50 }).references(() => orders.id, { onDelete: 'set null' }),
    invoiceNumber: varchar('invoice_number', { length: 50 }),
    customerId: varchar('customer_id', { length: 50 }).notNull(),
    customerName: varchar('customer_name', { length: 255 }).notNull(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    returnType: varchar('return_type', { length: 20 }).default('Normal Return').notNull(),
    refundMode: varchar('refund_mode', { length: 40 }).default('Ledger Credit').notNull(),
    bankAccountId: varchar('bank_account_id', { length: 50 }).references(() => bankAccounts.id, { onDelete: 'set null' }),
    subtotalAmount: numeric('subtotal_amount', { precision: 12, scale: 2 }),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }),
    totalItems: integer('total_items').default(0).notNull(),
    totalQuantity: integer('total_quantity').default(0).notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    reason: text('reason'),
    createdByUserId: varchar('created_by_user_id', { length: 120 }).default('Admin').notNull(),
    returnDate: timestamp('return_date').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('sale_returns_customer_idx').on(table.customerId),
    index('sale_returns_order_idx').on(table.orderId),
    index('sale_returns_branch_idx').on(table.branchId),
    index('sale_returns_date_idx').on(table.returnDate),
  ]
);

export const saleReturnItems = pgTable(
  'sale_return_items',
  {
    replacementUnitCost: numeric('replacement_unit_cost', { precision: 10, scale: 2 }),
    id: varchar('id', { length: 100 }).primaryKey(),
    returnId: varchar('return_id', { length: 50 })
      .notNull()
      .references(() => saleReturns.id, { onDelete: 'cascade' }),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id),
    productName: varchar('product_name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 100 }).notNull(),
    bikeModel: varchar('bike_model', { length: 100 }).notNull(),
    unitRate: numeric('unit_rate', { precision: 10, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [index('sale_return_items_return_idx').on(table.returnId)]
);

export const saleReturnsRelations = relations(saleReturns, ({ one, many }) => ({
  branch: one(branches, {
    fields: [saleReturns.branchId],
    references: [branches.id],
  }),
  order: one(orders, {
    fields: [saleReturns.orderId],
    references: [orders.id],
  }),
  items: many(saleReturnItems),
  claims: many(claimItems),
}));

export const saleReturnItemsRelations = relations(saleReturnItems, ({ one }) => ({
  saleReturn: one(saleReturns, {
    fields: [saleReturnItems.returnId],
    references: [saleReturns.id],
  }),
  product: one(products, {
    fields: [saleReturnItems.productId],
    references: [products.id],
  }),
}));

// 17b. CLAIM ITEMS (Defective / Warranty Returns held separately from sellable stock)
export const claimItems = pgTable(
  'claim_items',
  {
    id: varchar('id', { length: 100 }).primaryKey(),
    returnId: varchar('return_id', { length: 50 })
      .notNull()
      .references(() => saleReturns.id, { onDelete: 'cascade' }),
    returnNumber: varchar('return_number', { length: 50 }).notNull(),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id),
    productName: varchar('product_name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 100 }).notNull(),
    bikeModel: varchar('bike_model', { length: 100 }).notNull(),
    customerId: varchar('customer_id', { length: 50 }).notNull(),
    customerName: varchar('customer_name', { length: 255 }).notNull(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    quantity: integer('quantity').notNull(),
    unitRate: numeric('unit_rate', { precision: 10, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
    reason: text('reason'),
    status: varchar('status', { length: 30 }).default('Pending').notNull(),
    sentAt: timestamp('sent_at'),
    companyNote: text('company_note'),
    claimDate: timestamp('claim_date').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('claim_items_status_idx').on(table.status),
    index('claim_items_branch_idx').on(table.branchId),
    index('claim_items_date_idx').on(table.claimDate),
    index('claim_items_return_idx').on(table.returnId),
  ]
);

export const claimItemsRelations = relations(claimItems, ({ one }) => ({
  saleReturn: one(saleReturns, {
    fields: [claimItems.returnId],
    references: [saleReturns.id],
  }),
  product: one(products, {
    fields: [claimItems.productId],
    references: [products.id],
  }),
  branch: one(branches, {
    fields: [claimItems.branchId],
    references: [branches.id],
  }),
}));

// --------------------------------------------------------------------------
// 18. STAFF ACCESS ACCOUNTS (Role & Branch-Based Permissions)
// --------------------------------------------------------------------------
export const staffAccounts = pgTable(
  'staff_accounts',
  {
    id: varchar('id', { length: 60 }).primaryKey(),
    teamMemberId: varchar('team_member_id', { length: 50 })
      .notNull()
      .unique()
      .references(() => teamMembers.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }).notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: varchar('role', { length: 50 }).default('staff').notNull(),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id),
    allowedPages: jsonb('allowed_pages').$type<string[]>().default(['counter', 'orders', 'sale-returns']).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('staff_accounts_email_idx').on(table.email),
    index('staff_accounts_branch_idx').on(table.branchId),
  ]
);

export const staffAccountsRelations = relations(staffAccounts, ({ one }) => ({
  teamMember: one(teamMembers, {
    fields: [staffAccounts.teamMemberId],
    references: [teamMembers.id],
  }),
  branch: one(branches, {
    fields: [staffAccounts.branchId],
    references: [branches.id],
  }),
}));

// --------------------------------------------------------------------------
// 19. VENDOR REORDER QUEUE (1-Click Add to Reorder from POS / Stock Alerts)
// --------------------------------------------------------------------------
export const reorderQueue = pgTable(
  'reorder_queue',
  {
    id: varchar('id', { length: 60 }).primaryKey(),
    productId: varchar('product_id', { length: 50 })
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    branchId: varchar('branch_id', { length: 50 })
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    requestedQty: integer('requested_qty').default(10).notNull(),
    note: text('note'),
    status: varchar('status', { length: 20 }).default('pending').notNull(), // 'pending' | 'ordered'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('reorder_queue_product_branch_idx').on(table.productId, table.branchId),
    uniqueIndex('uq_reorder_queue_product_branch').on(table.productId, table.branchId),
    index('reorder_queue_status_idx').on(table.status),
  ]
);

export const reorderQueueRelations = relations(reorderQueue, ({ one }) => ({
  product: one(products, {
    fields: [reorderQueue.productId],
    references: [products.id],
  }),
  branch: one(branches, {
    fields: [reorderQueue.branchId],
    references: [branches.id],
  }),
}));

// --------------------------------------------------------------------------
// 20. PERSISTENT IDEMPOTENCY KEYS & RIDER DEVICE TOKENS
// --------------------------------------------------------------------------
export const paymentClaims = pgTable("payment_claims", {
  fingerprint: text("fingerprint").primaryKey(),
  ownerId: text("owner_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    key: varchar('key', { length: 128 }).primaryKey(),
    scope: varchar('scope', { length: 64 }).notNull(),
    responseJson: jsonb('response_json').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (table) => [index('idempotency_expires_idx').on(table.expiresAt)]
);

export const riderDeviceTokens = pgTable(
  'rider_device_tokens',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    riderId: varchar('rider_id', { length: 50 })
      .notNull()
      .references(() => deliveryRiders.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    isRevoked: boolean('is_revoked').default(false).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('rider_tokens_rider_idx').on(table.riderId)]
);

export const courierPaymentAllocations = pgTable('courier_payment_allocations', {
  settlementId: varchar('settlement_id', { length: 100 }).notNull().references(() => courierLedgerTransactions.id),
  dispatchId: varchar('dispatch_id', { length: 100 }).notNull().references(() => courierLedgerTransactions.id),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, t => [
  primaryKey({ columns: [t.settlementId, t.dispatchId] }),
  index('courier_allocation_dispatch_idx').on(t.dispatchId),
  check('courier_allocation_positive', sql`${t.amount} > 0`),
]);

export const closingHistory = pgTable('cash_register_closing_history', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  registerDate: varchar('register_date', { length: 10 }).notNull(),
  event: text('event').notNull(),
  actor: text('actor').notNull(),
  reason: text('reason'),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [index('register_closing_date_idx').on(t.registerDate, t.id)]);

export const financialAuditLogs = pgTable('financial_audit_logs', {
  id: serial('id').primaryKey(),
  recordType: text('record_type').notNull(),
  recordId: text('record_id').notNull(),
  action: text('action').notNull(),
  actor: text('actor').notNull(),
  reason: text('reason'),
  beforeData: jsonb('before_data').notNull(),
  afterData: jsonb('after_data'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
}, t => [index('financial_audit_date_idx').on(t.recordedAt, t.id)]);
