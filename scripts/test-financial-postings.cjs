// Run from the project root with @electric-sql/pglite 0.3.14 available on NODE_PATH.
// Uses an in-memory database only. The app database module and network calls are disabled.
delete process.env.DATABASE_URL;
global.fetch = async () => { throw Error("Network access disabled for financial tests"); };
const fs = require("fs"), ts = require("typescript"), path = require("path"), assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite"), { drizzle } = require("drizzle-orm/pglite");
const { getTableConfig, PgDialect } = require("drizzle-orm/pg-core");
const pg = new PGlite();
const session = async () => ({ user: { userType: "admin", email: "admin@example.invalid" } });
const modules = { "next/headers": {headers:async()=>new Headers()}, "@/lib/session": { requirePermission: session, requireAdmin: session, requireMasterAdmin: session }, "@/lib/r2": { paymentSlipDigest: async (url) => url.includes("missing") ? false : url.split("/").pop() } };
// Load the real route handlers with local test substitutes for identity and file storage.
function load(key) {
    if (modules[key])
        return modules[key];
    if (key === "@/db")
        throw Error("No external database");
    const o = modules[key] = {}, file = "src/" + key.slice(2) + ".ts";
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
    new Function("exports", "require", code)(o, k => modules[k] ?? (k.startsWith("@/") ? load(k) : k.startsWith(".") ? load(path.posix.join(path.posix.dirname(key), k)) : require(k)));
    return o;
}
const schema = load("@/schema"), db = drizzle(pg, { schema });
modules["@/db"] = { db, getTxDb: () => db };
const get = async (sql) => (await pg.query(sql)).rows;
// Minimal table fixtures derived from the application schema, with synthetic opening balances.
async function setup() {
    const dialect = new PgDialect();
    for (const name of ["reorderQueue","purchases","purchaseItems","stockTransfers","stockTransferItems","claimItems", "couriers", "courierLedgerTransactions", "courierPaymentAllocations", "closingHistory", "staffAccounts", "teamMembers", "bankAccounts", "bankTransactions", "cashRegisterSessions", "cashRegisterEntries", "paymentClaims", "idempotencyKeys", "customerLedgerTransactions", "customers", "orders", "orderItems", "branches", "products", "notifications", "tradeSchemes", "saleReturns", "saleReturnItems", "financialAuditLogs", "vendors", "vendorLedgerTransactions"]) {
        const t = getTableConfig(schema[name]);
        const cols = t.columns.map(c => {
            let d = c.default;
            const value = Array.isArray(d) ? " default '" + JSON.stringify(d) + "'" : d === undefined ? "" : " default " + (typeof d === "object" ? dialect.sqlToQuery(d).sql : typeof d === "string" ? "'" + d + "'" : d);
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
    await testStockAlerts(check);
    function check(actual, expected) { assert.deepStrictEqual(actual, expected); checks++; }
    async function expectStatus(route, body, code, key) { const [status, reason] = await post(route, body, key); if (status !== code)
        throw Error(route + ": " + status + " " + reason + " expected " + code); checks++; }
    const balanceReport = query => load("@/app/api/reports/balance-sheet/route").GET({nextUrl:new URL("http://isolated.test/?"+query)});
    const balancePage = async query => (await balanceReport(query)).json();
    const opening = (await balancePage("")).data;
    check([opening.summary.totalAssets,opening.summary.netPosition,opening.customers,opening.vendors],[1500,1500,undefined,undefined]);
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
    // New bill, prior dues, change, closing and profit use the same saved payment.
    const date = '2025-03-10';
    const cashSale = {items:[{productId:'p',quantity:9}], paymentMethod:'Cash on Counter', cashReceived:1000, orderDate:date};
    const cases = [
        ['large',50000,1000,0,49900],
        ['small',50,1000,50,0],
        ['zero',0,1000,100,0],
        ['credit',-20,1000,100,-20],
        ['short',50000,500,0,50400],
        ['coins',0.28,1000,99.72,0],
        ['exact',250,900,0,250],
        ['walkin',0,1000,100,0]
    ];
    const invoices = {};
    let expectedCash = 0;
    for (const [customerId,opening,cashReceived,change,remaining] of cases) {
        if (customerId !== "walkin") {
            await db.insert(schema.customers).values({id:customerId,name:customerId,phone:customerId,currentBalance:String(opening),openingBalance:String(opening)});
            await db.insert(schema.customerLedgerTransactions).values({id:'open-'+customerId,voucherNumber:'open-'+customerId,customerId,transactionType:'Opening Balance',debitAmount:String(opening),runningBalance:String(opening),transactionDate:new Date('2025-01-01')});
        }
        const req = {nextUrl:{pathname:'/api/orders'},headers:new Headers({'idempotency-key':'case-'+customerId}),json:async()=>({...cashSale,customerId,cashReceived})};
        const response = await load('@/app/api/orders/route').POST(req);
        const {data,error} = await response.json();
        if (!response.ok) throw Error(error);
        invoices[customerId] = data;
        check([data.openingBalance,data.totalAmount,data.changeReturned,data.appliedToDues],[opening,900,change,Math.max(0,opening-remaining)]);
        const [posted] = (await pg.query("select c.current_balance,l.debit_amount,l.credit_amount,l.running_balance from customer_ledger_transactions l join customers c on c.id=l.customer_id where l.order_id=$1",[data.orderId])).rows;
        const retained = Number((cashReceived-change).toFixed(2));
        check([+posted.current_balance,+posted.debit_amount,+posted.credit_amount,+posted.running_balance],[remaining,900,retained,remaining]);
        expectedCash += retained;
    }
    await expectStatus(sale,{...cashSale,customerId:"large"},200,"case-large");
    const report = await load("@/app/api/cash-register/route").GET({url:"http://isolated.test/?date="+date});
    const summary = (await report.json()).data.summary;
    check([summary.cashSales,summary.cashRecoveries],[expectedCash,0]);
    const profit = await load("@/app/api/reports/profit/route").GET({nextUrl:new URL("http://isolated.test/?from="+date)});
    const [day] = await profit.json();
    check([+day.sales,+day.profit],[900*cases.length,450*cases.length]);
    const first = invoices.large;
    async function patchBill(patch) {
        const [row] = (await pg.query("select xmin::text version from orders where id=$1",[first.orderId])).rows;
        const res = await load("@/app/api/orders/[id]/route").PATCH({json:async()=>({editVersion:row.version,...patch})},{params:Promise.resolve({id:first.orderId})});
        if (!res.ok) throw Error(JSON.stringify(await res.json()));
        return +(await get("select current_balance from customers where id='large'"))[0].current_balance;
    }
    check(await patchBill({remarks:"same transaction"}),49900);
    check(await patchBill({orderStatus:"Cancelled"}),50000);
    check(await patchBill({orderStatus:"Completed"}),49900);
    await pg.exec("update bank_accounts set is_active=true");
    const splitDues = {...split, customerId:"large",orderDate:"2025-03-11",paymentProofUrl:slip(91),cashReceived:140};
    await expectStatus(sale,splitDues,200);
    check((await totals())[0].bank,"790.00");
    check(+(await get("select current_balance from customers where id='large'"))[0].current_balance,49800);
    const splitSummary = await load("@/app/api/cash-register/route").GET({url:"http://isolated.test/?date=2025-03-11"});
    check((await splitSummary.json()).data.summary.cashSales,140);
    await expectStatus(sale,{...cashSale,customerId:"short",orderDate:"2025-02-01",cashReceived:2000},200);
    const [backdated] = await get("select change_returned,net_balance_added from orders where customer_id='short' and cash_received=2000");
    check([+backdated.change_returned,+backdated.net_balance_added],[0,-1100]);
    await expectStatus(sale,{...cashSale,customerId:"zero",orderDate:"2025-03-12",cashReceived:0,paymentMethod:"Credit / Khata"},200);
    await expectStatus(sale,{...cashSale,customerId:"zero",orderDate:"2025-03-11"},200);
    check(+(await get("select current_balance from customers where id='zero'"))[0].current_balance,900);
    await pg.exec("insert into team_members(id,role) values ('operator','Staff')");
    const { SCHEME_OVERRIDE } = load("@/lib/scheme-permission");
    const access = load("@/app/api/staff-access/route");
    const operator = {teamMemberId:"operator", email:"staff@example.invalid", password:"test-only-123", branchId:"main"};
    const permissions = ["counter", SCHEME_OVERRIDE];
    await expectStatus("staff-access", {...operator, allowedPages:[SCHEME_OVERRIDE]}, 400);
    await expectStatus("staff-access", {...operator, allowedPages:permissions}, 201);
    const readStaff = () => db.query.staffAccounts.findFirst();
    const staff = await readStaff();
    check(staff.allowedPages, permissions);
    const changeAccess = async allowedPages => access.PATCH({json:async()=>({id:staff.id,allowedPages})});
    check((await changeAccess(["orders", SCHEME_OVERRIDE])).status, 400);
    modules["@/lib/session"].requirePermission = async () => ({user:{...await readStaff(), userType:"staff"}});
    await db.insert(schema.tradeSchemes).values({id:"offer", productId:"p", title:"10+1",
        schemeType:"buy_x_get_y", buyQuantity:10, freeQuantity:1, validFrom:new Date("2025-01-01"), validTo:new Date("2099-01-01")});
    const bonusBill = (changes={}) => ({...cashSale,orderDate:"2025-04-01",items:[{productId:"p",quantity:10,
        unitRate:100,isSchemeApplied:true,manualFreeQuantity:true,freeQuantity:2,...changes}]});
    const beforeBonus = +(await totals())[0].stock;
    await expectStatus(sale,bonusBill({unitRate:1}),409);
    await expectStatus(sale,bonusBill({pricingTier:"Net Scheme"}),409);
    await expectStatus(sale,bonusBill({manualFreeQuantity:false}),409);
    await expectStatus(sale,bonusBill(),200,"bonus");
    await expectStatus(sale,bonusBill(),200,"bonus");
    check(+(await totals())[0].stock,beforeBonus-12);
    const bonusLines = await get("select quantity, free_quantity from order_items where free_quantity>0");
    check(bonusLines,[{quantity:10,free_quantity:2}]);
    const bonusReport = await load("@/app/api/reports/profit/route").GET({nextUrl:new URL("http://isolated.test/?from=2025-04-01")});
    const [bonusDay] = await bonusReport.json();
    check([+bonusDay.sales,+bonusDay.profit],[1000,400]);
    check((await db.query.tradeSchemes.findFirst()).freeQuantity,1);
    await expectStatus(sale,bonusBill({freeQuantity:0}),200);
    check((await changeAccess(["counter"])).status,200);
    await expectStatus(sale,bonusBill(),403);
    await expectStatus(sale,bonusBill({manualFreeQuantity:false,freeQuantity:1}),200);
    check(+(await totals())[0].stock,beforeBonus-12-10-11);
    modules["@/lib/session"].requirePermission = session;
    await expectStatus(sale,bonusBill(),200);
    const history = load("@/app/api/history/route");
    const readHistory = async query => (await history.GET({nextUrl:new URL("http://isolated.test/?"+query)})).json();
    modules["@/lib/session"].requireAdmin = async () => ({errorResponse:new Response(null,{status:403})});
    check((await history.GET({})).status,403);
    check((await history.POST({})).status,403);
    modules["@/lib/session"].requireAdmin = session;
    const baseline = await totals();
    const log = (recordType, recordId, beforeData) => ({recordType,recordId,beforeData,actor:"admin",action:"Deleted"});
    const [empty, owing, used, saleLog, part, supplier] = await db.insert(schema.financialAuditLogs).values([
        log("Customer","archive-test",{id:"archive-test",name:"Test Archive",phone:"8800",current_balance:"0",opening_balance:"0"}),
        log("Customer","owing",{id:"owing",name:"Owing",phone:"8801",current_balance:"10",opening_balance:"0"}),
        log("Customer","used",{id:"used",name:"Duplicate",phone:"555",current_balance:"0",opening_balance:"0"}),
        log("Sale","bill-test",{invoice_number:"ABC-456",total_amount:100}),
        log("Product","new-part",{id:"new-part",sku:"new-part",name:"Demo part",total_stock:0}),
        log("Supplier","new-vendor",{id:"new-vendor",name:"Demo supplier",phone:"8802",current_balance:0,opening_balance:0})
    ]).returning();
    await db.insert(schema.closingHistory).values({sessionId:"close",registerDate:"2025-03-01",event:"Closed",actor:"admin",snapshot:{}});
    check((await readHistory("tab=activity&q=Daily%20closing")).rows.length,1);
    check((await readHistory("tab=activity&q=staff")).rows.some(e=>JSON.stringify(e).includes("password_hash")),false);
    check((await readHistory("tab=archive&q=Test%20Archive")).rows[0].canRestore,true);
    check((await readHistory("tab=financial&q=abc-456")).rows[0].canRestore,false);
    check((await readHistory("tab=archive&q=abc-456")).rows.length,0);
    check((await readHistory("tab=financial&to=2000-01-01")).rows.length,0);
    check((await history.GET({nextUrl:new URL("http://isolated.test/?page=-1")})).status,400);
    const restore = (entry,status,reason="Test restoration") => expectStatus("history",{id:entry.id,reason},status);
    await restore(empty,400," ");
    for(const entry of [owing,used,saleLog]) await restore(entry,409);
    for(const entry of [empty,part,supplier]) await restore(entry,200);
    await restore(empty,409);
    check((await readHistory("tab=archive&q=Test%20Archive")).rows.length,0);
    check((await readHistory("tab=activity&q=Test%20Archive")).rows.length,2);
    check(await get("select name from customers where id='archive-test'"),[{name:"Test Archive"}]);
    check(await totals(),baseline);
    const removePart = () => load("@/lib/financial-history").financialChange("Product","new-part","admin",
        tx => tx.execute(require("drizzle-orm").sql`delete from products where id='new-part'`));
    await assert.rejects(removePart(), /requires a reason/);
    check((await get("select id from products where id='new-part'")).length,1);
    modules["next/headers"].headers = async () => new Headers({"x-correction-reason":"Duplicate%20item"});
    await removePart();
    check((await readHistory("tab=archive&q=new-part")).rows[0].reason,"Duplicate item");
    check((await access.PATCH({json:async()=>({id:staff.id,isActive:false})})).status,200);
    const archivedStaff = (await readHistory("tab=archive&q=staff@example.invalid")).rows[0];
    check([archivedStaff.action,archivedStaff.canRestore,JSON.stringify(archivedStaff).includes("password_hash")],["Deactivated",false,false]);
    await db.insert(schema.financialAuditLogs).values(Array.from({length:21},(_,i)=>log("Sale","sample-page-"+i,{})));
    const firstPage = await readHistory("tab=financial&q=sample-page");
    const secondPage = await readHistory("tab=financial&q=sample-page&page=2");
    check([firstPage.more,firstPage.rows.length,secondPage.more,secondPage.rows.length],[true,20,false,1]);
    check(await totals(),baseline);
    const beforePages = (await balancePage("")).data.summary;
    await pg.exec(`insert into customers(id,name,phone,current_balance,route)
        select 'page'||i,'Example '||i,'test-phone-'||i,10,'test-route' from generate_series(1,52) i;
        update customers set phone='walk-test',current_balance=10000 where id='walkin';
        insert into customers(id,name,phone,current_balance) values ('test-prepaid','Prepaid','paid-test',-15);
        insert into vendors(id,name,phone,current_balance) select 'vend'||i,'Vendor '||i,'vendor-test-'||i,5 from generate_series(1,26) i;
        insert into vendors(id,name,phone,current_balance) values ('advance','Advance','adv-test',-30);`);
    const customerPages = await Promise.all([1,2,3].map(page=>balancePage("group=customers&search=TEST-route&page="+page)));
    check(customerPages.map(p=>p.accounts.length),[25,25,2]);
    check(new Set(customerPages.flatMap(p=>p.accounts.map(r=>r.id))).size,52);
    check(customerPages[0].total,52);
    check((await balancePage("group=vendors&search=vendor-test&page=2")).accounts.length,1);
    check((await balancePage("group=customers&search=walk-test")).total,0);
    check((await balancePage("group=customers&search=test-phone-52")).accounts[0].id,"page52");
    check((await balanceReport("group=customers&page=-1")).status,400);
    check((await balanceReport("group=invalid")).status,400);
    const afterPages = (await balancePage("")).data.summary;
    check(afterPages.totalCustomersCount,beforePages.totalCustomersCount+53);
    check(afterPages.totalVendorsCount,beforePages.totalVendorsCount+27);
    check(afterPages.netPosition,beforePages.netPosition+520+30-130-15);
    const analytics = async days => {
        const res = await load("@/app/api/dashboard/analytics/route").GET({url:"http://isolated.test/?days="+days});
        check(res.status,200);
        return (await res.json()).data;
    };
    const today = load("@/lib/date-utils").getTodayPktDateString();
    const start = Date.parse(today+"T00:00:00+05:00");
    const demoDate = ms => new Date(start+ms).toISOString().slice(0,23);
    await pg.exec("update orders set created_at='2000-01-01'");
    const emptyPeriod = await analytics(7);
    check([emptyPeriod.dailyRevenue.length,emptyPeriod.topBikeModels,emptyPeriod.salesByOrderType],[7,[],[]]);
    for(const [id,ms,amount,status] of [["a",0,100.25,"Completed"],["b",-1000,250.5,"Completed"],["c",0,999,"Cancelled"],["d",-7*86400000,10,"Completed"],["e",86400000,1000,"Completed"]]) {
        await pg.query("insert into orders(id,invoice_number,created_at,total_amount,order_type,order_status) values ($1,$1,$2,$3,'Retail',$4)",[id,demoDate(ms),amount,status]);
        await pg.query("insert into order_items(id,order_id,bike_model,quantity,free_quantity) values ($1,$1,'Demo',10,2)",[id]);
    }
    const week = await analytics(7);
    check(week.dailyRevenue.slice(-2).map(d=>[d.rawSalesPKR,d.invoices]),[[250.5,1],[100.25,1]]);
    check(week.summary,{totalSalesPKR:350.75,totalOrders:2,totalUnitsSold:24});
    check(week.topBikeModels,[{model:"Demo",partsSold:24}]);
    check(week.recent.map(r=>r.invoice),["a","b"]);
    check(week.salesByOrderType[0].share,100);
    for(const days of [30,60]){
        const period=await analytics(days);
        check([period.dailyRevenue.length,period.summary.totalSalesPKR],[days,360.75]);
    }
    await testPagination(check);
    console.log(checks + " isolated checks passed");
}
async function testStockAlerts(check) {
    async function alerts(stockPage) {
        const url = "http://isolated.test/api/notifications?page=2&stockPage="+stockPage;
        const res = await load("@/app/api/notifications/route").GET({url});
        assert.equal(res.status,200);
        return res.json();
    }
    const empty = await alerts(99);
    check([empty.stockAlerts,empty.stockAlertCount,empty.stockPagination.page,empty.stockPagination.totalPages],[[],0,1,0]);
    await pg.exec(`
        begin;
        insert into products(id,sku,name,total_stock,low_stock_threshold,cost_price)
        select 'alert-'||lpad(i::text,3,'0'),'testsku-'||i,'Same Name',
            case when i=1 then -2 when i=2 then 0 when i=69 then 11 else 10 end,10,12.50
        from generate_series(1,69) i;
        insert into reorder_queue(id,product_id,branch_id,status)
        values ('testpending','alert-065','main','pending'),('testdone','alert-066','main','ordered');
        insert into notifications(id,title,description) select 'notice'||i,'Title','Text' from generate_series(1,14)i;
    `);
    try {
        const rows=[];
        for(let p=1;p<=3;p++) {
            const result=await alerts(p);
            check([result.stockAlertCount,result.stockPagination.totalCount,result.stockPagination.totalPages,
                result.stockPagination.page,result.stockAlerts.length,result.pagination.page,result.data.length],
                [68,68,3,p,p===3?18:25,2,2]);
            rows.push(...result.stockAlerts);
        }
        check(rows.map(r=>r.id),Array.from({length:68},(_,i)=>"alert-"+String(i+1).padStart(3,"0")));
        check(rows.filter(r=>r.queued).map(r=>r.id),["alert-065"]);
        check([rows[0].stockQuantity,rows[1].stockQuantity,rows[67].costPrice],[-2,0,12.5]);
        check((await alerts(999)).stockAlerts,rows.slice(50));
        check((await alerts("invalid")).stockAlerts,rows.slice(0,25));
    } finally {
        await pg.exec("rollback");
    }
}

async function testPagination(check) {
    await pg.exec(`
        insert into customers(id,name,phone,salesman,current_balance,opening_balance)
        select 'pc'||i,'Pager '||i,'tel'||i,'Pager',100,10 from generate_series(1,27) i;
        insert into vendors(id,name,phone,current_balance,opening_balance)
        select 'pv'||i,'Pager '||i,'vtel'||i,100,10 from generate_series(1,27) i;
        insert into customer_ledger_transactions(id,customer_id,voucher_number,transaction_type,description,debit_amount,transaction_date)
        select 'p'||i,'pc1','pager'||i,'Sale Invoice','line '||i,10,now()-i*interval '1 day' from generate_series(1,30) i;
        insert into customer_ledger_transactions(id,customer_id,voucher_number,transaction_type,credit_amount)
        values ('pmt','pc1','pagerpayment','Cash Recovery',225);
        insert into orders(id,customer_id,invoice_number,total_amount,cash_received)
        values ('missing','pc1','missing',20,15),('linked','pc1','pager1',10,0);
        insert into vendor_ledger_transactions(id,vendor_id,transaction_type,amount,transaction_date)
        select 'v'||i,'pv1','BILL',10,now()-i*interval '1 day' from generate_series(1,30) i;
        insert into vendor_ledger_transactions(id,vendor_id,transaction_type,amount) values ('vpmt','pv1','PAYMENT',210);
        insert into couriers(id,name,current_balance) select 'service'||i,'Service '||i,100 from generate_series(1,27) i;
        insert into courier_ledger_transactions(id,courier_id,invoice_number,transaction_type,net_amount,deduction_amount,transaction_date)
        select 'dispatch'||i,'service1','i'||i,'COD_DISPATCH',100,4,now()-i*interval '1 day' from generate_series(1,30) i;
        insert into courier_ledger_transactions(id,courier_id,invoice_number,transaction_type,net_amount,original_transaction_id)
        values ('ret','service1','ret','COD_RETURN',-25,'dispatch30'),('pay','service1','pay','SETTLEMENT',-120,null);
        insert into courier_payment_allocations(settlement_id,dispatch_id,amount)
        values ('pay','dispatch30',20),('pay','dispatch1',100);
        insert into products(id,sku,name,category,bike_model,listing_type,wholesale_price)
        select 'testprod'||i,'batch'||i,'Demo Widget '||i,'Parts','Roadster','Both',i from generate_series(1,52)i;
        insert into claim_items(id,product_id,sku,product_name,quantity,line_total,return_number,claim_date)
        select 'claim'||i,'part'||(i%27),'batch'||(i%27),'Widget '||(i%27),2,15,'testclaim'||i,now()-i*interval '1 minute' from generate_series(1,305)i;
        insert into bank_transactions(id,bank_account_id,description,inflow_amount,outflow_amount,transaction_date)
        select 'banktest'||i,'bank','DemoBank '||i,10,2,now()-i*interval '1 minute' from generate_series(1,305)i;
        insert into customer_ledger_transactions(id,customer_id,voucher_number,transaction_type,description,credit_amount)
        select 'rc'||i,'pc2','DemoReceipt'||i,'Cash Recovery','DemoReceipt',20 from generate_series(1,27)i;
        insert into vendor_ledger_transactions(id,vendor_id,transaction_type,amount,description)
        select 'rv'||i,'pv2','PAYMENT',30,'DemoReceipt' from generate_series(1,26)i;
        insert into stock_transfers(id,transfer_number) select 'tr'||i,'transfer'||i from generate_series(1,28)i;
        insert into sale_returns(id,return_number,customer_id) select 'testret'||i,'returnfixture'||i,'pc27' from generate_series(1,28)i;
        insert into products(id,sku,name,total_stock,cost_price) select 'short'||i,'minus'||i,'Negative '||i,-3,12 from generate_series(1,29)i;
        insert into reorder_queue(id,product_id,branch_id) select 'rq'||i,'short'||i,'main' from generate_series(1,29)i;
        insert into orders(id,invoice_number,customer_id,total_amount,order_status,created_at)
        select 'hist'||i,'historical'||i,'contact'||i,50,case when i=108 then 'Cancelled' else 'Completed' end,
        '2040-01-01'::timestamp+i*interval '1 day' from generate_series(1,108)i;
        insert into order_items(id,order_id,product_id,quantity,free_quantity,line_total,sale_unit_cost)
        select 'hi'||i,'hist'||i,'short1',2,1,50,10 from generate_series(1,108)i;
        insert into purchases(id,invoice_number,purchase_date) select 'po'||i,'ph'||i,'2040-01-01'::timestamp+i*interval '1 day' from generate_series(1,107)i;
        insert into purchase_items(id,purchase_id,product_id,quantity,free_quantity,line_total,purchase_rate)
        select 'pi'||i,'po'||i,'short1',4,2,40,i from generate_series(1,107)i;
        insert into cash_register_sessions(id,branch_id,register_date,status,actual_counted_cash)
        select 'day'||i,'main',('2021-01-01'::date+i)::text,case when i=1 then 'Closed' else 'Open' end,750 from generate_series(1,34)i where i<>2;
        insert into cash_register_entries(id,session_id,entry_type,amount)
        select 'ent'||i,'day3','CASH_IN',10 from generate_series(1,32)i;
        insert into cash_register_closing_history(session_id,register_date,event,snapshot)
        select 'day1','2021-01-02','Closed',jsonb_build_object('entries',jsonb_agg(jsonb_build_object('id',i) order by i),
        'cashOrders','[]'::jsonb,'cashRecoveries','[]'::jsonb,'bankAdjustments','[]'::jsonb,'vendorOnlinePayments','[]'::jsonb,
        'summary',jsonb_build_object('expectedClosingCash',750)) from generate_series(1,31)i;
        insert into bank_transactions(id,bank_account_id,source_type,description,outflow_amount,transaction_date)
        select 'badj'||i,'bank','Manual Adjustment','Test',5,'2021-01-04' from generate_series(1,30)i;
        insert into vendor_ledger_transactions(id,vendor_id,transaction_type,payment_mode,description,amount,transaction_date)
        select 'online'||i,'pv3','PAYMENT','Bank Transfer','Test',10,'2021-01-04' from generate_series(1,31)i;
        begin read only;
    `);
    async function readPage(route, query, id="pv1") {
        const nextUrl = new URL("http://test.invalid/api/"+route+"?"+query);
        const res = await load("@/app/api/"+route+"/route").GET({url: nextUrl.href,nextUrl}, {params:Promise.resolve({id})});
        assert.equal(res.status,200,route);
        return res.json();
    }
    const historyPage = (await readPage("products/[id]","salesPage=5&purchasePage=5","short1")).data;
    check([historyPage.salesHistory.length,historyPage.purchaseHistory.length],[7,7]);
    check(historyPage.historySummary,{totalSoldQty:214,totalSoldFreeQty:107,totalSalesAmount:5350,salesCount:107,
        latestRate:107,totalPurchasedQty:428,totalPurchasedFreeQty:214,totalPurchaseAmount:4280,purchasesCount:107});
    const deficit = await readPage("purchases/deficit-items","page=1");
    check([deficit.items.length,deficit.items.find(r=>r.productId==="short1").totalSold],[25,321]);
    check((await readPage("purchases/deficit-items","page=2")).items.length,deficit.count-25);
    check((await readPage("reorder-list","page=2")).data.length,4);
    const range="from=2040-01-01&to=2040-12-31&page=5";
    const daily=await readPage("reports/profit",range);
    check([daily.items.length,daily.summary.bills,daily.summary.sales,daily.summary.profit,daily.chart.length],[7,107,5350,2140,107]);
    check((await readPage("reports/profit",range+"&group=customer")).items.length,7);
    check(+(await readPage("reports/profit",range+"&group=product")).items[0].profit,2140);
    const open=(await readPage("cash-register","date=2021-01-04&entries=2&sessions=2")).data;
    check([open.entries.length,open.summary.manualCashIn,open.summary.expectedClosingCash,open.pagination.sessions.page],[7,320,320,2]);
    check((await readPage("cash-register","date=2021-01-03")).data.suggestedOpeningCash,750);
    const secondPage=(await readPage("cash-register","date=2021-01-04&online=2&bank=2")).data;
    check([secondPage.vendorOnlinePayments.length,secondPage.bankAdjustments.length,secondPage.summary.bankExpenses,secondPage.summary.vendorOnlinePaid],[6,5,150,310]);
    const exported=(await readPage("cash-register","date=2021-01-04&export=1")).data;
    check([exported.entries.length,exported.bankAdjustments.length,exported.vendorOnlinePayments.length],[32,30,31]);
    check(secondPage.summary,exported.summary);
    const closed=(await readPage("cash-register","date=2021-01-02&entries=2")).data;
    check([closed.entries.length,closed.entries[0].id,closed.summary.expectedClosingCash],[6,26,750]);
    check((await readPage("cash-register","date=2021-01-02&export=1")).data.entries.length,31);
    const transfers = await readPage("branch-transfers","page=2");
    check([transfers.data.length,transfers.pagination.totalCount],[3,28]);
    const returns = await readPage("sale-returns","search=returnfixture&page=2");
    check([returns.data.length,returns.data[0].customerPhone],[3,"tel27"]);
    const customers = await readPage("customers","search=Pager&page=2&limit=25");
    check(customers.data.length,2);
    const bankPage = await readPage("bank-accounts/[id]/ledger","search=DemoBank&page=13","bank");
    check([bankPage.data.length,bankPage.summary.totalInflow,bankPage.summary.totalOutflow],[5,3050,610]);
    check((await readPage("bank-accounts/[id]/ledger","search=DemoBank%20305","bank")).data[0].id,"banktest305");
    const receiptPages = [];
    for(let page=1;page<=3;page++) {
        const response = await readPage("cash-receiving","search=DemoReceipt&page="+page);
        check([response.pagination.totalCount,response.data.length],[53,page===3?3:25]);
        receiptPages.push(...response.data);
    }
    check([new Set(receiptPages.map(r=>r.id)).size,receiptPages.filter(r=>r.partyType==="Vendor").length],[53,26]);
    const claims = await readPage("claims","status=Pending&page=13");
    check([claims.data.length,claims.summary.pendingQty,claims.summary.pendingValue],[5,610,4575]);
    check((await readPage("claims","search=testclaim305")).data[0].id,"claim305");
    const groups = await readPage("claims","view=summary&page=2");
    check([groups.pagination.totalCount,new Set(groups.groups.map(r=>r.productId)).size],[27,2]);
    check(groups.groups.every(g=>g.allIds.length===g.entryCount && g.totalQty===2*g.entryCount),true);
    const matches = await load("@/lib/purchases/match-import").matchImport([
        {productName:"Demo Widget 1",sku:"Batch52"},{productName:"Demo Widget 45"},{productName:"UnknownUnique"}
    ]);
    check(matches.map(m=>m?.id),["testprod52","testprod45",undefined]);
    const productPage = await readPage("products","search=Demo+Roadster&limit=25&page=3");
    check([productPage.data.length,productPage.pagination.totalCount],[2,52]);
    const pricePage = await readPage("products","pricing=1&brand=Demo&min=20&max=48&type=Retail&bikeModel=Roadster&page=2&limit=25");
    check([pricePage.data.length,pricePage.pagination.totalCount],[4,29]);
    check((await readPage("products","sku=BATCH52&sku=batch41")).data.length,2);
    check((await readPage("products","id=testprod51")).data[0].sku,"batch51");
    const directory = (await readPage("ledger","scope=accounts&salesman=Pager&accountPage=2&customerId=pc1")).data;
    check([directory.accounts.length,directory.selected.id,directory.teamBalance],[2,"pc1",2700]);
    const first = (await readPage("ledger","customerId=pc1")).data;
    const second = (await readPage("ledger","scope=statement&customerId=pc1&page=2")).data;
    check([first.transactions.length,second.transactions.length,first.totalDebits,second.totalCredits],[25,7,320,240]);
    check(new Set([...first.transactions,...second.transactions].map(t=>t.id)).size,32);
    check([first.transactions[0].balance,second.transactions.at(-1).balance],[90,20]);
    const filtered = (await readPage("ledger","customerId=pc1&filter=pager29&page=6")).data;
    check([filtered.pagination.page,filtered.transactions[0].balance],[1,30]);
    const vendorList = await readPage("vendors","search=Pager&limit=25&page=2");
    check([vendorList.vendors.length,vendorList.pagination.totalCount,vendorList.totalPayable],[2,27,2700]);
    const found = (await readPage("ledger","scope=accounts&search=tel27")).data;
    check(found.accounts.map(a=>a.id),["pc27"]);
    const emptyStatement = (await readPage("ledger","customerId=pc1&from=2099-01-01")).data;
    check([emptyStatement.transactions.length,emptyStatement.totalCredits],[0,240]);
    const vendorPage = await readPage("vendors/[id]/ledger","page=2");
    check([vendorPage.transactions.length,vendorPage.vendor.currentBalance,vendorPage.totalBilled,vendorPage.totalPaid],[7,100,300,210]);
    check([vendorPage.transactions[0].balanceAfter,vendorPage.transactions.at(-1).transactionType],[70,"OPENING"]);
    const vendorEmpty = await readPage("vendors/[id]/ledger","from=2099-01-01");
    check([vendorEmpty.transactions.length,vendorEmpty.vendor.currentBalance],[0,100]);
    for(const route of ["reports/aging","reports/aging/vendors"]) {
        const one = await readPage(route,"search=Pager");
        const two = await readPage(route,"search=Pager&page=2");
        const last = await readPage(route,"search=Pager&page=99");
        check([one.data.length,two.data.length,last.data.length,last.pagination.page],[12,12,3,3]);
        check(one.summary,two.summary);
        check(one.summary.totalPayables ?? one.summary.totalReceivables,2700);
        const empty = await readPage(route,"search=Pager&minDays=28%2B");
        check([empty.data.length,empty.summary.totalOverdue,empty.pagination.page],[0,0,1]);
        const all = [...one.data,...two.data,...last.data];
        check(new Set(all.map(r=>r.id)).size,27);
        check(all.every(r=>r.bucket0To7+r.bucket8To15+r.bucket16To22+r.bucket23To28+r.bucketAbove28===100),true);
        const old = await readPage(route,"search=Pager&minDays=7%2B");
        check(old.pagination.totalCount,1);
        check(old.summary.totalOverdue,route.endsWith("vendors")?20:5);
    }
    const services = await readPage("couriers","page=2");
    check([services.data.length,services.totalReceivable,services.totalDeductedAll],[2,2700,120]);
    const history = await readPage("couriers","courierId=service1");
    check([history.data.length,history.pagination.totalCount,history.data.find(t=>t.id==="pay").applied.includes("i30")],[25,32,true]);
    const due = await readPage("couriers","courierId=service1&unpaid=true&page=2");
    check([due.data.length,due.pagination.totalCount,due.data.at(-1).due,due.data.at(-1).paid],[4,29,55,20]);
    const choices = await readPage("couriers","active=true");
    check(choices.data.every(c=>!("transactions" in c || "currentBalance" in c)),true);
    const blockNetwork = global.fetch;
    try {
        global.fetch = async url => {
            const { pathname, search } = new URL(url,"http://test.invalid");
            let data;
            if (pathname === "/api/reorder-list" || pathname === "/api/purchases/deficit-items") data = await readPage(pathname.slice(5),search.slice(1));
            else if (pathname === "/api/ledger") data = await readPage("ledger",search.slice(1));
            else if (pathname === "/api/vendors/pv1/ledger") data = await readPage("vendors/[id]/ledger",search.slice(1));
            else throw Error("Unexpected request in export test");
            return Response.json(data);
        };
        const {purchasePages}=load("@/lib/api/purchase-pages");
        check((await purchasePages("/api/reorder-list")).length,29);
        check((await purchasePages("/api/purchases/deficit-items","items")).length,deficit.count);
        const client = load("@/lib/api/ledger/ledger-api");
        check((await client.exportCustomers("Pager")).length,27);
        check((await client.exportTransactions("pc1")).length,32);
        const vendorClient = load("@/components/Vendors/use-vendor-statement");
        check((await vendorClient.vendorExport("pv1")).length,32);
    } finally {
        global.fetch = blockNetwork;
        await pg.exec("rollback");
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
