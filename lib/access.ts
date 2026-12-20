import {seedData,normalizeWorkspace,type WorkspaceData} from './model.ts';
import {governancePermissions,publicMemberUpdates} from './governance.ts';
import {isResolutionManager,visibleResolutions,resolutionFileAccess} from './resolutions.ts';
/** Every role a workspace login can hold. */
export const ACCESS_ROLES=['System owner','Compliance secretary','Treasurer','Project lead','Project participant','Project sponsor','Continuity deputy','Approver','Auditor','Observer','ExCo member','General member','Authorized staff','Disabled'] as const;
export type AccessSession={data:WorkspaceData;revision:number;access:{name:string;email:string;role:string;projects:string;governance:number};user:{displayName:string;email:string};members:any[]};
export const governanceAccess=(s:AccessSession)=>governancePermissions(s.data,{name:s.access.name,role:s.access.role,email:s.user.email});
export const fullAccess=(s:AccessSession)=>s.access.role==='System owner'||s.access.role==='Compliance secretary';
export const projectAccess=(s:AccessSession,id:string)=>fullAccess(s)||JSON.parse(s.access.projects).includes(id);
export function canCollection(s:AccessSession,c:string,write=false){if(['General member','Disabled'].includes(s.access.role))return false;if(fullAccess(s))return true;if(['Project lead','Project participant','Project sponsor','Continuity deputy'].includes(s.access.role))return ['projects','milestones','activities','cases','files'].includes(c);if(s.access.role==='Treasurer')return ['transactions','donations','assets','reports','files'].includes(c);if(['Auditor','Approver','Observer'].includes(s.access.role))return !write&&['projects','milestones','activities','reports','files','obligations'].includes(c);return false}
const resolutionActor=(s:AccessSession)=>({name:s.access.name,role:s.access.role,email:s.user.email});
export function fileAccess(s:AccessSession,f:any,write=false){if(s.access.role==='Disabled')return false;
 // An expense claim receipt: anyone may add one; whoever attached it, the claimant and finance may read it.
 if(f.scope==='claim'){if(write)return !f.projectId;const me=s.user.email.toLowerCase();if(String(f.owner||'').toLowerCase()===me||fullAccess(s)||s.access.role==='Treasurer')return true;
  // A receipt someone else attached to a claim made on your behalf.
  if(s.access.role!=='Disabled'&&(s.data.claims||[]).some(c=>c.fileId===f.id&&String(c.claimantEmail||'').toLowerCase()===me))return true;}
 // Signature images are never downloadable; resolution PDFs follow the resolution's own audience.
 if(f.scope==='signature'||String(f.scope||'').startsWith('resolution:'))return !write&&resolutionFileAccess(s.data,resolutionActor(s),f);
 if(s.access.role==='General member')return false;const p=governanceAccess(s);if(f.scope==='dues')return write?p.duesWrite:p.dues;if(f.scope==='exco')return p.governance;if(p.exco&&['governance','compliance','organization'].includes(f.scope)&&!f.projectId)return true;if(fullAccess(s))return true;if(f.projectId)return projectAccess(s,f.projectId)&&(!write||['Project lead','Project participant','Project sponsor','Continuity deputy'].includes(s.access.role));if(s.access.role==='Treasurer'&&f.scope==='finance')return true;const scope=JSON.parse(s.access.projects);if(f.scope?.startsWith('report:')&&scope.includes(f.scope.slice(7)))return !write||s.access.role==='Approver';if(!write&&['Approver','Auditor','Observer'].includes(s.access.role))return s.data.reports.some(r=>scope.includes(r.id)&&(r.exportId===f.id||r.approvals?.some((a:any)=>a.fileId===f.id)||r.versions?.some((v:any)=>v.exportId===f.id||v.snapshot.approvals?.some((a:any)=>a.fileId===f.id)||v.snapshot.acceptedResults?.some((m:any)=>m.fileId===f.id)||v.snapshot.transactions?.some((t:any)=>t.fileId===f.id))));return false}
export function projectWorkspace(s:AccessSession){let d=structuredClone(normalizeWorkspace(s.data)),p=governanceAccess(s);
 if(!fullAccess(s)){
  for(const key of Object.keys(d)){if(Array.isArray((d as any)[key])&&!canCollection(s,key))(d as any)[key]=[];}
  d.projects=d.projects.filter(x=>projectAccess(s,x.id));d.milestones=d.milestones.filter(x=>projectAccess(s,x.projectId));d.activities=d.activities.filter(x=>projectAccess(s,x.projectId));d.cases=d.cases.filter(x=>projectAccess(s,x.projectId));d.files=s.data.files.filter(f=>fileAccess(s,f));d.audit=[];
  if(['Auditor','Approver','Observer'].includes(s.access.role)){d.reports=d.reports.filter(r=>JSON.parse(s.access.projects).includes(r.id));d.obligations=[];}
 }
 // Private workflow fields have their own grants, independent of legacy broad roles.
 d.duesAccounts=p.dues?structuredClone(s.data.duesAccounts):[];d.duesPlans=p.dues?structuredClone(s.data.duesPlans||[]):[];d.duesPayments=p.dues?structuredClone(s.data.duesPayments):[];
 d.decisions=p.governance?structuredClone(s.data.decisions):[];
 d.communications=p.communications?structuredClone(s.data.communications):publicMemberUpdates(s.data,s.user.email);
 d.governanceSettings=p.communications||p.admin?structuredClone(s.data.governanceSettings):[];
 d.accessLinks=p.admin||p.exco?structuredClone(s.data.accessLinks):[];
 // Operational deliveries may refer to records outside the reader's permissions.
 d.mailOutbox=p.governance?structuredClone(s.data.mailOutbox.filter(j=>j.kind!=='update')):[];
 d.files=d.files.filter(f=>fileAccess(s,f));
 d.audit=d.audit.filter(h=>h.privacy==='dues'?p.dues:h.privacy==='exco'?p.governance:true);
 if(p.exco){for(const key of ['members','committee','meetings','obligations','submissions','rules'] as const)d[key]=structuredClone(s.data[key]);}
 if(p.dues&&!fullAccess(s)&&!p.exco)d.members=s.data.members.map(m=>({id:m.id,title:m.title,status:m.status,departedAt:m.departedAt}));
 if(p.duesWrite&&!fullAccess(s)&&s.access.role!=='Treasurer')d.transactions=s.data.transactions.filter(t=>t.type==='Income'&&t.status==='Reconciled').map(t=>({id:t.id,title:t.title,status:t.status,type:t.type,amount:t.amount,date:t.date}));
 if(p.communications&&!p.exco&&!fullAccess(s))d.members=s.data.members.map(m=>({id:m.id,title:m.title,status:m.status,email:m.email}));
 if(p.memberOnly||p.disabled){
  // An allowlisted projection prevents future JSON fields, notes, identities or exports leaking.
  const updates=d.communications;d=seedData();d.mode=s.data.mode;for(const key of Object.keys(d))if(Array.isArray((d as any)[key]))(d as any)[key]=[];d.communications=updates;
  const o=s.data.organization;d.organization={name:o.name,dhivehi:o.dhivehi,registration:o.registration,registeredAt:o.registeredAt,year:o.year,mira:'',address:o.address,timezone:o.timezone,email:o.email,website:o.website};
 }
 // Resolutions: managers see all; signers see only sent resolutions addressed to them.
 const resolutionManager=isResolutionManager(s.data,resolutionActor(s));
 d.resolutions=visibleResolutions(s.data,resolutionActor(s));
 d.letterheads=resolutionManager?structuredClone(s.data.letterheads||[]):[];
 d.committees=resolutionManager?structuredClone(s.data.committees||[]):[];
 // Each person sees only their own saved signature.
 d.savedSignatures=(s.data.savedSignatures||[]).filter(x=>x.email===s.user.email.toLowerCase()&&s.access.role!=='Disabled').map(x=>({...x}));
 // Signing delegations: each person sees those they gave or received; full access sees all.
 d.signingDelegations=s.access.role==='Disabled'?[]:(s.data.signingDelegations||[]).filter(x=>fullAccess(s)||x.principalEmail===s.user.email.toLowerCase()||x.delegateEmail===s.user.email.toLowerCase()).map(x=>({...x}));
 // Meetings: invited people see the meetings they are invited to, without minutes.
 if(!fullAccess(s)&&!p.exco&&s.access.role!=='Disabled'){
  const me=s.user.email.toLowerCase();
  d.meetings=s.data.meetings.filter(m=>Array.isArray(m.people)&&m.people.some((x:{email:string})=>x.email===me)).map(m=>({id:m.id,title:m.title,type:m.type,date:m.date,time:m.time,endTime:m.endTime,location:m.location,link:m.link,agenda:m.agenda,status:m.status,people:m.people,organizer:m.organizer,owner:m.owner,cancelReason:m.cancelReason}));
 }
 // A calendar link's secret is never returned; only whether one exists.
 d.calendarFeeds=(s.data.calendarFeeds||[]).filter(x=>x.email===s.user.email.toLowerCase()).map(x=>({id:x.id,title:'Calendar link',status:'Active',email:x.email,createdAt:x.createdAt}));
 // Telegram chat links are managed only on the person's own account page.
 d.telegramLinks=[];
 // A queued signature email's payload holds the signer's personal link.
 d.mailOutbox=d.mailOutbox.map(j=>{if(j.kind!=='signature')return j;const copy={...j};delete copy.payload;delete copy.linkNonce;return copy;});
 const resolutionFiles=s.data.files.filter(f=>String(f.scope||'').startsWith('resolution:')&&fileAccess(s,f));
 d.files=[...d.files.filter(f=>!String(f.scope||'').startsWith('resolution:')&&f.scope!=='signature'),...resolutionFiles];
 const signerDirectory=resolutionManager?s.members.filter((m:any)=>m.role!=='Disabled').map((m:any)=>({email:m.email,name:m.name,role:m.role})):[];
 // Expense claims: finance sees every claim; everyone else only their own.
 const financeView=fullAccess(s)||s.access.role==='Treasurer',me=s.user.email.toLowerCase();
 const claimReviewers=(s.members||[]).filter((m:any)=>['System owner','Compliance secretary','Treasurer'].includes(m.role)).map((m:any)=>({email:String(m.email).toLowerCase(),name:String(m.name||m.email),role:String(m.role)}));
 d.claims=s.access.role==='Disabled'?[]:(s.data.claims||[]).filter(c=>financeView||String(c.claimantEmail||'').toLowerCase()===me||String(c.submittedBy?.email||'').toLowerCase()===me).map(c=>{
  const t=c.transactionId?s.data.transactions.find(x=>x.id===c.transactionId):undefined;
  // Who a waiting claim is with: the people allowed to review it (names and roles only), never its claimant or submitter.
  const waitingOn=c.status==='Submitted'?claimReviewers.filter(m=>![c.claimantEmail,c.submittedBy?.email].map(x=>String(x||'').toLowerCase()).includes(m.email)).map(m=>({name:m.name,role:m.role})):undefined;
  return t?{...c,waitingOn,reimbursement:t.reimbursement,reimbursedAt:t.reimbursedAt||null,reimbursementRef:t.reimbursementRef||'',reimbursementNote:t.reimbursementNote||''}:{...c,waitingOn};
 });
 const claimFiles=s.data.files.filter(f=>f.scope==='claim'&&fileAccess(s,f));
 d.files=[...d.files.filter(f=>f.scope!=='claim'),...claimFiles];
 delete (d as any).operations;
 delete (d as WorkspaceData & {mailRevision?:unknown}).mailRevision;
 return {data:d,revision:s.revision,user:{name:s.user.displayName,email:s.user.email,role:s.access.role,governance:!!s.access.governance},members:fullAccess(s)?s.members:[],signerDirectory,
  // Colleagues with a login, by name and email only: for choosing who signs for you or who paid an expense.
  people:s.access.role==='Disabled'?[]:s.members.filter((m:any)=>m.role!=='Disabled').map((m:any)=>({email:String(m.email).toLowerCase(),name:m.name||m.email})),permissions:{full:fullAccess(s),finance:fullAccess(s)||s.access.role==='Treasurer',...p,resolutions:resolutionManager,mailConfigured:false}};
}
