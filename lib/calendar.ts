import type {WorkspaceData,Entry} from './model.ts';
import {duesPlans,planState,planCovers} from './dues.ts';

// One calendar for the organization: meetings, project and task deadlines,
// compliance and report due dates, and dues. It is always built from a
// person's own access-checked view, so it never shows more than the app does.

export type CalendarKind='meeting'|'milestone'|'project'|'obligation'|'report'|'dues';
export type CalendarEvent={uid:string;kind:CalendarKind;title:string;date:string;time?:string;endTime?:string;location?:string;detail?:string;link:string;status?:string;recordId?:string};
export const CALENDAR_KINDS:{id:CalendarKind;label:string}[]=[
 {id:'meeting',label:'Meetings'},{id:'milestone',label:'Tasks & milestones'},{id:'project',label:'Project deadlines'},
 {id:'obligation',label:'Compliance'},{id:'report',label:'Reports'},{id:'dues',label:'Dues'},
];
const DONE=['Closed','Filed','Accepted','Completed'];
const monthIndex=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5,7))-1;
const monthOf=(i:number)=>Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0');
const inRange=(date:unknown,from:string,to:string)=>typeof date==='string'&&date>=from&&date<=to;

export function attendeesOf(m:Entry):{email:string;name:string;required:boolean;response:string;respondedAt?:string;note?:string}[]{return Array.isArray(m.people)?m.people:[];}
/** Reminder choices for a meeting sent on Telegram. */
export const MEETING_REMINDERS=[
 {id:'1w',label:'1 week before',minutes:7*24*60},{id:'1d',label:'1 day before',minutes:24*60},
 {id:'1h',label:'1 hour before',minutes:60},{id:'15m',label:'15 minutes before',minutes:15},
] as const;
export const DEFAULT_REMINDERS=['1d','1h'];
/** Meeting times are Maldives time (UTC+5, no daylight saving). */
export const meetingStart=(m:Entry)=>Date.parse(m.date+'T'+(m.time||'00:00')+':00+05:00');
/** "Fri 18 Sep 2026, 16:00–17:30 Maldives time" */
export function meetingWhen(m:Entry){
 const day=new Date(m.date+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 return day+(m.time?', '+m.time+(m.endTime?'–'+m.endTime:'')+' Maldives time':'');
}
export function meetingRole(m:Entry,email:string){const me=email.toLowerCase();return attendeesOf(m).find(p=>p.email===me);}

/** One meeting as a calendar event, with the person's own reply. */
export function meetingEvent(m:Entry,email:string):CalendarEvent{
 const mine=meetingRole(m,email);
 return {uid:'meeting-'+m.id,kind:'meeting',title:(m.status==='Cancelled'?'Cancelled: ':'')+m.title,date:m.date,time:m.time||undefined,endTime:m.endTime||undefined,location:[m.location,m.link].filter(Boolean).join(' · ')||undefined,
  detail:[m.type,mine?(mine.required?'Required':'Optional')+' · your reply: '+mine.response:'',m.agenda?'Agenda: '+String(m.agenda).slice(0,400):''].filter(Boolean).join('\n'),link:'calendar?meeting='+m.id,status:m.status,recordId:m.id};
}
export function calendarEvents(d:WorkspaceData,{email,from,to,dues=false}:{email:string;from:string;to:string;dues?:boolean}):CalendarEvent[]{
 const out:CalendarEvent[]=[];const me=email.toLowerCase();
 for(const m of d.meetings||[])if(inRange(m.date,from,to))out.push(meetingEvent(m,me));
 for(const t of d.milestones||[]){
  if(t.status==='Accepted'||!inRange(t.due,from,to))continue;
  out.push({uid:'milestone-'+t.id,kind:'milestone',title:'Due: '+t.title,date:t.due,detail:'Owner '+(t.owner||'—')+' · '+t.status,link:'project/'+t.projectId+'?view=active&milestone='+t.id,status:t.status,recordId:t.id});
  if(t.status==='Submitted for review'&&inRange(t.reviewDue,from,to))out.push({uid:'review-'+t.id,kind:'milestone',title:'Review due: '+t.title,date:t.reviewDue,detail:'Reviewer '+(t.reviewer||'—'),link:'project/'+t.projectId+'?view=active&milestone='+t.id,recordId:t.id});
 }
 for(const p of d.projects||[]){
  if(DONE.includes(p.status))continue;
  if(inRange(p.due,from,to))out.push({uid:'project-'+p.id,kind:'project',title:'Project delivery: '+p.title,date:p.due,detail:'Lead '+(p.owner||'—')+' · '+p.status,link:'project/'+p.id,status:p.status,recordId:p.id});
  if(p.status==='Approved'&&inRange(p.start,from,to))out.push({uid:'project-start-'+p.id,kind:'project',title:'Project starts: '+p.title,date:p.start,link:'project/'+p.id,recordId:p.id});
 }
 for(const o of d.obligations||[]){
  if(DONE.includes(o.status)||!inRange(o.due,from,to))continue;
  out.push({uid:'obligation-'+o.id,kind:'obligation',title:o.title,date:o.due,detail:(o.authority||'')+' · '+(o.owner||''),link:'compliance',status:o.status,recordId:o.id});
 }
 for(const r of d.reports||[]){
  if(['Filed','Exported'].includes(r.status)||!inRange(r.due,from,to))continue;
  out.push({uid:'report-'+r.id,kind:'report',title:'Report due: '+r.title,date:r.due,detail:r.authority,link:'report/'+r.id,status:r.status,recordId:r.id});
 }
 // Dues: the due day of each billing month. Dues staff see every plan; a member sees the plans that apply to them.
 const self=(d.members||[]).find(m=>String(m.email||'').toLowerCase()===me&&m.status==='Active');
 if(dues||self){
  for(let i=monthIndex(from);i<=monthIndex(to);i++){
   const month=monthOf(i);
   for(const p of duesPlans(d)){
    if(planState(p,month)!=='Active')continue;
    const step=p.frequency==='Yearly'?12:p.frequency==='Quarterly'?3:1;if((i-monthIndex(p.effectiveFrom))%step!==0)continue;
    const mine=self&&planCovers(d,p,self.id,month);if(!dues&&!mine)continue;
    const date=month+'-'+String(p.dueDay||5).padStart(2,'0');if(!inRange(date,from,to))continue;
    const amount=p.currency+' '+(Number(p.amountCents)/100).toLocaleString('en-US',{maximumFractionDigits:2});
    out.push({uid:'dues-'+p.id+'-'+month,kind:'dues',title:(mine&&!dues?'Your dues due: ':'Dues due: ')+p.title,date,detail:amount+' '+String(p.frequency).toLowerCase(),link:dues?'dues':'dashboard'});
   }
  }
 }
 return out.sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'99').localeCompare(b.time||'99'));
}

// ---------- iCalendar (Apple, Google and Outlook) ----------
const esc=(s:string)=>s.replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/([,;])/g,'\\$1');
/** Lines longer than 75 octets are folded, as the format requires. */
function fold(line:string){const out:string[]=[];let rest=line;while(rest.length>73){out.push(rest.slice(0,73));rest=' '+rest.slice(73);}out.push(rest);return out.join('\r\n');}
/** Maldives time is UTC+5 all year, so a local time converts to UTC without a time zone table. */
export function utcStamp(date:string,time:string){const [h,m]=time.split(':').map(Number);const t=Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-1,Number(date.slice(8,10)),h-5,m||0);return new Date(t).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');}
const nextDay=(date:string)=>{const t=new Date(date+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+1);return t.toISOString().slice(0,10).replace(/-/g,'');};
function endTime(e:CalendarEvent){if(e.endTime&&e.endTime>(e.time||''))return e.endTime;const [h,m]=(e.time||'09:00').split(':').map(Number);const end=Math.min(h*60+(m||0)+60,23*60+59);return String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');}
export function toIcs(events:CalendarEvent[],{name,origin,stamp=new Date()}:{name:string;origin:string;stamp?:Date}){
 const now=stamp.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Atoll Commons//Operations//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:'+esc(name),'X-WR-TIMEZONE:Indian/Maldives','REFRESH-INTERVAL;VALUE=DURATION:PT1H','X-PUBLISHED-TTL:PT1H'];
 for(const e of events){
  const url=origin+'/#'+e.link;
  lines.push('BEGIN:VEVENT','UID:'+e.uid+'@atollcommons','DTSTAMP:'+now);
  if(e.time)lines.push('DTSTART:'+utcStamp(e.date,e.time),'DTEND:'+utcStamp(e.date,endTime(e)));
  else lines.push('DTSTART;VALUE=DATE:'+e.date.replace(/-/g,''),'DTEND;VALUE=DATE:'+nextDay(e.date));
  lines.push('SUMMARY:'+esc(e.title));
  if(e.location)lines.push('LOCATION:'+esc(e.location));
  lines.push('DESCRIPTION:'+esc([e.detail,'Open in Atoll Commons: '+origin+'/#'+e.link].filter(Boolean).join('\n')),'URL:'+url);
  if(e.status==='Cancelled')lines.push('STATUS:CANCELLED');
  lines.push('END:VEVENT');
 }
 lines.push('END:VCALENDAR');
 return lines.map(fold).join('\r\n')+'\r\n';
}
/** A Google Calendar "add event" link for one event. */
export function googleLink(e:CalendarEvent,origin:string){
 const dates=e.time?utcStamp(e.date,e.time)+'/'+utcStamp(e.date,endTime(e)):e.date.replace(/-/g,'')+'/'+nextDay(e.date);
 const q=new URLSearchParams({action:'TEMPLATE',text:e.title,dates,details:[e.detail,origin+'/#'+e.link].filter(Boolean).join('\n'),...(e.location?{location:e.location}:{})});
 return 'https://calendar.google.com/calendar/render?'+q.toString();
}
