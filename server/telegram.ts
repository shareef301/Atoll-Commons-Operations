import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {membership,members,workspace,saveWorkspace} from './records.mjs';
import {normalizeWorkspace,uid,now,type WorkspaceData,type Entry} from '../lib/model.ts';
import {alertsFor,ALERT_CATEGORIES,type Alert} from '../lib/notifications.ts';
import {applyMeetingCommand} from '../lib/meetings.ts';
import {attendeesOf} from '../lib/calendar.ts';

// Opt-in Telegram alerts. Nobody receives anything until they connect their
// own chat from their account page: the app issues a one-time code, the person
// presses Start in the bot, and only then is that chat linked to their login.
// Each person can pause, choose categories or disconnect at any time, and
// /stop in Telegram pauses every link for that chat.
// Messages hold a title and a link only; the record itself stays in the app.

const TOKEN=/^\d{5,16}:[A-Za-z0-9_-]{30,64}$/;
const CODE=/^[A-Za-z0-9_-]{20,64}$/;
const CODE_MINUTES=15;
const PER_TICK=5;

export function telegramEnabled(){return process.env.TELEGRAM_ENABLED==='true'&&TOKEN.test(process.env.TELEGRAM_BOT_TOKEN||'');}
const token=()=>process.env.TELEGRAM_BOT_TOKEN||'';
/** Telegram echoes this in X-Telegram-Bot-Api-Secret-Token on every webhook call. */
export function webhookSecret(){return createHmac('sha256',token()).update('atoll-commons telegram webhook').digest('hex');}
export function webhookSecretValid(value:string|null){
 const given=Buffer.from(value||''),expected=Buffer.from(webhookSecret());
 return telegramEnabled()&&given.length===expected.length&&timingSafeEqual(given,expected);
}
const hash=(code:string)=>createHash('sha256').update(code).digest('hex');

type Send=typeof fetch;
export type TelegramError=Error&{status?:number;description?:string};
/** Calls the Bot API. Errors never include the URL, which contains the token. */
export async function telegramApi(method:string,body:object,send:Send=fetch,timeout=30000){
 let response:Response;
 try{response=await send('https://api.telegram.org/bot'+token()+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});}
 catch{throw Object.assign(new Error('Telegram '+method+' could not be reached.'),{status:0,description:'No response from api.telegram.org'});}
 const json:any=await response.json().catch(()=>({}));
 if(!response.ok||!json.ok)throw Object.assign(new Error('Telegram '+method+' was not accepted.'),{status:response.status,description:String(json.description||'').slice(0,200)});
 return json.result;
}
/** What a person should be told when a Telegram call fails. App messages pass through unchanged. */
export function telegramProblem(error:unknown){
 const e=error as TelegramError;
 if(typeof e?.status!=='number')return e?.message||'That did not work. Try again.';
 if(e.status===0)return 'Telegram did not respond. Try again in a minute.';
 if(e.status===401||e.status===404)return 'Telegram rejected the bot token. The system owner needs to set a valid TELEGRAM_BOT_TOKEN from @BotFather on the server, then redeploy.';
 return 'Telegram refused the request'+(e.description?': '+e.description:'.');
}
/** For the system owner: can the server reach the bot with its token? */
export async function botStatus(send:Send=fetch):Promise<{ok:true;username:string}|{ok:false;problem:string}>{
 try{const me=await telegramApi('getMe',{},send,8000);cachedBot=String(me.username||cachedBot);return {ok:true,username:String(me.username||'')};}
 catch(error){return {ok:false,problem:telegramProblem(error)};}
}
let cachedBot='';
export async function botUsername(send:Send=fetch){
 const configured=String(process.env.TELEGRAM_BOT_USERNAME||'').trim().replace(/^@/,'').replace(/^https?:\/\/t\.me\//,'');
 if(/^[A-Za-z0-9_]{5,32}$/.test(configured))return configured;
 cachedBot||=String((await telegramApi('getMe',{},send,10000)).username||'');
 return cachedBot;
}

// ---------- workspace access ----------
type Store={load?:(id:string)=>Promise<any>;save?:(id:string,revision:number,data:WorkspaceData)=>Promise<boolean>};
/** Applies a change with the workspace's revision check, retrying on a concurrent save. */
async function change<T>(workspaceId:string,apply:(d:WorkspaceData)=>T,{load=workspace,save=saveWorkspace}:Store={}):Promise<T>{
 for(let attempt=0;attempt<8;attempt++){
  const row=await load(workspaceId);if(!row)throw new Error('Workspace not found.');
  const d=normalizeWorkspace(JSON.parse(row.data));const before=JSON.stringify(d);
  const result=apply(d);
  if(JSON.stringify(d)===before||await save(workspaceId,row.revision,d))return result;
 }
 throw new Error('The workspace is busy. Try again.');
}
export const linkFor=(d:WorkspaceData,email:string)=>(d.telegramLinks||[]).find(l=>l.email===email.toLowerCase());
export async function ownerWorkspaceId(){
 const access:any=await membership(String(process.env.OWNER_EMAIL||'').trim().toLowerCase());
 return access?.workspace_id as string|undefined;
}

// ---------- the person's own settings ----------
/** Issues a one-time code and returns the t.me link that carries it. */
export async function startTelegramLink(workspaceId:string,email:string,store:Store={},send:Send=fetch){
 const bot=await botUsername(send);if(!bot)throw new Error('The Telegram bot is not reachable.');
 const code=randomBytes(24).toString('base64url');
 await change(workspaceId,d=>{
  if(d.mode!=='live')throw new Error('Telegram alerts are for organization records. Open them first.');
  let link=linkFor(d,email);
  if(!link){link={id:uid(),title:'Telegram',status:'Pending',email:email.toLowerCase(),mutedCategories:[],sent:[],createdAt:now()};d.telegramLinks.push(link);}
  link.codeHash=hash(code);link.codeExpires=new Date(Date.now()+CODE_MINUTES*60000).toISOString();link.updatedAt=now();
 },store);
 return 'https://t.me/'+bot+'?start='+code;
}
export async function updateTelegramLink(workspaceId:string,email:string,action:string,muted:string[]=[],store:Store={}){
 return change(workspaceId,d=>{
  const link=linkFor(d,email);if(!link)return 'Telegram is not connected.';
  if(action==='disconnect'){d.telegramLinks=d.telegramLinks.filter(l=>l!==link);return 'Telegram disconnected. You will get no more messages.';}
  if(!link.chatId)return 'Finish connecting in Telegram first.';
  if(action==='pause'){link.status='Paused';link.note='Paused from your account page.';link.updatedAt=now();return 'Telegram alerts paused.';}
  if(action==='resume'){link.status='Active';link.note='';link.sent=alertsFor(d,link).map(a=>a.key);link.updatedAt=now();return 'Telegram alerts resumed. Only new requests are sent.';}
  if(action==='categories'){const known=ALERT_CATEGORIES.map(c=>c.id as string);link.mutedCategories=[...new Set(muted.filter(x=>known.includes(x)))];link.updatedAt=now();return 'Your alert choices are saved.';}
  return 'Choose an action.';
 },store);
}
export async function sendTelegramTest(workspaceId:string,email:string,send:Send=fetch,store:Store={}){
 const row=await (store.load||workspace)(workspaceId);const d=normalizeWorkspace(JSON.parse(row.data));
 const link=linkFor(d,email);if(!link?.chatId||link.status!=='Active')return 'Connect and turn on Telegram alerts first.';
 await telegramApi('sendMessage',{chat_id:link.chatId,text:'Test message from Atoll Commons Operations. Your alerts are working.'},send);
 return 'Test message sent. Check Telegram.';
}

// ---------- the bot ----------
const escape=(value:string|number|undefined)=>String(value??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]!));
/** A person-to-person message. Replies are not relayed, so the message says who to answer. */
export function directMessage(sender:string,text:string,origin=String(process.env.APP_URL||'')){
 const url=origin?new URL(origin).origin:'';const secure=url.startsWith('https://');
 return {text:'<b>Message from '+escape(sender)+'</b>\n\n'+escape(text)+'\n\n<i>Sent through Atoll Commons. Replies here are not passed on: answer '+escape(sender)+' directly.</i>',parse_mode:'HTML',link_preview_options:{is_disabled:true},
  ...(secure?{reply_markup:{inline_keyboard:[[{text:'Open Atoll Commons',url}]]}}:{})};
}
// Meeting replies from the message itself. Telegram limits callback data to 64 bytes.
const REPLIES={A:{response:'Accepted',label:'Yes'},T:{response:'Tentative',label:'Maybe'},D:{response:'Declined',label:'No'}} as const;
type ReplyCode=keyof typeof REPLIES;
const RSVP=/^rsvp:([a-zA-Z0-9-]{1,50}):([ATD])$/;
export function rsvpButtons(meetingId:string,chosen?:string){
 return (Object.keys(REPLIES) as ReplyCode[]).map(code=>({text:(REPLIES[code].response===chosen?'✓ ':'')+REPLIES[code].label,callback_data:'rsvp:'+meetingId+':'+code}));
}
export function alertMessage(alert:Alert,origin:string){
 const url=origin+'/open?kind='+alert.kind+(alert.id?'&id='+encodeURIComponent(alert.id):'');
 const secure=url.startsWith('https://');
 const rows:{text:string;url?:string;callback_data?:string}[][]=[];
 if(alert.rsvp)rows.push(rsvpButtons(alert.rsvp));
 if(alert.join)rows.push([{text:'Join online meeting',url:alert.join}]);
 if(secure)rows.push([{text:'Open in Atoll Commons',url}]);
 return {text:'<b>'+escape(alert.heading)+'</b>\n'+escape(alert.title)+'\n<i>'+escape(alert.detail)+'</i>'+(alert.rsvp?'\n\nAre you going?':'')+(secure?'':'\n\n'+escape(url)),parse_mode:'HTML',link_preview_options:{is_disabled:true},
  ...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})};
}

/** A Yes/Maybe/No button under a meeting invitation. Saved as the person's own reply, with the same rules as the app. */
async function meetingReply(query:any,{workspaceId,send,store,role}:{workspaceId:string;send:Send;store:Store;role:(email:string)=>Promise<string|undefined>}){
 const answer=(text:string)=>telegramApi('answerCallbackQuery',{callback_query_id:query.id,text,show_alert:false},send);
 const chat=query.message?.chat;const match=RSVP.exec(String(query.data||''));
 if(!chat||chat.type!=='private'||!match)return answer('This button no longer works.');
 const chatId=String(chat.id),[,meetingId,code]=match as unknown as [string,string,ReplyCode];
 const row=await (store.load||workspace)(workspaceId);const current=row?normalizeWorkspace(JSON.parse(row.data)):null;
 const meeting=current?.meetings.find(m=>m.id===meetingId);
 // The chat may be linked to more than one login: use the one that is invited.
 const link=current?.telegramLinks.find(l=>l.chatId===chatId&&meeting&&attendeesOf(meeting).some(p=>p.email===l.email));
 if(!link)return answer('This chat is not linked to anyone invited to this meeting.');
 const access=await role(link.email);
 if(!access||access==='Disabled')return answer('Your access is disabled.');
 let saved='';
 try{
  saved=await change(workspaceId,d=>{
   const m=d.meetings.find(x=>x.id===meetingId);const p=m&&attendeesOf(m).find(x=>x.email===link.email);
   applyMeetingCommand(d,{type:'meeting_rsvp',id:meetingId,response:REPLIES[code].response,note:'Replied in Telegram'},{name:p?.name||link.email,email:link.email,role:access,governance:false,projects:[]});
   return REPLIES[code].label;
  },store);
 }catch(error){return answer((error as Error).message);}
 const keyboard=(query.message?.reply_markup?.inline_keyboard||[]).map((r:any[])=>r.some(b=>String(b.callback_data||'').startsWith('rsvp:'))?rsvpButtons(meetingId,REPLIES[code].response):r);
 await telegramApi('editMessageReplyMarkup',{chat_id:chatId,message_id:query.message.message_id,reply_markup:{inline_keyboard:keyboard}},send).catch(()=>{});
 return answer('Reply saved: '+saved+'. You can change it here or in the app.');
}
const HELP='This bot sends Atoll Commons alerts to people who turn them on.\n\nTo connect: sign in to Atoll Commons, open Telegram alerts from your profile and tap Connect Telegram.\n\n/stop pauses alerts · /status shows what is connected';

/** Handles one Telegram update. Only private chats and a few commands are understood. */
export async function handleTelegramUpdate(update:any,{workspaceId,send=fetch,store={},role=async(email:string)=>((await membership(email)) as any)?.role as string|undefined}:{workspaceId:string;send?:Send;store?:Store;role?:(email:string)=>Promise<string|undefined>}){
 if(update?.callback_query)return meetingReply(update.callback_query,{workspaceId,send,store,role});
 const message=update?.message;
 if(!message||message.chat?.type!=='private'||typeof message.text!=='string')return;
 const chatId=String(message.chat.id);const [first='',argument='']=message.text.trim().split(/\s+/);
 const command=first.split('@')[0].toLowerCase();
 const reply=(text:string)=>telegramApi('sendMessage',{chat_id:chatId,text},send);
 if(command==='/start'&&argument){
  if(!CODE.test(argument))return reply('This link is not valid. '+HELP);
  const codeHash=hash(argument);
  const row=await (store.load||workspace)(workspaceId);const current=row?normalizeWorkspace(JSON.parse(row.data)):null;
  const pending=current?.telegramLinks.find(l=>l.codeHash===codeHash);
  const access=pending?await role(pending.email):undefined;
  if(!pending||!access||access==='Disabled')return reply('This link has expired or was already used. Open Telegram alerts in Atoll Commons and tap Connect Telegram again.');
  const result=await change(workspaceId,d=>{
   const link=d.telegramLinks.find(l=>l.codeHash===codeHash);
   if(!link||!(Date.parse(link.codeExpires||'')>Date.now()))return null;
   Object.assign(link,{chatId,username:String(message.from?.username||'').slice(0,64),firstName:String(message.from?.first_name||'').slice(0,64),status:'Active',note:'',linkedAt:now(),updatedAt:now()});
   delete link.codeHash;delete link.codeExpires;
   const waiting=alertsFor(d,link,new Date(),access);link.sent=waiting.map(a=>a.key); // only new requests are pushed
   return {email:link.email,waiting:waiting.length};
  },store);
  if(!result)return reply('This link has expired or was already used. Open Telegram alerts in Atoll Commons and tap Connect Telegram again.');
  return reply('Connected to Atoll Commons as '+result.email+'.\n\nYou will get a message when something needs you, such as a signature or an ExCo response.'+(result.waiting?' You already have '+result.waiting+' item'+(result.waiting===1?'':'s')+' waiting in the app.':'')+'\n\n/stop pauses alerts.');
 }
 if(command==='/stop'){
  const paused=await change(workspaceId,d=>{let n=0;for(const l of d.telegramLinks)if(l.chatId===chatId&&l.status==='Active'){l.status='Paused';l.note='Paused with /stop in Telegram.';l.updatedAt=now();n++;}return n;},store);
  return reply(paused?'Alerts paused. Turn them back on from Telegram alerts in Atoll Commons.':'No active alerts are connected to this chat.');
 }
 if(command==='/status'){
  const row=await (store.load||workspace)(workspaceId);const d=row?normalizeWorkspace(JSON.parse(row.data)):null;
  const links=(d?.telegramLinks||[]).filter(l=>l.chatId===chatId);
  return reply(links.length?links.map(l=>l.email+': '+(l.status==='Active'?'alerts on':'paused')).join('\n'):'This chat is not connected. '+HELP);
 }
 return reply(HELP);
}

/** Sends new alerts to every active link. Claims each alert before sending, so a crash never repeats one. */
export async function deliverTelegram(workspaceId:string,{send=fetch,store={},origin=String(process.env.APP_URL||''),roles,at=new Date()}:{send?:Send;store?:Store;origin?:string;roles?:Map<string,string>;at?:Date}={}){
 const directory=roles||new Map(((await members(workspaceId)) as any[]).map(m=>[String(m.email).toLowerCase(),String(m.role)]));
 const allowed=(l:Entry)=>l.status==='Active'&&!!l.chatId&&!!directory.get(l.email)&&directory.get(l.email)!=='Disabled';
 const plan=await change(workspaceId,d=>{
  const out:{linkId:string;chatId:string;alert:Alert}[]=[];
  if(d.mode!=='live')return out;
  for(const link of d.telegramLinks){
   if(!allowed(link))continue;
   const alerts=alertsFor(d,link,at,directory.get(link.email));const keys=new Set(alerts.map(a=>a.key));
   const sent=(link.sent||[]).filter((k:string)=>keys.has(k)); // forget alerts that are no longer pending
   const fresh=alerts.filter(a=>!sent.includes(a.key)).slice(0,PER_TICK);
   link.sent=[...sent,...fresh.map(a=>a.key)];
   for(const alert of fresh)out.push({linkId:link.id,chatId:link.chatId,alert});
  }
  return out;
 },store);
 if(!plan.length)return 0;
 const failed:{linkId:string;key:string;stop?:string}[]=[];
 for(const item of plan){
  try{await telegramApi('sendMessage',{chat_id:item.chatId,...alertMessage(item.alert,new URL(origin).origin)},send);}
  catch(error){
   const status=(error as TelegramError).status;
   // 400/403: the chat is gone or the person blocked the bot. Stop instead of retrying.
   failed.push({linkId:item.linkId,key:item.alert.key,stop:status===403||status===400?'Telegram refused the message ('+((error as TelegramError).description||'chat unavailable')+'). Connect again to resume.':undefined});
  }
 }
 if(failed.length)await change(workspaceId,d=>{
  for(const f of failed){
   const link=d.telegramLinks.find(l=>l.id===f.linkId);if(!link)continue;
   if(f.stop){link.status='Paused';link.note=f.stop;link.updatedAt=now();}
   else link.sent=(link.sent||[]).filter((k:string)=>k!==f.key); // retried on the next check
  }
 },store);
 return plan.length-failed.length;
}

/** Production start-up: webhook on HTTPS, long polling otherwise, and a delivery check every 20 seconds. */
export async function startTelegram(){
 if(!telegramEnabled())return;
 const origin=new URL(String(process.env.APP_URL)).origin;
 try{
  await telegramApi('setMyCommands',{commands:[{command:'status',description:'Show what is connected'},{command:'stop',description:'Pause alerts'}]});
  if(origin.startsWith('https://'))await telegramApi('setWebhook',{url:origin+'/api/telegram/webhook',secret_token:webhookSecret(),allowed_updates:['message','callback_query'],max_connections:5});
  else{await telegramApi('deleteWebhook',{});void poll();}
 }catch(error){console.error('Telegram set-up failed:',(error as TelegramError).description||(error as Error).message);}
 let working=false;
 const tick=async()=>{if(working)return;working=true;try{const id=await ownerWorkspaceId();if(id)await deliverTelegram(id,{origin});}catch(error){console.error('Telegram alert check failed:',(error as TelegramError).description||(error as Error).message);}finally{working=false;}};
 const timer=setInterval(tick,20000);timer.unref();void tick();
}
async function poll(){
 let offset=0;
 for(;;){
  try{
   const updates=await telegramApi('getUpdates',{offset,timeout:25,allowed_updates:['message','callback_query']});
   for(const update of updates){offset=update.update_id+1;const id=await ownerWorkspaceId();if(id)await handleTelegramUpdate(update,{workspaceId:id}).catch(()=>{});}
  }catch{await new Promise(r=>setTimeout(r,5000));}
 }
}
