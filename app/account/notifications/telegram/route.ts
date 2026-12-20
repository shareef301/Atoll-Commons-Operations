import {session,AppError} from '@/db/store';
import {sameOrigin} from '@/server/sessions.mjs';
import {runtimeConfig} from '@/server/config.mjs';
import {ALERT_CATEGORIES} from '@/lib/notifications';
import {telegramEnabled,startTelegramLink,updateTelegramLink,sendTelegramTest} from '@/server/telegram';
export const dynamic='force-dynamic';

const back=(message:string,error=false)=>new Response(null,{status:303,headers:{Location:runtimeConfig().origin+'/account/notifications?'+(error?'error=':'done=')+encodeURIComponent(message),'Cache-Control':'no-store'}});
// Each person manages only their own link: the email always comes from the session.
export async function POST(request:Request){
 if(!telegramEnabled())return new Response('Not found',{status:404});
 if(!sameOrigin(request))return new Response('Forbidden',{status:403});
 let s;try{s=await session()}catch(e){return e instanceof AppError&&e.status===401?new Response(null,{status:303,headers:{Location:runtimeConfig().origin+'/signin'}}):back(e instanceof AppError?e.message:'Your workspace could not be opened.',true)}
 const form=await request.formData();const value=form.get('action');const action=typeof value==='string'?value:'';const email=s.user.email.toLowerCase();
 try{
  if(action==='connect'){
   const url=await startTelegramLink(s.workspaceId,email);
   return new Response(null,{status:303,headers:{Location:url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }
  if(action==='test')return back(await sendTelegramTest(s.workspaceId,email));
  if(['pause','resume','disconnect'].includes(action))return back(await updateTelegramLink(s.workspaceId,email,action));
  if(action==='categories'){const on=new Set(form.getAll('on').filter((x):x is string=>typeof x==='string'));return back(await updateTelegramLink(s.workspaceId,email,'categories',ALERT_CATEGORIES.map(c=>c.id).filter(c=>!on.has(c))));}
  return back('Choose an action.',true);
 }catch(error){
  console.error('Telegram setting failed:',(error as any)?.description||(error as Error)?.message);
  return back((error as Error)?.message?.startsWith('Telegram ')?'Telegram did not respond. Try again in a minute.':(error as Error)?.message||'That did not work. Try again.',true);
 }
}
