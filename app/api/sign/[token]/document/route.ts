import {bucket,AppError,responseError} from '@/db/store';
import {externalSigning} from '@/server/resolutions';
export const dynamic='force-dynamic';

// The exact PDF sent for signature, or the completed signed copy once everyone has signed.
export async function GET(request:Request,{params}:{params:Promise<{token:string}>}){
 try{
  const {s,r}=await externalSigning((await params).token);
  const signed=new URL(request.url).searchParams.get('version')==='signed';
  const fileId=signed?r.finalFileId:r.documentFileId;
  const file=fileId&&s.data.files.find(f=>f.id===fileId);
  if(!file)throw new AppError(signed?'The signed copy is available once everyone has signed.':'Document not found.',404);
  const object=await bucket().get(file.key);if(!object)throw new AppError('The document could not be retrieved.',503);
  const name=String(file.title).replace(/[^a-zA-Z0-9._-]+/g,'-');
  return new Response(await object.arrayBuffer(),{headers:{'Content-Type':'application/pdf','Content-Disposition':'inline; filename="'+name+'"','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'}});
 }catch(e){return responseError(e)}
}
