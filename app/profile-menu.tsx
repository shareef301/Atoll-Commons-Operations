'use client';
import {useRef} from 'react';
import {ChevronsUpDown,KeyRound,Bot,Send,LogOut,UserCog,MessageSquare,FileSignature} from 'lucide-react';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator,DropdownMenuGroup,DropdownMenuLabel} from '@/components/ui/dropdown-menu';

const initials=(name:string)=>name.split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(x=>x[0]!.toUpperCase()).join('')||'?';

/** The signed-in person, with their own account settings and sign out in one menu. */
export function ProfileMenu({name,email,role,passwordAccess,connectedApps,telegramAlerts,onUsers,onMessage,onDelegate}:{name:string;email:string;role:string;passwordAccess:boolean;connectedApps:boolean;telegramAlerts:boolean;onUsers?:()=>void;onMessage?:()=>void;onDelegate?:()=>void}){
 const logout=useRef<HTMLFormElement>(null);
 return <div className="profile">
  <form ref={logout} action="/auth/logout" method="post" hidden/>
  <DropdownMenu>
   <DropdownMenuTrigger className="profile-trigger" aria-label={'Account menu for '+name}>
    <span className="avatar">{initials(name)}</span>
    <span className="profile-text"><b>{name}</b><small>{role}</small></span>
    <ChevronsUpDown size={15} className="profile-chevron"/>
   </DropdownMenuTrigger>
   <DropdownMenuContent side="top" align="start" sideOffset={8} className="profile-menu">
    <DropdownMenuGroup><DropdownMenuLabel className="profile-menu-head"><b>{name}</b><span>{email}</span><span className="profile-menu-role">{role}</span></DropdownMenuLabel></DropdownMenuGroup>
    <DropdownMenuSeparator/>
    {onUsers&&<DropdownMenuItem onClick={onUsers}><UserCog size={15}/> Users & access</DropdownMenuItem>}
    {telegramAlerts&&<DropdownMenuItem onClick={()=>window.location.assign('/account/notifications')}><Send size={15}/> Telegram alerts</DropdownMenuItem>}
    {onDelegate&&<DropdownMenuItem onClick={onDelegate}><FileSignature size={15}/> Signing on my behalf</DropdownMenuItem>}
    {onMessage&&<DropdownMenuItem onClick={onMessage}><MessageSquare size={15}/> Message people on Telegram</DropdownMenuItem>}
    {connectedApps&&<DropdownMenuItem onClick={()=>window.location.assign('/account/connections')}><Bot size={15}/> Connected apps</DropdownMenuItem>}
    {passwordAccess&&<DropdownMenuItem onClick={()=>window.location.assign('/account/password')}><KeyRound size={15}/> Set or reset password</DropdownMenuItem>}
    <DropdownMenuSeparator/>
    <DropdownMenuItem variant="destructive" onClick={()=>logout.current?.requestSubmit()}><LogOut size={15}/> Sign out</DropdownMenuItem>
   </DropdownMenuContent>
  </DropdownMenu>
 </div>;
}
