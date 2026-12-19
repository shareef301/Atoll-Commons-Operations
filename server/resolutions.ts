import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {bucket,save,AppError,type Session} from '@/db/store';
import {canDiscardEvidence} from '@/server/evidence-cleanup.mjs';
import {mailConfigured} from '@/server/mail-config.mjs';
import {signerDirectory} from '@/server/commands';
import {uid,now,type Entry} from '@/lib/model';
import {assertSendable,markSent,recordSignature,markCompleted,declineResolution,signingTurn,isResolutionManager,pdfSafe,type LetterheadSnapshot} from '@/lib/resolutions';
import {renderResolution,completeResolution,letterheadKind,type LetterheadAsset} from '@/lib/resolution-pdf';

const sha256=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const actor=(s:Session)=>({email:s.user.email,name:s.user.displayName,role:s.access.role});
const domain=<T>(fn:()=>T,status=400):T=>{try{return fn()}catch(e){if(e instanceof AppError)throw e;throw new AppError(e instanceof Error?e.message:'This action is invalid.',status)}};
const fileName=(r:Entry)=>(r.number+'-'+r.title).replace(/[^a-zA-Z0-9-]+/g,'-').replace(/-+/g,'-').slice(0,90);

function resolution(s:Session,id:string){
 const r=s.data.resolutions.find(x=>x.id===id);
 if(!r)throw new AppError('Resolution not found.',404);
 return r;
}
async function storedBytes(s:Session,fileId:string){
 const file=s.data.files.find(f=>f.id===fileId);if(!file)throw new AppError('A required document is missing.',409);
 const object=await bucket().get(file.key);if(!object)throw new AppError('A required document could not be retrieved.',503);
 return {file,bytes:new Uint8Array(await object.arrayBuffer())};
}
async function letterheadAsset(s:Session,lh?:Entry|LetterheadSnapshot|null):Promise<LetterheadAsset|null>{
 if(!lh)return null;
 const {file,bytes}=await storedBytes(s,lh.fileId);
 return {kind:letterheadKind(file),bytes,layout:lh.layout,margins:lh.margins};
}
function meetingOf(s:Session,r:Entry){const m=r.meetingId?s.data.meetings.find(x=>x.id===r.meetingId):undefined;return {meetingTitle:m?.title as string|undefined,meetingDate:m?.date as string|undefined};}
async function render(s:Session,r:Entry,letterhead:LetterheadAsset|null,draft:boolean){
 try{return await renderResolution({organization:s.data.organization,resolution:r,...meetingOf(s,r),letterhead,draft});}
 catch(e){
  if(e instanceof AppError)throw e;
  console.error('Resolution PDF rendering failed',e);
  throw new AppError('The PDF could not be generated. Check that the letterhead is a valid, unencrypted PDF, PNG or JPEG.',422);
 }
}
/** Stores bytes privately and registers them in the workspace file list (so backups include them). */
async function storeFile(s:Session,written:string[],{bytes,title,scope,mime}:{bytes:Uint8Array;title:string;scope:string;mime:string}){
 const id=uid(),key=s.workspaceId+'/'+id;
 await bucket().put(key,bytes,{httpMetadata:{contentType:mime}});written.push(key);
 const entry={id,title,status:'Retained',scope,size:bytes.length,mime,sha256:sha256(bytes),createdAt:now(),owner:s.user.email,key};
 s.data.files.push(entry);return entry;
}
async function discard(written:string[],error:unknown){if(canDiscardEvidence(error))for(const key of written)await bucket().delete(key).catch(()=>{});}

/** Draft preview, rendered on demand and never stored. */
export async function previewResolution(s:Session,id:string){
 if(!isResolutionManager(s.data,actor(s)))throw new AppError('Governance or compliance secretary access is required.',403);
 const r=resolution(s,id);
 if(r.status!=='Draft')throw new AppError('Download the retained PDF for a sent resolution.',409);
 const lh=r.letterheadId?s.data.letterheads.find(x=>x.id===r.letterheadId):undefined;
 return {bytes:(await render(s,r,await letterheadAsset(s,lh),true)).bytes,name:fileName(r)+'-draft.pdf'};
}

export async function sendResolution(s:Session,id:string,operationId:string){
 const r=resolution(s,id);
 const lh=domain(()=>assertSendable(s.data,r,actor(s),signerDirectory(s)),403);
 const rendered=await render(s,r,await letterheadAsset(s,lh),false);
 const written:string[]=[];
 try{
  const file=await storeFile(s,written,{bytes:rendered.bytes,title:fileName(r)+'.pdf',scope:'resolution:'+r.id,mime:'application/pdf'});
  const snapshot:LetterheadSnapshot|undefined=lh?{id:lh.id,title:lh.title,fileId:lh.fileId,layout:lh.layout,margins:lh.margins}:undefined;
  markSent(s.data,r,actor(s),{fileId:file.id,sha256:file.sha256,boxes:rendered.boxes,letterhead:snapshot,mail:mailConfigured()});
  await save(s,operationId);
 }catch(e){await discard(written,e);throw e;}
 return {message:mailConfigured()&&s.data.mode==='live'?'Sent for signature. Signatories are being emailed a secure link.':'Sent for signature. Signatories will find it under Resolutions when they sign in.'};
}

const PNG_SIGNATURE=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];
async function signatureImage(dataUrl:unknown){
 const match=typeof dataUrl==='string'&&dataUrl.length<=400000?/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl):null;
 if(!match)throw new AppError('Draw your signature again.');
 const bytes=new Uint8Array(Buffer.from(match[1],'base64'));
 if(bytes.length<100||!PNG_SIGNATURE.every((b,i)=>bytes[i]===b))throw new AppError('Draw your signature again.');
 // Confirm it embeds now rather than failing when the last person signs.
 try{const img=await (await PDFDocument.create()).embedPng(bytes);if(img.width>3000||img.height>1500)throw new Error('too large');}
 catch{throw new AppError('The signature image could not be read. Draw it again.');}
 return bytes;
}

export type SignInput={method?:unknown;signature?:unknown;typedName?:unknown;consent?:unknown};
export async function signResolution(s:Session,id:string,input:SignInput,meta:{ip:string;userAgent:string},operationId:string){
 const r=resolution(s,id);
 if(!signingTurn(r,s.user.email))throw new AppError('This resolution is not awaiting your signature.',403);
 if(input.consent!==true)throw new AppError('Confirm that you agree to sign electronically.');
 let png:Uint8Array|undefined,typedName:string|undefined;
 if(input.method==='drawn')png=await signatureImage(input.signature);
 else if(input.method==='typed'){
  typedName=typeof input.typedName==='string'?input.typedName.trim():'';
  if(typedName.length<2||typedName.length>80)throw new AppError('Type your full name (2–80 characters).');
  domain(()=>pdfSafe(typedName!,'Typed signature'));
 } else throw new AppError('Choose how to sign.');
 const written:string[]=[];
 try{
  const image=png?await storeFile(s,written,{bytes:png,title:'signature-'+fileName(r)+'.png',scope:'signature',mime:'image/png'}):undefined;
  const {complete}=domain(()=>recordSignature(s.data,r,actor(s),{method:png?'drawn':'typed',fileId:image?.id,typedName,sha256:png?sha256(png):sha256(new TextEncoder().encode(typedName)),ip:meta.ip,userAgent:meta.userAgent,mail:mailConfigured()}),403);
  if(complete){
   const {bytes:sent}=await storedBytes(s,r.documentFileId);
   if(sha256(sent)!==r.documentSha256)throw new AppError('The sent document failed its integrity check. Nothing was completed; contact the organizer.',409);
   const stamps=[];
   for(const signer of r.signers){
    if(signer.method==='drawn')stamps.push({signerId:signer.id,png:signer.signatureFileId===image?.id?png:(await storedBytes(s,signer.signatureFileId)).bytes,signedAt:signer.signedAt});
    else stamps.push({signerId:signer.id,typedName:signer.typedName,signedAt:signer.signedAt});
   }
   const final=await completeResolution({sent,resolution:r,stamps,events:r.history,organization:s.data.organization});
   const file=await storeFile(s,written,{bytes:final,title:fileName(r)+'-signed.pdf',scope:'resolution:'+r.id,mime:'application/pdf'});
   markCompleted(s.data,r,{fileId:file.id,sha256:file.sha256});
  }
  await save(s,operationId);
  return {message:complete?'Signed. All signatures are complete and the signed PDF with its certificate is retained.':'Signed. The remaining signatories have been asked to sign.'};
 }catch(e){await discard(written,e);throw e;}
}

export async function declineSigning(s:Session,id:string,reason:unknown,operationId:string){
 const r=resolution(s,id);
 const result=domain(()=>declineResolution(s.data,r,actor(s),reason),403);
 await save(s,operationId);
 return result;
}
