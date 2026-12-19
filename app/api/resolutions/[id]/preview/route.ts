import {session,responseError} from '@/db/store';
import {previewResolution} from '@/server/resolutions';
export const dynamic='force-dynamic';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 try{
  const s=await session();const {id}=await params;const {bytes,name}=await previewResolution(s,id);
  return new Response(bytes as BodyInit,{headers:{'Content-Type':'application/pdf','Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(name),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(e){return responseError(e)}
}
