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
    for (const name of ["couriers", "closingHistory", "staffAccounts", "teamMembers", "bankAccounts", "bankTransactions", "cashRegisterSessions", "cashRegisterEntries", "paymentClaims", "idempotencyKeys", "customerLedgerTransactions", "customers", "orders", "orderItems", "branches", "products", "notifications", "tradeSchemes", "saleReturns", "saleReturnItems", "financialAuditLogs", "vendors", "vendorLedgerTransactions"]) {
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
    console.log(checks + " isolated checks passed");
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pg.close());
