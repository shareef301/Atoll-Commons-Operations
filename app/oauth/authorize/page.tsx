import Link from 'next/link';
import {notFound,redirect} from 'next/navigation';
import {Bot,LockKeyhole,ShieldCheck,TriangleAlert} from 'lucide-react';
import {getUser} from '@/app/auth';
import {membership} from '@/server/records.mjs';
import {mcpEnabled,validateAuthorizeRequest,canonicalAuthorizeQuery,type AuthorizeRequest} from '@/server/oauth';
export const dynamic='force-dynamic';

export default async function Authorize({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 if(!mcpEnabled())notFound();
 const params=await searchParams;
 let req:AuthorizeRequest|undefined,problem='',back='';
 try{req=await validateAuthorizeRequest(params)}
 catch(e){problem=e instanceof Error?e.message:'This connection request is invalid.';back=(e as {redirect?:string}).redirect||'';}
 if(back)redirect(back);
 const user=req?await getUser():null;
 if(req&&!user)redirect('/oauth/signin?'+canonicalAuthorizeQuery(params));
 const access=user?await membership(user.email.toLowerCase()):null;
 if(req&&(!access||access.role==='Disabled'))problem='This account does not have workspace access.';
 const write=req?.scopes.includes('ops.write');
 return <main className="signin-page"><section className="signin-card consent-card">
  <span className="brand-symbol">{problem?<TriangleAlert size={26}/>:<Bot size={26}/>}</span>
  <p className="eyebrow">ATOLL COMMONS · OPERATIONS</p>
  {problem||!req||!user?<><h1>Can’t connect</h1><p role="alert" className="form-error">{problem}</p><Link prefetch={false} className="signin-action" href="/">Back to workspace</Link></>:<>
   <h1>Connect {req.client.name}?</h1>
   <p className="subtitle"><b>{req.client.name}</b> wants to use Atoll Commons Operations as <b>{user.email}</b> ({access!.role}). It will return to <b>{new URL(req.redirectUri).host}</b>.</p>
   <ul className="consent-list">
    <li><ShieldCheck size={17}/><span>Read the records you can already see in the workspace — nothing more. Access follows your role and changes when it changes.</span></li>
    <li><LockKeyhole size={17}/><span>It can never sign resolutions, send documents for signature, approve, file, or change anyone’s access.</span></li>
   </ul>
   <form method="post" action="/oauth/authorize/decision" className="signin-email">
    {Object.entries(Object.fromEntries(new URLSearchParams(canonicalAuthorizeQuery(params)))).map(([k,v])=><input key={k} type="hidden" name={k} value={v}/>)}
    {write&&<label className="checkbox-field consent"><input type="checkbox" name="write" defaultChecked/> Also allow it to act for you: anything your role allows in the app, such as drafting, sending, voiding or signing a resolution with your saved signature, responding to decisions and updating records. Everything it does is recorded as done by you via this app. Leave unticked for read-only access.</label>}
    <button className="button primary" type="submit" name="decision" value="allow">Allow access</button>
    <button className="button secondary" type="submit" name="decision" value="deny">Cancel</button>
   </form>
   <p className="signin-note">You can disconnect at any time from <Link prefetch={false} className="text-link" href="/account/connections">Connected apps</Link>.</p>
  </>}
 </section></main>;
}
