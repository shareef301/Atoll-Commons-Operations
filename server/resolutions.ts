import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {bucket,save,AppError,type Session,type Access} from '@/db/store';
import {runtimeConfig} from '@/server/config.mjs';
import {membership,workspace} from '@/server/records.mjs';
import {signingLinksAvailable,signingUrl,parseSigningToken,signingLinkValid} from '@/server/signing-links';
import {canDiscardEvidence} from '@/server/evidence-cleanup.mjs';
import {mailConfigured} from '@/server/mail-config.mjs';
import {signerDirectory} from '@/server/commands';
import {uid,now,normalizeWorkspace,type Entry} from '@/lib/model';
import {assertSendable,markSent,recordSignature,markCompleted,declineResolution,signingTurn,signableTurns,isResolutionManager,pdfSafe,currentSigners,resendSigningRequest,prepareReplacement,applyReplacement,type LetterheadSnapshot} from '@/lib/resolutions';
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

// Email links go out through the mail queue. Without email delivery, local
// development prints them to the server console instead (never in production).
const emailing=(s:Session)=>mailConfigured()&&s.data.mode==='live';
const linksDeliverable=(s:Session)=>signingLinksAvailable()&&(emailing(s)||!runtimeConfig().production);
function printDevelopmentLinks(s:Session,r:Entry){
 if(runtimeConfig().production||emailing(s))return;
 for(const signer of currentSigners(r))if(signer.kind==='external')console.info('[development] Signing link for '+signer.email+': '+signingUrl(runtimeConfig().origin,r.id,signer));
}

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
 const lh=domain(()=>assertSendable(s.data,r,actor(s),signerDirectory(s),{emailLinks:linksDeliverable(s)}),403);
 const rendered=await render(s,r,await letterheadAsset(s,lh),false);
 const written:string[]=[];
 try{
  const file=await storeFile(s,written,{bytes:rendered.bytes,title:fileName(r)+'.pdf',scope:'resolution:'+r.id,mime:'application/pdf'});
  const snapshot:LetterheadSnapshot|undefined=lh?{id:lh.id,title:lh.title,fileId:lh.fileId,layout:lh.layout,margins:lh.margins}:undefined;
  markSent(s.data,r,actor(s),{fileId:file.id,sha256:file.sha256,boxes:rendered.boxes,letterhead:snapshot,mail:mailConfigured()});
  await save(s,operationId);
 }catch(e){await discard(written,e);throw e;}
 printDevelopmentLinks(s,r);
 const external=r.signers.some((x:any)=>x.kind==='external');
 return {message:emailing(s)?'Sent for signature. Each signatory is being emailed'+(external?' (outside signatories get a personal signing link).':' a secure link.'):'Sent for signature. Signatories will find it under Resolutions when they sign in.'+(external?' Development only: outside signatories’ links are printed in the server console.':'')};
}

export async function resendRequest(s:Session,id:string,signerId:unknown,operationId:string){
 const r=resolution(s,id);
 const {signer,queued}=domain(()=>{
  if(r.signers.find((x:any)=>x.id===signerId)?.kind==='external'&&!linksDeliverable(s))throw new Error('Email delivery is not turned on, so a new link cannot be sent.');
  return resendSigningRequest(s.data,r,actor(s),signerId,emailing(s));
 },403);
 await save(s,operationId);
 printDevelopmentLinks(s,r);
 return {message:queued?'A new request is being emailed to '+signer.email+(signer.kind==='external'?'. Earlier links no longer work.':'.'):'Recorded. Email delivery is off, so '+signer.name+' was not emailed.'};
}

/** Swaps a signatory who has not signed yet: reissues the PDF on the letterhead it was sent with. */
export async function replaceSigner(s:Session,id:string,input:any,operationId:string){
 const r=resolution(s,id);
 const change=domain(()=>prepareReplacement(s.data,r,actor(s),signerDirectory(s),input,{emailLinks:linksDeliverable(s)}),403);
 const candidate={...r,signers:r.signers.map((x:any)=>x===change.old?change.signer:x)};
 const rendered=await render(s,candidate,await letterheadAsset(s,r.letterhead),false);
 const written:string[]=[];let result;
 try{
  const file=await storeFile(s,written,{bytes:rendered.bytes,title:fileName(r)+'.pdf',scope:'resolution:'+r.id,mime:'application/pdf'});
  result=domain(()=>applyReplacement(s.data,r,actor(s),change,{fileId:file.id,sha256:file.sha256,boxes:rendered.boxes},mailConfigured()),409);
  await save(s,operationId);
 }catch(e){await discard(written,e);throw e;}
 printDevelopmentLinks(s,r);
 const due=currentSigners(r).includes(change.signer);
 return {message:result.message+(due?(emailing(s)?' '+change.signer.name+' is being emailed now.':change.signer.kind==='external'?'':' They will find it under Resolutions when they sign in.'):' They will be asked when it is their turn.')};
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

export type SignInput={signerId?:unknown;method?:unknown;signature?:unknown;typedName?:unknown;consent?:unknown;remember?:unknown};
type Mark={png?:Uint8Array;typedName?:string};
async function signatureMark(input:SignInput):Promise<Mark>{
 if(input.method==='drawn')return {png:await signatureImage(input.signature)};
 if(input.method==='typed'){
  const typedName=typeof input.typedName==='string'?input.typedName.trim():'';
  if(typedName.length<2||typedName.length>80)throw new AppError('Type your full name (2–80 characters).');
  domain(()=>pdfSafe(typedName,'Typed signature'));
  return {typedName};
 }
 throw new AppError('Choose how to sign.');
}
const markSha=(m:Mark)=>m.png?sha256(m.png):sha256(new TextEncoder().encode(m.typedName));

// A workspace user may keep one saved signature and reuse it. Only its owner
// ever sees it; outside signatories (email links) cannot save one.
const savedFor=(s:Session)=>(s.data.savedSignatures||[]).find(x=>x.email===s.user.email.toLowerCase());
function rememberMark(s:Session,mark:Mark,fileId?:string){
 const old=savedFor(s);
 const entry:Entry={id:old?.id||uid(),title:'Saved signature',status:'Active',email:s.user.email.toLowerCase(),method:mark.png?'drawn':'typed',fileId:fileId||null,typedName:mark.typedName||null,sha256:markSha(mark),savedAt:now()};
 s.data.savedSignatures=[...(s.data.savedSignatures||[]).filter(x=>x!==old),entry];
 return old;
}
/** A replaced saved image is deleted unless a signed resolution still refers to it. */
function orphanedImage(s:Session,old?:Entry){
 if(!old?.fileId||s.data.resolutions.some(r=>r.signers.some((x:any)=>x.signatureFileId===old.fileId)))return undefined;
 const file=s.data.files.find(f=>f.id===old.fileId);if(!file)return undefined;
 s.data.files=s.data.files.filter(f=>f!==file);return file.key as string;
}

export async function signResolution(s:Session,id:string,input:SignInput,meta:{ip:string;userAgent:string;channel?:'workspace login'|'email link'|'connected app'},operationId:string){
 const r=resolution(s,id);
 if(!signableTurns(s.data,r,s.user.email).length)throw new AppError('This resolution is not awaiting your signature.',403);
 if(input.consent!==true)throw new AppError('Confirm that you agree to sign electronically.');
 const external=s.access.role==='External signatory';
 let mark:Mark,reuseFileId:string|undefined;
 if(input.method==='saved'&&!external){
  const saved=savedFor(s);if(!saved)throw new AppError('You have no saved signature. Draw or type one.');
  if(saved.method==='drawn'){reuseFileId=saved.fileId;mark={png:(await storedBytes(s,saved.fileId)).bytes};}
  else mark={typedName:saved.typedName};
 } else mark=await signatureMark(input);
 const written:string[]=[];let replacedKey:string|undefined;
 try{
  const image=reuseFileId?{id:reuseFileId}:mark.png?await storeFile(s,written,{bytes:mark.png,title:'signature-'+fileName(r)+'.png',scope:'signature',mime:'image/png'}):undefined;
  const {complete}=domain(()=>recordSignature(s.data,r,actor(s),{signerId:typeof input.signerId==='string'?input.signerId:undefined,method:mark.png?'drawn':'typed',fileId:image?.id,typedName:mark.typedName,sha256:markSha(mark),ip:meta.ip,userAgent:meta.userAgent,channel:meta.channel,mail:mailConfigured()}),403);
  if(input.remember===true&&!external&&input.method!=='saved')replacedKey=orphanedImage(s,rememberMark(s,mark,image?.id));
  if(complete){
   const {bytes:sent}=await storedBytes(s,r.documentFileId);
   if(sha256(sent)!==r.documentSha256)throw new AppError('The sent document failed its integrity check. Nothing was completed; contact the organizer.',409);
   const stamps=[];
   for(const signer of r.signers){
    if(signer.method==='drawn')stamps.push({signerId:signer.id,png:signer.signatureFileId===image?.id?mark.png:(await storedBytes(s,signer.signatureFileId)).bytes,signedAt:signer.signedAt});
    else stamps.push({signerId:signer.id,typedName:signer.typedName,signedAt:signer.signedAt});
   }
   const final=await completeResolution({sent,resolution:r,stamps,events:r.history,organization:s.data.organization});
   const file=await storeFile(s,written,{bytes:final,title:fileName(r)+'-signed.pdf',scope:'resolution:'+r.id,mime:'application/pdf'});
   markCompleted(s.data,r,{fileId:file.id,sha256:file.sha256});
  }
  await save(s,operationId);
  if(replacedKey)await bucket().delete(replacedKey).catch(()=>{});
  if(!complete)printDevelopmentLinks(s,r);
  return {message:complete?'Signed. All signatures are complete and the signed PDF with its certificate is retained.':'Signed. The remaining signatories have been asked to sign.'};
 }catch(e){await discard(written,e);throw e;}
}

/** Saves (or replaces) the user's own reusable signature. */
export async function saveSignature(s:Session,input:SignInput,operationId:string){
 const mark=await signatureMark(input);const written:string[]=[];
 try{
  const image=mark.png?await storeFile(s,written,{bytes:mark.png,title:'saved-signature.png',scope:'signature',mime:'image/png'}):undefined;
  const replacedKey=orphanedImage(s,rememberMark(s,mark,image?.id));
  await save(s,operationId);
  if(replacedKey)await bucket().delete(replacedKey).catch(()=>{});
  return {message:'Signature saved. Choose “Saved” the next time you sign.'};
 }catch(e){await discard(written,e);throw e;}
}
export async function forgetSignature(s:Session,operationId:string){
 const old=savedFor(s);if(!old)return {message:'You have no saved signature.'};
 s.data.savedSignatures=(s.data.savedSignatures||[]).filter(x=>x!==old);
 const replacedKey=orphanedImage(s,old);
 await save(s,operationId);
 if(replacedKey)await bucket().delete(replacedKey).catch(()=>{});
 return {message:'Saved signature removed. Resolutions you already signed are unchanged.'};
}
export async function savedSignatureImage(s:Session){
 const saved=savedFor(s);
 if(!saved||saved.method!=='drawn')throw new AppError('No saved signature image.',404);
 return (await storedBytes(s,saved.fileId)).bytes;
}

export async function declineSigning(s:Session,id:string,reason:unknown,operationId:string){
 const r=resolution(s,id);
 const result=domain(()=>declineResolution(s.data,r,actor(s),reason),403);
 await save(s,operationId);
 return result;
}

/**
 * Opens the workspace for one outside signatory from their personal link.
 * The returned session can act only as that signer: it has no workspace role,
 * and every resolution rule checks the signer's own email and turn.
 */
export async function externalSigning(token:unknown){
 const parsed=parseSigningToken(token);
 const invalid=new AppError('This signing link is not valid. It may have been replaced by a newer email, or it has expired.',404);
 if(!parsed)throw invalid;
 const owner=await membership(runtimeConfig().ownerEmail) as Access|null;if(!owner)throw invalid;
 const row=await workspace(owner.workspace_id);if(!row)throw invalid;
 const data=normalizeWorkspace(JSON.parse(row.data));
 const r=data.resolutions.find(x=>x.id===parsed.resolutionId);const signer=r?.signers.find((x:any)=>x.id===parsed.signerId);
 if(!r||!signingLinkValid(r.id,signer,parsed.code))throw invalid;
 const access:Access={...owner,id:'external:'+signer.id,email:signer.email,name:signer.name,role:'External signatory',projects:'[]',governance:0,authority_ref:''};
 const s:Session={workspaceId:owner.workspace_id,revision:row.revision,data,access,user:{userId:'external:'+signer.id,displayName:signer.name,email:signer.email},members:[],auditHead:data.audit[0]?.id};
 return {s,r,signer};
}
