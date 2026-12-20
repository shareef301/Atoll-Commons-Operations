'use client';
import {useMemo,useState} from 'react';
import {Plus,Search,PenLine,UserX,UserCheck,ShieldCheck,LockKeyhole,Users,KeyRound,Crown,MessageSquare} from 'lucide-react';
import {useApp,PageTitle,Button,Notice,EmptyState,f} from '../ui';
import type {WorkspaceData} from '@/lib/model';

// Who can sign in, and what each login may do. Only the system owner can
// change access; the server enforces this and records every change.

export const ROLES=['System owner','Compliance secretary','Treasurer','Project lead','Project participant','Project sponsor','Continuity deputy','Approver','Auditor','Observer','ExCo member','General member','Authorized staff','Disabled'] as const;
export const ROLE_GUIDE:Record<string,string>={
 'System owner':'Everything, including access, settings and workspace records.',
 'Compliance secretary':'All records, compliance deadlines and resolutions. Cannot change access.',
 'Treasurer':'Finance, funding, assets and dues.',
 'ExCo member':'Governance, decisions, resolutions and member updates for their verified ExCo seat.',
 'Project lead':'Runs the projects or reports they are assigned to.',
 'Project participant':'Works on the projects they are assigned to.',
 'Project sponsor':'Follows and approves their assigned projects.',
 'Continuity deputy':'Steps in for an assigned project lead.',
 'Approver':'Reviews and approves assigned reports.',
 'Auditor':'Read-only access to assigned reports.',
 'Observer':'Read-only access to assigned projects.',
 'Authorized staff':'Delegated dues or communication tasks until the delegation expires.',
 'General member':'Member updates and resolutions addressed to them.',
 'Disabled':'Cannot sign in. Their records and signatures are kept.',
};
const ADMIN=['System owner','Compliance secretary'];
type Login={id?:string;email:string;name:string;role:string;projects:string;governance:number;authority_ref?:string};
const initials=(name:string)=>name.split(/[\s@.]+/).filter(Boolean).slice(0,2).map(x=>x[0]!.toUpperCase()).join('');
const roleTone=(role:string)=>role==='Disabled'?'off':ADMIN.includes(role)?'admin':role==='ExCo member'?'exco':'';

export function accessFields(data:WorkspaceData,editing=false){
 return [f('name','Display name'),f('email','Sign-in email','email',{help:editing?'Changing the email gives a different account this access.':'The email they sign in with. No invitation email is sent.'}),f('role','Role','select',{options:[...ROLES]}),
  f('committeeId','Verified ExCo appointment','select',{required:false,options:data.committee.filter(c=>c.status==='Active'&&c.memberId).map(c=>({value:c.id,label:c.title+' · '+c.person})),help:'Required for ExCo members. Links the login to the right person and seat.'}),
  f('memberId','General member profile','select',{required:false,options:data.members.filter(m=>m.status==='Active').map(m=>({value:m.id,label:m.title})),help:'For general members, the sign-in email must match this profile.'}),
  f('scope','Project or report','select',{required:false,options:[{label:'No project or report',value:''},...data.projects.map(p=>({label:p.title,value:p.id})),...data.reports.map(p=>({label:p.title,value:p.id}))],help:'Project roles and reviewers see only this project or report.'}),
  f('dues','Staff: view dues','checkbox',{required:false}),f('duesWrite','Staff: record dues','checkbox',{required:false}),f('communications','Staff: draft member updates','checkbox',{required:false}),f('expires','Staff delegation expires','date',{required:false}),
  f('governance','Governance decision-maker','checkbox',{required:false,help:'A formal appointment, separate from app access.'}),f('authorityRef','Appointment or delegation reference','textarea',{required:false})];
}

export function UsersAccess(){
 const {data,members,user,permissions,form,run,message}=useApp();
 const [query,setQuery]=useState('');const [role,setRole]=useState('');
 const canManage=!!permissions.admin;
 const logins=(members as Login[]).map(m=>({...m,email:String(m.email).toLowerCase()}));
 const scopeOf=(m:Login)=>{
  if(ADMIN.includes(m.role))return 'Whole organization';if(m.role==='Treasurer')return 'Finance';if(m.role==='Disabled')return 'No access';
  const link=data.accessLinks.find(l=>l.email===m.email);const seat=link?.committeeId&&data.committee.find(c=>c.id===link.committeeId);
  if(seat)return seat.title+' seat';
  const ids:string[]=JSON.parse(m.projects||'[]');const names=ids.map(id=>[...data.projects,...data.reports].find(p=>p.id===id)?.title).filter(Boolean);
  return names.join(', ')||(m.role==='General member'?'Member updates':'No records assigned');
 };
 const shown=useMemo(()=>{const q=query.trim().toLowerCase();return logins.filter(m=>(!role||m.role===role)&&(!q||m.name.toLowerCase().includes(q)||m.email.includes(q))).sort((a,b)=>Number(a.role==='Disabled')-Number(b.role==='Disabled')||(a.name||a.email).localeCompare(b.name||b.email));},[logins,query,role]);
 const counts={active:logins.filter(m=>m.role!=='Disabled').length,admins:logins.filter(m=>ADMIN.includes(m.role)).length,exco:logins.filter(m=>m.role==='ExCo member').length,disabled:logins.filter(m=>m.role==='Disabled').length};
 const present=ROLES.filter(r=>logins.some(m=>m.role===r));
 function edit(m?:Login){
  const link=m&&data.accessLinks.find(l=>l.email===m.email);
  form({title:m?'Edit access · '+(m.name||m.email):'Add a user',description:m?'Changes apply the next time they load the workspace.':'Give someone a login. They sign in with this email; no invitation is sent.',
   initial:m?{name:m.name,email:m.email,role:m.role,committeeId:link?.committeeId||'',memberId:link?.memberId||'',scope:JSON.parse(m.projects||'[]')[0]||'',dues:!!link?.dues,duesWrite:!!link?.duesWrite,communications:!!link?.communications,expires:link?.expires||'',governance:!!m.governance,authorityRef:m.authority_ref||''}:{role:'ExCo member'},
   fields:accessFields(data,!!m),submit:m?'Save access':'Add user',onSubmit:values=>run({type:'member_access',values:{...values,projects:values.scope?[values.scope]:[]}})});
 }
 function setDisabled(m:Login,disabled:boolean){
  if(!disabled)return edit({...m,role:''});
  form({title:'Disable '+(m.name||m.email),description:'They can no longer sign in. Their records, signatures and history are kept, and you can re-enable them later.',fields:[],submit:'Disable access',
   onSubmit:()=>run({type:'member_access',values:{name:m.name,email:m.email,role:'Disabled',projects:[]}})});
 }
 return <>
  <PageTitle eyebrow="ADMINISTRATION" title="Users & access" description="Everyone who can sign in, their role, and what they can see." action={<div className="heading-actions">{message&&<Button onClick={()=>message()}><MessageSquare size={16}/> Message people</Button>}{canManage&&<Button primary onClick={()=>edit()}><Plus size={16}/> Add user</Button>}</div>}/>
  <div className="user-stats">{[[Users,'Active logins',counts.active],[Crown,'Administrators',counts.admins],[ShieldCheck,'ExCo members',counts.exco],[UserX,'Disabled',counts.disabled]].map(([Icon,label,value]:any)=><div className="user-stat" key={label}><Icon size={18}/><div><b>{value}</b><small>{label}</small></div></div>)}</div>
  <div className="user-toolbar">
   <label className="user-search"><Search size={16}/><input type="search" placeholder="Search by name or email" aria-label="Search users" value={query} onChange={e=>setQuery(e.target.value)}/></label>
   <select className="native-field" aria-label="Filter by role" value={role} onChange={e=>setRole(e.target.value)}><option value="">All roles</option>{present.map(r=><option key={r} value={r}>{r}</option>)}</select>
  </div>
  {!canManage&&<Notice><LockKeyhole size={17}/><span>Only the system owner can change access. You can see who has access.</span></Notice>}
  <section className="user-list" aria-label="Users">
   {shown.map(m=>{const self=m.email===String(user.email||'').toLowerCase();return <div className={'user-row'+(m.role==='Disabled'?' disabled':'')} key={m.email}>
    <span className={'user-avatar '+roleTone(m.role)}>{initials(m.name||m.email)}</span>
    <div className="user-main"><b>{m.name||m.email}{self&&<em>You</em>}</b><small>{m.email}</small></div>
    <div className="user-role"><span className={'role-badge '+roleTone(m.role)}>{m.role}</span><small>{scopeOf(m)}{m.governance?<span className="user-flag"><KeyRound size={12}/> Governance authority</span>:null}</small></div>
    {(canManage||message)&&<div className="user-actions">
     {message&&!self&&m.role!=='Disabled'&&<button className="text-link" onClick={()=>message([m.email])}><MessageSquare size={14}/> Message</button>}
     {canManage&&<button className="text-link" onClick={()=>edit(m)}><PenLine size={14}/> Edit</button>}
     {canManage&&!self&&(m.role==='Disabled'?<button className="text-link" onClick={()=>setDisabled(m,false)}><UserCheck size={14}/> Re-enable</button>:<button className="text-link danger" onClick={()=>setDisabled(m,true)}><UserX size={14}/> Disable</button>)}
    </div>}
   </div>;})}
   {!shown.length&&<EmptyState title={logins.length?'No one matches this search':'No users yet'} description={logins.length?undefined:'Add the people who should sign in.'}/>}
  </section>
  <details className="panel role-guide"><summary>What each role can do</summary><dl>{ROLES.map(r=><div key={r}><dt><span className={'role-badge '+roleTone(r)}>{r}</span></dt><dd>{ROLE_GUIDE[r]}</dd></div>)}</dl></details>
 </>;
}
