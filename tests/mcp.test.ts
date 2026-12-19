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
function ctx(s:AccessSession,scopes=['ops.read']):McpContext{
 return {scopes,origin:'https://ops.example.test',clientName:'ChatGPT',loadSession:async()=>s,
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
 assert.ok(!(await listed(ctx(session(d,'lead@example.test','Project lead',['ac-01']),['ops.read','ops.write']))).includes('draft_board_resolution'),'not a resolution manager');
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
 const tools=await listed(c);for(const forbidden of ['sign_resolution','send_resolution','member_access','mode_switch'])assert.ok(!tools.includes(forbidden));
});
