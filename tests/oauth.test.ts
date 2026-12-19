import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';

// Runs the real authorization server against a disposable SQLite database.
const dir=mkdtempSync(join(tmpdir(),'atoll-oauth-'));
Object.assign(process.env,{DATA_DIR:dir,OWNER_EMAIL:'owner@example.test',APP_URL:'http://localhost:3000',MCP_ENABLED:'true'});
delete process.env.STORAGE_BACKEND;delete process.env.MCP_ALLOWED_REDIRECT_HOSTS;
const oauth=await import('../server/oauth.ts');
const {database}=await import('../server/storage.mjs');
test.after(()=>{database().close();rmSync(dir,{recursive:true,force:true});});

const sql=database().connection;
sql.prepare("INSERT INTO workspaces (id,owner_email,data,revision,created_at) VALUES ('w1','owner@example.test','{}',0,'2026-01-01')").run();
sql.prepare("INSERT INTO memberships (id,workspace_id,email,name,role,projects,governance,authority_ref) VALUES ('m1','w1','lead@example.test','Lead','Project lead','[]',0,'')").run();
sql.prepare("INSERT INTO auth_identities (id,issuer,subject,email,name,created_at) VALUES ('user-lead','test','lead','lead@example.test','Lead',0)").run();
const user={userId:'user-lead',email:'lead@example.test',displayName:'Lead'};
const CHATGPT='https://chatgpt.com/connector_platform_oauth_redirect';
const pkce=()=>{const verifier=randomBytes(32).toString('base64url');return {verifier,challenge:createHash('sha256').update(verifier).digest('base64url')};};
const form=(o:Record<string,string>)=>new URLSearchParams(o);

async function authorize(clientId:string,scope='ops.read ops.write',granted=['ops.read']){
 const {verifier,challenge}=pkce();
 const req=await oauth.validateAuthorizeRequest({response_type:'code',client_id:clientId,redirect_uri:CHATGPT,state:'s1',code_challenge:challenge,code_challenge_method:'S256',scope,resource:'http://localhost:3000/api/mcp'});
 const url=new URL(await oauth.issueCode(req,user,granted));
 return {code:url.searchParams.get('code')!,verifier,url};
}

test('discovery documents describe the protected MCP resource',()=>{
 assert.equal(oauth.protectedResourceMetadata().resource,'http://localhost:3000/api/mcp');
 const meta=oauth.authorizationServerMetadata();
 assert.deepEqual(meta.code_challenge_methods_supported,['S256']);
 assert.equal(meta.registration_endpoint,'http://localhost:3000/oauth/register');
});

test('registration accepts only approved redirect hosts',async()=>{
 await assert.rejects(oauth.registerClient({client_name:'Phish',redirect_uris:['https://evil.example/cb']},'192.0.2.1'),/approved connector host/);
 await assert.rejects(oauth.registerClient({client_name:'x',redirect_uris:['https://chatgpt.com.evil.example/cb']},'192.0.2.1'),/approved connector host/);
 const local=await oauth.registerClient({client_name:'Local inspector',redirect_uris:['http://localhost:6274/oauth/callback']},'192.0.2.1');
 assert.equal(local.token_endpoint_auth_method,'none');assert.equal('client_secret' in local,false);
});

test('authorization code + PKCE issues scoped, resource-bound tokens exactly once',async()=>{
 const client=await oauth.registerClient({client_name:'ChatGPT <script>',redirect_uris:[CHATGPT]},'192.0.2.2');
 assert.equal(client.client_name,'ChatGPT script');
 await assert.rejects(oauth.validateAuthorizeRequest({response_type:'code',client_id:client.client_id,redirect_uri:'https://chatgpt.com/other',code_challenge:pkce().challenge,code_challenge_method:'S256'}),(e:any)=>!e.redirect&&/unregistered/.test(e.message),'unknown redirect is never redirected to');
 await assert.rejects(oauth.validateAuthorizeRequest({response_type:'code',client_id:client.client_id,redirect_uri:CHATGPT,code_challenge:'abc',code_challenge_method:'plain',state:'q'}),(e:any)=>/error=invalid_request/.test(e.redirect)&&/state=q/.test(e.redirect));
 await assert.rejects(oauth.validateAuthorizeRequest({response_type:'code',client_id:client.client_id,redirect_uri:CHATGPT,code_challenge:pkce().challenge,code_challenge_method:'S256',resource:'https://other.example/mcp'}),(e:any)=>/invalid_target/.test(e.redirect));

 const wrong=await authorize(client.client_id);
 await assert.rejects(oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code:wrong.code,redirect_uri:CHATGPT,code_verifier:pkce().verifier}),null),/PKCE/);

 const {code,verifier,url}=await authorize(client.client_id);
 assert.equal(url.searchParams.get('state'),'s1');assert.equal(url.searchParams.get('iss'),'http://localhost:3000');
 const tokens=await oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code,redirect_uri:CHATGPT,code_verifier:verifier}),null);
 assert.equal(tokens.scope,'ops.read','write was not consented');
 await assert.rejects(oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code,redirect_uri:CHATGPT,code_verifier:verifier}),null),/invalid or expired/,'codes are single-use');
 const grant=await oauth.verifyAccessToken('Bearer '+tokens.access_token);
 assert.equal(grant?.email,'lead@example.test');assert.deepEqual(grant?.scopes,['ops.read']);
 assert.equal(await oauth.verifyAccessToken('Bearer '+tokens.refresh_token),null,'a refresh token is not an access token');
 assert.equal(await oauth.verifyAccessToken('Bearer aco_at_forged-token-value-000000000000'),null);
});

test('refresh tokens rotate, and replaying an old one revokes the whole grant',async()=>{
 const client=await oauth.registerClient({client_name:'ChatGPT',redirect_uris:[CHATGPT]},'192.0.2.3');
 const {code,verifier}=await authorize(client.client_id,'ops.read ops.write',['ops.read','ops.write']);
 const first=await oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code,redirect_uri:CHATGPT,code_verifier:verifier}),null);
 const second=await oauth.exchangeToken(form({grant_type:'refresh_token',client_id:client.client_id,refresh_token:first.refresh_token}),null);
 assert.equal(second.scope,'ops.read ops.write');
 assert.ok(await oauth.verifyAccessToken('Bearer '+second.access_token));
 await assert.rejects(oauth.exchangeToken(form({grant_type:'refresh_token',client_id:client.client_id,refresh_token:first.refresh_token}),null),/already used/);
 assert.equal(await oauth.verifyAccessToken('Bearer '+second.access_token),null,'reuse detection revoked the family');
 await assert.rejects(oauth.exchangeToken(form({grant_type:'refresh_token',client_id:client.client_id,refresh_token:second.refresh_token}),null),/invalid/);
});

test('tokens stop working when workspace access or identity changes, and people can disconnect',async()=>{
 const client=await oauth.registerClient({client_name:'ChatGPT',redirect_uris:[CHATGPT]},'192.0.2.4');
 const {code,verifier}=await authorize(client.client_id);
 const tokens=await oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code,redirect_uri:CHATGPT,code_verifier:verifier}),null);
 assert.ok((await oauth.listConnections('lead@example.test')).some(c=>c.clientId===client.client_id&&c.redirectHost==='chatgpt.com'));
 sql.prepare("UPDATE memberships SET role='Disabled' WHERE email='lead@example.test'").run();
 assert.equal(await oauth.verifyAccessToken('Bearer '+tokens.access_token),null);
 await assert.rejects(oauth.exchangeToken(form({grant_type:'refresh_token',client_id:client.client_id,refresh_token:tokens.refresh_token}),null),/no longer has workspace access/);
 sql.prepare("UPDATE memberships SET role='Project lead' WHERE email='lead@example.test'").run();
 const again=await authorize(client.client_id);
 const fresh=await oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code:again.code,redirect_uri:CHATGPT,code_verifier:again.verifier}),null);
 sql.prepare("UPDATE auth_identities SET id='someone-else' WHERE email='lead@example.test'").run();
 assert.equal(await oauth.verifyAccessToken('Bearer '+fresh.access_token),null,'a re-created account does not inherit grants');
 sql.prepare("UPDATE auth_identities SET id='user-lead' WHERE email='lead@example.test'").run();
 assert.ok(await oauth.verifyAccessToken('Bearer '+fresh.access_token));
 await oauth.disconnect('lead@example.test',client.client_id);
 assert.equal(await oauth.verifyAccessToken('Bearer '+fresh.access_token),null);
 assert.ok(!(await oauth.listConnections('lead@example.test')).some(c=>c.clientId===client.client_id));
});

test('confidential clients must authenticate at the token endpoint',async()=>{
 const client=await oauth.registerClient({client_name:'Server app',redirect_uris:[CHATGPT],token_endpoint_auth_method:'client_secret_basic'},'192.0.2.5');
 assert.ok(client.client_secret);
 const {code,verifier}=await authorize(client.client_id);
 await assert.rejects(oauth.exchangeToken(form({grant_type:'authorization_code',client_id:client.client_id,code,redirect_uri:CHATGPT,code_verifier:verifier}),null),/authentication failed/);
 const again=await authorize(client.client_id);
 const basic='Basic '+Buffer.from(encodeURIComponent(client.client_id)+':'+encodeURIComponent(client.client_secret!)).toString('base64');
 assert.ok((await oauth.exchangeToken(form({grant_type:'authorization_code',code:again.code,redirect_uri:CHATGPT,code_verifier:again.verifier}),basic)).access_token);
});
