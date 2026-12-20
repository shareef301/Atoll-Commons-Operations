import {randomUUID} from 'node:crypto';
import {sessionForUser,AppError,type Session} from '@/db/store';
import {boundedRequest} from '@/server/http';
import {runWorkspaceCommand,requestAttention,sendDirectMessage} from '@/server/commands';
import {telegramEnabled} from '@/server/telegram';
import {switchWorkspaceMode,assignMemberAccess} from '@/server/admin';
import {verifyAccessToken,mcpEnabled,allowedMcpOrigin,issuer} from '@/server/oauth';
import {handleMcp} from '@/server/mcp';
import {sendResolution,signResolution,declineSigning,resendRequest,replaceSigner} from '@/server/resolutions';
export const dynamic='force-dynamic';

const noStore={'Cache-Control':'no-store'};
const challenge=(error?:string)=>new Response(JSON.stringify({error:error||'unauthorized',error_description:'Connect this app to Atoll Commons Operations and sign in.'}),{status:401,headers:{...noStore,'Content-Type':'application/json',
 'WWW-Authenticate':'Bearer resource_metadata="'+issuer()+'/.well-known/oauth-protected-resource/api/mcp"'+(error?', error="'+error+'"':'')+', scope="ops.read ops.write"'}});

export async function POST(request:Request){
 if(!mcpEnabled())return new Response('Not found',{status:404});
 // DNS-rebinding protection: browsers send Origin; server-to-server clients (ChatGPT) do not.
 const origin=request.headers.get('origin');
 if(origin&&!allowedMcpOrigin(origin))return new Response('Forbidden origin',{status:403,headers:noStore});
 let grant;
 try{grant=await verifyAccessToken(request.headers.get('authorization'));}
 catch(e){console.error('MCP token verification failed',e);return Response.json({error:'temporarily_unavailable'},{status:503,headers:noStore});}
 if(!grant)return challenge(request.headers.get('authorization')?'invalid_token':undefined);
 let body:unknown;
 try{body=await (await boundedRequest(request,1_000_000)).json();}
 catch{return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},{status:400,headers:noStore});}
 const user={userId:grant.userId,email:grant.email,displayName:grant.name};
 try{
  const result=await handleMcp(body,{
   scopes:grant.scopes,origin:issuer(),clientName:grant.clientName,
   // A fresh, fully access-checked session for every request; never the owner bootstrap.
   loadSession:()=>sessionForUser(user,{bootstrapOwner:false}),
   runCommand:(s,command)=>{if(!grant.scopes.includes('ops.write'))throw new AppError('This connection is read-only.',403);return runWorkspaceCommand(s as Session,command,'mcp-'+randomUUID(),grant.clientName);},
   admin:async(session,action,args)=>{
    if(!grant.scopes.includes('ops.write'))throw new AppError('This connection is read-only.',403);
    const s=session as Session;
    return {message:action==='mode'?await switchWorkspaceMode(s,String(args.mode),grant.clientName):await assignMemberAccess(s,args,'mcp-'+randomUUID(),grant.clientName)};
   },
   message:telegramEnabled()?(session,people,text)=>{if(!grant.scopes.includes('ops.write'))throw new AppError('This connection is read-only.',403);return sendDirectMessage(session as Session,people,text,'mcp-'+randomUUID(),grant.clientName);}:undefined,
   notify:(session,recordId,people)=>{if(!grant.scopes.includes('ops.write'))throw new AppError('This connection is read-only.',403);return requestAttention(session as Session,recordId,people,'mcp-'+randomUUID(),grant.clientName);},
   // Resolution steps act as the signed-in person; their audit entries name the connected app.
   resolutionAction:(session,action,id,args)=>{
    if(!grant.scopes.includes('ops.write'))throw new AppError('This connection is read-only.',403);
    const s={...(session as Session),user:{...session.user,displayName:session.user.displayName+' (via '+grant.clientName+')'}} as Session;const op='mcp-'+randomUUID();
    if(action==='send')return sendResolution(s,id,op);
    if(action==='sign')return signResolution(s,id,args,{ip:'not applicable (connected app)',userAgent:grant.clientName+' connector',channel:'connected app'},op);
    if(action==='decline')return declineSigning(s,id,args.reason,op);
    if(action==='resend')return resendRequest(s,id,args.signerId,op);
    return replaceSigner(s,id,args,op);
   },
  });
  if(result===null)return new Response(null,{status:202,headers:noStore});
  return Response.json(result,{headers:noStore});
 }catch(e){
  if(e instanceof AppError&&(e.status===401||e.status===403))return challenge('invalid_token');
  console.error('MCP request failed',e);
  return Response.json({jsonrpc:'2.0',id:null,error:{code:-32603,message:'Internal error'}},{status:500,headers:noStore});
 }
}
// This server does not open server-initiated SSE streams or sessions.
export function GET(){return new Response('Method not allowed',{status:405,headers:{Allow:'POST'}})}
export function DELETE(){return new Response('Method not allowed',{status:405,headers:{Allow:'POST'}})}
