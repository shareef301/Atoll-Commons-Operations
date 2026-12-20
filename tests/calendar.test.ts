import test from 'node:test';
import assert from 'node:assert/strict';
import {seedData} from '../lib/model.ts';
import {applyCommand,type Actor} from '../lib/domain.ts';
import {projectWorkspace,type AccessSession} from '../lib/access.ts';
import {calendarEvents,toIcs,googleLink,utcStamp,meetingEvent} from '../lib/calendar.ts';

const directory=[{email:'vp@example.test',name:'Azzam Rafeeq',role:'ExCo member'},{email:'lead@example.test',name:'Project Lead',role:'Project lead'},{email:'member@example.test',name:'Aisha Member',role:'General member'}];
const exco:Actor={name:'Azzam Rafeeq',email:'vp@example.test',role:'ExCo member',governance:false,projects:[],signerDirectory:directory};
const lead:Actor={...exco,name:'Project Lead',email:'lead@example.test',role:'Project lead'};
const member:Actor={...exco,name:'Aisha Member',email:'member@example.test',role:'General member'};
const schedule=(d:ReturnType<typeof seedData>,values:Record<string,unknown>={})=>applyCommand(d,{title:'ExCo monthly meeting',meetingType:'Executive committee',date:'2026-12-28',time:'16:00',endTime:'17:30',location:'Office',required:['vp@example.test','lead@example.test'],optional:['member@example.test'],agenda:'1. Budget',...values,...{type:'meeting_schedule'}},exco).id!;
const view=(d:ReturnType<typeof seedData>,a:Actor)=>projectWorkspace({data:d,revision:1,access:{name:a.name,email:a.email,role:a.role,governance:0,projects:'[]'},user:{email:a.email,displayName:a.name},members:[]} as AccessSession);

test('ExCo schedules a meeting with required and optional attendees, who reply',()=>{
 const d=seedData();const id=schedule(d);const m=d.meetings.find(x=>x.id===id)!;
 assert.deepEqual(m.people.map((p:{email:string;required:boolean;response:string})=>[p.email,p.required,p.response]),[['vp@example.test',true,'Pending'],['lead@example.test',true,'Pending'],['member@example.test',false,'Pending']]);
 assert.throws(()=>applyCommand(d,{type:'meeting_schedule',title:'x',date:'2026-12-28',time:'16:00',location:'x',required:['vp@example.test']},lead),/Only ExCo/);
 assert.throws(()=>schedule(d,{required:[]}),/at least one required/);
 assert.throws(()=>schedule(d,{endTime:'15:00'}),/after the start/);
 assert.throws(()=>schedule(d,{location:'',link:'http://insecure'}),/https/);
 // A general member who is invited can reply.
 applyCommand(d,{type:'meeting_rsvp',id,response:'Tentative'},member);
 assert.equal(m.people[2].response,'Tentative');
 assert.throws(()=>applyCommand(d,{type:'meeting_rsvp',id,response:'Accepted'},{...member,email:'other@example.test'}),/not invited/);
 // Moving the meeting asks everyone again.
 applyCommand(d,{type:'meeting_update',id,date:'2026-12-29'},exco);assert.equal(m.people[2].response,'Pending');assert.equal(m.date,'2026-12-29');
 applyCommand(d,{type:'meeting_cancel',id,reason:'Quorum not available'},exco);assert.equal(m.status,'Cancelled');
 assert.throws(()=>applyCommand(d,{type:'meeting_rsvp',id,response:'Accepted'},member),/no longer open/);
});

test('invited people see their meetings without minutes; others do not',()=>{
 const d=seedData();const id=schedule(d);d.meetings.find(x=>x.id===id)!.minutes='Private minutes';
 const mine=view(d,member).data.meetings;assert.deepEqual(mine.map(m=>m.id),[id]);assert.equal(mine[0].minutes,undefined);
 assert.deepEqual(view(d,{...member,email:'stranger@example.test'}).data.meetings,[]);
});

test('the calendar combines meetings, tasks, projects, compliance and dues',()=>{
 const d=seedData();schedule(d,{date:'2026-09-20'});
 d.members.push({id:'mx',title:'Aisha Member',status:'Active',email:'member@example.test'});
 const all=calendarEvents(d,{email:'vp@example.test',from:'2026-09-01',to:'2026-12-31',dues:true});
 const kinds=new Set(all.map(e=>e.kind));for(const k of ['meeting','milestone','project','obligation','dues'])assert.ok(kinds.has(k as never),k);
 assert.ok(all.some(e=>e.kind==='dues'&&e.date==='2026-10-05'),'standard dues fall on the 5th');
 const own=calendarEvents(d,{email:'member@example.test',from:'2026-10-01',to:'2026-10-31'});
 assert.ok(own.some(e=>e.title==='Your dues due: Standard monthly dues'),'a member sees their own dues date');
 assert.ok(!calendarEvents(d,{email:'nobody@example.test',from:'2026-10-01',to:'2026-10-31'}).some(e=>e.kind==='dues'));
});

test('calendar files and links use Maldives time converted to UTC',()=>{
 assert.equal(utcStamp('2026-12-28','16:00'),'20261228T110000Z');
 const d=seedData();const id=schedule(d,{title:'Budget, review; and plan'});const e=meetingEvent(d.meetings.find(m=>m.id===id)!,'member@example.test');
 const ics=toIcs([e],{name:'Test',origin:'https://ops.example.test',stamp:new Date('2026-12-20T00:00:00Z')});
 assert.match(ics,/BEGIN:VCALENDAR\r\n/);assert.match(ics,/DTSTART:20261228T110000Z\r\nDTEND:20261228T123000Z/);
 assert.match(ics,/SUMMARY:Budget\\, review\\; and plan/);assert.match(ics,/Optional · your reply: Pending/);
 assert.ok(ics.split('\r\n').every(l=>l.length<=75),'long lines are folded');
 assert.match(googleLink(e,'https://ops.example.test'),/dates=20261228T110000Z%2F20261228T123000Z/);
});
