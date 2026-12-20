import test from 'node:test';
import assert from 'node:assert/strict';
import {seedData,type WorkspaceData} from '../lib/model.ts';
import {projectWorkspace,type AccessSession} from '../lib/access.ts';
import {pendingAlerts} from '../lib/notifications.ts';

process.env.TELEGRAM_ENABLED='true';
process.env.TELEGRAM_BOT_TOKEN='123456789:AAtesttokenvalue_abcdefghijklmnopqrstu';
process.env.TELEGRAM_BOT_USERNAME='atoll_test_bot';
const {startTelegramLink,handleTelegramUpdate,deliverTelegram,updateTelegramLink,webhookSecret,webhookSecretValid,alertMessage}=await import('../server/telegram.ts');

const email=(i:number)=>'person'+i+'@example.test';
function fixture(){
 const d=seedData();d.mode='live';
 d.members=Array.from({length:6},(_,i)=>({id:'member'+i,title:'Person '+i,status:'Active',email:email(i)}));
 d.committee=d.members.slice(0,4).map((m,i)=>({id:'seat'+i,title:['President','Vice President','Treasurer','Secretary'][i],person:m.title,memberId:m.id,status:'Active',date:'2026-01-01',end:'2099-12-31'}));
 d.accessLinks=d.committee.map((s,i)=>({id:'link'+i,title:s.person,status:'Active',role:'ExCo member',committeeId:s.id,memberId:s.memberId,email:email(i)}));
 d.resolutions=[{id:'r1',title:'Open a bank account',number:'RES-2026-001',status:'Out for signature',version:1,sequential:true,sentBy:email(3),
  signers:[{id:'s0',email:email(0),name:'Person 0',office:'President',status:'Pending',order:1},{id:'s1',email:email(1),name:'Person 1',office:'Treasurer',status:'Pending',order:2}]}];
 d.decisions=[{id:'d1',title:'Approve the annual budget',status:'Open',due:'2099-01-01',version:1,eligible:[0,1,2,3].map(i=>({seatId:'seat'+i,email:email(i)})),responses:[]}];
 d.communications=[{id:'c1',title:'General meeting notice',status:'Awaiting review',version:2,author:email(2),approvals:[]}];
 return d;
}
const roles=new Map([[email(0),'ExCo member'],[email(1),'ExCo member'],[email(2),'ExCo member'],[email(3),'Disabled']]);
function store(d:WorkspaceData){
 const row={revision:0,data:JSON.stringify(d)};
 return {row,state:()=>JSON.parse(row.data) as WorkspaceData,load:async()=>({...row}),save:async(_id:string,revision:number,data:WorkspaceData)=>{if(revision!==row.revision)return false;row.revision++;row.data=JSON.stringify(data);return true;}};
}
function telegram(fail?:(body:any)=>number|undefined){
 const calls:any[]=[];
 const send=(async(url:string,options:any)=>{const body=JSON.parse(options.body);calls.push({method:url.split('/').pop(),body});const status=fail?.(body);
  return status?Response.json({ok:false,description:'Forbidden: bot was blocked by the user'},{status}):Response.json({ok:true,result:{message_id:1}});}) as typeof fetch;
 return {calls,send};
}
const start=(chat:number,text:string,type='private')=>({update_id:1,message:{message_id:1,chat:{id:chat,type},from:{id:chat,username:'person0_tg',first_name:'Person'},text}});

test('alerts follow the same rules as the inbox and stop once the person acts',()=>{
 const d=fixture();
 assert.deepEqual(pendingAlerts(d,email(0)).map(a=>a.category).sort(),['decisions','reviews','signatures']);
 assert.deepEqual(pendingAlerts(d,email(1)).map(a=>a.category).sort(),['decisions','reviews'],'sequential signing: not yet their turn');
 assert.deepEqual(pendingAlerts(d,email(2)).map(a=>a.category),['decisions'],'the author does not review their own draft');
 assert.deepEqual(pendingAlerts(d,email(5)),[],'no alerts for people outside the request');
 d.decisions[0].responses.push({email:email(0),choice:'Agree'});d.communications[0].approvals.push({email:email(0),version:2});d.resolutions[0].signers[0].status='Signed';
 assert.deepEqual(pendingAlerts(d,email(0)),[]);
 assert.deepEqual(pendingAlerts(d,email(1)).map(a=>a.category).sort(),['decisions','reviews','signatures']);
 d.resolutions[0].signers[1].status='Signed';d.resolutions[0].status='Completed';d.resolutions[0].completedAt=new Date().toISOString();
 assert.deepEqual(pendingAlerts(d,email(3)).filter(a=>a.category==='outcomes').map(a=>a.key),['done:r1'],'the sender hears about the outcome');
 d.mode='sample';assert.deepEqual(pendingAlerts(d,email(0)),[],'sample records never alert');
 const message=alertMessage(pendingAlerts({...fixture(),mode:'live'},email(0))[0],'https://ops.example.test');
 assert.match(message.text,/Signature requested/);assert.doesNotMatch(message.text,/<script|PRIVATE/);
 assert.equal(message.reply_markup?.inline_keyboard[0][0].url,'https://ops.example.test/open?kind=resolutions&id=r1');
});

test('chat links never reach the browser, not even for the system owner',()=>{
 const d=fixture();d.telegramLinks=[{id:'t1',title:'Telegram',status:'Active',email:email(0),chatId:'42',sent:[]}];
 for(const [role,mail] of [['System owner','owner@example.test'],['ExCo member',email(0)]]){
  const s:AccessSession={data:d,revision:1,access:{name:'X',email:mail,role,governance:1,projects:'[]'},user:{email:mail,displayName:'X'},members:[]};
  assert.deepEqual(projectWorkspace(s).data.telegramLinks,[]);
 }
});

test('a person connects only through their own one-time code, in a private chat',async()=>{
 const d=fixture();const st=store(d);const tg=telegram();const opts={workspaceId:'w',send:tg.send,store:st,role:async(e:string)=>roles.get(e)};
 const url=await startTelegramLink('w',email(0),st,tg.send);
 const code=new URL(url).searchParams.get('start')!;assert.match(url,/^https:\/\/t\.me\/atoll_test_bot\?start=/);
 assert.equal(st.state().telegramLinks[0].status,'Pending');assert.ok(!JSON.stringify(st.state()).includes(code),'only a hash of the code is stored');
 await handleTelegramUpdate(start(777,'/start '+code,'group'),opts);assert.equal(tg.calls.length,0,'group chats are ignored');
 await handleTelegramUpdate(start(777,'/start '+code),opts);
 const link=st.state().telegramLinks[0];assert.equal(link.status,'Active');assert.equal(link.chatId,'777');assert.equal(link.codeHash,undefined);
 assert.equal(link.sent.length,3,'items already waiting are not pushed as a flood');assert.match(tg.calls.at(-1).body.text,/Connected to Atoll Commons as person0/);
 await handleTelegramUpdate(start(888,'/start '+code),opts);assert.match(tg.calls.at(-1).body.text,/expired or was already used/);assert.equal(st.state().telegramLinks[0].chatId,'777');
 // A disabled account cannot finish connecting.
 const other=fixture();const st2=store(other);const url2=await startTelegramLink('w',email(3),st2,tg.send);
 await handleTelegramUpdate(start(999,'/start '+new URL(url2).searchParams.get('start')),{...opts,store:st2});
 assert.equal(st2.state().telegramLinks[0].status,'Pending');assert.match(tg.calls.at(-1).body.text,/expired or was already used/);
 // An expired code does nothing.
 const st3=store(fixture());const url3=await startTelegramLink('w',email(0),st3,tg.send);const late=st3.state();late.telegramLinks[0].codeExpires='2000-01-01T00:00:00Z';st3.row.data=JSON.stringify(late);
 await handleTelegramUpdate(start(555,'/start '+new URL(url3).searchParams.get('start')),{...opts,store:st3});assert.equal(st3.state().telegramLinks[0].chatId,undefined);
});

test('only connected, active people get each new alert once',async()=>{
 const d=fixture();
 d.telegramLinks=[
  {id:'t0',title:'Telegram',status:'Active',email:email(0),chatId:'100',sent:[],mutedCategories:['reviews']},
  {id:'t1',title:'Telegram',status:'Paused',email:email(1),chatId:'101',sent:[]},
  {id:'t2',title:'Telegram',status:'Pending',email:email(2),sent:[]},
  {id:'t3',title:'Telegram',status:'Active',email:email(3),chatId:'103',sent:[]},
 ];
 const st=store(d);const tg=telegram();const opts={send:tg.send,store:st,roles,origin:'https://ops.example.test'};
 assert.equal(await deliverTelegram('w',opts),2);
 assert.deepEqual(tg.calls.map(c=>c.body.chat_id),['100','100'],'paused, unfinished and disabled accounts get nothing');
 assert.deepEqual(tg.calls.map(c=>c.body.text.split('\n')[0]).sort((a,b)=>a.localeCompare(b)),['<b>ExCo response requested</b>','<b>Signature requested</b>'],'muted categories are skipped');
 assert.equal(await deliverTelegram('w',opts),0,'nothing is sent twice');
 // Acting in the app clears the alert; a new version alerts again.
 const next=st.state();next.decisions[0].version=2;st.row.data=JSON.stringify(next);
 assert.equal(await deliverTelegram('w',opts),1);assert.match(tg.calls.at(-1).body.text,/ExCo response requested/);
 // Pausing, resuming and disconnecting are the person's own choices.
 assert.match(await updateTelegramLink('w',email(0),'pause',[],st),/paused/);
 const paused=st.state();paused.decisions[0].version=3;st.row.data=JSON.stringify(paused);
 assert.equal(await deliverTelegram('w',opts),0);
 await updateTelegramLink('w',email(0),'resume',[],st);assert.equal(await deliverTelegram('w',opts),0,'resuming does not replay what was missed');
 await updateTelegramLink('w',email(0),'disconnect',[],st);assert.equal(st.state().telegramLinks.some(l=>l.email===email(0)),false);
});

test('a blocked bot pauses the link, a temporary failure retries',async()=>{
 const d=fixture();d.telegramLinks=[{id:'t0',title:'Telegram',status:'Active',email:email(0),chatId:'100',sent:[]},{id:'t1',title:'Telegram',status:'Active',email:email(2),chatId:'102',sent:[]}];
 const st=store(d);
 const tg=telegram(body=>body.chat_id==='100'?403:body.chat_id==='102'?502:undefined);
 assert.equal(await deliverTelegram('w',{send:tg.send,store:st,roles,origin:'https://ops.example.test'}),0);
 const after=st.state();
 assert.equal(after.telegramLinks[0].status,'Paused');assert.match(after.telegramLinks[0].note,/blocked/);
 assert.equal(after.telegramLinks[1].status,'Active');assert.deepEqual(after.telegramLinks[1].sent,[]);
 const ok=telegram();assert.equal(await deliverTelegram('w',{send:ok.send,store:st,roles,origin:'https://ops.example.test'}),1);
});

test('/stop pauses every link for the chat and the webhook secret is checked',async()=>{
 const d=fixture();d.telegramLinks=[{id:'t0',title:'Telegram',status:'Active',email:email(0),chatId:'100',sent:[]}];
 const st=store(d);const tg=telegram();
 await handleTelegramUpdate(start(100,'/stop'),{workspaceId:'w',send:tg.send,store:st});
 assert.equal(st.state().telegramLinks[0].status,'Paused');assert.match(tg.calls.at(-1).body.text,/Alerts paused/);
 await handleTelegramUpdate(start(100,'/status'),{workspaceId:'w',send:tg.send,store:st});assert.match(tg.calls.at(-1).body.text,/person0@example.test: paused/);
 assert.equal(webhookSecretValid(webhookSecret()),true);assert.equal(webhookSecretValid('wrong'),false);assert.equal(webhookSecretValid(null),false);
});

test('meetings sent on Telegram: invitation until the reply, the latest reminder, moves and cancellations',async()=>{
 const {applyCommand}=await import('../lib/domain.ts');
 const d=fixture();d.resolutions=[];d.decisions=[];d.communications=[];
 const organiser={name:'Person 3',email:email(3),role:'System owner',governance:true,projects:[]};
 const set=new Date('2027-03-01T10:00:00Z');
 const real=Date.now;Date.now=()=>set.getTime();
 let id='';
 try{id=applyCommand(d,{type:'meeting_schedule',title:'ExCo monthly meeting',meetingType:'Executive committee',date:'2027-03-10',time:'16:00',endTime:'17:00',location:'Office',link:'https://meet.example.test/abc',required:[email(0),email(3)],optional:[email(1)],telegram:true,reminders:['1d','1h']},organiser).id!;}finally{Date.now=real;}
 const m=d.meetings.find(x=>x.id===id)!;m.scheduledAt=set.toISOString();
 const at=(iso:string)=>new Date(iso);
 const of=(who:number,when:string)=>pendingAlerts(d,email(who),at(when)).filter(a=>a.category==='meetings');
 assert.deepEqual(of(0,'2027-03-01T11:00:00Z').map(a=>a.heading),['Meeting invitation']);
 assert.equal(of(0,'2027-03-01T11:00:00Z')[0].rsvp,id);
 assert.equal(of(3,'2027-03-01T11:00:00Z').length,0,'the organiser is not invited to their own meeting');
 // 16:00 Maldives time is 11:00 UTC. A day before, then an hour before: only the latest reminder is pending.
 assert.deepEqual(of(1,'2027-03-09T11:30:00Z').map(a=>a.key),['meet:'+id+':2027-03-10T16:00','meetrem:'+id+':2027-03-10T16:00:1d']);
 const hour=of(1,'2027-03-10T10:20:00Z').find(a=>a.key.startsWith('meetrem'))!;
 assert.equal(hour.key,'meetrem:'+id+':2027-03-10T16:00:1h');assert.match(hour.heading,/starts in 40 minutes/);assert.equal(hour.join,'https://meet.example.test/abc');
 assert.equal(of(1,'2027-03-10T11:00:00Z').length,0,'nothing once the meeting has started');
 // Declining stops reminders; accepting stops the invitation.
 applyCommand(d,{type:'meeting_rsvp',id,response:'Declined'},{name:'Person 1',email:email(1),role:'ExCo member',governance:false,projects:[]});
 assert.equal(of(1,'2027-03-09T11:30:00Z').length,0);
 // Nothing at all when the organiser did not choose Telegram.
 m.telegram=false;assert.equal(of(0,'2027-03-09T11:30:00Z').length,0);m.telegram=true;
 // A reminder whose time had already passed when the meeting was set is skipped.
 m.scheduledAt='2027-03-09T12:00:00Z';assert.deepEqual(of(0,'2027-03-09T12:30:00Z').map(a=>a.heading),['Meeting invitation']);
 // Cancelling tells those who had not declined.
 m.status='Cancelled';m.cancelledAt='2027-03-05T09:00:00Z';
 assert.deepEqual(of(0,'2027-03-05T10:00:00Z').map(a=>a.heading),['Meeting cancelled']);
 assert.equal(of(1,'2027-03-05T10:00:00Z').length,0);
 // The message carries Yes/Maybe/No buttons, the join link and the app link.
 m.status='Scheduled';m.scheduledAt=set.toISOString();
 const message=alertMessage(of(0,'2027-03-09T11:30:00Z')[1],'https://ops.example.test');
 assert.deepEqual(message.reply_markup?.inline_keyboard.map(r=>r.map(b=>b.text)),[['Yes','Maybe','No'],['Join online meeting'],['Open in Atoll Commons']]);
 assert.equal(message.reply_markup?.inline_keyboard[0][0].callback_data,'rsvp:'+id+':A');
 assert.equal(message.reply_markup?.inline_keyboard[2][0].url,'https://ops.example.test/open?kind=calendar&id='+id);
});

test('a reply button saves the invited person\'s own reply and nobody else\'s',async()=>{
 const {applyCommand}=await import('../lib/domain.ts');
 const d=fixture();
 const id=applyCommand(d,{type:'meeting_schedule',title:'Committee meeting',meetingType:'Committee meeting',date:'2099-03-10',time:'16:00',location:'Office',required:[email(0)],telegram:true,reminders:[]},{name:'Person 3',email:email(3),role:'System owner',governance:true,projects:[]}).id!;
 d.telegramLinks=[{id:'t0',title:'Telegram',status:'Active',email:email(0),chatId:'100',sent:[]},{id:'t2',title:'Telegram',status:'Active',email:email(2),chatId:'102',sent:[]}];
 const st=store(d);const tg=telegram();
 const press=(chat:number,data:string)=>handleTelegramUpdate({update_id:2,callback_query:{id:'q'+chat,from:{id:chat},data,message:{message_id:9,chat:{id:chat,type:'private'},reply_markup:{inline_keyboard:[[{text:'Yes',callback_data:'rsvp:'+id+':A'}],[{text:'Open in Atoll Commons',url:'https://ops.example.test/open'}]]}}}},{workspaceId:'w',send:tg.send,store:st,role:async(e:string)=>roles.get(e)});
 await press(102,'rsvp:'+id+':A');
 assert.match(tg.calls.at(-1).body.text,/not linked to anyone invited/);
 assert.equal(st.state().meetings.find(m=>m.id===id)!.people[0].response,'Pending');
 await press(100,'rsvp:'+id+':T');
 const person=st.state().meetings.find(m=>m.id===id)!.people[0];
 assert.equal(person.response,'Tentative');assert.equal(person.note,'Replied in Telegram');
 const edit=tg.calls.find(c=>c.method==='editMessageReplyMarkup');
 assert.deepEqual(edit.body.reply_markup.inline_keyboard[0].map((b:any)=>b.text),['Yes','✓ Maybe','No']);
 assert.equal(edit.body.reply_markup.inline_keyboard[1][0].text,'Open in Atoll Commons');
 assert.match(tg.calls.at(-1).body.text,/Reply saved: Maybe/);
 assert.equal(st.state().audit[0].action,'Meeting reply');
 await press(100,'rsvp:'+id+':X');assert.match(tg.calls.at(-1).body.text,/no longer works/);
});

test('a failed Telegram call says what went wrong, and app messages are not hidden',async()=>{
 const {telegramProblem,botStatus,telegramApi}=await import('../server/telegram.ts');
 const reply=(status:number,body:object)=>(async()=>Response.json(body,{status})) as unknown as typeof fetch;
 assert.match((await botStatus(reply(401,{ok:false,description:'Unauthorized'})) as {problem:string}).problem,/rejected the bot token/);
 assert.deepEqual(await botStatus(reply(200,{ok:true,result:{username:'atoll_ops_bot'}})),{ok:true,username:'atoll_ops_bot'});
 const offline=(async()=>{throw new TypeError('fetch failed');}) as unknown as typeof fetch;
 await assert.rejects(telegramApi('getMe',{},offline),(e:any)=>{assert.match(telegramProblem(e),/did not respond/);return true;});
 assert.match(telegramProblem(Object.assign(new Error('x'),{status:400,description:'Bad Request: chat not found'})),/chat not found/);
 assert.equal(telegramProblem(new Error('Telegram alerts are for organization records. Open them first.')),'Telegram alerts are for organization records. Open them first.');
});
