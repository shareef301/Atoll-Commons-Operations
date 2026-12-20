'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Loader2} from 'lucide-react';

/**
 * Shows a PDF as page images, so the real letterhead, layout and stamped
 * signatures appear exactly as they will print. pdf.js loads only when this
 * is on screen. If the PDF cannot be drawn, the fallback is shown instead.
 */
export function PdfPages({src,title,fallback}:{src:string;title:string;fallback?:ReactNode}){
 const host=useRef<HTMLDivElement>(null);const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
 useEffect(()=>{
  let cancelled=false;let destroy:(()=>void)|undefined;
  (async()=>{
   const [pdfjs,worker]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
   pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
   const response=await fetch(src,{credentials:'same-origin',cache:'no-store'});
   if(!response.ok)throw new Error('The document could not be loaded.');
   const task=pdfjs.getDocument({data:new Uint8Array(await response.arrayBuffer())});
   destroy=()=>{void task.destroy()};
   const doc=await task.promise;const target=host.current;if(cancelled||!target)return;
   const width=Math.max(280,target.clientWidth||640),ratio=Math.min(2,window.devicePixelRatio||1);
   const pages:HTMLCanvasElement[]=[];
   for(let n=1;n<=Math.min(doc.numPages,30);n++){
    const page=await doc.getPage(n);const scale=width/page.getViewport({scale:1}).width*ratio;const viewport=page.getViewport({scale});
    const canvas=document.createElement('canvas');canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height);
    canvas.className='pdf-page';canvas.setAttribute('role','img');canvas.setAttribute('aria-label',title+' · page '+n+' of '+doc.numPages);
    await page.render({canvas,viewport}).promise;if(cancelled)return;pages.push(canvas);
   }
   target.replaceChildren(...pages);setState('ready');
  })().catch(()=>{if(!cancelled)setState('error')});
  return ()=>{cancelled=true;destroy?.()};
 },[src,title]);
 return <div className="pdf-viewer" aria-busy={state==='loading'}>
  {state==='loading'&&<output className="pdf-loading"><Loader2 size={16} className="spin"/> Loading the document on its letterhead…</output>}
  {state==='error'&&fallback}
  <div ref={host} className="pdf-pages" hidden={state!=='ready'}/>
 </div>;
}
