// Run from the project root with @electric-sql/pglite 0.3.14 available on NODE_PATH.
// Uses an in-memory database only. The app database module and network calls are disabled.
delete process.env.DATABASE_URL;
global.fetch = async () => { throw Error("Network access disabled for financial tests"); };
const fs = require("fs"), ts = require("typescript"), path = require("path"), assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite"), { drizzle } = require("drizzle-orm/pglite");
const { getTableConfig, PgDialect } = require("drizzle-orm/pg-core");
const pg = new PGlite();
const session = async () => ({ user: { userType: "admin", email: "admin@example.invalid" } });
const modules = { "@/lib/session": { requirePermission: session, requireAdmin: session, requireMasterAdmin: session }, "@/lib/r2": { paymentSlipDigest: async (url) => url.includes("missing") ? false : url.split("/").pop() } };
// Load the real route handlers with local test substitutes for identity and file storage.
function load(key) {
    if (modules[key])
        return modules[key];
    if (key === "@/db")
        throw Error("No external database");
    const o = modules[key] = {}, file = "src/" + key.slice(2) + ".ts";
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
    new Function("exports", "require", code)(o, k => k.startsWith("@/") ? load(k) : k.startsWith(".") ? load(path.posix.join(path.posix.dirname(key), k)) : require(k));
    return o;
}
const schema = load("@/schema"), db = drizzle(pg, { schema });
modules["@/db"] = { db, getTxDb: () => db };
const get = async (sql) => (await pg.query(sql)).rows;
// Minimal table fixtures derived from the application schema, with synthetic opening balances.
async function setup() {
    const dialect = new PgDialect();
    for (const name of ["bankAccounts", "bankTransactions", "cashRegisterSessions", "cashRegisterEntries", "paymentClaims", "idempotencyKeys", "customerLedgerTransactions", "customers", "orders", "orderItems", "branches", "products", "notifications", "tradeSchemes"]) {
        const t = getTableConfig(schema[name]);
        const cols = t.columns.map(c => {
            let d = c.default;
            const value = d === undefined ? "" : " default " + (typeof d === "object" ? dialect.sqlToQuery(d).sql : typeof d === "string" ? "'" + d + "'" : d);
            return '"' + c.name + '" ' + c.getSQLType() + (c.primary ? " primary key" : c.isUnique ? " unique" : "") + value;
        });
        await pg.exec('create table "' + t.name + '" (' + cols.join(",") + ')');
    }
    await pg.exec("insert into branches(id) values('main');insert into bank_accounts(id,bank_name,account_title,account_number) values ('bank','Demo','Shop','123');insert into customers(id,name,phone,current_balance,opening_balance) values('cust','Customer','555',500,500);insert into products(id,name,sku,wholesale_price,retail_price,total_stock,cost_price) values('p','Part','sku',100,100,20,50)");
}
const ledger = "customers/[id]/ledger", manual = "bank-accounts/[id]/ledger", sale = "orders", register = "cash-register";
const slip = n => "https://test.r2.dev/payment-slips/" + String(n).padStart(36, "0") + ".jpg";
const receipt = { transactionType: "Bank Transfer", paymentMethod: "Online / Bank", amount: 50, bankAccountId: "bank", proofUrl: slip(1) };
const order = { items: [{ productId: "p", quantity: 1 }], onlineReceived: 100, paymentMethod: "Online Transfer", bankAccountId: "bank", paymentProofUrl: slip(2) };
const adj = { entryType: "Deposit", amount: 55, description: "Owner capital", referenceNumber: "ABC123" };
const expense = { action: "add_entry", paymentSource: "Online / Bank", entryType: "EXPENSE", amount: 15, description: "Shop rent", bankAccountId: "bank", referenceNumber: "RENT10" };
async function post(route, body, key = crypto.randomUUID()) {
    const id = route === ledger ? "cust" : "bank";
    const req = { nextUrl: { pathname: "/api/" + route.replace("[id]", id) }, headers: new Headers({ "idempotency-key": key }), json: async () => body };
    const res = await load("@/app/api/" + route + "/route").POST(req, { params: Promise.resolve({ id }) });
    const json = await res.json();
    return [res.status, json.error || "ok"];
}
const totals = () => get("select (select count(*) from bank_transactions) entries,(select current_balance from bank_accounts where id='bank') bank,(select current_balance from customers where id='cust') customer,(select total_stock from products where id='p') stock,(select count(*) from orders) orders,(select count(*) from customer_ledger_transactions) ledger,(select count(*) from payment_claims) claims");
async function run() {
    await setup();
    let checks = 0;
    function check(actual, expected) { assert.deepStrictEqual(actual, expected); checks++; }
    async function expectStatus(route, body, code, key) { const [status, reason] = await post(route, body, key); if (status !== code)
        throw Error(route + ": " + status + " " + reason + " expected " + code); checks++; }
    await pg.exec("update bank_accounts set current_balance=300");
    const dated = { ...receipt, transactionDate: "2025-01-10" };
    await expectStatus(ledger, dated, 200, "receipt");
    check((await totals())[0], { entries: 1, bank: '350.00', customer: '450.00', orders: 0, ledger: 1, stock: 20, claims: 1 });
    await expectStatus(ledger, dated, 200, "receipt");
    await expectStatus(ledger, { ...dated, amount: 60 }, 409, "receipt");
    await expectStatus(ledger, dated, 409);
    await expectStatus(sale, { ...order, paymentProofUrl: dated.proofUrl }, 409);
    await expectStatus(sale, { ...order, customerId: "cust", orderDate: "2025-01-07" }, 200);
    check(await get("select running_balance from bank_transactions order by transaction_date"), [{ running_balance: "400.00" }, { running_balance: "450.00" }]);
    check((await totals())[0].customer, "450.00");
    await expectStatus(sale, order, 409);
    const split = { ...order, paymentMethod: "Split (Cash + Online)", cashReceived: 40, onlineReceived: 60, paymentProofUrl: slip(3) };
    await expectStatus(sale, split, 200, "split");
    await expectStatus(sale, split, 200, "split");
    check((await totals())[0].bank, "510.00");
    check((await totals())[0].stock, 18);
    check((await get("select count(*) n from orders o join bank_transactions b on b.reference_id=o.id and b.inflow_amount=o.online_received"))[0].n, 2);
    check((await get("select count(*) n from customer_ledger_transactions c join bank_transactions b on b.reference_id=c.id and b.inflow_amount=c.credit_amount"))[0].n, 1);
    await expectStatus(manual, adj, 200, "adj");
    await expectStatus(manual, adj, 200, "adj");
    await expectStatus(manual, { ...adj, referenceNumber: "aBc 123" }, 409);
    await expectStatus(register, { ...expense, referenceNumber: adj.referenceNumber }, 409);
    await expectStatus(register, expense, 200);
    await expectStatus(register, expense, 409);
    check((await totals())[0].bank, "550.00");
    const stable = await totals();
    for (const [route, body] of [[ledger, { ...receipt, bankAccountId: null }], [ledger, { ...receipt, proofUrl: null }], [ledger, { ...receipt, transactionType: "Cash Recovery" }], [ledger, { ...receipt, amount: 0.001 }], [sale, { ...order, bankAccountId: null }], [sale, { ...order, paymentProofUrl: null }], [sale, { ...order, paymentMethod: "Cash on Counter", cashReceived: 100 }], [manual, { ...adj, description: "adj" }], [manual, { ...adj, referenceNumber: "" }], [register, { ...expense, referenceNumber: "" }], [register, { ...expense, paymentSource: "Cash" }], [register, { ...expense, entryType: "unknown" }]])
        await expectStatus(route, body, 400);
    check(await totals(), stable);
    // Simulate a late failure after the sale or payment has started writing.
    const oldLog = console.error;
    try {
        console.error = () => { };
        await pg.exec("alter table bank_transactions add constraint fail_test check (false) not valid");
        for (const [route, body] of [[ledger, { ...receipt, proofUrl: slip(5) }], [sale, { ...order, paymentProofUrl: slip(6) }], [manual, { ...adj, referenceNumber: 'F1' }], [register, { ...expense, referenceNumber: 'F2' }]]) {
            await expectStatus(route, body, 500);
            check(await totals(), stable);
        }
        await pg.exec("alter table bank_transactions drop constraint fail_test");
    }
    finally {
        console.error = oldLog;
    }
    await expectStatus(sale, { ...order, paymentProofUrl: slip(6) }, 200);
    const race = await Promise.all([post(manual, { ...adj, referenceNumber: 'parallel' }), post(manual, { ...adj, referenceNumber: 'parallel' })]);
    check(race.map(x => x[0]).sort(), [200, 409]);
    check((await totals())[0].bank, "705.00");
    const { saveOnce } = load("@/lib/security/idempotency");
    const rejected = await saveOnce({ headers: new Headers({ "idempotency-key": "test-rejection" }), nextUrl: { pathname: "/test" } }, {}, "test", [], async (tx) => {
        await tx.update(schema.bankAccounts).set({ currentBalance: '0' });
        return Response.json({ error: "invalid" }, { status: 400 });
    });
    check(rejected.status, 400);
    check((await totals())[0].bank, "705.00");
    const beforeEdits = await totals();
    const [savedOrder] = await get('select id,xmin::text version from orders limit 1');
    async function rejectEdit(route, id, body) {
        const req = { headers: new Headers(), json: async () => body };
        const res = await load("@/app/api/" + route + "/route").PATCH(req, { params: Promise.resolve({ id }) });
        const message = (await res.json()).error || "";
        if (res.status !== 400 || !message.includes('payment method'))
            throw Error(route + " " + res.status + " " + message);
        checks++;
    }
    await rejectEdit('orders/[id]', savedOrder.id, { editVersion: savedOrder.version, paymentMethod: "Cash on Counter", cashReceived: 100, onlineReceived: 100, bankAccountId: "bank" });
    const [tx] = await get("select id from customer_ledger_transactions where transaction_type='Bank Transfer' limit 1");
    await rejectEdit('cash-receiving/[id]', tx.id, { transactionType: "Cash Recovery", amount: 50, paymentMode: "Cash", bankAccountId: "bank" });
    check(await totals(), beforeEdits);
    await expectStatus(ledger, { transactionType: "Cash Recovery", paymentMethod: "Cash Recovery", amount: 20 }, 200);
    check((await totals())[0].bank, '705.00');
    const cheque = { transactionType: "Cheque Receipt", paymentMethod: "Cheque", amount: 80, bankAccountId: "bank", chequeNumber: "CH123" };
    await expectStatus(ledger, cheque, 200);
    await expectStatus(ledger, cheque, 409);
    await expectStatus(manual, { ...adj, entryType: "Withdrawal", referenceNumber: "WD-333" }, 200);
    check((await totals())[0].bank, "730.00");
    const beforeBad = await totals();
    await pg.exec("update bank_accounts set is_active=false");
    try {
        console.error = () => { };
        await expectStatus(ledger, { ...receipt, proofUrl: slip(9) }, 409);
        await expectStatus(sale, { ...order, paymentProofUrl: slip(10) }, 409);
    }
    finally {
        console.error = oldLog;
    }
    check(await totals(), beforeBad);
    console.log(checks + " isolated checks passed");
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
