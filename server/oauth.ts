import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {runtimeConfig} from './config.mjs';
import {database} from './storage.mjs';
import {membership,usesSupabase} from './records.mjs';
import {rest,supabaseRequest as untypedRequest} from './supabase-admin.mjs';

// The shared helper is untyped JavaScript; describe the options this module uses.
const supabaseRequest=untypedRequest as (path:string,options?:{method?:string;body?:string;headers?:Record<string,string>})=>Promise<Response>;

// A small OAuth 2.1 authorization server for the MCP connector (ChatGPT and
// other MCP clients): RFC 8414 / 9728 discovery, RFC 7591 dynamic client
// registration, authorization code + PKCE (S256 only), RFC 8707 resource
// binding, rotating refresh tokens with reuse detection, RFC 7009 revocation.
// A token never grants more than the person's own workspace access: every MCP
// request rebuilds their normal session and permission projection.

export const SCOPES=['ops.read','ops.write'] as const;
export const ACCESS_SECONDS=30*60;
export const REFRESH_SECONDS=30*24*60*60;
const CODE_SECONDS=5*60;

export class OAuthError extends Error{
 code:string;status:number;
 constructor(code:string,description:string,status=400){super(description);this.code=code;this.status=status;}
}
export const mcpEnabled=()=>process.env.MCP_ENABLED==='true';
export const issuer=()=>runtimeConfig().origin;
export const mcpResource=()=>issuer()+'/api/mcp';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const token=(prefix:string)=>prefix+randomBytes(32).toString('base64url');
const nowMs=()=>Date.now();

export function protectedResourceMetadata(){
 return {resource:mcpResource(),authorization_servers:[issuer()],scopes_supported:[...SCOPES],bearer_methods_supported:['header'],resource_name:'Atoll Commons Operations'};
}
export function authorizationServerMetadata(){
 const base=issuer();
 return {issuer:base,authorization_endpoint:base+'/oauth/authorize',token_endpoint:base+'/oauth/token',registration_endpoint:base+'/oauth/register',revocation_endpoint:base+'/oauth/revoke',
  response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],
  token_endpoint_auth_methods_supported:['none','client_secret_post','client_secret_basic'],revocation_endpoint_auth_methods_supported:['none','client_secret_post','client_secret_basic'],
  scopes_supported:[...SCOPES],authorization_response_iss_parameter_supported:true,service_documentation:base+'/account/connections'};
}

/** Redirect URIs must be HTTPS on an allowed host (ChatGPT by default); loopback only outside production. */
export function allowedRedirectHosts(){
 return (process.env.MCP_ALLOWED_REDIRECT_HOSTS||'chatgpt.com,chat.openai.com').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
}
export function redirectAllowed(uri:string){
 let url:URL;try{url=new URL(uri)}catch{return false}
 if(url.hash||url.username||url.password||uri.length>500)return false;
 if(url.protocol==='https:')return allowedRedirectHosts().includes(url.hostname.toLowerCase());
 return !runtimeConfig().production&&url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname);
}
export function allowedMcpOrigin(origin:string){
 if(origin===issuer())return true;
 try{const url=new URL(origin);return (url.protocol==='https:'&&allowedRedirectHosts().includes(url.hostname))||(!runtimeConfig().production&&['localhost','127.0.0.1'].includes(url.hostname));}catch{return false}
}
export function grantedScopes(requested:string|null|undefined){
 const list=String(requested||'').split(/\s+/).filter(s=>(SCOPES as readonly string[]).includes(s));
 return list.length?[...new Set(['ops.read',...list])]:['ops.read'];
}

// ---------- storage (SQLite for local development, Supabase in production) ----------
type ClientRow={id:string;name:string;redirect_uris:string[];auth_method:string;secret_hash:string|null;created_at:number};
type CodeRow={code_hash:string;client_id:string;user_id:string;email:string;name:string;redirect_uri:string;code_challenge:string;scope:string;resource:string;expires_at:number};
type TokenRow={token_hash:string;kind:'access'|'refresh';client_id:string;user_id:string;email:string;name:string;scope:string;resource:string;family_id:string;expires_at:number;revoked_at:number|null;created_at:number};

async function pg(path:string,{method='GET',body,returning=false}:{method?:string;body?:unknown;returning?:boolean}={}){
 const response=await supabaseRequest('/rest/v1/'+path,{method,body:body===undefined?undefined:JSON.stringify(body),headers:{'Content-Type':'application/json',Prefer:returning?'return=representation':'return=minimal'}});
 return returning||method==='GET'?response.json():null;
}
const q=(v:string|number)=>encodeURIComponent(String(v));
const sql=()=>database().connection;
const clientRow=(row:any):ClientRow|null=>row?{...row,redirect_uris:typeof row.redirect_uris==='string'?JSON.parse(row.redirect_uris):row.redirect_uris,created_at:Number(row.created_at)}:null;
const tokenRow=(row:any):TokenRow|null=>row?{...row,expires_at:Number(row.expires_at),created_at:Number(row.created_at),revoked_at:row.revoked_at===null?null:Number(row.revoked_at)}:null;

const store={
 async insertClient(row:ClientRow){
  if(usesSupabase())return pg('ops_oauth_clients',{method:'POST',body:row});
  sql().prepare('INSERT INTO oauth_clients (id,name,redirect_uris,auth_method,secret_hash,created_at) VALUES (?,?,?,?,?,?)').run(row.id,row.name,JSON.stringify(row.redirect_uris),row.auth_method,row.secret_hash,row.created_at);
 },
 async client(id:string){
  if(usesSupabase())return clientRow((await pg('ops_oauth_clients?select=*&id=eq.'+q(id)))[0]);
  return clientRow(sql().prepare('SELECT * FROM oauth_clients WHERE id = ?').get(id));
 },
 async clientsSince(ms:number){
  if(usesSupabase())return (await pg('ops_oauth_clients?select=id&created_at=gt.'+q(ms))).length as number;
  return Number((sql().prepare('SELECT COUNT(*) AS n FROM oauth_clients WHERE created_at > ?').get(ms) as any).n);
 },
 async clients(ids:string[]){
  if(!ids.length)return [] as ClientRow[];
  if(usesSupabase())return (await pg('ops_oauth_clients?select=*&id=in.('+ids.map(q).join(',')+')')).map(clientRow) as ClientRow[];
  return ids.map(id=>clientRow(sql().prepare('SELECT * FROM oauth_clients WHERE id = ?').get(id))).filter(Boolean) as ClientRow[];
 },
 async insertCode(row:CodeRow){
  if(usesSupabase())return pg('ops_oauth_codes',{method:'POST',body:row});
  sql().prepare('INSERT INTO oauth_codes (code_hash,client_id,user_id,email,name,redirect_uri,code_challenge,scope,resource,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(row.code_hash,row.client_id,row.user_id,row.email,row.name,row.redirect_uri,row.code_challenge,row.scope,row.resource,row.expires_at);
 },
 /** Atomically consumes a code: a second exchange of the same code finds nothing. */
 async takeCode(codeHash:string):Promise<CodeRow|null>{
  if(usesSupabase()){const rows=await pg('ops_oauth_codes?code_hash=eq.'+q(codeHash),{method:'DELETE',returning:true});return rows[0]?{...rows[0],expires_at:Number(rows[0].expires_at)}:null;}
  return (sql().prepare('DELETE FROM oauth_codes WHERE code_hash = ? RETURNING *').get(codeHash) as CodeRow|undefined)||null;
 },
 async insertToken(row:TokenRow){
  if(usesSupabase())return pg('ops_oauth_tokens',{method:'POST',body:row});
  sql().prepare('INSERT INTO oauth_tokens (token_hash,kind,client_id,user_id,email,name,scope,resource,family_id,expires_at,revoked_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(row.token_hash,row.kind,row.client_id,row.user_id,row.email,row.name,row.scope,row.resource,row.family_id,row.expires_at,row.revoked_at,row.created_at);
 },
 async token(tokenHash:string){
  if(usesSupabase())return tokenRow((await pg('ops_oauth_tokens?select=*&token_hash=eq.'+q(tokenHash)))[0]);
  return tokenRow(sql().prepare('SELECT * FROM oauth_tokens WHERE token_hash = ?').get(tokenHash));
 },
 /** Atomically revokes one active token; returns it only if this call revoked it. */
 async claimToken(tokenHash:string){
  const at=nowMs();
  if(usesSupabase())return tokenRow((await pg('ops_oauth_tokens?token_hash=eq.'+q(tokenHash)+'&revoked_at=is.null',{method:'PATCH',body:{revoked_at:at},returning:true}))[0]);
  return tokenRow(sql().prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL RETURNING *').get(at,tokenHash));
 },
 async revokeFamily(familyId:string){
  if(usesSupabase())return pg('ops_oauth_tokens?family_id=eq.'+q(familyId)+'&revoked_at=is.null',{method:'PATCH',body:{revoked_at:nowMs()}});
  sql().prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL').run(nowMs(),familyId);
 },
 async revokeUserClient(email:string,clientId:string){
  if(usesSupabase())return pg('ops_oauth_tokens?email=eq.'+q(email)+'&client_id=eq.'+q(clientId)+'&revoked_at=is.null',{method:'PATCH',body:{revoked_at:nowMs()}});
  sql().prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE email = ? AND client_id = ? AND revoked_at IS NULL').run(nowMs(),email,clientId);
 },
 async activeRefresh(email:string):Promise<TokenRow[]>{
  if(usesSupabase())return (await pg('ops_oauth_tokens?select=*&kind=eq.refresh&revoked_at=is.null&email=eq.'+q(email)+'&expires_at=gt.'+nowMs())).map(tokenRow);
  return (sql().prepare("SELECT * FROM oauth_tokens WHERE kind = 'refresh' AND revoked_at IS NULL AND email = ? AND expires_at > ?").all(email,nowMs()) as any[]).map(tokenRow) as TokenRow[];
 },
 async purge(){
  const cutoff=nowMs()-7*24*3600*1000;
  if(usesSupabase()){await pg('ops_oauth_codes?expires_at=lt.'+nowMs(),{method:'DELETE'});await pg('ops_oauth_tokens?expires_at=lt.'+cutoff,{method:'DELETE'});return;}
  sql().prepare('DELETE FROM oauth_codes WHERE expires_at < ?').run(nowMs());sql().prepare('DELETE FROM oauth_tokens WHERE expires_at < ?').run(cutoff);
 },
};

// ---------- identity re-verification ----------
/** The account behind a grant must still exist, be bound to the same identity and hold active workspace access. */
export async function accountStillValid(userId:string,email:string){
 const access=await membership(email);
 if(!access||access.role==='Disabled')return false;
 if(usesSupabase()){
  const bound=(await rest('ops_identities?select=user_id&email=eq.'+q(email)))[0];
  if(!bound||bound.user_id!==userId)return false;
  let user:any;
  try{user=await (await supabaseRequest('/auth/v1/admin/users/'+q(userId))).json();}
  catch(e:any){if(e?.status===404)return false;throw e;}
  if(!user?.email||String(user.email).toLowerCase()!==email||!user.email_confirmed_at||user.is_anonymous)return false;
  if(user.banned_until&&Date.parse(user.banned_until)>Date.now())return false;
  return true;
 }
 const identity=sql().prepare('SELECT id FROM auth_identities WHERE email = ?').get(email) as {id:string}|undefined;
 return identity?.id===userId;
}

// ---------- dynamic client registration ----------
const registrations=new Map<string,{count:number;until:number}>();
export async function registerClient(body:any,ip:string){
 const at=nowMs();
 for(const [key,entry] of registrations)if(entry.until<=at)registrations.delete(key);
 const seen=registrations.get(ip);
 if((seen&&seen.count>=10)||registrations.size>=1000)throw new OAuthError('invalid_client_metadata','Too many registrations. Try again later.',429);
 registrations.set(ip,{count:(seen?.count||0)+1,until:seen?.until||at+3600000});
 if(await store.clientsSince(at-3600000)>=100)throw new OAuthError('invalid_client_metadata','Too many registrations. Try again later.',429);
 const uris=Array.isArray(body?.redirect_uris)?body.redirect_uris:[];
 if(!uris.length||uris.length>5||!uris.every((u:unknown)=>typeof u==='string'&&redirectAllowed(u)))
  throw new OAuthError('invalid_redirect_uri','Redirect URIs must be HTTPS addresses on an approved connector host ('+allowedRedirectHosts().join(', ')+').');
 const method=['client_secret_post','client_secret_basic'].includes(body?.token_endpoint_auth_method)?body.token_endpoint_auth_method:'none';
 if(body?.grant_types&&(!Array.isArray(body.grant_types)||body.grant_types.some((g:unknown)=>!['authorization_code','refresh_token'].includes(g as string))))throw new OAuthError('invalid_client_metadata','Only authorization_code and refresh_token grants are supported.');
 const name=String(body?.client_name||'MCP client').replace(/[\p{Cc}<>]/gu,'').trim().slice(0,100)||'MCP client';
 const secret=method==='none'?null:token('aco_cs_');
 const row:ClientRow={id:'aco_client_'+randomUUID(),name,redirect_uris:uris,auth_method:method,secret_hash:secret&&hash(secret),created_at:at};
 await store.insertClient(row);
 return {client_id:row.id,client_id_issued_at:Math.floor(at/1000),client_name:name,redirect_uris:uris,token_endpoint_auth_method:method,grant_types:['authorization_code','refresh_token'],response_types:['code'],scope:SCOPES.join(' '),...(secret?{client_secret:secret,client_secret_expires_at:0}:{})};
}

// ---------- authorization ----------
export type AuthorizeRequest={client:ClientRow;redirectUri:string;state:string;codeChallenge:string;scopes:string[];resource:string};
const one=(v:unknown):string=>Array.isArray(v)?one(v[0]):typeof v==='string'?v:'';
export function canonicalAuthorizeQuery(params:Record<string,unknown>){
 const out=new URLSearchParams();
 for(const key of ['response_type','client_id','redirect_uri','state','code_challenge','code_challenge_method','scope','resource'])if(one(params[key]))out.set(key,one(params[key]).slice(0,1000));
 return out.toString();
}
/** Errors before the redirect URI is trusted are shown on our page; later errors are returned to the client. */
export async function validateAuthorizeRequest(params:Record<string,unknown>):Promise<AuthorizeRequest>{
 const clientId=one(params.client_id),redirectUri=one(params.redirect_uri);
 const client=clientId?await store.client(clientId):null;
 if(!client)throw new OAuthError('invalid_client','This connector is not registered. Remove it and add it again.');
 if(!client.redirect_uris.includes(redirectUri)||!redirectAllowed(redirectUri))throw new OAuthError('invalid_request','The connector supplied an unregistered return address.');
 const state=one(params.state).slice(0,1000);
 const fail=(code:string,description:string)=>Object.assign(new OAuthError(code,description),{redirect:redirectWith(redirectUri,{error:code,error_description:description,state})});
 if(one(params.response_type)!=='code')throw fail('unsupported_response_type','Only the authorization code flow is supported.');
 const challenge=one(params.code_challenge);
 if(one(params.code_challenge_method)!=='S256'||!/^[A-Za-z0-9_-]{43,128}$/.test(challenge))throw fail('invalid_request','PKCE with S256 is required.');
 const resource=one(params.resource)||mcpResource();
 if(resource.replace(/\/$/,'')!==mcpResource())throw fail('invalid_target','This server only issues tokens for '+mcpResource()+'.');
 return {client,redirectUri,state,codeChallenge:challenge,scopes:grantedScopes(one(params.scope)),resource:mcpResource()};
}
export function redirectWith(uri:string,values:Record<string,string>){
 const url=new URL(uri);
 for(const [k,v] of Object.entries(values))if(v)url.searchParams.set(k,v);
 url.searchParams.set('iss',issuer());
 return url.toString();
}
export async function issueCode(req:AuthorizeRequest,user:{userId:string;email:string;displayName:string},scopes:string[]){
 const code=token('aco_code_');
 await store.insertCode({code_hash:hash(code),client_id:req.client.id,user_id:user.userId,email:user.email.toLowerCase(),name:user.displayName.slice(0,200),redirect_uri:req.redirectUri,code_challenge:req.codeChallenge,scope:scopes.join(' '),resource:req.resource,expires_at:nowMs()+CODE_SECONDS*1000});
 void store.purge().catch(()=>{});
 return redirectWith(req.redirectUri,{code,state:req.state});
}

// ---------- token endpoint ----------
function secretMatches(expected:string|null,given:string){
 if(!expected||!given)return false;
 const a=Buffer.from(expected),b=Buffer.from(hash(given));
 return a.length===b.length&&timingSafeEqual(a,b);
}
async function authenticateClient(form:URLSearchParams,authorization:string|null){
 let id=form.get('client_id')||'',secret=form.get('client_secret')||'';
 if(authorization?.startsWith('Basic ')){
  const [user,pass]=Buffer.from(authorization.slice(6),'base64').toString('utf8').split(':');
  id=decodeURIComponent(user||'');secret=decodeURIComponent(pass||'');
 }
 const client=id?await store.client(id):null;
 if(!client)throw new OAuthError('invalid_client','Unknown client.',401);
 if(client.auth_method!=='none'&&!secretMatches(client.secret_hash,secret))throw new OAuthError('invalid_client','Client authentication failed.',401);
 return client;
}
async function issueTokens(base:{client_id:string;user_id:string;email:string;name:string;scope:string;resource:string},familyId:string=randomUUID()){
 const access=token('aco_at_'),refresh=token('aco_rt_'),at=nowMs();
 await store.insertToken({...base,token_hash:hash(access),kind:'access',family_id:familyId,expires_at:at+ACCESS_SECONDS*1000,revoked_at:null,created_at:at});
 await store.insertToken({...base,token_hash:hash(refresh),kind:'refresh',family_id:familyId,expires_at:at+REFRESH_SECONDS*1000,revoked_at:null,created_at:at});
 return {access_token:access,token_type:'Bearer',expires_in:ACCESS_SECONDS,refresh_token:refresh,scope:base.scope};
}
export async function exchangeToken(form:URLSearchParams,authorization:string|null){
 const client=await authenticateClient(form,authorization);
 const grant=form.get('grant_type');
 if(grant==='authorization_code'){
  const code=await store.takeCode(hash(form.get('code')||''));
  if(!code||code.client_id!==client.id||code.expires_at<nowMs())throw new OAuthError('invalid_grant','The authorization code is invalid or expired.');
  if(code.redirect_uri!==(form.get('redirect_uri')||''))throw new OAuthError('invalid_grant','The redirect URI does not match.');
  const verifier=form.get('code_verifier')||'';
  if(!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)||createHash('sha256').update(verifier).digest('base64url')!==code.code_challenge)throw new OAuthError('invalid_grant','PKCE verification failed.');
  const resource=form.get('resource');if(resource&&resource.replace(/\/$/,'')!==code.resource)throw new OAuthError('invalid_target','Unknown resource.');
  if(!await accountStillValid(code.user_id,code.email))throw new OAuthError('invalid_grant','This account no longer has workspace access.');
  return issueTokens({client_id:client.id,user_id:code.user_id,email:code.email,name:code.name,scope:code.scope,resource:code.resource});
 }
 if(grant==='refresh_token'){
  const presented=hash(form.get('refresh_token')||'');
  const claimed=await store.claimToken(presented);
  if(!claimed){
   // Reuse of a rotated refresh token suggests theft: revoke the whole grant.
   const prior=await store.token(presented);
   if(prior?.kind==='refresh')await store.revokeFamily(prior.family_id);
   throw new OAuthError('invalid_grant','The refresh token is invalid or was already used.');
  }
  if(claimed.kind!=='refresh'||claimed.client_id!==client.id||claimed.expires_at<nowMs())throw new OAuthError('invalid_grant','The refresh token is invalid or expired.');
  if(!await accountStillValid(claimed.user_id,claimed.email)){await store.revokeFamily(claimed.family_id);throw new OAuthError('invalid_grant','This account no longer has workspace access.');}
  const narrowed=form.get('scope')?grantedScopes(form.get('scope')).filter(s=>claimed.scope.split(' ').includes(s)).join(' '):claimed.scope;
  return issueTokens({client_id:client.id,user_id:claimed.user_id,email:claimed.email,name:claimed.name,scope:narrowed||'ops.read',resource:claimed.resource},claimed.family_id);
 }
 throw new OAuthError('unsupported_grant_type','Use authorization_code or refresh_token.');
}
export async function revokeToken(form:URLSearchParams,authorization:string|null){
 const client=await authenticateClient(form,authorization);
 const row=await store.token(hash(form.get('token')||''));
 if(row&&row.client_id===client.id)await store.revokeFamily(row.family_id);
}

// ---------- resource server ----------
export type McpGrant={userId:string;email:string;name:string;scopes:string[];clientId:string;clientName:string};
/** Returns null for any token that is missing, expired, revoked, for another resource, or whose account lost access. */
export async function verifyAccessToken(authorization:string|null):Promise<McpGrant|null>{
 const presented=/^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(authorization||'')?.[1];
 if(!presented)return null;
 const row=await store.token(hash(presented));
 if(!row||row.kind!=='access'||row.revoked_at!==null||row.expires_at<nowMs()||row.resource!==mcpResource())return null;
 if(!await accountStillValid(row.user_id,row.email))return null;
 const client=await store.client(row.client_id);
 return {userId:row.user_id,email:row.email,name:row.name,scopes:row.scope.split(' '),clientId:row.client_id,clientName:client?.name||'MCP client'};
}

// ---------- connected apps (account page) ----------
export async function listConnections(email:string){
 const tokens=await store.activeRefresh(email.toLowerCase());
 const clients=await store.clients([...new Set(tokens.map(t=>t.client_id))]);
 return clients.map(c=>{const mine=tokens.filter(t=>t.client_id===c.id);return {clientId:c.id,name:c.name,redirectHost:new URL(c.redirect_uris[0]).host,scopes:[...new Set(mine.flatMap(t=>t.scope.split(' ')))],since:Math.min(...mine.map(t=>t.created_at))};});
}
export const disconnect=(email:string,clientId:string)=>store.revokeUserClient(email.toLowerCase(),clientId);
export const clientName=async(id:string)=>(await store.client(id))?.name;
