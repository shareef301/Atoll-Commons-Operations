import {randomUUID} from 'node:crypto';
import {session,visible,checkOrigin,responseError,AppError} from '@/db/store';
import {readCommand} from '@/server/http';
import {messageDirectory,sendDirectMessage,MESSAGE_LIMITS} from '@/server/commands';
import {telegramEnabled} from '@/server/telegram';
export const dynamic='force-dynamic';
const noStore={'Cache-Control':'no-store'};
/** The people the signed-in person may message, and who has connected Telegram. */
export async function GET(){try{
 if(!telegramEnabled())throw new AppError('Telegram is not set up for this workspace.',404);
 return Response.json({people:messageDirectory(await session()),limits:MESSAGE_LIMITS},{headers:noStore});
}catch(e){return responseError(e)}}
export async function POST(request:Request){try{
 checkOrigin(request);const s=await session();const body=await readCommand(request) as {people?:unknown;text?:unknown;operationId?:unknown};
 const operationId=typeof body.operationId==='string'&&body.operationId.length<=100?body.operationId:randomUUID();
 const result=await sendDirectMessage(s,Array.isArray(body.people)?body.people.map(String):[],typeof body.text==='string'?body.text:'',operationId);
 // The workspace revision moved (the audit entry), so return the fresh view too.
 return Response.json({...visible(s),...result},{headers:noStore});
}catch(e){return responseError(e)}}
