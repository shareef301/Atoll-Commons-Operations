import type {WorkspaceData,Entry} from './model.ts';

// Dues plans: what is charged, to whom, how often and from when. Balances are
// always calculated from the plans and recorded payments, never stored, so a
// plan change applies from its effective month and earlier months stay as
// they were.

export const DUES_CURRENCIES=['MVR','USD'] as const;
export const DUES_FREQUENCIES=['Monthly','Quarterly','Yearly'] as const;
export const DUES_AUDIENCES=[
 {value:'all',label:'All members'},
 {value:'exco',label:'ExCo members only'},
 {value:'selected',label:'Selected members'},
] as const;
export type Amounts=Record<string,number>;

const monthIndex=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5,7))-1;
const monthOf=(i:number)=>Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0');
export const previousMonth=(m:string)=>monthOf(monthIndex(m)-1);

/** Until a plan is set up, every member owes the original MVR 50 a month, due by the 5th. */
export function standardPlan(d:WorkspaceData):Entry{
 return {id:'standard-monthly',title:'Standard monthly dues',status:'Active',amountCents:5000,currency:'MVR',frequency:'Monthly',dueDay:5,appliesTo:'all',memberIds:[],
  effectiveFrom:String(d.organization.registeredAt||'2026-01-01').slice(0,7),effectiveTo:'',reference:'Original dues setting',implicit:true};
}
export function duesPlans(d:WorkspaceData):Entry[]{return d.duesPlans?.length?d.duesPlans:[standardPlan(d)];}

/** Whether a plan is ended, running or yet to start in a given month. */
export function planState(p:Entry,month:string){
 if(p.effectiveTo&&p.effectiveTo<month)return 'Ended';
 if(p.effectiveFrom>month)return 'Scheduled';
 return 'Active';
}
/** ExCo seat held by this member at any time during the month. */
function onExco(d:WorkspaceData,memberId:string,month:string){
 const first=month+'-01',last=month+'-31';
 return d.committee.some(s=>s.memberId===memberId&&!['Cancelled','Voided','Withdrawn'].includes(String(s.status))&&String(s.date||'')<=last&&(!s.end||String(s.end)>=first));
}
export function planCovers(d:WorkspaceData,p:Entry,memberId:string,month:string){
 if(p.appliesTo==='exco')return onExco(d,memberId,month);
 if(p.appliesTo==='selected')return (p.memberIds||[]).includes(memberId);
 return true;
}
/** A plan bills in its first month and then every one, three or twelve months. */
function bills(p:Entry,month:string){
 const step=p.frequency==='Yearly'?12:p.frequency==='Quarterly'?3:1;
 return (monthIndex(month)-monthIndex(p.effectiveFrom))%step===0;
}
export function chargesFor(d:WorkspaceData,memberId:string,month:string){
 return duesPlans(d).filter(p=>planState(p,month)==='Active'&&bills(p,month)&&planCovers(d,p,memberId,month)).map(p=>({plan:p,currency:String(p.currency||'MVR'),cents:Number(p.amountCents)||0}));
}
const add=(t:Amounts,currency:string,cents:number)=>{t[currency]=(t[currency]||0)+cents;};

export function duesSummary(d:WorkspaceData,member:Entry,day:string){
 const account=d.duesAccounts?.find(x=>x.memberId===member.id);
 const current=duesPlans(d).filter(p=>planState(p,day.slice(0,7))==='Active'&&planCovers(d,p,member.id,day.slice(0,7))).map(p=>p.title);
 if(!account)return {configured:false,expected:0,paid:0,outstanding:0,credit:0,overdue:0,months:0,status:'Opening balance unconfirmed',owed:{} as Amounts,overdueBy:{} as Amounts,paidBy:{} as Amounts,creditBy:{} as Amounts,plans:current};
 let end=day.slice(0,7);
 if(member.status==='Departed'&&member.departedAt)end=[end,String(member.departedAt).slice(0,7)].sort()[0];
 const expected:Amounts={},notYetDue:Amounts={};
 if(account.openingCents)add(expected,String(account.currency||'MVR'),account.openingCents);
 let months=0;
 for(let i=monthIndex(account.startMonth);i<=monthIndex(end);i++){
  months++;const month=monthOf(i);
  for(const c of chargesFor(d,member.id,month)){
   add(expected,c.currency,c.cents);
   // This month's charge is not late until its due day.
   if(month===day.slice(0,7)&&Number(day.slice(8,10))<Number(c.plan.dueDay||5))add(notYetDue,c.currency,c.cents);
  }
 }
 const paid:Amounts={};
 for(const p of d.duesPayments||[])if(p.memberId===member.id&&p.status==='Recorded'&&p.date<=day)add(paid,String(p.currency||'MVR'),p.amountCents);
 const owed:Amounts={},overdueBy:Amounts={},creditBy:Amounts={};
 for(const c of new Set([...Object.keys(expected),...Object.keys(paid)])){
  const e=expected[c]||0,pd=paid[c]||0;
  if(e>pd){owed[c]=(e-pd)/100;const late=e-pd-(notYetDue[c]||0);if(late>0)overdueBy[c]=late/100;}
  if(pd>e)creditBy[c]=(pd-e)/100;
 }
 const mvr=(t:Amounts,k='MVR')=>(t[k]||0);
 const anyOverdue=Object.keys(overdueBy).length>0,anyOwed=Object.keys(owed).length>0;
 const now=chargesFor(d,member.id,day.slice(0,7)).map(c=>c.plan.title);
 return {configured:true,months,
  // MVR figures, kept for existing screens and reports; owed/overdueBy/creditBy cover every currency.
  expected:mvr(expected)/100,paid:mvr(paid)/100,outstanding:mvr(owed),overdue:mvr(overdueBy),credit:mvr(creditBy),
  owed,overdueBy,creditBy,paidBy:Object.fromEntries(Object.entries(paid).map(([k,v])=>[k,v/100])) as Amounts,plans:[...new Set([...now,...current])],
  status:anyOverdue?'Payment not recorded':anyOwed?'Due soon':current.length?'Up to date':'No dues plan applies'};
}

export function amountsText(t:Amounts,empty='—'){
 const parts=Object.entries(t).filter(([,v])=>v>0).map(([c,v])=>c+' '+v.toLocaleString('en-US',{maximumFractionDigits:2}));
 return parts.join(' · ')||empty;
}
export function planSummary(p:Entry){
 const who=p.appliesTo==='exco'?'ExCo members':p.appliesTo==='selected'?(p.memberIds||[]).length+' selected member'+((p.memberIds||[]).length===1?'':'s'):'all members';
 return p.currency+' '+(Number(p.amountCents)/100).toLocaleString('en-US',{maximumFractionDigits:2})+' '+String(p.frequency).toLowerCase()+' · '+who+' · due by day '+p.dueDay;
}
