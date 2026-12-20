import {boundedRequest} from '@/server/http';
import {telegramEnabled,webhookSecretValid,handleTelegramUpdate,ownerWorkspaceId} from '@/server/telegram';
export const dynamic='force-dynamic';

// Called by Telegram only: the secret header is derived from the bot token.
// Always answers 200 once authenticated, so Telegram does not retry a message.
export async function POST(request:Request){
 if(!telegramEnabled())return new Response('Not found',{status:404});
 if(!webhookSecretValid(request.headers.get('x-telegram-bot-api-secret-token')))return new Response('Forbidden',{status:403});
 try{
  const update=await (await boundedRequest(request,64000)).json();
  const workspaceId=await ownerWorkspaceId();
  if(workspaceId)await handleTelegramUpdate(update,{workspaceId});
 }catch(error){console.error('Telegram update could not be handled:',(error as any)?.description||(error as Error)?.message);}
 return Response.json({ok:true},{headers:{'Cache-Control':'no-store'}});
}
