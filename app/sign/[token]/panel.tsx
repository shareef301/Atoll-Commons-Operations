'use client';
import {useState} from 'react';
import {SignatureForm,type SignatureBody} from '@/app/views/signature-form';

async function post(token:string,body:Record<string,unknown>){
 const response=await fetch('/api/sign/'+token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,operationId:crypto.randomUUID()})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'This could not be saved. Please try again.');
 return result;
}

export function ExternalSignPanel({token,defaultName}:{token:string;defaultName:string}){
 const [declining,setDeclining]=useState(false);const [reason,setReason]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const done=()=>window.location.reload();
 if(declining)return <form className="record-form signature-form" onSubmit={async e=>{e.preventDefault();setError('');setBusy(true);try{await post(token,{action:'decline',reason});done();}catch(err){setError(err instanceof Error?err.message:'Could not decline.');}finally{setBusy(false)}}}>
  <div className="field"><label htmlFor="decline-reason">Reason for declining</label><textarea id="decline-reason" rows={4} required maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/><small>Declining stops the signing request. The organizer sees your reason.</small></div>
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="form-actions"><button type="button" className="button ghost" onClick={()=>setDeclining(false)}>Back</button><button className="button" type="submit" disabled={busy}>Decline to sign</button></div>
 </form>;
 return <>
  <SignatureForm defaultName={defaultName} consentText="I have read this resolution and agree to sign it electronically. The time, my email address, IP address and device are recorded with my signature." onSign={async (body:SignatureBody)=>{await post(token,{action:'sign',...body});done();}}/>
  <button type="button" className="text-link" onClick={()=>setDeclining(true)}>I can’t sign this — decline</button>
 </>;
}
