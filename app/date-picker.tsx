'use client';
import {useState} from 'react';
import {CalendarDays,X} from 'lucide-react';
import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {Calendar} from '@/components/ui/calendar';

// Dates are stored as YYYY-MM-DD. Build and read them in local time so a day
// never shifts across a timezone boundary.
const parse=(value?:string)=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value||'');return m?new Date(Number(m[1]),Number(m[2])-1,Number(m[3])):undefined};
const format=(d:Date)=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const label=(d:Date)=>d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'});

/** A date field in the app's own style, replacing the browser's built-in picker. */
export function DatePicker({id,value,onChange,required,placeholder='Choose a date'}:{id?:string;value?:string;onChange:(value:string)=>void;required?:boolean;placeholder?:string}){
 const [open,setOpen]=useState(false);const selected=parse(value);
 const [month,setMonth]=useState<Date>(selected||new Date());
 const pick=(d?:Date)=>{onChange(d?format(d):'');setOpen(false)};
 const thisYear=new Date().getFullYear();
 return <Popover open={open} onOpenChange={o=>{setOpen(o);if(o)setMonth(parse(value)||new Date())}}>
  <PopoverTrigger id={id} className={'date-trigger'+(selected?'':' empty')} aria-required={required}>
   <CalendarDays size={17}/><span>{selected?label(selected):placeholder}</span>
  </PopoverTrigger>
  <PopoverContent className="date-popover" align="start">
   <Calendar mode="single" selected={selected} onSelect={pick} month={month} onMonthChange={setMonth} captionLayout="dropdown" startMonth={new Date(thisYear-80,0)} endMonth={new Date(thisYear+10,11)} weekStartsOn={0}/>
   <div className="date-popover-actions">
    {!required&&selected?<button type="button" className="text-link" onClick={()=>pick(undefined)}><X size={14}/> Clear</button>:<span/>}
    <button type="button" className="text-link" onClick={()=>pick(new Date())}>Today</button>
   </div>
  </PopoverContent>
 </Popover>;
}
