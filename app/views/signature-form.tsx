'use client';
import {useState,useRef,useEffect,type ReactNode,type PointerEvent as ReactPointerEvent} from 'react';
import {FileSignature,Loader2,Eraser} from 'lucide-react';

export type SignatureBody={method:'drawn'|'typed'|'saved';signature?:string;typedName?:string;consent:boolean;remember?:boolean};
export type SavedSignature={method:'drawn'|'typed';typedName?:string|null;savedAt?:string};

/**
 * Draw, type, or reuse a saved signature. With consentText it signs a document
 * (consent required); without it, it only saves the signature for later.
 */
export function SignatureForm({defaultName,consentText,saved,allowRemember=false,submitLabel='Sign resolution',onSign,onCancel,children}:{defaultName:string;consentText?:string;saved?:SavedSignature|null;allowRemember?:boolean;submitLabel?:string;onSign:(body:SignatureBody)=>Promise<unknown>;onCancel?:()=>void;children?:ReactNode}){
 const [mode,setMode]=useState<'drawn'|'typed'|'saved'>(saved?'saved':'drawn');const [typed,setTyped]=useState(defaultName);const [consent,setConsent]=useState(false);const [remember,setRemember]=useState(!saved&&allowRemember);
 const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const canvas=useRef<HTMLCanvasElement>(null);const drawing=useRef(false);const [inked,setInked]=useState(false);
 useEffect(()=>{const c=canvas.current;if(!c)return;const ratio=Math.max(1,Math.min(3,window.devicePixelRatio||1));c.width=c.clientWidth*ratio;c.height=c.clientHeight*ratio;const ctx=c.getContext('2d')!;ctx.scale(ratio,ratio);ctx.lineWidth=2.4;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#0d2a73';setInked(false);},[mode]);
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
   if(mode==='drawn'&&!inked)throw new Error('Draw your signature in the box.');
   if(consentText&&!consent)throw new Error('Confirm that you agree to sign electronically.');
   setBusy(true);
   const keep=allowRemember&&mode!=='saved'&&remember;
   await onSign(mode==='saved'?{method:'saved',consent}:mode==='drawn'?{method:'drawn',signature:signaturePng(),consent,remember:keep}:{method:'typed',typedName:typed,consent,remember:keep});
  }catch(e){setError(e instanceof Error?e.message:'Your signature could not be saved.')}
  finally{setBusy(false)}
 }
 return <form onSubmit={submit} className="record-form signature-form">
  {children}
  <fieldset className="segmented"><legend>Signature style</legend>
   {saved&&<button type="button" aria-pressed={mode==='saved'} onClick={()=>setMode('saved')}>Saved</button>}
   <button type="button" aria-pressed={mode==='drawn'} onClick={()=>setMode('drawn')}>Draw</button>
   <button type="button" aria-pressed={mode==='typed'} onClick={()=>setMode('typed')}>Type</button>
  </fieldset>
  {mode==='saved'&&saved?<div className="saved-signature">{saved.method==='drawn'?<img src={'/api/signature?v='+encodeURIComponent(saved.savedAt||'')} alt="Your saved signature"/>:<span className="typed-signature-preview">{saved.typedName}</span>}<small>Your saved signature{saved.savedAt?' · saved '+new Date(saved.savedAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):''}</small></div>
  :mode==='drawn'?<div className="signature-pad-wrap"><canvas ref={canvas} className="signature-pad" aria-label="Draw your signature" onPointerDown={down} onPointerMove={move} onPointerUp={()=>{drawing.current=false}} onPointerLeave={()=>{drawing.current=false}}/><div className="signature-pad-foot"><span>Sign above with your finger, pen or mouse</span><button type="button" className="text-link" onClick={clear}><Eraser size={14}/> Clear</button></div></div>
  :<div className="field"><label htmlFor="typed-signature">Type your full name</label><input id="typed-signature" value={typed} maxLength={80} onChange={e=>setTyped(e.target.value)}/><div className="typed-signature-preview" aria-hidden="true">{typed}</div></div>}
  {allowRemember&&mode!=='saved'&&<label className="checkbox-field"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> {saved?'Replace my saved signature with this one':'Save this signature for next time'}</label>}
  {consentText&&<label className="checkbox-field consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> {consentText}</label>}
  {error&&<p className="form-error" role="alert">{error}</p>}
  <div className="form-actions">{onCancel&&<button className="button ghost" type="button" onClick={onCancel}>Cancel</button>}<button className="button primary" type="submit" disabled={busy}>{busy?<Loader2 size={16} className="spin"/>:<FileSignature size={16}/>} {submitLabel}</button></div>
 </form>;
}
