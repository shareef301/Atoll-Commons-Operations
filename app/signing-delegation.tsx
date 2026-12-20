'use client';
import {useState} from 'react';
import {UserCheck,ArrowRight} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Checkbox} from '@/components/ui/checkbox';
import {Select,SelectTrigger,SelectValue,SelectContent,SelectItem} from '@/components/ui/select';
import {useApp,Button,Status,EmptyState} from './ui';
import {DatePicker} from './date-picker';
import {delegationState,todayMaldives} from '@/lib/resolutions';
import {formatDate,type Entry} from '@/lib/model';

/** Name someone to sign resolutions for you, for a period or with no end date. */
export function SigningDelegation({open,onOpenChange}:{open:boolean;onOpenChange:(open:boolean)=>void}){
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="form-dialog delegation-dialog">
  <DialogHeader><DialogTitle>Signing on your behalf</DialogTitle><DialogDescription>Let someone sign resolutions for you while you are away, or for as long as you choose. They sign with their own signature, and every signed record shows they signed on your behalf.</DialogDescription></DialogHeader>
  {open&&<DelegationBody/>}
 </DialogContent></Dialog>;
}
function DelegationBody(){
 const {data,user,members,signerDirectory,run,busy,form}=useApp();
 const me=String(user.email||'').toLowerCase();const today=todayMaldives();
 const people=[...new Map([...(members||[]),...(signerDirectory||[])].filter((p:{email:string;role:string})=>p.role!=='Disabled'&&p.email.toLowerCase()!==me).map((p:{email:string;name:string})=>[p.email.toLowerCase(),{email:p.email.toLowerCase(),name:p.name||p.email}])).values()].sort((a,b)=>a.name.localeCompare(b.name));
 const [delegate,setDelegate]=useState('');const [from,setFrom]=useState(today);const [until,setUntil]=useState('');const [forever,setForever]=useState(true);const [reason,setReason]=useState('');const [error,setError]=useState('');
 const given=(data.signingDelegations||[]).filter(x=>x.principalEmail===me),received=(data.signingDelegations||[]).filter(x=>x.delegateEmail===me);
 const others=(data.signingDelegations||[]).filter(x=>x.principalEmail!==me&&x.delegateEmail!==me);
 async function save(){setError('');try{await run({type:'signing_delegation_create',delegateEmail:delegate,from,until:forever?'':until,reason});setDelegate('');setReason('');setUntil('');setForever(true);}catch(e){setError(e instanceof Error?e.message:'Could not save.')}}
 const end=(x:Entry,label:string)=>form({title:label,description:'Signatures already given stay valid. From now on they cannot sign for '+x.principalName+'.',fields:[{key:'reason',label:'Reason (optional)',type:'textarea',required:false}],submit:'End delegation',onSubmit:v=>run({type:'signing_delegation_end',id:x.id,...v})});
 const period=(x:Entry)=>formatDate(x.from,true)+' – '+(x.until?formatDate(x.until,true):'no end date');
 const row=(x:Entry,who:string,action:string)=><div className="delegation-row" key={x.id}><UserCheck size={17}/><div><b>{who}</b><small>{period(x)}{x.reason?' · '+x.reason:''}</small></div><Status value={delegationState(x,today)}/>{x.status==='Active'&&<button className="text-link" onClick={()=>end(x,action)}>End</button>}</div>;
 return <>
  <section className="delegation-new">
   <h3>Add someone</h3>
   <div className="form-grid">
    <div className="field full"><label htmlFor="delegate">Who can sign for you</label>
     {people.length?<Select value={delegate||null} onValueChange={v=>setDelegate(String(v))}><SelectTrigger id="delegate"><SelectValue placeholder="Choose a person…"/></SelectTrigger><SelectContent>{people.map(p=><SelectItem key={p.email} value={p.email}>{p.name} · {p.email}</SelectItem>)}</SelectContent></Select>
      :<input id="delegate" type="email" value={delegate} onChange={e=>setDelegate(e.target.value)} placeholder="Their sign-in email"/>}
    </div>
    <div className="field"><label htmlFor="from">From</label><DatePicker id="from" value={from} onChange={setFrom} required/></div>
    <div className="field"><label htmlFor="until">Until</label>{forever?<button type="button" className="date-trigger empty" onClick={()=>setForever(false)}>No end date · set one</button>:<DatePicker id="until" value={until} onChange={setUntil}/>}</div>
    <div className="field full"><div className="checkbox-field"><Checkbox checked={forever} onCheckedChange={v=>setForever(!!v)} aria-label="No end date"/><span>No end date: it stays until you end it</span></div></div>
    <div className="field full"><label htmlFor="why">Reason (optional)</label><input id="why" value={reason} onChange={e=>setReason(e.target.value)} placeholder="For example travelling until March"/></div>
   </div>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="form-actions"><Button primary disabled={busy||!delegate||(!forever&&!until)} onClick={save}>Let them sign for me <ArrowRight size={15}/></Button></div>
  </section>
  <h3 className="spaced">People who can sign for you</h3>
  {given.length?given.map(x=>row(x,x.delegateName,'Stop '+x.delegateName+' signing for you')):<EmptyState title="Nobody signs for you"/>}
  {received.length>0&&<><h3 className="spaced">You can sign for</h3>{received.map(x=>row(x,x.principalName,'Stop signing for '+x.principalName))}</>}
  {others.length>0&&<><h3 className="spaced">Other delegations</h3>{others.map(x=>row(x,x.delegateName+' for '+x.principalName,'End this delegation'))}</>}
 </>;
}
