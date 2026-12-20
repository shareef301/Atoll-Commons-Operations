import {uid,now,type WorkspaceData,type Entry} from './model.ts';
import type {Actor} from './domain.ts';
import {attendeesOf,MEETING_REMINDERS} from './calendar.ts';

// Meetings with required and optional attendees, each of whom can reply.
// Scheduling is for the system owner, compliance secretary and ExCo.
const fail=(m:string):never=>{throw new Error(m)};
const check=(c:unknown,m:string)=>{if(!c)fail(m)};
const text=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
const DAY=/^\d{4}-\d{2}-\d{2}$/,TIME=/^([01]\d|2[0-3]):[0-5]\d$/;
const MEETING_TYPES=['Executive committee','General meeting','AGM','First general meeting','Committee meeting','Project meeting','Other'];
const RESPONSES=['Accepted','Tentative','Declined'];
export const canSchedule=(a:Actor)=>['System owner','Compliance secretary','ExCo member'].includes(a.role)||!!a.governance;

type Attendee={email:string;name:string;required:boolean;response:string;respondedAt?:string};
function people(d:WorkspaceData,a:Actor,required:unknown,optional:unknown,previous:Attendee[]=[]){
 const directory=new Map<string,string>();
 for(const p of a.signerDirectory||[])if(p.role!=='Disabled')directory.set(p.email.toLowerCase(),p.name||p.email);
 for(const m of d.members||[])if(m.email&&m.status==='Active'&&!directory.has(String(m.email).toLowerCase()))directory.set(String(m.email).toLowerCase(),m.title);
 const list=(v:unknown)=>[...new Set((Array.isArray(v)?v:[]).map(x=>String(x).trim().toLowerCase()).filter(Boolean))];
 const req=list(required),opt=list(optional).filter(e=>!req.includes(e));
 check(req.length>0,'Add at least one required attendee.');check(req.length+opt.length<=200,'Invite up to 200 people.');
 return [...req.map(e=>[e,true] as const),...opt.map(e=>[e,false] as const)].map(([email,isRequired])=>{
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),email+' is not an email address.');
  const before=previous.find(p=>p.email===email);
  return {email,name:directory.get(email)||before?.name||email,required:isRequired,response:before?.response||'Pending',...(before?.respondedAt?{respondedAt:before.respondedAt}:{})};
 });
}
function details(c:Record<string,unknown>){
 const date=text(c.date,10);check(DAY.test(date),'Choose the meeting date.');
 const time=text(c.time,5);check(TIME.test(time),'Choose a start time.');
 const endTime=text(c.endTime,5);check(!endTime||(TIME.test(endTime)&&endTime>time),'The end time must be after the start time.');
 const link=text(c.link,500);check(!link||link.startsWith('https://'),'The online meeting link must start with https://.');
 const location=text(c.location,250);check(location||link,'Add a place or an online meeting link.');
 // "type" names the command, so the kind of meeting arrives as meetingType.
 const type=text(c.meetingType,60)||'Other';check(MEETING_TYPES.includes(type),'Choose a meeting type.');
 const quorum=Number(c.quorum||0);check(Number.isInteger(quorum)&&quorum>=0,'Quorum must be a whole number.');
 return {date,time,endTime,link,location,type,quorum,agenda:text(c.agenda,20000)};
}
/** Whether invitations and reminders also go out on Telegram, and when. */
function telegram(c:Record<string,unknown>,m?:Entry){
 const on=c.telegram===undefined?!!m?.telegram:c.telegram===true||c.telegram==='true';
 const known=MEETING_REMINDERS.map(r=>r.id as string);
 const reminders=c.reminders===undefined?(Array.isArray(m?.reminders)?m!.reminders:[]):[...new Set((Array.isArray(c.reminders)?c.reminders:[]).map(String).filter(x=>known.includes(x)))];
 return {telegram:on,reminders:on?reminders:[]};
}
function log(d:WorkspaceData,a:Actor,m:Entry,action:string,detail=m.title){const e={id:uid(),at:now(),actor:a.name,action,detail,recordId:m.id};d.audit.unshift(e);(m.history??=[]).push(e);}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- commands arrive as parsed JSON, checked field by field
export function applyMeetingCommand(d:WorkspaceData,c:any,a:Actor):{message:string;id?:string}|undefined{
 if(!['meeting_schedule','meeting_update','meeting_cancel','meeting_rsvp'].includes(c?.type))return;
 check(a.role!=='Disabled','Your access is disabled.');
 if(c.type==='meeting_rsvp'){
  const m=d.meetings.find(x=>x.id===c.id);check(m,'Meeting not found.');
  const me=attendeesOf(m!).find(p=>p.email===a.email.toLowerCase());check(me,'You are not invited to this meeting.');
  check(m!.status==='Scheduled','This meeting is no longer open for replies.');
  const response=String(c.response||'');check(RESPONSES.includes(response),'Reply accepted, tentative or declined.');
  Object.assign(me!,{response,respondedAt:now(),note:text(c.note,500)});
  log(d,a,m!,'Meeting reply',me!.name+' · '+response);return {message:'Reply saved: '+response.toLowerCase()+'.'};
 }
 check(canSchedule(a),'Only ExCo, the compliance secretary or the system owner can schedule meetings.');
 if(c.type==='meeting_schedule'){
  const m:Entry={id:uid(),title:text(c.title,250)||fail('Meeting title is required.'),status:'Scheduled',...details(c),...telegram(c),scheduledAt:now(),people:people(d,a,c.required,c.optional),owner:a.email.toLowerCase(),organizer:a.name,minutes:'',resolution:'',createdAt:now()};
  // Older screens read a plain attendee list.
  m.attendees=attendeesOf(m).map(p=>p.name+(p.required?'':' (optional)')).join('\n');
  d.meetings.push(m);log(d,a,m,'Meeting scheduled',m.title+' · '+m.date+' '+m.time);
  return {message:'Meeting scheduled for '+m.date+' at '+m.time+'.',id:m.id};
 }
 const m=d.meetings.find(x=>x.id===c.id);check(m,'Meeting not found.');
 check(m!.status==='Scheduled','Only a scheduled meeting can be changed.');
 if(c.type==='meeting_cancel'){
  Object.assign(m!,{status:'Cancelled',cancelledAt:now(),cancelReason:text(c.reason,1000)||fail('Say why the meeting is cancelled.')});
  log(d,a,m!,'Meeting cancelled',m!.title+' · '+m!.cancelReason);return {message:'Meeting cancelled.'};
 }
 const before=details({...m,meetingType:m!.type});const next=details({...m,meetingType:m!.type,...c});
 const moved=before.date!==next.date||before.time!==next.time;
 Object.assign(m!,{title:text(c.title,250)||m!.title,...next,...telegram(c,m),...(moved?{scheduledAt:now(),movedAt:now()}:{}),people:people(d,a,c.required??attendeesOf(m!).filter(p=>p.required).map(p=>p.email),c.optional??attendeesOf(m!).filter(p=>!p.required).map(p=>p.email),attendeesOf(m!))});
 // A new date or time asks everyone to reply again.
 if(moved)for(const p of attendeesOf(m!)){p.response='Pending';delete (p as Attendee).respondedAt;}
 m!.attendees=attendeesOf(m!).map(p=>p.name+(p.required?'':' (optional)')).join('\n');
 log(d,a,m!,'Meeting updated',m!.title+(moved?' · moved to '+m!.date+' '+m!.time:''));
 return {message:moved?'Meeting moved. Attendees are asked to reply again.':'Meeting updated.'};
}
