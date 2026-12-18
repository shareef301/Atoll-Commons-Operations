import {cookies} from 'next/headers';
import {authClient,allowedEmail,privateCookie} from '@/server/supabase-auth';
import {emailFormValue,signInIntent} from '@/server/sign-in';
import {runtimeConfig} from '@/server/config.mjs';
import {sameOrigin} from '@/server/sessions.mjs';
import {boundedRequest} from '@/server/http';
export const dynamic='force-dynamic';
export async function POST(request:Request) {
  if(process.env.AUTH_MODE!=='supabase')return new Response('Not found',{status:404});
  if(!sameOrigin(request))return new Response('Forbidden',{status:403});
  try {
    const form=await (await boundedRequest(request,4096)).formData();
    const email=emailFormValue(form);
    if(!email)return Response.json({error:'Enter a valid email address.'},{status:400});
    const remember = form.get('remember') === 'yes';
    const setup = form.get('purpose') === 'password';
    if(await allowedEmail(email)){
      const client=await authClient(remember);
      const {error}=await client.auth.signInWithOtp({email,options:{shouldCreateUser:true,emailRedirectTo:runtimeConfig().origin+'/auth/callback'}});
      if(error)return Response.json({error:'Sign-in email could not be sent. Please try later or contact your administrator.'},{status:503,headers:{'Cache-Control':'no-store'}});
    }
    const intent = (setup ? 'setup' : 'login') + (remember ? '-remember' : '-session');
    (await cookies()).set(signInIntent, intent, { ...privateCookie(), maxAge: 3600 });
    return Response.json({message:'If this email has workspace access, a sign-in link is on its way. Open it in this browser.'},{headers:{'Cache-Control':'no-store'}});
  }catch{return Response.json({error:'Sign-in could not be started. Please try again.'},{status:400,headers:{'Cache-Control':'no-store'}});}
}
