import Link from 'next/link';
import {notFound} from 'next/navigation';
import {Bot,Unplug} from 'lucide-react';
import {requireUser} from '@/app/auth';
import {mcpEnabled,listConnections,mcpResource} from '@/server/oauth';
export const dynamic='force-dynamic';

export default async function Connections({searchParams}:{searchParams:Promise<{removed?:string}>}){
 if(!mcpEnabled())notFound();
 const user=await requireUser();const {removed}=await searchParams;
 const connections=await listConnections(user.email);
 return <main className="signin-page"><section className="signin-card consent-card">
  <span className="brand-symbol"><Bot size={26}/></span>
  <p className="eyebrow">ATOLL COMMONS · OPERATIONS</p>
  <h1>Connected apps</h1>
  <p className="subtitle">AI apps such as ChatGPT can use your workspace access through this server. They see only what you can see.</p>
  {removed&&<p className="signin-note" aria-live="polite">Disconnected. The app must ask for your permission again.</p>}
  {connections.length?<ul className="consent-list">{connections.map(c=><li key={c.clientId}><Bot size={17}/><span><b>{c.name}</b><br/><small>{c.redirectHost} · {c.scopes.includes('ops.write')?'read and act for you':'read only'} · last renewed {new Date(c.since).toLocaleDateString('en-GB',{timeZone:'Indian/Maldives'})}</small></span>
   <form method="post" action="/account/connections/revoke"><input type="hidden" name="clientId" value={c.clientId}/><button className="icon-button" type="submit" aria-label={'Disconnect '+c.name}><Unplug size={17}/></button></form></li>)}</ul>
  :<p className="signin-note">No apps are connected to your account.</p>}
  <p className="metadata">To connect ChatGPT, add a custom connector with the server URL <code>{mcpResource()}</code> and sign in when asked.</p>
  <Link prefetch={false} className="signin-action" href="/">Back to workspace</Link>
 </section></main>;
}
