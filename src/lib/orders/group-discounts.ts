export type OfferGroup = {code:string; name:string; active:boolean; discount:number};
export type GroupLine = {code:string; name:string; percent:number; eligible:boolean; gross:number; discount:number};
export type GroupInput = {gross:number; excluded:boolean; group?:OfferGroup};
export type GroupSummary = Omit<GroupLine,"eligible"> & {eligible:number; net:number};
const cents = (n:number) => Math.round(n*100);
const sum = (a:number,b:number) => (cents(a)+cents(b))/100;

export function summarizeGroups(lines:GroupLine[]) {
  const result = new Map<string,GroupSummary>();
  for (const {code,name,percent,gross,discount,eligible} of lines) {
    const row = result.get(code) ?? {code,name,percent,gross:0,discount:0,eligible:0,net:0};
    row.gross = sum(row.gross,gross);
    row.discount = sum(row.discount,discount);
    row.eligible = sum(row.eligible,eligible ? gross : 0);
    row.net = sum(row.gross,-row.discount);
    result.set(code,row);
  }
  return Array.from(result.values()).sort((a,b)=>a.code.localeCompare(b.code));
}

export function groupQuote(items:GroupInput[], overrides:Record<string,number> = {}) {
  const running = new Map<string,number>();
  const lines = items.map(({gross,excluded,group})=>{
    const code = group?.code ?? "none";
    const name = group?.name ?? "Unassigned";
    const percent = group?.active ? overrides[code] ?? group.discount : 0;
    const eligible = !!group?.active && !excluded;
    const previous = running.get(code) ?? 0;
    const next = previous + (eligible ? cents(gross) : 0);
    running.set(code,next);
    // Round the cumulative group discount so splitting a line never changes the total.
    const off = (amount:number) => Math.floor(amount/10000)*cents(percent)
      + Math.round((amount%10000)*cents(percent)/10000);
    return {code,name,percent,eligible,gross:cents(gross)/100,discount:(off(next)-off(previous))/100};
  });
  return {lines,groups:summarizeGroups(lines),discount:lines.reduce((s,l)=>sum(s,l.discount),0)};
}

export function groupLabel(row:GroupSummary) {
  return row.code==="none" ? row.name : row.code+" · "+row.name;
}

export function groupText(row:GroupSummary) {
  return groupLabel(row)+" ("+row.percent+"% on "+row.eligible.toFixed(2)+"): "+row.gross.toFixed(2)+" - "+row.discount.toFixed(2)+" = "+row.net.toFixed(2);
}
