import {session,bucket,responseError,AppError,fileAccess} from '@/db/store';
import {previewKind} from '@/lib/file-preview';
export const dynamic='force-dynamic';

// ?inline=1 shows an image or PDF in the app's preview instead of downloading
// it. The declared type comes from the uploader's browser, so the first bytes
// must match too; anything else is still sent as a download.
const SIGNATURES:Record<string,(b:Uint8Array)=>boolean>={
 'image/png':b=>b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47,
 'image/jpeg':b=>b[0]===0xff&&b[1]===0xd8&&b[2]===0xff,
 'image/gif':b=>b[0]===0x47&&b[1]===0x49&&b[2]===0x46&&b[3]===0x38,
 'image/webp':b=>String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP',
 'application/pdf':b=>String.fromCharCode(...b.slice(0,5))==='%PDF-',
};
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{const {id}=await params;const s=await session();const f=s.data.files.find(f=>f.id===id);if(!f)throw new AppError('Evidence not found.',404);
 if(!fileAccess(s,f))throw new AppError('This evidence is outside your access scope.',403);
 const object=await bucket().get(f.key);if(!object)throw new AppError('The evidence file is unavailable.',404);
 const headers:Record<string,string>={'Content-Type':f.mime||'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(f.title),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 const mime=String(f.mime||'').toLowerCase();
 if(new URL(request.url).searchParams.get('inline')==='1'&&previewKind(f)&&SIGNATURES[mime]){
  const bytes=new Uint8Array(await new Response(object.body as BodyInit).arrayBuffer());
  if(SIGNATURES[mime](bytes)){
   Object.assign(headers,{'Content-Type':mime,'Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(f.title),'X-Frame-Options':'SAMEORIGIN',
    // Images are sandboxed outright; the browser's PDF viewer does not run in a sandbox, so a PDF may only be framed by the app itself.
    'Content-Security-Policy':mime==='application/pdf'?"default-src 'none'; frame-ancestors 'self'":"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox"});
   return new Response(bytes,{headers});
  }
 }
 return new Response(object.body,{headers});
 }catch(e){return responseError(e)}}
