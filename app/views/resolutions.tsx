'use client';
import {useState,useRef,useEffect,type ReactNode,type PointerEvent as ReactPointerEvent} from 'react';
import {FileSignature,Plus,ArrowRight,Eye,Send,PenLine,Ban,Check,Loader2,Eraser,Trash2,Stamp,LockKeyhole,ShieldCheck} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Sheet,SheetContent,SheetHeader,SheetTitle,SheetDescription} from '@/components/ui/sheet';
import {useApp,PageTitle,TabBar,Button,Notice,Facts,Status,EmptyState,FileLink,f} from '../ui';
import {governingBodies,passageKinds,letterheadLayouts,defaultMargins,unsupportedPdfCharacters,signingTurn,resolutionSigner,resolutionDateLabel,todayMaldives,MAX_SIGNERS} from '@/lib/resolutions';
import {eligibleReviewers} from '@/lib/governance';
import {formatDate,formatTime,type Entry} from '@/lib/model';

const signedCount=(r:Entry)=>r.signers.filter((s:any)=>s.status==='Signed').length;

export function Resolutions(){
 const {data,user,permissions,route,go}=useApp();
 const params=new URLSearchParams(route.split('?')[1]||'');
 const manager=!!permissions.resolutions;
 const selected=data.resolutions.find(r=>r.id===params.get('id'));
 const mine=data.resolutions.filter(r=>signingTurn(r,user.email||''));
 const [tab,setTab]=useState(params.get('tab')||(manager&&!mine.length?'all':'sign'));
 // Deep link from a meeting or decision opens a prefilled editor: #resolutions?from=meeting:<id>
 const [editor,setEditor]=useState<{record?:Entry;from?:string}|null>(()=>{const from=params.get('from');return from&&manager?{from}:null;});
 useEffect(()=>{if(params.get('from'))go('resolutions');},[]); // eslint-disable-line react-hooks/exhaustive-deps
 const list=tab==='sign'?mine:tab==='done'?data.resolutions.filter(r=>['Completed','Declined','Voided'].includes(r.status)):data.resolutions.filter(r=>!['Completed','Declined','Voided'].includes(r.status));
 return <>
  <PageTitle eyebrow="GOVERNANCE" title="Board resolutions" description="Draft on your letterhead, send for signature, and retain the signed PDF with its certificate." action={manager?<Button primary onClick={()=>setEditor({})}><Plus size={16}/> New resolution</Button>:undefined}/>
  <Notice><LockKeyhole size={18}/><span>Each signatory signs from their own workspace login. The PDF is locked and fingerprinted (SHA-256) when sent; signatures are stamped onto that exact document and a certificate of completion is appended.</span></Notice>
  <TabBar value={tab} onChange={setTab} items={[{id:'sign',label:'Awaiting my signature',count:mine.length},...(manager?[{id:'all',label:'In progress',count:data.resolutions.filter(r=>['Draft','Out for signature'].includes(r.status)).length},{id:'done',label:'Completed & closed'},{id:'letterheads',label:'Letterheads',count:data.letterheads.filter(l=>l.status==='Active').length}]:[{id:'done',label:'Completed & closed'}])]}/>
  {tab==='letterheads'&&manager?<Letterheads/>:<>
   <div className="workflow-cards">{list.map(r=><button className="panel workflow-card" key={r.id} onClick={()=>go('resolutions?id='+r.id)}>
    <div className="card-topline"><span className="eyebrow">{r.number} · {r.body}</span><Status value={signingTurn(r,user.email||'')?'Your signature needed':r.status}/></div>
    <h2>{r.title}</h2>
    <p>{(r.clauses||[])[0]?.slice(0,170)}</p>
    <div className="workflow-card-footer"><span>{r.status==='Draft'?'Draft · '+formatDate(r.date,true):signedCount(r)+' of '+r.signers.length+' signed'}</span><ArrowRight size={17}/></div>
   </button>)}</div>
   {!list.length&&<EmptyState title={tab==='sign'?'Nothing is waiting for your signature':'No resolutions here yet'} description={manager&&tab!=='sign'?'Create a resolution, choose a letterhead and signatories, then send it for signature.':undefined}/>}
  </>}
  <ResolutionSheet record={selected} onEdit={r=>setEditor({record:r})} onClose={()=>go('resolutions'+(tab?'?tab='+tab:''))}/>
  {editor&&<ResolutionEditor record={editor.record} from={editor.from} onClose={()=>setEditor(null)}/>}
 </>;
}

function ResolutionSheet({record:r,onEdit,onClose}:{record?:Entry;onEdit:(r:Entry)=>void;onClose:()=>void}){
 const {data,user,permissions,form,run,request}=useApp();const [signing,setSigning]=useState(false);
 const manager=!!permissions.resolutions;const turn=r&&signingTurn(r,user.email||'');const me=r&&resolutionSigner(r,user.email||'');
 const meeting=r?.meetingId?data.meetings.find(m=>m.id===r.meetingId):undefined;
 return <Sheet open={!!r} onOpenChange={v=>{if(!v)onClose()}}><SheetContent className="record-sheet resolution-sheet"><SheetHeader><SheetTitle>{r?.title}</SheetTitle><SheetDescription>{r?.number} · Resolution of the {r?.body}</SheetDescription></SheetHeader>{r&&<div className="sheet-body">
  <div className="card-topline"><Status value={turn?'Your signature needed':r.status}/><span className="metadata">{r.status==='Draft'?'Version '+r.version:signedCount(r)+' of '+r.signers.length+' signed'}</span></div>
  {r.status==='Declined'&&<Notice tone="amber">Declined by {r.signers.find((s:any)=>s.status==='Declined')?.name}: {r.signers.find((s:any)=>s.status==='Declined')?.declineReason}</Notice>}
  {r.status==='Voided'&&<Notice tone="amber">Voided: {r.voidReason}</Notice>}
  {turn&&<section className="panel spaced sign-callout"><h2>Your signature is requested</h2><p className="panel-copy">Read the full resolution below (or download the exact PDF), then sign as <b>{turn.office}</b>.</p><div className="button-row"><Button primary onClick={()=>setSigning(true)}><PenLine size={16}/> Review & sign</Button><Button onClick={()=>form({title:'Decline to sign · '+r.number,description:'Declining stops the signing request. The organizer sees your reason and can prepare a corrected resolution.',fields:[f('reason','Reason for declining','textarea')],submit:'Decline to sign',onSubmit:v=>request('/api/resolutions/'+r.id,{action:'decline',...v})})}>Decline</Button></div></section>}
  {me&&!turn&&r.status==='Out for signature'&&me.status==='Pending'&&<Notice>Signing is sequential. You will be asked to sign after the signatories before you.</Notice>}
  <ResolutionPaper r={r} meetingTitle={meeting?.title} meetingDate={meeting?.date} orgName={data.organization.name}/>
  <h2 className="spaced">Signatories</h2>
  {r.signers.map((s:any)=><div className="workflow-person" key={s.id}><div><b>{r.sequential?s.order+'. ':''}{s.name}</b><small>{s.office} · {s.email}</small>{s.signedAt&&<small>Signed {formatTime(s.signedAt)} · {s.method==='drawn'?'drawn':'typed'} signature</small>}{s.declineReason&&<small>Declined: {s.declineReason}</small>}</div><Status value={s.status}/></div>)}
  {(r.documentFileId||r.finalFileId)&&<section className="spaced"><h2>Documents</h2>
   {r.finalFileId&&<><FileLink id={r.finalFileId} label="Signed resolution with certificate (PDF)"/><p className="metadata hash">SHA-256 {r.finalSha256}</p></>}
   {r.documentFileId&&<><FileLink id={r.documentFileId} label="Document as sent for signature (PDF)"/><p className="metadata hash">SHA-256 {r.documentSha256}</p></>}
  </section>}
  {manager&&r.status==='Draft'&&<div className="button-row spaced">
   <Button onClick={()=>onEdit(r)}><PenLine size={16}/> Edit draft</Button>
   <a className="button" href={'/api/resolutions/'+r.id+'/preview'} target="_blank" rel="noreferrer"><Eye size={16}/> Preview PDF</a>
   <Button primary onClick={()=>form({title:'Send for signature · '+r.number,description:'The PDF is generated on the selected letterhead and locked. Wording can no longer change; to correct it, void the resolution and send a new one.',fields:[f('confirm','I previewed the PDF and the wording, signatories and order are correct','checkbox')],submit:'Send for signature',onSubmit:v=>{if(!v.confirm)throw new Error('Confirm the preview first.');return request('/api/resolutions/'+r.id,{action:'send'})}})}><Send size={16}/> Send for signature</Button>
  </div>}
  {manager&&['Draft','Out for signature'].includes(r.status)&&<div className="spaced"><Button onClick={()=>form({title:'Void '+r.number,description:'Voiding stops all signing. Signatures already given remain in the history.',fields:[f('reason','Reason for voiding','textarea')],submit:'Void resolution',onSubmit:v=>run({type:'resolution_void',id:r.id,...v})})}><Ban size={16}/> Void</Button></div>}
  {r.history?.length>0&&<details className="spaced"><summary className="text-link">Audit trail</summary><div className="audit-list">{[...r.history].reverse().map((h:any)=><div className="audit-event" key={h.id}><div><h3>{h.action}</h3><small>{formatTime(h.at)} · {h.actor}</small><p className="metadata">{h.detail}</p></div></div>)}</div></details>}
  {signing&&turn&&<SignDialog r={r} signer={turn} onClose={()=>setSigning(false)}/>}
 </div>}</SheetContent></Sheet>;
}

function ResolutionPaper({r,meetingTitle,meetingDate,orgName}:{r:Entry;meetingTitle?:string;meetingDate?:string;orgName:string}){
 return <article className="resolution-paper" dir="ltr">
  <p className="resolution-org">{orgName}</p>
  <h3>Resolution of the {r.body}</h3><h2>{r.title}</h2>
  <dl><div><dt>Resolution No.</dt><dd>{r.number}</dd></div><div><dt>Date</dt><dd>{resolutionDateLabel(r.date)}</dd></div><div><dt>Passed</dt><dd>{r.kind==='Meeting'?'At the '+(meetingTitle||'meeting')+(meetingDate?' held on '+resolutionDateLabel(meetingDate):''):'By written resolution of the '+r.body}</dd></div></dl>
  {r.preamble&&<p>{r.preamble}</p>}
  {(r.recitals||[]).map((x:string,i:number)=><p key={i}><b>WHEREAS</b> {x.replace(/^whereas[,:]?\s*/i,'')}</p>)}
  <p><b>NOW, THEREFORE, IT IS RESOLVED:</b></p>
  <ol>{(r.clauses||[]).map((x:string,i:number)=><li key={i}>{x}</li>)}</ol>
 </article>;
}

type SignerRow={email:string;office:string};
function ResolutionEditor({record,from,onClose}:{record?:Entry;from?:string;onClose:()=>void}){
 const {data,run,go,busy,signerDirectory}=useApp();
 const offices=new Map(eligibleReviewers(data).filter(p=>p.email).map(p=>[p.email,p.office]));
 const [kind,sourceId]=(from||'').split(':');
 const meeting=kind==='meeting'?data.meetings.find(m=>m.id===sourceId):undefined;
 const decision=kind==='decision'?data.decisions.find(m=>m.id===sourceId):undefined;
 const sourceMeeting=meeting||(decision?.meetingId?data.meetings.find(m=>m.id===decision.meetingId):undefined);
 const [v,setV]=useState<Record<string,any>>(()=>record?{...record,recitals:(record.recitals||[]).join('\n'),clauses:(record.clauses||[]).join('\n')}:{
  title:decision?.title||(meeting?'Resolution · '+meeting.title:''),body:'Executive Committee',kind:sourceMeeting?'Meeting':'Written resolution',
  date:sourceMeeting?.date||todayMaldives(),meetingId:sourceMeeting?.id||'',decisionId:decision?.id||'',
  letterheadId:data.letterheads.find(l=>l.status==='Active')?.id||'',
  clauses:(decision?.outcome||meeting?.resolution||'').split('\n').map((x:string)=>x.trim()).filter(Boolean).join('\n'),recitals:'',preamble:'',sequential:false,number:''});
 const [signers,setSigners]=useState<SignerRow[]>(record?.signers?.map((s:any)=>({email:s.email,office:s.office}))||[{email:'',office:''}]);
 const [error,setError]=useState('');
 const set=(k:string,value:any)=>setV(old=>({...old,[k]:value}));
 const unsupported=unsupportedPdfCharacters([v.title,v.preamble,v.recitals,v.clauses,...signers.map(s=>s.office)].join('\n'));
 async function submit(e:{preventDefault():void}){
  e.preventDefault();setError('');
  try{
   const result=await run({type:'resolution_save',id:record?.id,title:v.title,number:v.number,body:v.body,kind:v.kind,date:v.date,meetingId:v.kind==='Meeting'?v.meetingId:'',decisionId:v.decisionId,letterheadId:v.letterheadId,preamble:v.preamble,recitals:v.recitals,clauses:v.clauses,sequential:!!v.sequential,signers:signers.filter(s=>s.email)});
   onClose();go('resolutions?id='+result.id);
  }catch(e){setError(e instanceof Error?e.message:'The draft could not be saved.')}
 }
 const field=(key:string,label:string,input:ReactNode,full=false,help?:string)=><div className={'field'+(full?' full':'')}><label htmlFor={'res-'+key}>{label}</label>{input}{help&&<small>{help}</small>}</div>;
 return <Dialog open onOpenChange={o=>{if(!o)onClose()}}><DialogContent className="form-dialog resolution-editor"><DialogHeader><DialogTitle>{record?'Edit resolution draft':'New board resolution'}</DialogTitle><DialogDescription>Write the resolution exactly as it should be signed. Drafts can be previewed as a PDF before sending.</DialogDescription></DialogHeader>
  <form onSubmit={submit} className="record-form"><div className="form-grid">
   {field('title','Title',<input id="res-title" required maxLength={250} value={v.title} onChange={e=>set('title',e.target.value)} placeholder="Opening of an operating bank account"/>,true)}
   {field('body','Resolution of the',<select id="res-body" className="native-field" value={v.body} onChange={e=>set('body',e.target.value)}>{governingBodies.map(x=><option key={x}>{x}</option>)}</select>)}
   {field('number','Resolution number',<input id="res-number" maxLength={60} value={v.number} onChange={e=>set('number',e.target.value)} placeholder="Automatic, e.g. BR/2026/001"/>)}
   {field('kind','Passed',<select id="res-kind" className="native-field" value={v.kind} onChange={e=>set('kind',e.target.value)}>{passageKinds.map(x=><option key={x} value={x}>{x==='Meeting'?'At a meeting':'By written resolution'}</option>)}</select>)}
   {field('date','Resolution date',<input id="res-date" type="date" required value={v.date} onChange={e=>set('date',e.target.value)}/>)}
   {v.kind==='Meeting'&&field('meetingId','Meeting',<select id="res-meetingId" className="native-field" required value={v.meetingId} onChange={e=>set('meetingId',e.target.value)}><option value="">Choose a meeting…</option>{data.meetings.map(m=><option key={m.id} value={m.id}>{m.title} · {formatDate(m.date,true)}{m.status!=='Finalized'?' (minutes not finalized)':''}</option>)}</select>,true)}
   {field('letterheadId','Letterhead',<select id="res-letterheadId" className="native-field" value={v.letterheadId} onChange={e=>set('letterheadId',e.target.value)}><option value="">Built-in header (organization name and registration)</option>{data.letterheads.filter(l=>l.status==='Active').map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select>,true,'Add your own PDF or image letterhead under the Letterheads tab.')}
   {field('preamble','Opening paragraph (optional)',<textarea id="res-preamble" dir="auto" rows={2} value={v.preamble} onChange={e=>set('preamble',e.target.value)} placeholder="At a duly convened meeting at which a quorum was present, the Executive Committee resolved as follows."/>,true)}
   {field('recitals','Recitals — "WHEREAS" (optional, one per line)',<textarea id="res-recitals" dir="auto" rows={3} value={v.recitals} onChange={e=>set('recitals',e.target.value)} placeholder="the Association requires a bank account to receive dues and donations;"/>,true)}
   {field('clauses','Resolved — one clause per line',<textarea id="res-clauses" dir="auto" rows={5} required value={v.clauses} onChange={e=>set('clauses',e.target.value)} placeholder="The Association shall open a current account with …"/>,true,'Each line becomes a numbered clause.')}
   <fieldset className="field full signer-fieldset"><legend>Signatories</legend>
    {signers.map((s,i)=><div className="signer-row" key={i}>
     <select aria-label={'Signatory '+(i+1)} className="native-field" value={s.email} onChange={e=>{const email=e.target.value;setSigners(old=>old.map((x,j)=>j===i?{email,office:x.office||offices.get(email)||''}:x));}}><option value="">Choose a person with a login…</option>{signerDirectory.map(p=><option key={p.email} value={p.email} disabled={signers.some((x,j)=>j!==i&&x.email===p.email)}>{p.name} · {p.email}</option>)}</select>
     <input aria-label={'Office of signatory '+(i+1)} placeholder="Office, e.g. President" value={s.office} maxLength={120} onChange={e=>setSigners(old=>old.map((x,j)=>j===i?{...x,office:e.target.value}:x))}/>
     <button type="button" className="icon-button" aria-label={'Remove signatory '+(i+1)} onClick={()=>setSigners(old=>old.length>1?old.filter((_,j)=>j!==i):[{email:'',office:''}])}><Trash2 size={16}/></button>
    </div>)}
    {signers.length<MAX_SIGNERS&&<button type="button" className="text-link" onClick={()=>setSigners(old=>[...old,{email:'',office:''}])}><Plus size={14}/> Add signatory</button>}
    {!signerDirectory.length&&<small>No workspace logins are available to you. Ask the system owner to assign access first.</small>}
   </fieldset>
   <div className="field full"><label className="checkbox-field"><input type="checkbox" checked={!!v.sequential} onChange={e=>set('sequential',e.target.checked)}/> Sign in the order listed (each person is asked after the previous one signs)</label></div>
  </div>
  {unsupported.length>0&&<p className="form-error" role="alert">The PDF can’t display these characters yet: {unsupported.slice(0,6).join(' ')}. Use English text; keep Dhivehi wording on the letterhead or an attachment.</p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="form-actions"><button className="button ghost" type="button" onClick={onClose}>Cancel</button><button className="button primary" type="submit" disabled={busy}>{busy?<Loader2 size={16} className="spin"/>:<Check size={16}/>} Save draft</button></div>
 </form></DialogContent></Dialog>;
}

function SignDialog({r,signer,onClose}:{r:Entry;signer:any;onClose:()=>void}){
 const {user,request,busy}=useApp();
 const [mode,setMode]=useState('drawn');const [typed,setTyped]=useState(signer.name||user.name||'');const [consent,setConsent]=useState(false);const [error,setError]=useState('');
 const canvas=useRef<HTMLCanvasElement>(null);const drawing=useRef(false);const [inked,setInked]=useState(false);
 useEffect(()=>{const c=canvas.current;if(!c)return;const ratio=Math.max(1,Math.min(3,window.devicePixelRatio||1));c.width=c.clientWidth*ratio;c.height=c.clientHeight*ratio;const ctx=c.getContext('2d')!;ctx.scale(ratio,ratio);ctx.lineWidth=2.4;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#0d2a73';},[mode]);
 const point=(e:ReactPointerEvent<HTMLCanvasElement>)=>{const b=e.currentTarget.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top] as const};
 function down(e:ReactPointerEvent<HTMLCanvasElement>){e.currentTarget.setPointerCapture(e.pointerId);drawing.current=true;const ctx=e.currentTarget.getContext('2d')!;const [x,y]=point(e);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+0.1,y+0.1);ctx.stroke();}
 function move(e:ReactPointerEvent<HTMLCanvasElement>){if(!drawing.current)return;const ctx=e.currentTarget.getContext('2d')!;const [x,y]=point(e);ctx.lineTo(x,y);ctx.stroke();setInked(true);}
 function clear(){const c=canvas.current!;c.getContext('2d')!.clearRect(0,0,c.width,c.height);setInked(false);}
 // Crop to the drawn strokes so the signature fills its box on the PDF.
 function signaturePng(){
  const c=canvas.current!;const {width,height}=c;const pixels=c.getContext('2d')!.getImageData(0,0,width,height).data;
  let minX=width,minY=height,maxX=-1,maxY=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[(y*width+x)*4+3]>10){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}
  if(maxX<0)return '';
  const pad=8,out=document.createElement('canvas');out.width=maxX-minX+pad*2;out.height=maxY-minY+pad*2;
  out.getContext('2d')!.drawImage(c,minX-pad,minY-pad,out.width,out.height,0,0,out.width,out.height);
  return out.toDataURL('image/png');
 }
 async function submit(e:{preventDefault():void}){
  e.preventDefault();setError('');
  try{
   if(!consent)throw new Error('Confirm that you agree to sign electronically.');
   const body=mode==='drawn'?{method:'drawn',signature:signaturePng()}:{method:'typed',typedName:typed};
   if(mode==='drawn'&&!inked)throw new Error('Draw your signature in the box.');
   await request('/api/resolutions/'+r.id,{action:'sign',consent:true,...body});onClose();
  }catch(e){setError(e instanceof Error?e.message:'Your signature could not be saved.')}
 }
 return <Dialog open onOpenChange={o=>{if(!o)onClose()}}><DialogContent className="form-dialog"><DialogHeader><DialogTitle>Sign {r.number}</DialogTitle><DialogDescription>You are signing “{r.title}” as {signer.office}.</DialogDescription></DialogHeader>
  <form onSubmit={submit} className="record-form">
   <p className="metadata"><Stamp size={14}/> Document fingerprint SHA-256 {r.documentSha256?.slice(0,24)}… · <FileLink id={r.documentFileId} label="Download the exact PDF"/></p>
   <TabBar line={false} value={mode} onChange={setMode} items={[{id:'drawn',label:'Draw'},{id:'typed',label:'Type'}]}/>
   {mode==='drawn'?<div className="signature-pad-wrap"><canvas ref={canvas} className="signature-pad" aria-label="Draw your signature" onPointerDown={down} onPointerMove={move} onPointerUp={()=>{drawing.current=false}} onPointerLeave={()=>{drawing.current=false}}/><button type="button" className="text-link" onClick={clear}><Eraser size={14}/> Clear</button></div>
   :<div className="field"><label htmlFor="typed-signature">Type your full name</label><input id="typed-signature" value={typed} maxLength={80} onChange={e=>setTyped(e.target.value)}/><div className="typed-signature-preview" aria-hidden="true">{typed}</div></div>}
   <label className="checkbox-field consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I have read this resolution and agree to sign it electronically. My account, the time, my IP address and device are recorded with my signature.</label>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="form-actions"><button className="button ghost" type="button" onClick={onClose}>Cancel</button><button className="button primary" type="submit" disabled={busy}>{busy?<Loader2 size={16} className="spin"/>:<FileSignature size={16}/>} Sign resolution</button></div>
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
