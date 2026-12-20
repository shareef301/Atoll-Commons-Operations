'use client';
import {useState} from 'react';
import {Download,ExternalLink,FileWarning} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {previewKind} from '@/lib/file-preview';
import type {Entry} from '@/lib/model';

const size=(bytes:number)=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';

/** A receipt, scan or PDF shown in the app, with download. */
export function FilePreviewDialog({file,onClose}:{file:Entry;onClose:()=>void}){
 const kind=previewKind(file);const src='/api/files/'+file.id+'?inline=1';
 const [failed,setFailed]=useState(false);
 return <Dialog open onOpenChange={v=>{if(!v)onClose()}}><DialogContent className="file-preview-dialog">
  <DialogHeader><DialogTitle className="file-preview-title">{file.title}</DialogTitle><DialogDescription>{[file.size?size(Number(file.size)):'',file.createdAt?'Uploaded '+new Date(file.createdAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):''].filter(Boolean).join(' · ')||'Private file'}</DialogDescription></DialogHeader>
  <div className={'file-preview-stage '+(kind||'')}>
   {failed||!kind?<div className="file-preview-empty"><FileWarning size={28}/><b>This file cannot be shown here</b><span>Download it to open it on your device.</span></div>
    :kind==='image'?<a href={src} target="_blank" rel="noreferrer" title="Open full size"><img src={src} alt={file.title} onError={()=>setFailed(true)}/></a>
    :<iframe src={src+'#view=FitH'} title={file.title}/>}
  </div>
  <div className="file-preview-actions">
   {kind&&!failed&&<a className="button" href={src} target="_blank" rel="noreferrer"><ExternalLink size={15}/> Open in new tab</a>}
   <a className="button primary" href={'/api/files/'+file.id}><Download size={15}/> Download</a>
  </div>
 </DialogContent></Dialog>;
}

/** Small image thumbnail that opens the preview. */
export function FileThumb({file,onOpen}:{file:Entry;onOpen:()=>void}){
 const [failed,setFailed]=useState(false);
 if(previewKind(file)!=='image'||failed)return null;
 return <button type="button" className="file-thumb" onClick={onOpen} aria-label={'Preview '+file.title}><img src={'/api/files/'+file.id+'?inline=1'} alt="" loading="lazy" onError={()=>setFailed(true)}/></button>;
}
