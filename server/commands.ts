import {save,AppError,fileAccess,type Session} from '@/db/store';
import {applyCommand,type Actor} from '@/lib/domain';
import {mailConfigured,updatesConfigured} from '@/server/mail-config.mjs';
import {prepareAttention} from '@/server/notifications';
import {telegramEnabled,linkFor,telegramApi,directMessage} from '@/server/telegram';
import {uid,now} from '@/lib/model';

export const signerDirectory=(s:Session)=>s.members.map(m=>({email:m.email,name:m.name,role:m.role}));

export function actorFor(s:Session,via?:string):Actor{
 return {
  name:s.user.displayName+(via?' (via '+via+')':''),
  email:s.user.email,role:s.access.role,governance:!!s.access.governance,
  projects:JSON.parse(s.access.projects),mailConfigured:mailConfigured(),signerDirectory:signerDirectory(s),
 };
}

/**
 * The single path for ordinary record commands, shared by the web app and the
 * MCP server. Every rule lives in applyCommand; owner-only administration
 * (workspace switching, access assignment) is handled separately by its route.
 */
export async function runWorkspaceCommand(s:Session,c:any,operationId:string,via?:string){
 if(['mode_switch','member_access'].includes(c?.type))throw new AppError('This administrative action is only available in the workspace settings.',403);
 const evidenceId=c?.fileId||c?.values?.fileId;
 if(evidenceId){const evidence=s.data.files.find(f=>f.id===evidenceId);if(!evidence||!fileAccess(s,evidence))throw new AppError('Evidence is outside your authorized scope.',403);}
 let result;
 try{result=applyCommand(s.data,c,actorFor(s,via))}
 catch(e){throw new AppError(e instanceof Error?e.message:'This action is invalid.')}
 await save(s,operationId);
 return result;
}

/** Asks named workspace users to look at one record, by email and (if they turned it on) Telegram. */
export async function requestAttention(s:Session,recordId:string,people:string[],operationId:string,via?:string){
 let prepared;
 try{prepared=prepareAttention(s,String(recordId||''),people,via)}
 catch(e){throw new AppError(e instanceof Error?e.message:'This request is invalid.',(e as {status?:number}).status||400)}
 s.data.audit.unshift(prepared.event);
 await save(s,operationId);
 const live=s.data.mode==='live',email=live&&updatesConfigured(),telegram=live&&telegramEnabled();
 const notified=prepared.notified.map(n=>({...n,channels:[...(email?['email']:[]),...(telegram&&linkFor(s.data,n.email)?.status==='Active'?['telegram']:[])]}));
 const message=!live?'Recorded. This is the sample workspace, so no messages were sent.':notified.some(n=>n.channels.length)?'Notified '+notified.map(n=>n.name+(n.channels.length?' ('+n.channels.join(' and ')+')':' (no channel set up)')).join(', ')+'.':'Recorded, but email updates and Telegram are not set up, so nothing was sent.';
 return {message,notified,skipped:prepared.skipped};
}

export const MESSAGE_LIMITS={people:20,length:1500,perHour:60};
const CANNOT_SEND=['Disabled','General member','External signatory'];
/** Everyone the signed-in person may message, with whether they connected Telegram. */
export function messageDirectory(s:Session){
 if(CANNOT_SEND.includes(s.access.role))throw new AppError('Your role cannot send direct messages.',403);
 const me=s.user.email.toLowerCase();
 return s.members.filter(m=>m.role!=='Disabled'&&m.email.toLowerCase()!==me).map(m=>{const link=linkFor(s.data,m.email);
  return {name:m.name||m.email,email:m.email.toLowerCase(),role:m.role,telegram:link?.chatId&&link.status==='Active'?'Connected':link?.chatId?'Paused':'Not connected'};
 }).sort((a,b)=>a.name.localeCompare(b.name));
}
/**
 * Sends a direct Telegram message, written by the sender, to workspace users who
 * connected Telegram. The text and recipients are kept in the audit log; replies
 * stay in Telegram between the people themselves, the bot does not relay them.
 */
export async function sendDirectMessage(s:Session,people:string[],message:string,operationId:string,via?:string,send:typeof fetch=fetch){
 if(!telegramEnabled())throw new AppError('Telegram is not set up for this workspace.',404);
 const directory=messageDirectory(s);
 const text=String(message||'').trim();
 if(!text)throw new AppError('Write a message.');
 if(text.length>MESSAGE_LIMITS.length)throw new AppError('Keep the message under '+MESSAGE_LIMITS.length+' characters.');
 const wanted=[...new Set((Array.isArray(people)?people:[]).map(p=>String(p).trim().toLowerCase()).filter(Boolean))];
 if(!wanted.length)throw new AppError('Choose who to message.');
 if(wanted.length>MESSAGE_LIMITS.people)throw new AppError('Message up to '+MESSAGE_LIMITS.people+' people at a time.');
 const skipped:{person:string;reason:string}[]=[];const targets:typeof directory=[];
 for(const p of wanted){
  const person=directory.find(d=>d.email===p||d.name.toLowerCase()===p);
  if(!person){skipped.push({person:p,reason:'Not a workspace user you can message.'});continue;}
  if(person.telegram!=='Connected'){skipped.push({person:person.name,reason:person.telegram==='Paused'?'They paused Telegram alerts.':'They have not connected Telegram yet.'});continue;}
  if(!targets.some(t=>t.email===person.email))targets.push(person);
 }
 if(!targets.length)throw new AppError('Nobody can receive it. '+skipped.map(x=>x.person+': '+x.reason).join(' '));
 const me=s.user.email.toLowerCase(),hourAgo=Date.now()-3600000;
 const recent=s.data.audit.filter(e=>e.action==='Direct message sent'&&e.requestedBy===me&&Date.parse(e.at)>hourAgo).reduce((n,e)=>n+(e.recipients?.length||0),0);
 if(recent+targets.length>MESSAGE_LIMITS.perHour)throw new AppError('You have sent a lot of messages in the last hour. Try again later.',429);
 const sender=s.user.displayName+(via?' (via '+via+')':'');
 const sent:typeof targets=[];
 for(const t of targets){
  const link=linkFor(s.data,t.email);
  try{await telegramApi('sendMessage',{chat_id:link!.chatId,...directMessage(s.user.displayName,text)},send);sent.push(t);}
  catch{skipped.push({person:t.name,reason:'Telegram did not accept the message. They may have blocked the bot.'});}
 }
 if(!sent.length)throw new AppError('Telegram did not accept the message. '+skipped.map(x=>x.person+': '+x.reason).join(' '),502);
 // Only what was delivered is recorded, with the text, for accountability.
 s.data.audit.unshift({id:uid(),at:now(),actor:sender,action:'Direct message sent',detail:'Telegram message to '+sent.map(t=>t.name).join(', ')+': '+text,recipients:sent.map(t=>t.email),requestedBy:me});
 await save(s,operationId);
 return {message:'Sent to '+sent.map(t=>t.name).join(', ')+'.'+(skipped.length?' Not sent to '+skipped.map(x=>x.person).join(', ')+'.':''),sent:sent.map(t=>t.name),skipped};
}
