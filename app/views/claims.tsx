'use client';
import {useState} from 'react';
import {Plus,Receipt,ShieldCheck,ArrowRight} from 'lucide-react';
import {Sheet,SheetContent,SheetHeader,SheetTitle,SheetDescription} from '@/components/ui/sheet';
import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {useApp,Button,PageTitle,Status,TabBar,EmptyState,DataTable,Notice,FileLink,Facts,f} from '../ui';
import {formatDate,money,type Entry} from '@/lib/model';

const CATEGORIES=['Transport','Supplies','Printing','Food and refreshments','Venue','Digital services','Programme costs','Other'];
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Indian/Maldives'});
/** One plain status for a claim, following it through review and repayment. */
export function claimState(c:Entry){
 if(c.status==='Submitted')return 'Waiting for review';
 if(c.status==='Rejected')return 'Not approved';
 if(c.status!=='Approved')return c.status;
 return c.reimbursement==='Reimbursed'?'Reimbursed':c.reimbursement==='Not reimbursable'?'Not reimbursable':'To reimburse';
}
const owed=(c:Entry)=>claimState(c)==='To reimburse';

/** The claim's status; a waiting claim opens a list of who can review it. */
function ClaimStatus({claim}:{claim:Entry}){
 const state=claimState(claim);const people:{name:string;role:string}[]=claim.waitingOn||[];
 if(claim.status!=='Submitted')return <Status value={state}/>;
 return <Popover><PopoverTrigger className="status-trigger" onClick={e=>e.stopPropagation()} aria-label={state+': show who can review it'}><Status value={state}/></PopoverTrigger>
  <PopoverContent className="waiting-popover" align="start" onClick={e=>e.stopPropagation()}>
   <b>Waiting for review by</b>
   {people.length?<ul>{people.map(p=><li key={p.name+p.role}><span className="avatar">{p.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</span><span>{p.name}<small>{p.role}</small></span></li>)}</ul>
    :<p>Nobody can review it yet: no one else has the Treasurer, System owner or Compliance secretary role.</p>}
   <small>Any one of them can approve or decline it. Waiting since {formatDate(claim.submittedAt,true)}.</small>
  </PopoverContent></Popover>;
}

/** Expense claims: anyone asks to be paid back; the Treasurer reviews. */
export function Claims(){
 const {data,user,permissions,form,run,inspect,people}=useApp();
 const me=String(user.email||'').toLowerCase();const own=(c:Entry)=>String(c.claimantEmail||'').toLowerCase()===me;
 const forOthers=(c:Entry)=>String(c.submittedBy?.email||'').toLowerCase()===me;
 // Who can be named as having paid: colleagues with a login, and members on the register you can see.
 const payers=(()=>{const map=new Map<string,string>();for(const p of people||[])map.set(p.email,p.name);for(const m of data.members||[])if(m.email&&m.status==='Active'&&!map.has(String(m.email).toLowerCase()))map.set(String(m.email).toLowerCase(),m.title);map.delete(me);return [...map].map(([value,name])=>({value,label:name+' · '+value})).sort((a,b)=>a.label.localeCompare(b.label));})();
 const claims=[...(data.claims||[])].sort((a,b)=>String(b.submittedAt).localeCompare(String(a.submittedAt)));
 const mine=claims.filter(c=>own(c)||forOthers(c)),paidByMe=claims.filter(own);const toReview=permissions.finance?claims.filter(c=>c.status==='Submitted'&&!own(c)&&!forOthers(c)):[];
 const [tab,setTab]=useState(toReview.length?'review':'mine');const [open,setOpen]=useState('');
 const selected=claims.find(c=>c.id===open);
 const rows=tab==='review'?toReview:tab==='all'?claims:mine;
 const submit=()=>form({title:'Claim back an expense',description:'For something paid for the organization out of your own pocket, or for someone else who paid. The Treasurer reviews it, and you can follow it here until they are paid back.',
  initial:{date:today(),category:'Other',onBehalfOf:me},
  fields:[...(payers.length?[f('onBehalfOf','Who paid','select',{options:[{value:me,label:'Me · '+(user.name||me)},...payers],help:'Choose someone else to claim on their behalf. They are the one paid back.'})]:[]),f('title','What was it for'),f('date','Date paid','date'),f('amount','Amount (MVR)','number'),f('category','Category','select',{options:CATEGORIES}),
   f('fileId','Receipt','file',{required:false,scope:'claim',help:'A photo or scan is fine. Only you, the person who paid and the Treasurer can open it.'}),
   f('noReceiptReason','No receipt? Say why','text',{required:false,help:'Only if you cannot attach a receipt.'}),
   f('note','Anything the Treasurer should know','textarea',{required:false})],
  submit:'Submit claim',onSubmit:v=>{if(!v.fileId&&!String(v.noReceiptReason||'').trim())throw new Error('Attach the receipt, or say why there is none.');return run({type:'claim_submit',...v,onBehalfOf:v.onBehalfOf===me?'':v.onBehalfOf});}});
 const withdraw=(c:Entry)=>form({title:'Withdraw claim',description:'The Treasurer will no longer see it as waiting. You can submit a new claim later.',fields:[f('reason','Reason','textarea',{required:false})],submit:'Withdraw claim',onSubmit:v=>run({type:'claim_withdraw',id:c.id,...v}).then(()=>setOpen(''))});
 const approve=(c:Entry)=>form({title:'Approve claim · '+c.claimant,description:'This records the expense in Finance as owed to '+c.claimant+'. Record the repayment there when you pay them.',
  initial:{amount:c.amount,category:CATEGORIES.includes(c.category)?c.category:'Other'},
  fields:[f('amount','Approved amount (MVR)','number',{help:'Up to '+money(c.amount)+'. A lower amount needs a note.'}),f('category','Category','select',{options:[...new Set([...CATEGORIES,c.category])]}),
   f('projectId','Linked project','select',{required:false,options:data.projects.map(p=>({label:p.title,value:p.id}))}),f('note','Note to '+c.claimant,'textarea',{required:false})],
  submit:'Approve claim',onSubmit:v=>run({type:'claim_review',action:'approve',id:c.id,...v})});
 const reject=(c:Entry)=>form({title:'Do not approve · '+c.claimant,description:c.claimant+' will see this reason.',fields:[f('reason','Reason','textarea')],submit:'Do not approve',onSubmit:v=>run({type:'claim_review',action:'reject',id:c.id,...v})});
 const sum=(list:Entry[],key='amount')=>list.reduce((n,c)=>n+Number(c[key]??c.amount??0),0);
 return <>
  <PageTitle eyebrow="MONEY YOU SPENT" title="Expense claims" description="Paid for something for the organization yourself? Claim it back here." action={<Button primary onClick={submit}><Plus size={16}/> Claim an expense</Button>}/>
  <div className="finance-stats">
   <div><span>Owed to you</span><strong className="teal">{money(sum(paidByMe.filter(owed),'approvedAmount'))}</strong></div>
   <div><span>Waiting for review</span><strong>{money(sum(mine.filter(c=>c.status==='Submitted')))}</strong></div>
   <div><span>Paid back to you</span><strong>{money(sum(paidByMe.filter(c=>claimState(c)==='Reimbursed'),'approvedAmount'))}</strong></div>
   {permissions.finance&&<div><span>Claims to review</span><strong>{toReview.length}</strong></div>}
  </div>
  {permissions.finance&&<TabBar value={tab} onChange={setTab} items={[{id:'review',label:'To review',count:toReview.length||undefined},{id:'mine',label:'My claims',count:mine.length||undefined},{id:'all',label:'All claims'}]}/>}
  {tab==='review'&&<Notice><ShieldCheck size={18}/><span>Approving records the expense in Finance as owed to the person. Nobody can approve their own claim.</span></Notice>}
  {rows.length?<DataTable rows={rows} onOpen={c=>setOpen(c.id)} columns={[
   {label:'Expense',render:c=><div className="table-title">{c.title}<small>{c.category}</small></div>},
   ...(tab==='mine'&&!mine.some(forOthers)?[]:[{label:'Claimed by',render:(c:Entry)=><div className="table-title">{c.claimant}{c.submittedBy&&<small>Submitted by {c.submittedBy.name}</small>}</div>}]),
   {label:'Date paid',render:c=>formatDate(c.date)},
   {label:'Amount',render:c=>money(c.approvedAmount??c.amount)},
   {label:'Status',render:c=><ClaimStatus claim={c}/>},
  ]}/>:<EmptyState title={tab==='review'?'No claims waiting for review':'No expense claims yet'} description={tab==='review'?undefined:'When you pay for something for the organization, claim it back here with the receipt.'} action={tab==='review'?undefined:<Button onClick={submit}><Receipt size={16}/> Claim an expense</Button>}/>}
  <Sheet open={!!selected} onOpenChange={v=>{if(!v)setOpen('')}}><SheetContent className="record-sheet"><SheetHeader><SheetTitle>{selected?.title}</SheetTitle><SheetDescription>Expense claim · {selected?.claimant}</SheetDescription></SheetHeader>
   {selected&&<div className="sheet-body">
    <ClaimStatus claim={selected}/>
    <Facts items={[['Claimed by',selected.claimant],...(selected.submittedBy?[['Submitted by',selected.submittedBy.name+' on their behalf'] as [string,string]]:[]),['Date paid',formatDate(selected.date,true)],['Amount claimed',money(selected.amount)],
     ...(selected.status==='Approved'&&selected.approvedAmount!==selected.amount?[['Amount approved',money(selected.approvedAmount)] as [string,string]]:[]),
     ['Category',selected.category],['Submitted',formatDate(selected.submittedAt,true)],
     ...(selected.decidedAt&&selected.status!=='Withdrawn'?[[selected.status==='Approved'?'Approved':'Decided',formatDate(selected.decidedAt,true)+(selected.decidedBy?' · '+selected.decidedBy:'')] as [string,string]]:[]),
     ...(selected.reimbursedAt?[['Paid back',formatDate(selected.reimbursedAt,true)+(selected.reimbursementRef?' · '+selected.reimbursementRef:'')] as [string,string]]:[])]}/>
    {selected.fileId?<FileLink id={selected.fileId} label={'Receipt · '+(selected.receipt||'file')} thumb/>:<p className="panel-copy">No receipt: {selected.noReceiptReason}</p>}
    {selected.note&&<p className="panel-copy"><b>Note:</b> {selected.note}</p>}
    {selected.decisionNote&&<Notice tone={selected.status==='Rejected'?'amber':'info'}><span><b>{selected.status==='Withdrawn'?'Withdrawn':selected.status==='Rejected'?'Why it was not approved':'From the Treasurer'}:</b> {selected.decisionNote}</span></Notice>}
    {selected.reimbursementNote&&claimState(selected)==='Not reimbursable'&&<Notice tone="amber"><span><b>Not reimbursed:</b> {selected.reimbursementNote}</span></Notice>}
    <div className="button-row">
     {(own(selected)||forOthers(selected))&&selected.status==='Submitted'&&<Button onClick={()=>withdraw(selected)}>Withdraw claim</Button>}
     {permissions.finance&&!own(selected)&&!forOthers(selected)&&selected.status==='Submitted'&&<><Button primary onClick={()=>approve(selected)}>Approve</Button><Button onClick={()=>reject(selected)}>Do not approve</Button></>}
     {permissions.finance&&selected.transactionId&&<Button onClick={()=>{setOpen('');inspect('transactions',selected.transactionId)}}>Open the expense <ArrowRight size={15}/></Button>}
    </div>
   </div>}
  </SheetContent></Sheet>
 </>;
}
