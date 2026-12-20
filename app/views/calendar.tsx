'use client';
import {useState} from 'react';
import {ChevronLeft,ChevronRight,Plus,CalendarPlus,Copy,Check,MapPin,Video,Users,Clock3,Download,X,Send} from 'lucide-react';
import {Sheet,SheetContent,SheetHeader,SheetTitle,SheetDescription} from '@/components/ui/sheet';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {useApp,Button,PageTitle,Status,Notice,EmptyState,f} from '../ui';
import {calendarEvents,meetingEvent,toIcs,googleLink,attendeesOf,meetingRole,CALENDAR_KINDS,MEETING_REMINDERS,DEFAULT_REMINDERS,type CalendarEvent,type CalendarKind} from '@/lib/calendar';
import {todayMaldives} from '@/lib/governance';
import {formatDate,type Entry} from '@/lib/model';

const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const MEETING_TYPES=['Executive committee','General meeting','AGM','First general meeting','Committee meeting','Project meeting','Other'];
const monthStart=(day:string)=>day.slice(0,7)+'-01';
const addMonths=(first:string,n:number)=>{const d=new Date(first+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n,1);return d.toISOString().slice(0,10);};
const timeLabel=(e:{time?:string;endTime?:string})=>e.time?e.time+(e.endTime?'–'+e.endTime:''):'All day';
function download(name:string,body:string){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type:'text/calendar'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}

/** One calendar: meetings, tasks, project and compliance deadlines, reports and dues. */
export function CalendarPage(){
 const {data,user,permissions,route,go,form,run,members,signerDirectory,telegram}=useApp();
 const today=todayMaldives();const params=new URLSearchParams(route.split('?')[1]||'');
 const [first,setFirst]=useState(monthStart(data.mode==='sample'?'2026-09-01':today));const [chosen,setChosen]=useState('');
 const [hidden,setHidden]=useState<CalendarKind[]>([]);const [subscribe,setSubscribe]=useState(false);
 const email=String(user.email||'').toLowerCase();
 const canSchedule=!!(permissions.full||permissions.exco||permissions.governance);
 const gridStart=(()=>{const d=new Date(first+'T12:00:00Z');d.setUTCDate(1-d.getUTCDay());return d.toISOString().slice(0,10);})();
 const cells=Array.from({length:42},(_,i)=>{const d=new Date(gridStart+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10);});
 const gridEnd=cells[41]!,duesAccess=!!permissions.dues;
 const events=calendarEvents(data,{email,from:gridStart,to:gridEnd,dues:duesAccess}).filter(e=>!hidden.includes(e.kind));
 const byDay=new Map<string,CalendarEvent[]>();for(const e of events){const list=byDay.get(e.date)||[];list.push(e);byDay.set(e.date,list);}
 const month=first.slice(0,7);
 const agenda=(chosen?events.filter(e=>e.date===chosen):events.filter(e=>e.date.startsWith(month)&&e.date>=(month===today.slice(0,7)?today:month+'-01')));
 const meeting=data.meetings.find(m=>m.id===(params.get('meeting')||params.get('id')));
 // Directory of people who can be invited: workspace logins and members with an email.
 const people=(()=>{const map=new Map<string,string>();for(const p of [...(members||[]),...(signerDirectory||[])] as {email:string;name:string;role:string}[])if(p.role!=='Disabled')map.set(p.email.toLowerCase(),p.name||p.email);for(const m of data.members)if(m.email&&m.status==='Active'&&!map.has(String(m.email).toLowerCase()))map.set(String(m.email).toLowerCase(),m.title);return [...map].map(([value,name])=>({value,label:name+' · '+value})).sort((a,b)=>a.label.localeCompare(b.label));})();
 const schedule=(m?:Entry)=>form({title:m?'Edit meeting':'Schedule a meeting',description:m?'Changing the date or time asks everyone to reply again.':'Invite required and optional attendees. They see it in their calendar and can reply.',
  initial:m?{...m,meetingType:m.type,required:attendeesOf(m).filter(p=>p.required).map(p=>p.email),optional:attendeesOf(m).filter(p=>!p.required).map(p=>p.email)}:{meetingType:'Executive committee',date:chosen||today,time:'16:00',endTime:'17:00',required:[email],telegram:!!telegram,reminders:telegram?DEFAULT_REMINDERS:[]},
  fields:[f('title','Meeting title'),f('meetingType','Meeting type','select',{options:MEETING_TYPES}),f('date','Date','date'),f('time','Starts','time'),f('endTime','Ends','time',{required:false}),f('quorum','Quorum (people)','number',{required:false}),
   f('location','Place','text',{required:false,placeholder:'For example Atoll Commons office, Hulhumalé'}),f('link','Online meeting link','url',{required:false,placeholder:'https://meet.google.com/…'}),
   f('required','Required attendees','multi',{options:people}),f('optional','Optional attendees','multi',{required:false,options:people}),f('agenda','Agenda','textarea',{required:false}),
   ...(telegram||m?.telegram?[f('telegram','Telegram','checkbox',{required:false,help:'Send the invitation and reminders on Telegram to attendees who connected it'}),f('reminders','Telegram reminders','multi',{required:false,options:MEETING_REMINDERS.map(r=>({value:r.id,label:r.label}))})]:[])],
  submit:m?'Save changes':'Schedule meeting',onSubmit:v=>run({type:m?'meeting_update':'meeting_schedule',...(m?{id:m.id}:{}),...v}).then(r=>{if(!m&&r?.id)go('calendar?meeting='+r.id)})});
 const open=(e:CalendarEvent)=>e.kind==='meeting'?go('calendar?meeting='+e.recordId):go(e.link);
 return <>
  <PageTitle eyebrow="SCHEDULE / DEADLINES" title="Calendar" description="Meetings, task and project deadlines, compliance and report dates, and dues in one place." action={<div className="heading-actions"><Button onClick={()=>setSubscribe(true)}><CalendarPlus size={16}/> Add to my calendar</Button>{canSchedule&&<Button primary onClick={()=>schedule()}><Plus size={16}/> Schedule meeting</Button>}</div>}/>
  <div className="calendar-filters">{CALENDAR_KINDS.filter(k=>k.id!=='dues'||permissions.dues||data.members.some(m=>String(m.email||'').toLowerCase()===email)).map(k=><button key={k.id} className={'calendar-chip '+k.id+(hidden.includes(k.id)?' off':'')} onClick={()=>setHidden(h=>h.includes(k.id)?h.filter(x=>x!==k.id):[...h,k.id])}><i/>{k.label}</button>)}</div>
  <div className="big-calendar-layout">
   <section className="panel big-calendar">
    <div className="panel-heading"><h2>{new Date(first+'T12:00:00Z').toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})}</h2><div className="button-row"><Button small onClick={()=>{setFirst(monthStart(today));setChosen(today)}}>Today</Button><button className="icon-button" aria-label="Previous month" onClick={()=>{setFirst(addMonths(first,-1));setChosen('')}}><ChevronLeft size={19}/></button><button className="icon-button" aria-label="Next month" onClick={()=>{setFirst(addMonths(first,1));setChosen('')}}><ChevronRight size={19}/></button></div></div>
    <div className="big-calendar-grid">{WEEKDAYS.map(d=><div className="day-label" key={d}>{d}</div>)}
     {cells.map(day=>{const list=byDay.get(day)||[];return <button key={day} className={'big-day'+(day.slice(0,7)!==month?' outside':'')+(day===today?' today':'')+(day===chosen?' selected':'')} onClick={()=>setChosen(chosen===day?'':day)} aria-label={formatDate(day,true)+', '+list.length+' items'}>
      <span className="big-day-number">{Number(day.slice(8))}</span>
      {list.slice(0,3).map(e=><span key={e.uid} className={'big-event '+e.kind+(e.status==='Cancelled'?' cancelled':'')}>{e.time&&<b>{e.time}</b>}{e.title}</span>)}
      {list.length>3&&<span className="big-more">+{list.length-3} more</span>}
     </button>})}
    </div>
   </section>
   <section className="panel agenda">
    <div className="panel-heading"><h2>{chosen?formatDate(chosen,true):'Coming up'}</h2>{chosen&&<button className="text-link" onClick={()=>setChosen('')}>Show month</button>}</div>
    {agenda.length?agenda.map(e=><button key={e.uid} className={'agenda-item '+e.kind} onClick={()=>open(e)}>
     <span className="agenda-when"><b>{chosen?'':formatDate(e.date).split(' ').slice(0,2).join(' ')}</b><small>{timeLabel(e)}</small></span>
     <span className="agenda-what"><b>{e.title}</b>{e.location&&<small><MapPin size={12}/> {e.location}</small>}{!e.location&&e.detail&&<small>{e.detail.split('\n')[0]}</small>}</span>
    </button>):<EmptyState title={chosen?'Nothing on this day':'Nothing else this month'} description={canSchedule?'Schedule a meeting, or pick another day.':undefined}/>}
   </section>
  </div>
  {meeting&&<MeetingSheet meeting={meeting} onClose={()=>go('calendar')} onEdit={()=>schedule(meeting)}/>}
  <SubscribeDialog open={subscribe} onOpenChange={setSubscribe}/>
 </>;
}

function MeetingSheet({meeting:m,onClose,onEdit}:{meeting:Entry;onClose:()=>void;onEdit:()=>void}){
 const {user,permissions,run,form}=useApp();const me=meetingRole(m,String(user.email||''));
 const canManage=!!(permissions.full||permissions.exco||permissions.governance);const people=attendeesOf(m);
 const event=meetingEvent(m,String(user.email||''));
 const origin=typeof location==='undefined'?'':location.origin;
 const counts=['Accepted','Tentative','Declined','Pending'].map(r=>[r,people.filter(p=>p.response===r).length] as const);
 return <Sheet open onOpenChange={v=>{if(!v)onClose()}}><SheetContent className="record-sheet meeting-sheet"><SheetHeader><SheetTitle>{m.title}</SheetTitle><SheetDescription>{m.type} · organised by {m.organizer||m.owner}</SheetDescription></SheetHeader>
  <div className="sheet-body">
   <Status value={m.status}/>
   {m.status==='Cancelled'&&<Notice tone="amber"><X size={17}/><span>Cancelled: {m.cancelReason}</span></Notice>}
   <div className="meeting-facts">
    <div><Clock3 size={17}/><span><b>{formatDate(m.date,true)}</b><small>{timeLabel({time:m.time,endTime:m.endTime})} · Maldives time</small></span></div>
    {m.location&&<div><MapPin size={17}/><span><b>{m.location}</b></span></div>}
    {m.link&&<div><Video size={17}/><span><a className="text-link" href={m.link} target="_blank" rel="noreferrer">Join online meeting</a></span></div>}
    {m.telegram&&<div><Send size={17}/><span><b>Sent on Telegram</b><small>{(m.reminders||[]).length?'Reminders '+MEETING_REMINDERS.filter(r=>m.reminders.includes(r.id)).map(r=>r.label.replace(' before','')).join(', ')+' before':'Invitation only, no reminders'} · to attendees who connected Telegram</small></span></div>}
    <div><Users size={17}/><span><b>{people.length} invited</b><small>{counts.filter(([,n])=>n).map(([r,n])=>n+' '+r.toLowerCase()).join(' · ')}</small></span></div>
   </div>
   {me&&m.status==='Scheduled'&&<section className="panel rsvp"><b>Going? <small>{me.required?'Your attendance is required.':'You are an optional attendee.'}</small></b><div className="button-row">{(['Accepted','Tentative','Declined'] as const).map(r=><Button key={r} small primary={me.response===r} onClick={()=>r==='Declined'?form({title:'Decline · '+m.title,fields:[f('note','Note to the organiser','textarea',{required:false})],submit:'Decline',onSubmit:v=>run({type:'meeting_rsvp',id:m.id,response:r,...v})}):run({type:'meeting_rsvp',id:m.id,response:r})}>{me.response===r&&<Check size={14}/>}{r==='Accepted'?'Yes':r==='Tentative'?'Maybe':'No'}</Button>)}</div></section>}
   {event&&m.status==='Scheduled'&&<div className="button-row"><Button small onClick={()=>download(m.title.replace(/[^\w-]+/g,'-')+'.ics',toIcs([event],{name:m.title,origin}))}><Download size={14}/> Add to calendar (.ics)</Button><a className="button small" href={googleLink(event,origin)} target="_blank" rel="noreferrer"><CalendarPlus size={14}/> Google Calendar</a></div>}
   {m.agenda&&<><h3 className="spaced">Agenda</h3><p className="preserve-lines">{m.agenda}</p></>}
   <h3 className="spaced">Attendees</h3>
   <div className="attendee-list">{people.map(p=><div key={p.email} className="attendee"><span className="avatar">{p.name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</span><span><b>{p.name}</b><small>{p.required?'Required':'Optional'}{p.note?' · '+p.note:''}</small></span><Status value={p.response==='Pending'?'Awaiting reply':p.response==='Tentative'?'Maybe':p.response==='Accepted'?'Going':'Not going'}/></div>)}</div>
   {canManage&&m.status==='Scheduled'&&<div className="button-row spaced"><Button onClick={onEdit}>Edit or move</Button><Button onClick={()=>form({title:'Cancel meeting',description:'Attendees see it as cancelled in the app and in their subscribed calendars.',fields:[f('reason','Reason','textarea')],submit:'Cancel meeting',onSubmit:v=>run({type:'meeting_cancel',id:m.id,...v})})}>Cancel meeting</Button></div>}
  </div>
 </SheetContent></Sheet>;
}

function SubscribeDialog({open,onOpenChange}:{open:boolean;onOpenChange:(o:boolean)=>void}){
 const {data,request,busy}=useApp();const [url,setUrl]=useState('');const [copied,setCopied]=useState(false);
 const has=(data.calendarFeeds||[]).length>0;
 const create=async()=>{try{const b=await request('/api/calendar/feed',{action:'create'});setUrl(b.url||'');}catch{/* toast shows why */}};
 const webcal=url.replace(/^https?:/,'webcal:');
 return <Dialog open={open} onOpenChange={o=>{onOpenChange(o);if(!o){setUrl('');setCopied(false)}}}><DialogContent className="form-dialog subscribe-dialog">
  <DialogHeader><DialogTitle>Add to Apple or Google Calendar</DialogTitle><DialogDescription>Your calendar app checks this private link and keeps meetings and deadlines up to date. It shows only what you can see in Atoll Commons. Keep the link private: anyone with it can read your calendar.</DialogDescription></DialogHeader>
  {url?<>
   <div className="copy-link"><code>{url}</code><Button small onClick={async()=>{await navigator.clipboard.writeText(url);setCopied(true)}}>{copied?<Check size={14}/>:<Copy size={14}/>} {copied?'Copied':'Copy'}</Button></div>
   <div className="subscribe-options">
    <a className="button" href={webcal}><CalendarPlus size={16}/> Open in Apple Calendar</a>
    <a className="button" href={'https://calendar.google.com/calendar/r?cid='+encodeURIComponent(webcal)} target="_blank" rel="noreferrer"><CalendarPlus size={16}/> Add to Google Calendar</a>
   </div>
   <p className="quiet-note">Outlook: Add calendar → Subscribe from web, and paste the link. This link is shown only once; make a new one if you lose it.</p>
  </>:<>
   {has&&<Notice><span>You already have a calendar link. Making a new one stops the old link.</span></Notice>}
   <div className="form-actions">{has&&<Button disabled={busy} onClick={()=>request('/api/calendar/feed',{action:'revoke'}).catch(()=>{})}>Turn off my link</Button>}<Button primary disabled={busy} onClick={create}><CalendarPlus size={16}/> {has?'Make a new link':'Make my calendar link'}</Button></div>
  </>}
 </DialogContent></Dialog>;
}
