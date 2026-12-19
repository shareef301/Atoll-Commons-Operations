import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
import {SIGNING_LINK_DAYS} from '../lib/resolutions.ts';

// Personal signing links for signatories without a workspace login.
// The link is resolutionId.signerId.mac where mac = HMAC(secret, ids + nonce).
// Only the random nonce is stored with the signer, so neither the workspace
// data nor a backup can be used to rebuild a link without the server secret.
// Reissuing a request rotates the nonce, which invalidates earlier links. After
// signing, the link still opens a read-only view so the signer can download
// the completed PDF; it can never sign twice.

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function secret(){
 const explicit=process.env.SIGNING_LINK_SECRET||'';
 if(explicit.length>=32)return explicit;
 const supabase=process.env.SUPABASE_SECRET_KEY||'';
 if(supabase)return createHash('sha256').update('atoll-commons signing links\n'+supabase).digest('hex');
 if(process.env.NODE_ENV==='production')return '';
 return 'development-only signing link secret '+(process.env.DATA_DIR||'.data');
}
/** Whether this deployment can issue email signing links at all. */
export const signingLinksAvailable=()=>!!secret();

const mac=(resolutionId:string,signerId:string,nonce:string)=>createHmac('sha256',secret()).update('resolution-sign\n'+resolutionId+'\n'+signerId+'\n'+nonce).digest('base64url');

export function signingToken(resolutionId:string,signer:{id:string;linkNonce?:string|null}){
 if(!signer.linkNonce)throw new Error('This signatory has no active signing link.');
 if(!secret())throw new Error('Set SIGNING_LINK_SECRET to issue signing links.');
 return resolutionId+'.'+signer.id+'.'+mac(resolutionId,signer.id,signer.linkNonce);
}
export function signingUrl(origin:string,resolutionId:string,signer:{id:string;linkNonce?:string|null}){
 return origin+'/sign/'+signingToken(resolutionId,signer);
}
export function parseSigningToken(token:unknown){
 if(typeof token!=='string'||token.length>200)return null;
 const [resolutionId,signerId,code,...rest]=token.split('.');
 if(rest.length||!ID.test(resolutionId||'')||!ID.test(signerId||'')||!/^[A-Za-z0-9_-]{43}$/.test(code||''))return null;
 return {resolutionId,signerId,code};
}
/** The link belongs to this external signer, has not been replaced, and has not expired. */
export function signingLinkValid(resolutionId:string,signer:any,code:string,at=Date.now()){
 if(!signer||signer.kind!=='external'||!signer.linkNonce||!signer.linkIssuedAt||!secret())return false;
 if(at-Date.parse(signer.linkIssuedAt)>SIGNING_LINK_DAYS*86400000)return false;
 const expected=Buffer.from(mac(resolutionId,signer.id,signer.linkNonce));const given=Buffer.from(code);
 return expected.length===given.length&&timingSafeEqual(expected,given);
}
