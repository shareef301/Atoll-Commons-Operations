'use client';
import {useEffect,useState} from 'react';
import {Send,Loader2,Search} from 'lucide-react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Checkbox} from '@/components/ui/checkbox';
import {useApp,Button} from './ui';

type Person={name:string;email:string;role:string;telegram:'Connected'|'Paused'|'Not connected'};

/** Write a message and send it to people's own Telegram. Only people who connected Telegram can receive it. */
export function TelegramMessage({open,onOpenChange,preselect=[]}:{open:boolean;onOpenChange:(open:boolean)=>void;preselect?:string[]}){
 return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="form-dialog message-dialog">
  <DialogHeader><DialogTitle>Message people on Telegram</DialogTitle><DialogDescription>Goes straight to their Telegram from the Atoll Commons bot. Only people who connected Telegram can receive it. Replies are not passed back, so they will answer you directly. Messages are kept in the workspace audit log.</DialogDescription></DialogHeader>
  {open&&<MessageForm preselect={preselect} close={()=>onOpenChange(false)}/>}
 </DialogContent></Dialog>;
}
/** Mounted fresh each time the dialog opens, so it starts from the chosen people and an empty message. */
function MessageForm({preselect,close}:{preselect:string[];close:()=>void}){
 const {request,busy}=useApp();
 const [people,setPeople]=useState<Person[]|null>(null);const [error,setError]=useState('');const [q,setQ]=useState('');
 const [chosen,setChosen]=useState<string[]>(preselect);const [text,setText]=useState('');const [limit,setLimit]=useState(1500);
 useEffect(()=>{let live=true;
  fetch('/api/telegram/message',{cache:'no-store'}).then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.error||'Could not load people.');if(live){setPeople(b.people);setLimit(b.limits?.length||1500)}}).catch(e=>{if(live)setError(e.message)});
  return ()=>{live=false};
 },[]);
 const reachable=(people||[]).filter(p=>p.telegram==='Connected');
 const shown=(people||[]).filter(p=>(p.name+' '+p.email+' '+p.role).toLowerCase().includes(q.toLowerCase()));
 const toggle=(email:string)=>setChosen(c=>c.includes(email)?c.filter(x=>x!==email):[...c,email]);
 async function send(){try{await request('/api/telegram/message',{people:chosen,text});close()}catch{/* the toast shows why */}}
 return <>
  {error?<p className="form-error" role="alert">{error}</p>:!people?<p className="metadata"><Loader2 size={15} className="spin"/> Loading people…</p>:<>
   <div className="message-people-head"><b>To</b><span className="metadata">{reachable.length} of {people.length} connected Telegram</span>{reachable.length>0&&<button type="button" className="text-link" onClick={()=>setChosen(chosen.length===reachable.length?[]:reachable.map(p=>p.email))}>{chosen.length===reachable.length?'Clear':'Everyone connected'}</button>}</div>
   {people.length>6&&<label className="search-field message-search"><Search size={16}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Find a person…" aria-label="Find a person"/></label>}
   {shown.length>0&&<div className="message-people">{shown.map(p=>{const on=p.telegram==='Connected';return <label key={p.email} className={'message-person'+(on?'':' off')}>
    <Checkbox checked={chosen.includes(p.email)} disabled={!on} onCheckedChange={()=>toggle(p.email)} aria-label={p.name}/>
    <span><b>{p.name}</b><small>{p.role}</small></span><em className={on?'on':''}>{on?'Telegram':p.telegram==='Paused'?'Paused':'Not connected'}</em>
   </label>})}</div>}
   {!reachable.length&&<p className="quiet-note">Nobody has connected Telegram yet. Ask them to open their profile menu, choose Telegram alerts and tap Connect Telegram.</p>}
   <div className="field full"><label htmlFor="telegram-text">Message</label><textarea id="telegram-text" dir="auto" rows={5} maxLength={limit} value={text} onChange={e=>setText(e.target.value)} placeholder="Write your message…"/><small>{text.length} / {limit}</small></div>
  </>}
  <div className="form-actions"><button className="button ghost" type="button" onClick={close}>Cancel</button><Button primary disabled={busy||!chosen.length||!text.trim()} onClick={send}>{busy?<Loader2 size={16} className="spin"/>:<Send size={16}/>} Send{chosen.length?' to '+chosen.length:''}</Button></div>
 </>;
}
