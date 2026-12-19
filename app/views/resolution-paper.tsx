import {resolutionDateLabel} from '@/lib/resolutions';
import type {Entry} from '@/lib/model';

/** On-screen rendition of the resolution, laid out like the generated PDF. */
export function ResolutionPaper({r,orgName,registration,meetingTitle,meetingDate}:{r:Entry;orgName:string;registration?:string;meetingTitle?:string;meetingDate?:string}){
 const clauses:string[]=r.clauses||[];
 const rows:{label:string;value:string}[]=r.particulars||[];
 return <article className="resolution-paper" dir="ltr">
  <p className="resolution-org">{orgName}</p>
  <h3>Resolution of the {r.body} of {orgName}</h3><h2>{r.title}</h2>
  <dl>
   {registration&&<div><dt>Registration No.:</dt><dd>{registration}</dd></div>}
   <div className="paper-pair"><div><dt>Resolution No.:</dt><dd>{r.number}</dd></div><div><dt>Date:</dt><dd>{resolutionDateLabel(r.date)}</dd></div></div>
   <div><dt>Passed:</dt><dd>{r.kind==='Meeting'?'At the '+(meetingTitle||'meeting')+(meetingDate?' held on '+resolutionDateLabel(meetingDate):''):'By written resolution of the '+r.body}</dd></div>
  </dl>
  {r.preamble&&<p>{r.preamble}</p>}
  {(r.recitals||[]).map((x:string,i:number)=><p key={i}><b>WHEREAS</b> {x.replace(/^whereas[,:]?\s*/i,'')}</p>)}
  <p className="paper-heading">{r.recitals?.length?'NOW, THEREFORE, IT IS RESOLVED THAT:':'RESOLVED THAT:'}</p>
  {clauses.length===1?<p>{clauses[0]}</p>:<ol>{clauses.map((x,i)=><li key={i}>{x}</li>)}</ol>}
  {rows.length>0&&<table className="paper-particulars"><tbody>{rows.map((x,i)=><tr key={i}><th scope="row">{x.label}</th><td>{x.value}</td></tr>)}</tbody></table>}
  {r.closing&&String(r.closing).split(/\n\s*\n/).map((x,i)=><p key={'c'+i}>{x.trim()}</p>)}
  <p className="paper-heading">{String(r.body).toUpperCase()} APPROVAL</p>
  <div className="paper-signatures">{(r.signers||[]).map((s:any)=><div key={s.id||s.email}><span className={'paper-sign-line'+(s.status==='Signed'?' signed':'')}>{s.status==='Signed'?'Signed electronically':''}</span><b>{s.name}</b><small>{s.office}</small></div>)}</div>
  {r.stampBox&&<div className="paper-stamp">Official stamp</div>}
 </article>;
}
