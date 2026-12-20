import {createHash} from 'node:crypto';
import {sessionForUser} from '@/db/store';
import {workspace} from '@/server/records.mjs';
import {runtimeConfig} from '@/server/config.mjs';
import {normalizeWorkspace} from '@/lib/model';
import {projectWorkspace} from '@/lib/access';
import {calendarEvents,toIcs} from '@/lib/calendar';
export const dynamic='force-dynamic';
const notFound=()=>new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
const shift=(days:number)=>{const d=new Date();d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
/** The subscribed calendar: the same events the person sees in the app, refreshed by their calendar app. */
export async function GET(_request:Request,{params}:{params:Promise<{token:string}>}){
 try{
  const token=(await params).token.replace(/\.ics$/,'');const dot=token.lastIndexOf('.');
  if(dot<1||token.length>300)return notFound();
  const workspaceId=token.slice(0,dot),hash=createHash('sha256').update(token).digest('hex');
  const row=await workspace(workspaceId);if(!row)return notFound();
  const feed=(normalizeWorkspace(JSON.parse(row.data)).calendarFeeds||[]).find(x=>x.tokenHash===hash);if(!feed)return notFound();
  // The person's current access applies: a disabled or removed login gets nothing.
  const s=await sessionForUser({userId:'calendar-feed',email:feed.email,displayName:feed.email},{bootstrapOwner:false}).catch(()=>null);
  if(!s||s.workspaceId!==workspaceId)return notFound();
  const view=projectWorkspace(s);
  const events=calendarEvents(view.data,{email:feed.email,from:shift(-90),to:shift(400),dues:!!view.permissions.dues});
  return new Response(toIcs(events,{name:view.data.organization.name+' · Operations',origin:runtimeConfig().origin}),{headers:{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="atoll-commons.ics"','Cache-Control':'private, max-age=900','X-Robots-Tag':'noindex'}});
 }catch{return notFound();}
}
