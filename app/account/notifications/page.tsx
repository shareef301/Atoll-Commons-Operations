import Link from 'next/link';
import {notFound} from 'next/navigation';
import {Send,BellRing,PauseCircle} from 'lucide-react';
import {requireUser} from '@/app/auth';
import {sessionForUser} from '@/db/store';
import {telegramEnabled,linkFor,botStatus} from '@/server/telegram';
import {ALERT_CATEGORIES} from '@/lib/notifications';
import type {Entry} from '@/lib/model';
export const dynamic='force-dynamic';
const codeLive=(link?:Entry)=>!!link?.codeHash&&Date.parse(link.codeExpires||'')>Date.now();
// No referrer override: Chrome then sends "Origin: null" on form posts, which the same-origin check rejects.
export const metadata={title:'Telegram alerts · Atoll Commons'};

export default async function Notifications({searchParams}:{searchParams:Promise<{done?:string;error?:string}>}){
 if(!telegramEnabled())notFound();
 const user=await requireUser();const {done,error}=await searchParams;
 let s;try{s=await sessionForUser(user,{bootstrapOwner:false})}catch{notFound()}
 const link=linkFor(s.data,user.email);const live=s.data.mode==='live';
 // The system owner sees whether the server can reach the bot, so a wrong token is visible without server logs.
 const owner=['System owner','Compliance secretary'].includes(String(s.access.role));const bot=owner?await botStatus():null;
 const muted=new Set<string>(link?.mutedCategories||[]);
 const connected=!!link?.chatId;const waiting=codeLive(link);
 const action=(name:string,label:string,cls='button small')=><form method="post" action="/account/notifications/telegram"><input type="hidden" name="action" value={name}/><button className={cls} type="submit">{label}</button></form>;
 return <main className="signin-page"><section className="signin-card consent-card telegram-card">
  <span className="brand-symbol"><Send size={24}/></span>
  <p className="eyebrow">ATOLL COMMONS · OPERATIONS</p>
  <h1>Telegram alerts</h1>
  <p className="subtitle">Get a Telegram message when something needs you: a signature, an ExCo response or a draft review. Alerts are off until you connect your own Telegram.</p>
  {done&&<p className="signin-note" aria-live="polite">{done}</p>}
  {error&&<p className="signin-note error" role="alert">{error}</p>}
  {bot&&<p className={'signin-note'+(bot.ok?'':' error')}>{bot.ok?'Bot check: the server reaches @'+bot.username+'.':'Bot check failed: '+bot.problem}</p>}
  {!live?<p className="signin-note">Telegram alerts work with organization records. Ask the system owner to open them.</p>
  :connected?<>
   <div className={'telegram-status '+(link!.status==='Active'?'on':'off')}>{link!.status==='Active'?<BellRing size={18}/>:<PauseCircle size={18}/>}<div><b>{link!.status==='Active'?'Alerts are on':'Alerts are paused'}</b><small>Connected to {link!.username?'@'+link!.username:link!.firstName||'your Telegram'}{link!.linkedAt?' · since '+new Date(link!.linkedAt).toLocaleDateString('en-GB',{timeZone:'Indian/Maldives'}):''}</small>{link!.note&&<small>{link!.note}</small>}</div></div>
   <form method="post" action="/account/notifications/telegram" className="telegram-categories"><input type="hidden" name="action" value="categories"/>
    <fieldset><legend>Send me</legend>{ALERT_CATEGORIES.map(c=><label key={c.id}><input type="checkbox" name="on" value={c.id} defaultChecked={!muted.has(c.id)}/><span className="telegram-option">{c.label}<small>{c.help}</small></span></label>)}</fieldset>
    <button className="button small" type="submit">Save choices</button>
   </form>
   <div className="telegram-actions">{link!.status==='Active'?<>{action('test','Send a test message')}{action('pause','Pause alerts')}</>:action('resume','Turn alerts back on','button small primary')}{action('disconnect','Disconnect','button small danger')}</div>
  </>:<>
   <ol className="telegram-steps"><li>Tap <b>Connect Telegram</b>. Telegram opens our bot.</li><li>Press <b>Start</b> in Telegram.</li><li>Come back here and refresh this page.</li></ol>
   <form method="post" action="/account/notifications/telegram" target="_blank"><input type="hidden" name="action" value="connect"/><button className="button primary telegram-connect" type="submit">{waiting?'Open Telegram again':'Connect Telegram'}</button></form>
   {waiting&&<p className="signin-note" aria-live="polite">Waiting for you to press Start in Telegram. The link works for 15 minutes. <Link prefetch={false} href="/account/notifications">Check again</Link></p>}
  </>}
  <p className="metadata">Messages show only the item’s title and a link. You sign in to Atoll Commons to read and act on it. Send /stop to the bot at any time to pause.</p>
  <Link prefetch={false} className="signin-action secondary" href="/">Back to workspace</Link>
 </section></main>;
}
