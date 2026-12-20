import type {Metadata} from 'next';
import {FileSignature,TriangleAlert,CircleCheck,Clock3,Download,ShieldCheck} from 'lucide-react';
import {externalSigning} from '@/server/resolutions';
import {signingTurn,resolutionDateLabel} from '@/lib/resolutions';
import {ResolutionPaper} from '@/app/views/resolution-paper';
import {PdfPages} from '@/app/views/pdf-pages';
import {ExternalSignPanel} from './panel';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Sign resolution · Atoll Commons',robots:{index:false,follow:false},referrer:'no-referrer'};

const fullTime=(iso:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Indian/Maldives'}).format(new Date(iso))+' (Maldives)';

/** Personal signing page for a signatory without a workspace login. */
export default async function ExternalSign({params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 let context;
 try{context=await externalSigning(token)}catch{context=null}
 if(!context)return <main className="signin-page"><section className="signin-card consent-card">
  <span className="brand-symbol"><TriangleAlert size={26}/></span>
  <p className="eyebrow">ATOLL COMMONS · SIGNING</p>
  <h1>This link can’t be used</h1>
  <p className="subtitle">It may have expired (links work for 30 days), or a newer email replaced it. Ask the person who sent the resolution to send you a new link.</p>
 </section></main>;
 const {s,r,signer}=context;
 const org=s.data.organization;
 const meeting=r.meetingId?s.data.meetings.find(m=>m.id===r.meetingId):undefined;
 const turn=!!signingTurn(r,signer.email);
 const base='/api/sign/'+token+'/document';
 const state=r.status==='Voided'?{icon:<TriangleAlert size={20}/>,title:'This resolution was withdrawn',text:'The organizer voided it, so no signature is needed.'}
  :signer.status==='Signed'?{icon:<CircleCheck size={20}/>,title:'You signed this resolution',text:'Signed '+fullTime(signer.signedAt)+'. '+(r.status==='Completed'?'Everyone has signed; download the completed copy below.':'You can come back to this link to download the completed copy once everyone has signed.')}
  :signer.status==='Declined'?{icon:<TriangleAlert size={20}/>,title:'You declined to sign',text:'Your reason was shared with the organizer.'}
  :r.status==='Declined'?{icon:<TriangleAlert size={20}/>,title:'Signing has stopped',text:'Another signatory declined, so the organizer will prepare a corrected resolution.'}
  :!turn?{icon:<Clock3 size={20}/>,title:'Not your turn yet',text:'This resolution is signed in order. You will get another email when it is your turn.'}
  :null;
 return <main className="external-sign">
  <header className="external-sign-head"><div><p className="eyebrow">{org.name} · Signature request</p><h1>{r.title}</h1><p className="metadata">{r.number} · Resolution of the {r.body} · {resolutionDateLabel(r.date)}</p></div><a className="button" href={base} target="_blank" rel="noreferrer noopener"><Download size={16}/> Download PDF</a></header>
  <div className="external-sign-grid">
   <section className="external-sign-doc"><PdfPages src={base+(r.status==='Completed'&&r.finalFileId?'?version=signed':'')} title={r.number+' '+r.title} fallback={<ResolutionPaper r={r} orgName={org.name} registration={org.registration} meetingTitle={meeting?.title} meetingDate={meeting?.date}/>}/></section>
   <aside className="panel external-sign-panel">
    <p className="eyebrow">Signing as</p>
    <h2>{signer.name}</h2><p className="metadata">{signer.office} · {signer.email}</p>
    {state?<div className="external-state">{state.icon}<div><b>{state.title}</b><p>{state.text}</p></div></div>
    :<ExternalSignPanel token={token} defaultName={signer.name}/>}
    {r.status==='Completed'&&r.finalFileId&&<a className="button primary" href={base+'?version=signed'} target="_blank" rel="noreferrer noopener"><Download size={16}/> Completed signed copy</a>}
    <p className="external-fingerprint"><ShieldCheck size={14}/> Document fingerprint SHA-256 <code>{String(r.documentSha256).slice(0,32)}…</code></p>
    <p className="external-note"><FileSignature size={13}/><span>This link is personal to {signer.email}. Do not forward it.</span></p>
   </aside>
  </div>
 </main>;
}
