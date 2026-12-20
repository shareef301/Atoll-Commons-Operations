'use client';
import {useState,useEffect,useMemo,type ReactNode} from 'react';
import {DatePicker} from '../date-picker';
import {Plus,ArrowRight,Eye,Send,PenLine,Ban,Check,Loader2,Trash2,Stamp,ShieldCheck,Users,Mail,MonitorSmartphone,ArrowUp,ArrowDown,UserPlus,RotateCw,FileText,Clock3,CircleCheck,PenTool,Repeat} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Sheet,SheetContent,SheetHeader,SheetTitle,SheetDescription} from '@/components/ui/sheet';
import {useApp,PageTitle,TabBar,Button,Notice,Facts,Status,EmptyState,FileLink,f} from '../ui';
import {governingBodies,passageKinds,letterheadLayouts,defaultMargins,unsupportedPdfCharacters,signingTurn,signableTurns,resolutionSigner,currentSigners,todayMaldives,MAX_SIGNERS,MAX_COMMITTEE_MEMBERS} from '@/lib/resolutions';
import {emailAddress} from '@/lib/governance';
import {formatDate,formatTime,type Entry,type WorkspaceData} from '@/lib/model';
import {ResolutionPaper} from './resolution-paper';
import {PdfPages} from './pdf-pages';
/** The PDF to show: the draft preview, the exact sent document, or the signed copy once complete. */
const documentSrc=(r:Entry)=>r.status==='Draft'?'/api/resolutions/'+r.id+'/preview?v='+r.version:r.finalFileId?'/api/files/'+r.finalFileId:'/api/files/'+r.documentFileId;
import {SignatureForm,type SavedSignature} from './signature-form';

const signedCount=(r:Entry)=>r.signers.filter((s:any)=>s.status==='Signed').length;
const open=(r:Entry)=>['Draft','Out for signature'].includes(r.status);
const initials=(name:string)=>name.split(/[\s@.]+/).filter(Boolean).slice(0,2).map(x=>x[0]!.toUpperCase()).join('');
const validEmail=(v:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

export function Resolutions(){
 const {data,user,permissions,route,go}=useApp();
 const params=new URLSearchParams(route.split('?')[1]||'');
 const manager=!!permissions.resolutions;
 const selected=data.resolutions.find(r=>r.id===params.get('id'));
 const mine=data.resolutions.filter(r=>signableTurns(data,r,user.email||'').length>0);
 const [tab,setTab]=useState(params.get('tab')||(manager&&!mine.length?'all':'sign'));
 // Deep link from a meeting or decision opens a prefilled editor: #resolutions?from=meeting:<id>
 const [editor,setEditor]=useState<{record?:Entry;from?:string}|null>(()=>{const from=params.get('from');return from&&manager?{from}:null;});
 useEffect(()=>{if(params.get('from'))go('resolutions');},[]); // eslint-disable-line react-hooks/exhaustive-deps
 const counts={drafts:data.resolutions.filter(r=>r.status==='Draft').length,out:data.resolutions.filter(r=>r.status==='Out for signature').length,done:data.resolutions.filter(r=>r.status==='Completed').length};
 const list=tab==='sign'?mine:tab==='done'?data.resolutions.filter(r=>!open(r)):data.resolutions.filter(open);
 const tabs=[{id:'sign',label:'Awaiting my signature',count:mine.length},...(manager?[{id:'all',label:'In progress',count:counts.drafts+counts.out},{id:'done',label:'Completed & closed'},{id:'committees',label:'Committees',count:data.committees.filter(c=>c.status==='Active').length},{id:'letterheads',label:'Letterheads',count:data.letterheads.filter(l=>l.status==='Active').length}]:[{id:'done',label:'Completed & closed'}])];
 return <>
  <PageTitle eyebrow="GOVERNANCE" title="Board resolutions" description="Draft on your letterhead, collect signatures from committee members and outside signatories, and keep the signed PDF with its certificate." action={manager?<Button primary onClick={()=>setEditor({})}><Plus size={16}/> New resolution</Button>:undefined}/>
  {manager&&<div className="resolution-stats">
   {[{id:'sign',label:'Awaiting your signature',value:mine.length,icon:PenTool},{id:'all',label:'Drafts',value:counts.drafts,icon:FileText},{id:'all',label:'Out for signature',value:counts.out,icon:Clock3},{id:'done',label:'Completed',value:counts.done,icon:CircleCheck}].map(x=><button key={x.label} className={'resolution-stat'+(x.id==='sign'&&x.value?' attention':'')} onClick={()=>setTab(x.id)}><span><x.icon size={16}/>{x.label}</span><strong>{x.value}</strong></button>)}
  </div>}
  <TabBar value={tab} onChange={setTab} items={tabs}/>
  {tab==='letterheads'&&manager?<Letterheads/>:tab==='committees'&&manager?<Committees/>:<>
   {tab==='sign'&&<MySignature/>}
   <div className="resolution-list">{list.map(r=><ResolutionRow key={r.id} r={r} mine={signableTurns(data,r,user.email||'').length>0} onOpen={()=>go('resolutions?id='+r.id)}/>)}</div>
   {!list.length&&<EmptyState title={tab==='sign'?'Nothing is waiting for your signature':'No resolutions here yet'} description={manager&&tab!=='sign'?'Create a resolution, choose a letterhead and add signatories — committee members, workspace users or anyone by email.':undefined}/>}
  </>}
  <ResolutionSheet record={selected} onEdit={r=>setEditor({record:r})} onClose={()=>go('resolutions'+(tab?'?tab='+tab:''))}/>
  {editor&&<ResolutionEditor record={editor.record} from={editor.from} onClose={()=>setEditor(null)}/>}
 </>;
}

function ResolutionRow({r,mine,onOpen}:{r:Entry;mine:boolean;onOpen:()=>void}){
 const total=r.signers.length,signed=signedCount(r);
 const summary=(r.clauses||[])[0]||r.preamble||'';
 return <button className={'panel resolution-row'+(mine?' mine':'')} onClick={onOpen}>
  <div className="resolution-row-main">
   <span className="resolution-row-meta"><b>{r.number}</b><span>{r.body}</span><span>{formatDate(r.date,true)}</span></span>
   <h2>{r.title}</h2>
   {summary&&<p>{summary}</p>}
  </div>
  <div className="resolution-row-side">
   <Status value={mine?'Your signature needed':r.status}/>
   <div className="signer-stack" aria-label={signed+' of '+total+' signed'}>{r.signers.slice(0,6).map((s:any)=><span key={s.id} title={s.name+' · '+s.status} className={'signer-dot '+String(s.status).toLowerCase()}>{initials(s.name)}</span>)}{total>6&&<span className="signer-dot more">+{total-6}</span>}</div>
   <div className="signer-progress"><span style={{width:(total?signed/total*100:0)+'%'}}/></div>
   <small>{r.status==='Draft'?total+' signator'+(total===1?'y':'ies')+' · not sent':signed+' of '+total+' signed'}</small>
  </div>
  <ArrowRight className="resolution-row-arrow" size={18}/>
 </button>;
}

function SignerTag({s}:{s:{kind?:string}}){
 return s.kind==='external'?<span className="signer-kind external"><Mail size={12}/> Email link</span>:<span className="signer-kind"><MonitorSmartphone size={12}/> Signs in app</span>;
}

function ResolutionSheet({record:r,onEdit,onClose}:{record?:Entry;onEdit:(r:Entry)=>void;onClose:()=>void}){
 const {data,user,permissions,form,run,request}=useApp();const [signing,setSigning]=useState(false);const [replacing,setReplacing]=useState<any>(null);
 const manager=!!permissions.resolutions;const turns=r?signableTurns(data,r,user.email||''):[];const turn=turns.find(t=>!t.delegation)?.signer;const [signFor,setSignFor]=useState<{signer:any;delegation?:Entry}|null>(null);const me=r&&resolutionSigner(r,user.email||'');
 const meeting=r?.meetingId?data.meetings.find(m=>m.id===r.meetingId):undefined;
 const due=r?currentSigners(r):[];
 return <Sheet open={!!r} onOpenChange={v=>{if(!v)onClose()}}><SheetContent className="record-sheet resolution-sheet"><SheetHeader><SheetTitle>{r?.title}</SheetTitle><SheetDescription>{r?.number} · Resolution of the {r?.body}</SheetDescription></SheetHeader>{r&&<div className="sheet-body">
  <div className="card-topline"><Status value={turns.length?'Your signature needed':r.status}/><span className="metadata">{r.status==='Draft'?'Version '+r.version:signedCount(r)+' of '+r.signers.length+' signed'}</span></div>
  {r.status==='Declined'&&<Notice tone="amber">Declined by {r.signers.find((s:any)=>s.status==='Declined')?.name}: {r.signers.find((s:any)=>s.status==='Declined')?.declineReason}</Notice>}
  {r.status==='Voided'&&<Notice tone="amber">Voided: {r.voidReason}</Notice>}
  {r.status==='Superseded'&&<Notice tone="amber">Superseded {formatTime(r.supersededAt)}{r.replacementId?' by '+(data.resolutions.find(x=>x.id===r.replacementId)?.number||'a later resolution'):''}: {r.supersedeReason}. The signed copy below is kept for the record.</Notice>}
  {r.supersedes&&<Notice>Replaces {data.resolutions.find(x=>x.id===r.supersedes)?.number||'an earlier resolution'}, which is marked as superseded.</Notice>}
  {turns.filter(t=>t.delegation).map(t=><section className="panel spaced sign-callout delegated" key={t.signer.id}><h2>Sign for {t.signer.name}</h2><p className="panel-copy">{t.signer.name} delegated signing to you{t.delegation!.until?' until '+formatDate(t.delegation!.until,true):''}. You sign with your own signature as <b>{t.signer.office}</b>, and the record shows you signed on their behalf.</p><div className="button-row"><Button primary onClick={()=>setSignFor(t)}><PenLine size={16}/> Review & sign for {t.signer.name.split(' ')[0]}</Button></div></section>)}{turn&&<section className="panel spaced sign-callout"><h2>Your signature is requested</h2><p className="panel-copy">Read the full resolution below (or download the exact PDF), then sign as <b>{turn.office}</b>.</p><div className="button-row"><Button primary onClick={()=>setSigning(true)}><PenLine size={16}/> Review & sign</Button><Button onClick={()=>form({title:'Decline to sign · '+r.number,description:'Declining stops the signing request. The organizer sees your reason and can prepare a corrected resolution.',fields:[f('reason','Reason for declining','textarea')],submit:'Decline to sign',onSubmit:v=>request('/api/resolutions/'+r.id,{action:'decline',...v})})}>Decline</Button></div></section>}
  {me&&!turn&&r.status==='Out for signature'&&me.status==='Pending'&&<Notice>Signing is sequential. You will be asked to sign after the signatories before you.</Notice>}
  {manager&&r.status==='Draft'&&<div className="button-row">
   <Button onClick={()=>onEdit(r)}><PenLine size={16}/> Edit draft</Button>
   <a className="button" href={'/api/resolutions/'+r.id+'/preview'} target="_blank" rel="noreferrer"><Eye size={16}/> Preview PDF</a>
   <Button primary onClick={()=>form({title:'Send for signature · '+r.number,description:'The PDF is generated on the selected letterhead and locked. Workspace users sign in the app; outside signatories are emailed a personal link. To change the wording later, void it and send a new one.',fields:[f('confirm','I previewed the PDF and the wording, signatories and order are correct','checkbox')],submit:'Send for signature',onSubmit:v=>{if(!v.confirm)throw new Error('Confirm the preview first.');return request('/api/resolutions/'+r.id,{action:'send'})}})}><Send size={16}/> Send for signature</Button>
  </div>}
  <h2 className="spaced">Signatories{r.sequential?' · in order':''}</h2>
  <div className="signer-list">{r.signers.map((s:any)=><div className="signer-item" key={s.id}>
   <span className={'signer-dot '+String(s.status).toLowerCase()}>{initials(s.name)}</span>
   <div><b>{r.sequential?s.order+'. ':''}{s.name}</b><small>{s.office} · {s.email}</small><SignerTag s={s}/>{s.signedBy&&<small className="on-behalf">Signed on their behalf by {s.signedBy.name}</small>}{s.signedAt&&<small>Signed {formatTime(s.signedAt)} · {s.method==='drawn'?'drawn':'typed'} signature{s.channel==='email link'?' · via email link':s.channel==='connected app'?' · via connected app':''}</small>}{s.declineReason&&<small>Declined: {s.declineReason}</small>}</div>
   <div className="signer-item-actions"><Status value={s.status}/>{manager&&r.status==='Out for signature'&&due.includes(s)&&<button className="text-link" onClick={()=>request('/api/resolutions/'+r.id,{action:'resend',signerId:s.id})}><RotateCw size={13}/> {s.kind==='external'?'Resend link':'Remind'}</button>}{manager&&r.status==='Out for signature'&&s.status==='Pending'&&<button className="text-link" onClick={()=>setReplacing(s)}><Repeat size={13}/> Change</button>}</div>
  </div>)}</div>
  {r.replacedSigners?.length>0&&<p className="metadata replaced-signers">Replaced before signing: {r.replacedSigners.map((x:any)=>x.name+' ('+x.office+')').join(', ')}. See the audit trail for reasons.</p>}
  <PdfPages key={documentSrc(r)} src={documentSrc(r)} title={r.number+' '+r.title} fallback={<ResolutionPaper r={r} orgName={data.organization.name} registration={data.organization.registration} meetingTitle={meeting?.title} meetingDate={meeting?.date}/>}/>
  {(r.documentFileId||r.finalFileId)&&<section className="spaced"><h2>Documents</h2>
   {r.finalFileId&&<><FileLink id={r.finalFileId} label="Signed resolution with certificate (PDF)"/><p className="metadata hash">SHA-256 {r.finalSha256}</p></>}
   {r.documentFileId&&<><FileLink id={r.documentFileId} label="Document as sent for signature (PDF)"/><p className="metadata hash">SHA-256 {r.documentSha256}</p></>}
   {(r.previousDocuments||[]).map((x:any,i:number)=><div key={x.fileId}><FileLink id={x.fileId} label={'Earlier version '+(i+1)+' (before a signatory change)'}/><p className="metadata hash">SHA-256 {x.sha256}</p></div>)}
  </section>}
  {manager&&open(r)&&<div className="spaced"><Button onClick={()=>form({title:'Void '+r.number,description:'Voiding stops all signing, and outside signatories’ links stop working. Signatures already given remain in the history.',fields:[f('reason','Reason for voiding','textarea')],submit:'Void resolution',onSubmit:v=>run({type:'resolution_void',id:r.id,...v})})}><Ban size={16}/> Void</Button></div>}
  {manager&&r.status==='Completed'&&<div className="spaced"><Button onClick={()=>form({title:'Mark '+r.number+' as superseded',description:'Use this when a signed resolution is replaced or no longer in force. The signed PDF and certificate are kept unchanged; the resolution is shown as superseded with your reason.',fields:[f('reason','Reason','textarea'),f('replacementId','Replaced by','select',{required:false,options:[{label:'No replacement',value:''},...data.resolutions.filter(x=>x.id!==r.id&&!['Voided','Declined','Superseded'].includes(x.status)).map(x=>({label:x.number+' · '+x.title,value:x.id}))]})],submit:'Mark superseded',onSubmit:v=>run({type:'resolution_supersede',id:r.id,...v})})}><Ban size={16}/> Mark superseded</Button></div>}
  {r.history?.length>0&&<details className="spaced"><summary className="text-link">Audit trail</summary><div className="audit-list">{[...r.history].reverse().map((h:any)=><div className="audit-event" key={h.id}><div><h3>{h.action}</h3><small>{formatTime(h.at)} · {h.actor}</small><p className="metadata">{h.detail}</p></div></div>)}</div></details>}
  {signing&&turn&&<SignDialog r={r} signer={turn} onClose={()=>setSigning(false)}/>}{signFor&&<SignDialog r={r} signer={signFor.signer} onBehalf onClose={()=>setSignFor(null)}/>}
  {replacing&&<ReplaceSignerDialog r={r} signer={replacing} onClose={()=>setReplacing(null)}/>}
 </div>}</SheetContent></Sheet>;
}

// People who can be chosen as signatories or committee members.
type Person={key:string;name:string;email:string;office:string;login:boolean};
type PersonRow={name:string;email:string;office:string};
const blankRow=():PersonRow=>({name:'',email:'',office:''});

function usePeople(){
 const {data,signerDirectory}=useApp();
 return useMemo(()=>peopleFrom(data,signerDirectory),[data,signerDirectory]);
}
function peopleFrom(data:WorkspaceData,directory:{email:string;name:string;role:string}[]):Person[]{
 const logins=new Map(directory.filter(p=>p.role!=='Disabled').map(p=>[emailAddress(p.email),p]));
 const out=new Map<string,Person>();
 const add=(p:Omit<Person,'key'|'login'>)=>{
  const email=emailAddress(p.email),key=email||'name:'+p.name.toLowerCase();const old=out.get(key);
  if(old){old.name||=p.name;old.office||=p.office;return;}
  out.set(key,{...p,email,key,login:logins.has(email)});
 };
 for(const p of logins.values())add({email:p.email,name:p.name===p.email?'':p.name,office:''});
 // Officers from the Committee register, with an email from their login or member profile.
 for(const seat of data.committee.filter(c=>['Active','Interim'].includes(c.status)&&(!c.end||c.end>=todayMaldives()))){
  const member=data.members.find(m=>m.id===seat.memberId);
  const link=data.accessLinks.find(l=>l.status==='Active'&&l.committeeId===seat.id);
  add({email:link?.email||member?.email||'',name:seat.person||member?.title||'',office:seat.title});
 }
 for(const group of data.committees.filter(c=>c.status==='Active'))for(const m of group.members)add({email:m.email,name:m.name,office:m.office||''});
 for(const m of data.members.filter(m=>m.status==='Active'&&m.email))add({email:m.email,name:m.title,office:''});
 return [...out.values()].sort((a,b)=>Number(b.login)-Number(a.login)||(a.name||a.email).localeCompare(b.name||b.email));
}

/** Editable list of people: pick a known person or type anyone's name and email. */
function PeopleRows({rows,setRows,people,max,ordered=false,officeRequired=true,noun}:{rows:PersonRow[];setRows:(fn:(old:PersonRow[])=>PersonRow[])=>void;people:Person[];max:number;ordered?:boolean;officeRequired?:boolean;noun:string}){
 const logins=new Set(people.filter(p=>p.login).map(p=>p.email));
 const update=(i:number,patch:Partial<PersonRow>)=>setRows(old=>old.map((x,j)=>j===i?{...x,...patch}:x));
 const move=(i:number,by:number)=>setRows(old=>{const next=[...old];const [x]=next.splice(i,1);next.splice(i+by,0,x!);return next;});
 const chosen=(row:PersonRow)=>people.find(p=>(p.email&&p.email===emailAddress(row.email))||(!p.email&&p.name===row.name&&!row.email))?.key||'';
 return <div className="people-rows">
  {rows.map((row,i)=>{
   const email=emailAddress(row.email);const login=logins.has(email);
   return <div className="person-card" key={i}>
    <div className="person-card-head">
     <span className="person-index">{i+1}</span>
     <select aria-label={noun+' '+(i+1)+' quick pick'} className="native-field" value={chosen(row)} onChange={e=>{const p=people.find(x=>x.key===e.target.value);if(p)update(i,{name:p.name,email:p.email,office:p.office||row.office});else if(e.target.value==='__new')update(i,blankRow());}}>
      <option value="">{row.name||row.email?(row.name||row.email)+' — entered below':'Choose someone, or type their details below'}</option>
      {(row.name||row.email)&&<option value="__new">Clear — enter someone else</option>}
      {people.some(p=>p.login)&&<optgroup label="Workspace users · sign in the app">{people.filter(p=>p.login).map(p=><option key={p.key} value={p.key} disabled={rows.some((x,j)=>j!==i&&emailAddress(x.email)===p.email)}>{(p.name||p.email)+(p.office?' — '+p.office:'')}</option>)}</optgroup>}
      {people.some(p=>!p.login)&&<optgroup label="Officers & members · sign by email link">{people.filter(p=>!p.login).map(p=><option key={p.key} value={p.key} disabled={!!p.email&&rows.some((x,j)=>j!==i&&emailAddress(x.email)===p.email)}>{(p.name||p.email)+(p.office?' — '+p.office:'')+(p.email?'':' (no email on file)')}</option>)}</optgroup>}
     </select>
     {validEmail(email)&&(login?<span className="signer-kind"><MonitorSmartphone size={12}/> Signs in app</span>:<span className="signer-kind external"><Mail size={12}/> Email link</span>)}
     <div className="person-card-tools">
      {ordered&&<><button type="button" className="icon-button" aria-label={'Move '+noun.toLowerCase()+' '+(i+1)+' up'} disabled={i===0} onClick={()=>move(i,-1)}><ArrowUp size={15}/></button><button type="button" className="icon-button" aria-label={'Move '+noun.toLowerCase()+' '+(i+1)+' down'} disabled={i===rows.length-1} onClick={()=>move(i,1)}><ArrowDown size={15}/></button></>}
      <button type="button" className="icon-button" aria-label={'Remove '+noun.toLowerCase()+' '+(i+1)} onClick={()=>setRows(old=>old.length>1?old.filter((_,j)=>j!==i):[blankRow()])}><Trash2 size={15}/></button>
     </div>
    </div>
    <div className="person-card-fields">
     <input aria-label={'Full name of '+noun.toLowerCase()+' '+(i+1)} placeholder="Full name" value={row.name} maxLength={200} onChange={e=>update(i,{name:e.target.value})}/>
     <input aria-label={'Email of '+noun.toLowerCase()+' '+(i+1)} type="email" placeholder={row.name&&!row.email?'Email needed':'name@example.com'} className={row.name&&!row.email?'needs-value':''} value={row.email} maxLength={250} onChange={e=>update(i,{email:e.target.value})}/>
     <input aria-label={'Office of '+noun.toLowerCase()+' '+(i+1)} placeholder={officeRequired?'Office, e.g. President':'Office (optional)'} value={row.office} maxLength={120} onChange={e=>update(i,{office:e.target.value})}/>
    </div>
   </div>;
  })}
  {rows.length<max&&<button type="button" className="text-link" onClick={()=>setRows(old=>[...old,blankRow()])}><UserPlus size={14}/> Add {noun.toLowerCase()}</button>}
 </div>;
}

function ResolutionEditor({record,from,onClose}:{record?:Entry;from?:string;onClose:()=>void}){
 const {data,run,go,busy}=useApp();const people=usePeople();
 const committees=data.committees.filter(c=>c.status==='Active');
 const [kind,sourceId]=(from||'').split(':');
 const meeting=kind==='meeting'?data.meetings.find(m=>m.id===sourceId):undefined;
 const decision=kind==='decision'?data.decisions.find(m=>m.id===sourceId):undefined;
 const sourceMeeting=meeting||(decision?.meetingId?data.meetings.find(m=>m.id===decision.meetingId):undefined);
 const defaultCommittee=committees.find(c=>/executive/i.test(c.title))||committees[0];
 const [v,setV]=useState<Record<string,any>>(()=>record?{...record,recitals:(record.recitals||[]).join('\n'),clauses:(record.clauses||[]).join('\n'),particulars:(record.particulars||[]).map((x:any)=>x.label+': '+x.value).join('\n'),closing:record.closing||''}:{
  title:decision?.title||(meeting?'Resolution · '+meeting.title:''),body:'Executive Committee',committeeId:defaultCommittee?.id||'',kind:sourceMeeting?'Meeting':'Written resolution',
  date:sourceMeeting?.date||todayMaldives(),meetingId:sourceMeeting?.id||'',decisionId:decision?.id||'',
  letterheadId:data.letterheads.find(l=>l.status==='Active')?.id||'',
  clauses:(decision?.outcome||meeting?.resolution||'').split('\n').map((x:string)=>x.trim()).filter(Boolean).join('\n'),recitals:'',preamble:'',particulars:'',closing:'',sequential:false,stampBox:false,number:''});
 const [signers,setSigners]=useState<PersonRow[]>(()=>record?.signers?.map((s:any)=>({name:s.name,email:s.email,office:s.office}))||defaultCommittee?.members.map((m:any)=>({name:m.name,email:m.email,office:m.office||''}))||[blankRow()]);
 const [error,setError]=useState('');const [addFrom,setAddFrom]=useState('');
 const set=(k:string,value:any)=>setV(old=>({...old,[k]:value}));
 const bodyName=v.committeeId?committees.find(c=>c.id===v.committeeId)?.title||v.body:v.body;
 const unsupported=unsupportedPdfCharacters([v.title,v.preamble,v.recitals,v.clauses,v.particulars,v.closing,...signers.flatMap(s=>[s.name,s.office])].join('\n'));
 function addCommittee(id:string){
  const group=committees.find(c=>c.id===id);if(!group)return;
  setSigners(old=>{
   const kept=old.filter(x=>x.email||x.name);const have=new Set(kept.map(x=>emailAddress(x.email)));
   return [...kept,...group.members.filter((m:any)=>!have.has(m.email)).map((m:any)=>({name:m.name,email:m.email,office:m.office||''}))].slice(0,MAX_SIGNERS);
  });
  setAddFrom('');
 }
 async function submit(e:{preventDefault():void}){
  e.preventDefault();setError('');
  try{
   const list=signers.filter(s=>s.email||s.name);
   const missing=list.find(s=>!validEmail(s.email));if(missing)throw new Error('Enter a valid email for '+(missing.name||'each signatory')+'.');
   const result=await run({type:'resolution_save',id:record?.id,title:v.title,number:v.number,body:v.body,committeeId:v.committeeId,kind:v.kind,date:v.date,meetingId:v.kind==='Meeting'?v.meetingId:'',decisionId:v.decisionId,letterheadId:v.letterheadId,preamble:v.preamble,recitals:v.recitals,clauses:v.clauses,particulars:v.particulars,closing:v.closing,sequential:!!v.sequential,stampBox:!!v.stampBox,signers:list});
   onClose();go('resolutions?id='+result.id);
  }catch(e){setError(e instanceof Error?e.message:'The draft could not be saved.')}
 }
 const field=(key:string,label:string,input:ReactNode,full=false,help?:string)=><div className={'field'+(full?' full':'')}><label htmlFor={'res-'+key}>{label}</label>{input}{help&&<small>{help}</small>}</div>;
 const externalCount=signers.filter(s=>validEmail(s.email)&&!people.some(p=>p.login&&p.email===emailAddress(s.email))).length;
 return <Dialog open onOpenChange={o=>{if(!o)onClose()}}><DialogContent className="form-dialog resolution-editor"><DialogHeader><DialogTitle>{record?'Edit resolution draft':'New board resolution'}</DialogTitle><DialogDescription>Write the resolution exactly as it should be signed. You can preview the PDF on your letterhead before sending.</DialogDescription></DialogHeader>
  <form onSubmit={submit} className="record-form">
   <h3 className="form-section"><span>1</span> Resolution details</h3>
   <div className="form-grid">
   {field('title','Subject',<input id="res-title" required maxLength={250} value={v.title} onChange={e=>set('title',e.target.value)} placeholder="e.g. Appointment of Official Contact Point / Authorised Person"/>,true)}
   {field('body','Resolution of the',<select id="res-body" className="native-field" value={v.committeeId?'c:'+v.committeeId:'b:'+v.body} onChange={e=>{const [t,val]=[e.target.value.slice(0,2),e.target.value.slice(2)];if(t==='c:'){const g=committees.find(c=>c.id===val);setV(old=>({...old,committeeId:val,body:g?.title||old.body}));}else setV(old=>({...old,committeeId:'',body:val}));}}>
    {committees.length>0&&<optgroup label="Your committees">{committees.map(c=><option key={c.id} value={'c:'+c.id}>{c.title}</option>)}</optgroup>}
    <optgroup label="Other bodies">{governingBodies.filter(b=>!committees.some(c=>c.title===b)).map(x=><option key={x} value={'b:'+x}>{x}</option>)}</optgroup>
   </select>,false,committees.length?undefined:'Set up committees under the Committees tab.')}
   {field('number','Resolution number',<input id="res-number" maxLength={60} value={v.number} onChange={e=>set('number',e.target.value)} placeholder="Automatic, e.g. BR/2026/001"/>)}
   {field('kind','Passed',<select id="res-kind" className="native-field" value={v.kind} onChange={e=>set('kind',e.target.value)}>{passageKinds.map(x=><option key={x} value={x}>{x==='Meeting'?'At a meeting':'By written resolution'}</option>)}</select>)}
   {field('date','Resolution date',<DatePicker id="res-date" required value={v.date} onChange={x=>set('date',x)}/>)}
   {v.kind==='Meeting'&&field('meetingId','Meeting',<select id="res-meetingId" className="native-field" required value={v.meetingId} onChange={e=>set('meetingId',e.target.value)}><option value="">Choose a meeting…</option>{data.meetings.map(m=><option key={m.id} value={m.id}>{m.title} · {formatDate(m.date,true)}{m.status!=='Finalized'?' (minutes not finalized)':''}</option>)}</select>,true)}
   {field('letterheadId','Letterhead',<select id="res-letterheadId" className="native-field" value={v.letterheadId} onChange={e=>set('letterheadId',e.target.value)}><option value="">Built-in header (organization name and registration)</option>{data.letterheads.filter(l=>l.status==='Active').map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select>,true,'Add your own PDF or image letterhead under the Letterheads tab.')}
   </div>
   <h3 className="form-section"><span>2</span> Wording</h3>
   <div className="form-grid">
   {field('preamble','Opening paragraph (optional)',<textarea id="res-preamble" dir="auto" rows={2} value={v.preamble} onChange={e=>set('preamble',e.target.value)} placeholder={'At a duly convened meeting of the '+bodyName+' of '+data.organization.name+', the following resolution is adopted:'}/>,true)}
   {field('recitals','Recitals — "WHEREAS" (optional, one per line)',<textarea id="res-recitals" dir="auto" rows={2} value={v.recitals} onChange={e=>set('recitals',e.target.value)} placeholder="the Association requires a bank account to receive dues and donations;"/>,true)}
   {field('clauses','Resolved that — one clause per line',<textarea id="res-clauses" dir="auto" rows={4} required value={v.clauses} onChange={e=>set('clauses',e.target.value)} placeholder="Mr. Azzam Rafeeq, Vice President, is appointed as the Official Contact Point and Authorised Person for …"/>,true,'Several lines become numbered clauses; a single line is printed as one paragraph.')}
   {field('particulars','Details table (optional, one "Label: value" per line)',<textarea id="res-particulars" dir="auto" rows={3} value={v.particulars} onChange={e=>set('particulars',e.target.value)} placeholder={'Full name: Azzam Rafeeq\nDesignation: Vice President\nNational ID: A000000'}/>,true,'Printed as a two-column table after the resolved clauses.')}
   {field('closing','Closing paragraphs (optional)',<textarea id="res-closing" dir="auto" rows={3} value={v.closing} onChange={e=>set('closing',e.target.value)} placeholder="This authority is limited to the above application and remains in force until withdrawn by the Executive Committee."/>,true,'Separate paragraphs with a blank line.')}
   </div>
   <h3 className="form-section"><span>3</span> Signatories</h3>
   <div className="signer-sources">
    {committees.length>0&&<div className="add-committee"><select aria-label="Add all members of a committee" className="native-field" value={addFrom} onChange={e=>setAddFrom(e.target.value)}><option value="">Add everyone from a committee…</option>{committees.map(c=><option key={c.id} value={c.id}>{c.title} ({c.members.length})</option>)}</select><Button small onClick={()=>addCommittee(addFrom)}><Users size={15}/> Add</Button></div>}
    <p className="metadata">Workspace users sign in the app. Anyone else is emailed a personal signing link — no account needed.</p>
   </div>
   <PeopleRows rows={signers} setRows={setSigners} people={people} max={MAX_SIGNERS} ordered noun="Signatory"/>
   {externalCount>0&&<Notice><Mail size={16}/><span>{externalCount} signator{externalCount===1?'y signs':'ies sign'} by email link. The link is personal, works for 30 days, and you can resend it from the resolution.</span></Notice>}
   <div className="option-list">
    <label className="checkbox-field"><input type="checkbox" checked={!!v.sequential} onChange={e=>set('sequential',e.target.checked)}/> Sign in the order listed (each person is asked after the previous one signs)</label>
    <label className="checkbox-field"><input type="checkbox" checked={!!v.stampBox} onChange={e=>set('stampBox',e.target.checked)}/> Leave a space for the official stamp</label>
   </div>
   {unsupported.length>0&&<p className="form-error" role="alert">The PDF can’t display these characters yet: {unsupported.slice(0,6).join(' ')}. Use English text; keep Dhivehi wording on the letterhead or an attachment.</p>}
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="form-actions"><button className="button ghost" type="button" onClick={onClose}>Cancel</button><button className="button primary" type="submit" disabled={busy}>{busy?<Loader2 size={16} className="spin"/>:<Check size={16}/>} Save draft</button></div>
  </form></DialogContent></Dialog>;
}

/** Swap a signatory who has not signed yet. The PDF is reissued; signatures already given are kept. */
function ReplaceSignerDialog({r,signer,onClose}:{r:Entry;signer:any;onClose:()=>void}){
 const {request,busy}=useApp();const people=usePeople();
 const [rows,setRows]=useState<PersonRow[]>([{name:'',email:'',office:signer.office||''}]);
 const [reason,setReason]=useState('');const [error,setError]=useState('');
 const signed=r.signers.filter((x:any)=>x.status==='Signed');
 const others=people.filter(p=>!r.signers.some((x:any)=>x!==signer&&x.email===p.email));
 async function submit(e:{preventDefault():void}){
  e.preventDefault();setError('');
  try{
   const row=rows[0]!;if(!validEmail(row.email))throw new Error('Choose the new signatory or enter their email.');
   await request('/api/resolutions/'+r.id,{action:'replace',signerId:signer.id,name:row.name,email:row.email,office:row.office,reason});onClose();
  }catch(e){setError(e instanceof Error?e.message:'The signatory could not be changed.')}
 }
 return <Dialog open onOpenChange={o=>{if(!o)onClose()}}><DialogContent className="form-dialog resolution-editor"><DialogHeader><DialogTitle>Change signatory · {r.number}</DialogTitle><DialogDescription>Replace {signer.name} ({signer.office}), who has not signed yet.</DialogDescription></DialogHeader>
  <form onSubmit={submit} className="record-form">
   <PeopleRows rows={rows} setRows={setRows} people={others} max={1} noun="New signatory"/>
   <div className="field full"><label htmlFor="replace-reason">Reason for the change</label><textarea id="replace-reason" rows={2} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. Ahmed is travelling; the Treasurer signs in his place"/><small>Recorded in the audit trail and on the signing certificate.</small></div>
   <Notice><Stamp size={16}/><span>The PDF is reissued with the new name; the wording stays the same.{signed.length?' '+signed.map((x:any)=>x.name).join(', ')+(signed.length===1?' has':' have')+' already signed and '+(signed.length===1?'their signature is':'their signatures are')+' kept. The certificate shows which version each person signed.':''} {signer.kind==='external'?signer.name+'’s signing link stops working.':signer.name+' will no longer be asked to sign.'}</span></Notice>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="form-actions"><button className="button ghost" type="button" onClick={onClose}>Cancel</button><button className="button primary" type="submit" disabled={busy}>{busy?<Loader2 size={16} className="spin"/>:<Check size={16}/>} Change signatory</button></div>
  </form>
 </DialogContent></Dialog>;
}

function SignDialog({r,signer,onClose,onBehalf=false}:{r:Entry;signer:any;onClose:()=>void;onBehalf?:boolean}){
 const {user,request,data}=useApp();const saved=data.savedSignatures?.[0] as unknown as SavedSignature|undefined;
 return <Dialog open onOpenChange={o=>{if(!o)onClose()}}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>Sign {r.number}</DialogTitle><DialogDescription>{onBehalf?<>You are signing “{r.title}” on behalf of {signer.name}, as {signer.office}. Your own signature is used and the record names you both.</>:<>You are signing “{r.title}” as {signer.office}.</>}</DialogDescription></DialogHeader>
  <SignatureForm defaultName={onBehalf?user.name||'':signer.name||user.name||''} saved={saved} allowRemember consentText="I have read this resolution and agree to sign it electronically. My account, the time, my IP address and device are recorded with my signature." onCancel={onClose} onSign={async body=>{await request('/api/resolutions/'+r.id,{action:'sign',signerId:signer.id,...body});onClose();}}>
   <div className="sign-document"><span><Stamp size={15}/> SHA-256 <code>{r.documentSha256?.slice(0,20)}…</code></span><FileLink id={r.documentFileId} label="Download the exact PDF"/></div>
  </SignatureForm>
 </DialogContent></Dialog>;
}

/** The signed-in user's reusable signature. */
function MySignature(){
 const {data,user,request}=useApp();const saved=data.savedSignatures?.[0] as unknown as SavedSignature|undefined;const [editing,setEditing]=useState(false);
 return <section className="panel my-signature">
  <div><h2>My signature</h2><p className="panel-copy">{saved?'Used when you choose “Saved” while signing. Only you can see it.':'Save your signature once and reuse it whenever you sign a resolution.'}</p></div>
  {saved&&<div className="saved-signature compact">{saved.method==='drawn'?<img src={'/api/signature?v='+encodeURIComponent(saved.savedAt||'')} alt="Your saved signature"/>:<span className="typed-signature-preview">{saved.typedName}</span>}</div>}
  <div className="button-row"><Button small primary={!saved} onClick={()=>setEditing(true)}><PenTool size={14}/> {saved?'Change':'Save my signature'}</Button>{saved&&<Button small onClick={()=>request('/api/signature',{action:'forget'})}><Trash2 size={14}/> Remove</Button>}</div>
  {editing&&<Dialog open onOpenChange={o=>{if(!o)setEditing(false)}}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>{saved?'Change my signature':'Save my signature'}</DialogTitle><DialogDescription>Draw or type the signature you want to reuse. Resolutions you already signed keep the signature they were signed with.</DialogDescription></DialogHeader>
   <SignatureForm defaultName={user.name||''} submitLabel="Save signature" onCancel={()=>setEditing(false)} onSign={async body=>{await request('/api/signature',{action:'save',...body});setEditing(false);}}/>
  </DialogContent></Dialog>}
 </section>;
}

function Committees(){
 const {data,run}=useApp();const [editing,setEditing]=useState<Entry|'new'|null>(null);
 const active=data.committees.filter(c=>c.status==='Active');
 return <>
  <div className="section-heading spaced"><p className="panel-copy">Group the people who approve resolutions — for example the Executive Committee, a Finance Committee, or trustees. Members can be workspace users or anyone with an email address.</p><Button primary onClick={()=>setEditing('new')}><Plus size={16}/> New committee</Button></div>
  <div className="workflow-cards">{active.map(c=><section className="panel committee-card" key={c.id}>
   <div className="card-topline"><span className="eyebrow">{c.members.length} member{c.members.length===1?'':'s'}</span><Status value={c.status}/></div>
   <h2>{c.title}</h2>{c.description&&<p className="panel-copy">{c.description}</p>}
   <ul className="committee-members">{c.members.map((m:any)=><li key={m.id}><span className="signer-dot">{initials(m.name)}</span><div><b>{m.name}</b><small>{[m.office,m.email].filter(Boolean).join(' · ')}</small></div><SignerTag s={m}/></li>)}</ul>
   <div className="button-row"><Button small onClick={()=>setEditing(c)}><PenLine size={14}/> Edit</Button><Button small onClick={()=>run({type:'committee_group_archive',id:c.id})}>Archive</Button></div>
  </section>)}</div>
  {!active.length&&<EmptyState title="No committees yet" description="Create the Executive Committee (you can import the current officers), then add it to a resolution in one step."/>}
  {editing&&<CommitteeEditor record={editing==='new'?undefined:editing} onClose={()=>setEditing(null)}/>}
 </>;
}

function CommitteeEditor({record,onClose}:{record?:Entry;onClose:()=>void}){
 const {data,run,busy}=useApp();const people=usePeople();
 const [title,setTitle]=useState(record?.title||(data.committees.some(c=>c.status==='Active'&&c.title==='Executive Committee')?'':'Executive Committee'));
 const [description,setDescription]=useState(record?.description||'');
 const [rows,setRows]=useState<PersonRow[]>(record?.members.map((m:any)=>({name:m.name,email:m.email,office:m.office||''}))||[blankRow()]);
 const [error,setError]=useState('');
 const officers=people.filter(p=>p.office);
 function importOfficers(){setRows(old=>{const kept=old.filter(x=>x.name||x.email);const have=new Set(kept.map(x=>emailAddress(x.email)||x.name));return [...kept,...officers.filter(p=>!have.has(p.email||p.name)).map(p=>({name:p.name,email:p.email,office:p.office}))].slice(0,MAX_COMMITTEE_MEMBERS);});}
 async function submit(e:{preventDefault():void}){
  e.preventDefault();setError('');
  try{
   const members=rows.filter(x=>x.name||x.email);
   const missing=members.find(x=>!validEmail(x.email));if(missing)throw new Error('Enter a valid email for '+(missing.name||'each member')+'.');
   await run({type:'committee_group_save',id:record?.id,title,description,members});onClose();
  }catch(e){setError(e instanceof Error?e.message:'The committee could not be saved.')}
 }
 return <Dialog open onOpenChange={o=>{if(!o)onClose()}}><DialogContent className="form-dialog resolution-editor"><DialogHeader><DialogTitle>{record?'Edit '+record.title:'New committee'}</DialogTitle><DialogDescription>Members are added as signatories when you choose this committee on a resolution. Changes here don’t affect resolutions already drafted.</DialogDescription></DialogHeader>
  <form onSubmit={submit} className="record-form">
   <div className="form-grid">
    <div className="field full"><label htmlFor="committee-title">Committee name</label><input id="committee-title" required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Executive Committee"/></div>
    <div className="field full"><label htmlFor="committee-description">Purpose (optional)</label><input id="committee-description" maxLength={1000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Elected officers who approve resolutions between general meetings"/></div>
   </div>
   <div className="signer-sources"><h3 className="form-section plain">Members</h3>{officers.length>0&&<Button small onClick={importOfficers}><Users size={15}/> Import current officers ({officers.length})</Button>}</div>
   <PeopleRows rows={rows} setRows={setRows} people={people} max={MAX_COMMITTEE_MEMBERS} officeRequired={false} noun="Member"/>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="form-actions"><button className="button ghost" type="button" onClick={onClose}>Cancel</button><button className="button primary" type="submit" disabled={busy}>{busy?<Loader2 size={16} className="spin"/>:<Check size={16}/>} Save committee</button></div>
  </form></DialogContent></Dialog>;
}

function Letterheads(){
 const {data,form,run}=useApp();
 function edit(l?:Entry){form({title:l?'Edit letterhead':'Add letterhead',description:'A PDF letterhead (for example exported from Word at A4 size) is drawn behind every page. Images can fill the page or sit as a header band. Margins keep text clear of your header and footer.',initial:l?{title:l.title,fileId:l.fileId,layout:l.layout,...l.margins}:{layout:'Full page',...defaultMargins},fields:[f('title','Letterhead name'),f('fileId','Letterhead file (PDF, PNG or JPEG)','file',{scope:'governance',required:!l}),f('layout','Layout','select',{options:[...letterheadLayouts]}),f('top','Top margin (mm)','number'),f('bottom','Bottom margin (mm)','number'),f('left','Left margin (mm)','number'),f('right','Right margin (mm)','number')],submit:'Save letterhead',onSubmit:v=>run({type:'letterhead_save',id:l?.id,...v,fileId:v.fileId||l?.fileId})});}
 const active=data.letterheads.filter(l=>l.status==='Active');
 return <><div className="section-heading spaced"><p className="panel-copy">Preview a draft resolution to check the margins on your letterhead before sending.</p><Button primary onClick={()=>edit()}><Plus size={16}/> Add letterhead</Button></div>
  <div className="workflow-cards">{active.map(l=><section className="panel workflow-card" key={l.id}><div className="card-topline"><span className="eyebrow">{l.layout}</span><Status value={l.status}/></div><h2>{l.title}</h2><Facts items={[['Margins (mm)','Top '+l.margins.top+' · Bottom '+l.margins.bottom+' · Left '+l.margins.left+' · Right '+l.margins.right],['Added',formatDate(l.createdAt,true)+' · '+l.createdBy]]}/><FileLink id={l.fileId}/><div className="button-row"><Button small onClick={()=>edit(l)}>Edit</Button><Button small onClick={()=>run({type:'letterhead_archive',id:l.id})}>Archive</Button></div></section>)}</div>
  {!active.length&&<EmptyState title="No letterheads yet" description="Resolutions use a simple built-in header until you add your letterhead."/>}
  <Notice><ShieldCheck size={18}/><span>Resolutions that were already sent keep the letterhead they were sent with, even if you edit or archive it later.</span></Notice></>;
}

