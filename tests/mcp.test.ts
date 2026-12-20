import test from 'node:test';
import assert from 'node:assert/strict';
import {seedData} from '../lib/model.ts';
import {applyCommand,type Actor} from '../lib/domain.ts';
import type {AccessSession} from '../lib/access.ts';
import {handleMcp,type McpContext} from '../server/mcp.ts';

const directory=[{email:'owner@example.test',name:'Administrator',role:'System owner'},{email:'lead@example.test',name:'Lead',role:'Project lead'},{email:'member@example.test',name:'Member',role:'General member'}];
function workspace(){
 const d=seedData();
 d.duesAccounts.push({id:'dues1',title:'PRIVATE-DUES arrears',status:'Active'});
 d.decisions.push({id:'dec1',title:'PRIVATE-EXCO matter',status:'Open',body:'x',responses:[],version:1});
 d.files.push({id:'f1',title:'Plan.pdf',status:'Retained',scope:'organization',key:'workspace/f1-SECRET-KEY'});
 d.members[0].email='member@example.test';
 return d;
}
function session(d:ReturnType<typeof workspace>,email:string,role:string,projects:string[]=[]):AccessSession{
 return {data:d,revision:1,access:{name:email,email,role,governance:0,projects:JSON.stringify(projects)},user:{email,displayName:email},members:directory};
}
const actions:{action:string;id:string;args:Record<string,unknown>}[]=[];
function ctx(s:AccessSession,scopes=['ops.read']):McpContext{
 return {scopes,origin:'https://ops.example.test',clientName:'ChatGPT',loadSession:async()=>s,
  resolutionAction:async(_sess,action,id,args)=>{actions.push({action,id,args});return {message:'done: '+action};},
  admin:async(_sess,action,args)=>{actions.push({action:'admin:'+action,id:'',args});return {message:'admin '+action};},
  notify:async(_sess,id,people)=>{actions.push({action:'notify',id,args:{people}});return {message:'notified',notified:[],skipped:[]};},
  runCommand:async(sess,command)=>{const a:Actor={name:sess.user.displayName+' (via ChatGPT)',email:sess.user.email,role:sess.access.role,governance:false,projects:JSON.parse(sess.access.projects),signerDirectory:directory};
   // Mirrors runWorkspaceCommand, which reports rule refusals as AppError.
   try{return applyCommand(sess.data,command,a)}catch(e){throw Object.assign(new Error((e as Error).message),{name:'AppError',status:400})}}};
}
const call=async(c:McpContext,name:string,args:Record<string,unknown>={})=>(await handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},c) as any).result;
const listed=async(c:McpContext)=>((await handleMcp({jsonrpc:'2.0',id:1,method:'tools/list'},c) as any).result.tools as any[]).map(t=>t.name);

test('initialize negotiates a supported protocol; notifications get no reply',async()=>{
 const c=ctx(session(workspace(),'owner@example.test','System owner'));
 const init=await handleMcp({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},c) as any;
 assert.equal(init.result.protocolVersion,'2025-06-18');assert.ok(init.result.capabilities.tools);
 assert.equal((await handleMcp({jsonrpc:'2.0',id:2,method:'initialize',params:{protocolVersion:'1999-01-01'}},c) as any).result.protocolVersion,'2025-06-18');
 assert.equal(await handleMcp({jsonrpc:'2.0',method:'notifications/initialized'},c),null);
 assert.equal((await handleMcp({jsonrpc:'2.0',id:3,method:'no/such'},c) as any).error.code,-32601);
 assert.equal((await handleMcp([{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:4,method:'ping'}],c) as any[]).length,1);
});

test('write tools require both the ops.write consent and an app role that may write',async()=>{
 const d=workspace();
 assert.ok(!(await listed(ctx(session(d,'owner@example.test','System owner')))).includes('draft_board_resolution'),'read-only grant lists no write tools');
 assert.ok((await listed(ctx(session(d,'owner@example.test','System owner'),['ops.read','ops.write']))).includes('draft_board_resolution'));
 // The list is the same for every writing connection (ChatGPT keeps a copy); the role is checked on each call.
 const lead=ctx(session(d,'lead@example.test','Project lead',['ac-01']),['ops.read','ops.write']);
 assert.ok((await listed(lead)).includes('draft_board_resolution'));
 const refused=await call(lead,'draft_board_resolution',{title:'x',date:'2026-12-01',kind:'Written resolution',clauses:['x'],signers:[{email:'lead@example.test',office:'x'}]});
 assert.equal(refused.isError,true);assert.match(refused.content[0].text,/role does not allow/);assert.equal(d.resolutions.length,0);
 const me=(await call(lead,'whoami',{})).structuredContent;
 assert.ok(!me.actionsAllowedForYourRole.includes('draft_board_resolution'));assert.ok(me.actionsAllowedForYourRole.includes('notify_people'));assert.equal(me.server.version,'local');
 const readOnly=await call(ctx(session(d,'owner@example.test','System owner')),'create_project_proposal',{title:'x'});
 assert.equal(readOnly.isError,true);assert.match(readOnly.content[0].text,/reading only/);
 assert.equal(d.projects.length,3);
});

test('reads return only what the projection allows for the signed-in role',async()=>{
 const d=workspace();
 const lead=ctx(session(d,'lead@example.test','Project lead',['ac-01']));
 const all=JSON.stringify(await call(lead,'search',{query:'PRIVATE'}));
 assert.doesNotMatch(all,/PRIVATE-DUES|PRIVATE-EXCO/);
 const projects=await call(lead,'list_records',{collection:'projects'});
 assert.deepEqual(projects.structuredContent.records.map((p:any)=>p.id),['ac-01']);
 const hidden=await call(lead,'get_record',{collection:'projects',id:'ac-02'});
 assert.equal(hidden.isError,true);assert.match(hidden.content[0].text,/outside your access/);
 assert.equal((await call(lead,'fetch',{id:'duesAccounts:dues1'})).isError,true);
 const member=ctx(session(d,'member@example.test','General member'));
 for(const c of ['projects','milestones','transactions','members','files','decisions'])assert.equal((await call(member,'list_records',{collection:c})).structuredContent.total,0,c);
 const owner=ctx(session(d,'owner@example.test','System owner'));
 assert.equal((await call(owner,'fetch',{id:'decisions:dec1'})).structuredContent.title,'PRIVATE-EXCO matter');
 assert.doesNotMatch(JSON.stringify(await call(owner,'get_record',{collection:'files',id:'f1'})),/SECRET-KEY/,'storage keys never leave the server');
 assert.equal((await call(owner,'list_records',{collection:'operations'})).isError,true);
});

test('drafting a resolution through MCP goes through the same rules and stays a draft',async()=>{
 const d=workspace();const c=ctx(session(d,'owner@example.test','System owner'),['ops.read','ops.write']);
 const bad=await call(c,'draft_board_resolution',{title:'Bank account',date:'2026-12-01',kind:'Written resolution',clauses:['Open an account.'],signers:[{email:'stranger@example.test',office:'President'}]});
 assert.equal(bad.isError,true);assert.match(bad.content[0].text,/full name of stranger@example.test/);
 const ok=await call(c,'draft_board_resolution',{title:'Bank account',date:'2026-12-01',kind:'Written resolution',clauses:['Open an account.'],signers:[{email:'lead@example.test',office:'Treasurer'}]});
 assert.equal(ok.isError,undefined);assert.equal(d.resolutions[0].status,'Draft');assert.match(ok.structuredContent.review,/#resolutions\?id=/);
 assert.match(d.audit[0].actor,/via ChatGPT/);assert.equal(d.resolutions[0].history[0].actor,'owner@example.test (via ChatGPT)');
 const tools=await listed(c);for(const listed of ['sign_resolution','decline_resolution'])assert.ok(tools.includes(listed),'always listed; the server checks whose turn it is');for(const forbidden of ['member_access','mode_switch'])assert.ok(!tools.includes(forbidden),'access is managed only in the app');
});

test('every app action is available to a writing connection, with the same rules',async()=>{
 const d=workspace();const owner=ctx(session(d,'owner@example.test','System owner'),['ops.read','ops.write']);
 const tools=await listed(owner);
 for(const name of ['void_resolution','send_resolution_for_signature','remind_signatory','replace_signatory','workspace_action','notify_people','supersede_resolution'])assert.ok(tools.includes(name),name);
 const notified=await call(owner,'notify_people',{recordId:'ac-01',people:['lead@example.test']});
 assert.equal(notified.isError,undefined);assert.deepEqual(actions.at(-1),{action:'notify',id:'ac-01',args:{people:['lead@example.test']}});
 const readOnly=await listed(ctx(session(d,'owner@example.test','System owner')));
 for(const name of ['void_resolution','send_resolution_for_signature','workspace_action','sign_resolution','notify_people'])assert.ok(!readOnly.includes(name),'read-only grant: '+name);
 const member=await call(ctx(session(d,'member@example.test','General member'),['ops.read','ops.write']),'send_resolution_for_signature',{id:'x'});
 assert.equal(member.isError,true,'not a resolution manager');assert.match(member.content[0].text,/role does not allow/);
 // Draft, revise, send and void.
 const first=await call(owner,'draft_board_resolution',{title:'Contact point',date:'2026-12-01',kind:'Written resolution',clauses:['Appoint a contact.'],signers:[{email:'lead@example.test',office:'Treasurer'}]});
 const id=first.structuredContent.id;
 const revised=await call(owner,'draft_board_resolution',{id,title:'Contact point (corrected)',date:'2026-12-01',kind:'Written resolution',clauses:['Appoint a contact.'],signers:[{email:'owner@example.test',office:'President'}]});
 assert.equal(revised.isError,undefined);assert.equal(d.resolutions.length,1);assert.equal(d.resolutions[0].title,'Contact point (corrected)');assert.equal(d.resolutions[0].version,2);
 await call(owner,'send_resolution_for_signature',{id});assert.deepEqual(actions.at(-1),{action:'send',id,args:{}});
 await call(owner,'replace_signatory',{id,signerId:'s1',email:'shareef@example.test',name:'Ahmed Shareef',office:'President',reason:'Correct email'});assert.equal(actions.at(-1)?.action,'replace');
 const voided=await call(owner,'void_resolution',{id,reason:'Replaced by a corrected resolution'});
 assert.equal(voided.isError,undefined);assert.equal(d.resolutions[0].status,'Voided');assert.match(d.resolutions[0].history.at(-1).actor,/via ChatGPT/);
 // Any other app action goes through the same command rules.
 const created=await call(owner,'workspace_action',{type:'create',collection:'activities',values:{}});
 assert.equal(created.isError,true,'invalid input is refused by the app rules');
 const lead=ctx(session(d,'lead@example.test','Project lead',['ac-01']),['ops.read','ops.write']);
 const refused=await call(lead,'workspace_action',{type:'organization',values:{name:'Hijacked'}});
 assert.equal(refused.isError,true);assert.notEqual(d.organization.name,'Hijacked');
});

test('signing through the connector needs the signer\'s turn and explicit confirmation',async()=>{
 const d=workspace();d.mode='live';
 d.resolutions.push({id:'r9',title:'Bank account',number:'BR/2026/009',status:'Out for signature',version:1,sequential:false,signers:[{id:'s9',email:'owner@example.test',name:'Administrator',office:'President',status:'Pending',order:1}],history:[]});
 const c=ctx(session(d,'owner@example.test','System owner'),['ops.read','ops.write']);
 assert.ok((await listed(c)).includes('sign_resolution'));
 const unconfirmed=await call(c,'sign_resolution',{id:'r9',method:'saved',confirm:false});
 assert.equal(unconfirmed.isError,true);assert.match(unconfirmed.content[0].text,/confirm/);
 await call(c,'sign_resolution',{id:'r9',method:'saved',confirm:true});
 assert.deepEqual(actions.at(-1),{action:'sign',id:'r9',args:{method:'saved',typedName:undefined,consent:true}});
 assert.ok((await listed(ctx(session(d,'lead@example.test','Project lead',['ac-01']),['ops.read','ops.write']))).includes('sign_resolution'),'listed for every writing connection; signResolution refuses anyone whose turn it is not');
});

test('owner administration and the action guide are available through the connector',async()=>{
 const d=workspace();const owner=ctx(session(d,'owner@example.test','System owner'),['ops.read','ops.write']);
 const tools=await listed(owner);
 for(const name of ['manage_user_access','switch_workspace','list_users','describe_action'])assert.ok(tools.includes(name),name);
 assert.ok(!(await listed(ctx(session(d,'owner@example.test','System owner')))).includes('manage_user_access'),'read-only grant');
 await call(owner,'manage_user_access',{email:'new@example.test',name:'New Lead',role:'Project lead',projects:['ac-01']});
 assert.deepEqual(actions.at(-1),{action:'admin:access',id:'',args:{email:'new@example.test',name:'New Lead',role:'Project lead',projects:['ac-01']}});
 const unconfirmed=await call(owner,'switch_workspace',{mode:'live',confirm:false});assert.equal(unconfirmed.isError,true);
 await call(owner,'switch_workspace',{mode:'live',confirm:true});assert.deepEqual(actions.at(-1)?.args,{mode:'live'});
 const lead=ctx(session(d,'lead@example.test','Project lead',['ac-01']),['ops.read','ops.write']);
 for(const name of ['manage_user_access','switch_workspace','list_users']){const r=await call(lead,name,{email:'x@example.test',role:'Observer',mode:'live',confirm:true});assert.equal(r.isError,true,name);assert.match(r.content[0].text,/role does not allow/);}
 const guide=(await call(lead,'describe_action',{type:'create'})).structuredContent;assert.match(guide.fields,/milestones \{title, projectId/);
 const users=(await call(owner,'list_users',{})).structuredContent.users;assert.ok(Array.isArray(users));
});

test('log_expense records who paid through the same finance rules',async()=>{
 const d=workspace();const owner=ctx(session(d,'owner@example.test','System owner'),['ops.read','ops.write']);
 const r=await call(owner,'log_expense',{title:'Venue hire',date:'2026-12-01',amount:1200,category:'Events',paidBy:'Aisha Ali'});
 assert.equal(r.isError,undefined);const t=d.transactions.find(x=>x.id===r.structuredContent.id)!;
 assert.deepEqual([t.type,t.paidBy,t.reimbursement],['Expense','Aisha Ali','To reimburse']);
 const lead=await call(ctx(session(d,'lead@example.test','Project lead',['ac-01']),['ops.read','ops.write']),'log_expense',{title:'x',date:'2026-12-01',amount:1,category:'x',paidBy:'x'});
 assert.equal(lead.isError,true);
 const guide=(await call(owner,'describe_action',{type:'reimbursement'})).structuredContent;assert.match(guide.fields,/action: paid \{date, reference/);
});
