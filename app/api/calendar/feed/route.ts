import {randomBytes,createHash} from 'node:crypto';
import {session,save,visible,checkOrigin,responseError,AppError} from '@/db/store';
import {runtimeConfig} from '@/server/config.mjs';
import {readCommand} from '@/server/http';
import {uid,now} from '@/lib/model';
export const dynamic='force-dynamic';
/**
 * A private calendar link for Apple, Google or Outlook Calendar. The link is
 * shown once; only its hash is stored. Making a new one stops the old link.
 */
export async function POST(request:Request){try{
 checkOrigin(request);const s=await session();const c=await readCommand(request) as {action?:string;operationId?:string};
 const me=s.user.email.toLowerCase();s.data.calendarFeeds=(s.data.calendarFeeds||[]).filter(x=>x.email!==me);
 const operationId=typeof c.operationId==='string'?c.operationId.slice(0,100):uid();
 if(c.action==='revoke'){
  s.data.audit.unshift({id:uid(),at:now(),actor:s.user.displayName,action:'Calendar link turned off',detail:me});await save(s,operationId);
  return Response.json({...visible(s),message:'Calendar link turned off. Calendars using it stop updating.'});
 }
 if(c.action!=='create')throw new AppError('Choose create or revoke.');
 const token=s.workspaceId+'.'+randomBytes(24).toString('base64url');
 s.data.calendarFeeds.push({id:uid(),title:'Calendar link',status:'Active',email:me,tokenHash:createHash('sha256').update(token).digest('hex'),createdAt:now()});
 s.data.audit.unshift({id:uid(),at:now(),actor:s.user.displayName,action:'Calendar link created',detail:me});
 await save(s,operationId);
 return Response.json({...visible(s),url:runtimeConfig().origin+'/api/calendar/'+token+'.ics',message:'Calendar link ready. Copy it now: it is shown only once.'});
}catch(e){return responseError(e)}}
