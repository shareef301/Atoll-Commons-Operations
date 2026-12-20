import {PDFDocument,StandardFonts,rgb,degrees,type PDFFont,type PDFPage,type PDFImage,type PDFEmbeddedPage} from 'pdf-lib';
import type {Entry} from './model.ts';
import {resolutionDateLabel,defaultMargins,unsupportedPdfCharacters,type SignatureBox} from './resolutions.ts';

// Text not validated at drafting (emails, devices, other records) must never break rendering.
const plain=(text:string|null|undefined)=>{let out=text??'';for(const ch of unsupportedPdfCharacters(out))out=out.split(ch).join('?');return out.replace(/\r\n?/g,'\n').replace(/\t/g,' ');};
const plainOr=(text:string|null|undefined,fallback:string)=>!text||unsupportedPdfCharacters(text).length?fallback:text;

// A4 in PDF points. 1 mm = 72 / 25.4 pt.
const W=595.28,H=841.89,MM=72/25.4;
const ink=rgb(0.08,0.17,0.23),muted=rgb(0.35,0.42,0.47),accent=rgb(0.08,0.41,0.36),rule=rgb(0.78,0.84,0.86);

export type LetterheadAsset={kind:'pdf'|'png'|'jpg';bytes:Uint8Array;layout:'Full page'|'Header image';margins:{top:number;bottom:number;left:number;right:number}};
export type Organization={name:string;registration?:string;address?:string;email?:string;website?:string};
type Fonts={regular:PDFFont;bold:PDFFont;italic:PDFFont;script:PDFFont};

export function letterheadKind(file:Entry):'pdf'|'png'|'jpg'{
 if(file.mime==='application/pdf'||/\.pdf$/i.test(file.title))return 'pdf';
 if(file.mime==='image/png'||/\.png$/i.test(file.title))return 'png';
 return 'jpg';
}

function wrap(text:string,font:PDFFont,size:number,width:number){
 const out:string[]=[];
 for(const paragraph of text.split('\n')){
  if(!paragraph.trim()){out.push('');continue;}
  let line='';
  for(const word of paragraph.split(/ +/)){
   const candidate=line?line+' '+word:word;
   if(font.widthOfTextAtSize(candidate,size)<=width){line=candidate;continue;}
   if(line)out.push(line);
   // Break words that are wider than a whole line (URLs, references).
   let rest=word;
   while(font.widthOfTextAtSize(rest,size)>width){
    let cut=rest.length-1;while(cut>1&&font.widthOfTextAtSize(rest.slice(0,cut),size)>width)cut--;
    out.push(rest.slice(0,cut));rest=rest.slice(cut);
   }
   line=rest;
  }
  out.push(line);
 }
 return out;
}

class Layout {
 page!:PDFPage;y=0;pages:PDFPage[]=[];
 doc:PDFDocument;fonts:Fonts;left:number;right:number;top:number;bottom:number;background:(page:PDFPage,first:boolean)=>void;
 constructor(doc:PDFDocument,fonts:Fonts,left:number,right:number,top:number,bottom:number,background:(page:PDFPage,first:boolean)=>void){
  this.doc=doc;this.fonts=fonts;this.left=left;this.right=right;this.top=top;this.bottom=bottom;this.background=background;this.addPage();
 }
 get width(){return W-this.left-this.right;}
 addPage(){this.page=this.doc.addPage([W,H]);this.background(this.page,this.pages.length===0);this.pages.push(this.page);this.y=H-this.top;}
 ensure(height:number){if(this.y-height<this.bottom)this.addPage();}
 paragraph(text:string,{font=this.fonts.regular,size=10.5,indent=0,hanging='',hangingFont=this.fonts.bold,gap=7,color=ink,align='left' as 'left'|'center',leading=1.45}={}){
  const hangWidth=hanging?hangingFont.widthOfTextAtSize(hanging+' ',size):0;
  const rows=wrap(text,font,size,this.width-indent-hangWidth);
  rows.forEach((row,i)=>{
   this.ensure(size*leading);
   this.y-=size*leading;
   if(i===0&&hanging)this.page.drawText(hanging,{x:this.left+indent,y:this.y,size,font:hangingFont,color});
   const x=align==='center'?this.left+(this.width-font.widthOfTextAtSize(row,size))/2:this.left+indent+hangWidth;
   this.page.drawText(row,{x,y:this.y,size,font,color});
  });
  this.y-=gap;
 }
}

/** Renders the resolution on its letterhead. Returns the PDF and the signature boxes for later stamping. */
export async function renderResolution({organization:org,resolution:r,meetingTitle,meetingDate,letterhead,draft}:{organization:Organization;resolution:Entry;meetingTitle?:string;meetingDate?:string;letterhead?:LetterheadAsset|null;draft:boolean}){
 const organization={name:plainOr(org.name,'the organization'),registration:plain(org.registration),address:plain(org.address),email:plain(org.email),website:plain(org.website)};
 meetingTitle=meetingTitle&&plainOr(meetingTitle,'meeting of the '+r.body);
 const doc=await PDFDocument.create();
 const fonts:Fonts={regular:await doc.embedFont(StandardFonts.Helvetica),bold:await doc.embedFont(StandardFonts.HelveticaBold),italic:await doc.embedFont(StandardFonts.HelveticaOblique),script:await doc.embedFont(StandardFonts.TimesRomanBoldItalic)};
 doc.setTitle(r.number+' · '+r.title);doc.setAuthor(organization.name);doc.setSubject('Resolution of the '+r.body);doc.setCreator('Atoll Commons Operations');doc.setProducer('Atoll Commons Operations');
 const margins=letterhead?.margins||defaultMargins;
 let top=margins.top*MM;
 let embeddedPage:PDFEmbeddedPage|undefined,image:PDFImage|undefined,headerHeight=0;
 if(letterhead?.kind==='pdf'){
  const source=await PDFDocument.load(letterhead.bytes,{ignoreEncryption:false});
  check(source.getPageCount()>0,'The letterhead PDF has no pages.');
  [embeddedPage]=await doc.embedPages([source.getPage(0)]);
 } else if(letterhead){
  image=letterhead.kind==='png'?await doc.embedPng(letterhead.bytes):await doc.embedJpg(letterhead.bytes);
  if(letterhead.layout==='Header image'){headerHeight=W*image.height/image.width;top=Math.max(top,headerHeight+8*MM);}
 }
 const background=(page:PDFPage,first:boolean)=>{
  if(embeddedPage)page.drawPage(embeddedPage,{x:0,y:0,width:W,height:H});
  else if(image&&letterhead?.layout==='Header image')page.drawImage(image,{x:0,y:H-headerHeight,width:W,height:headerHeight});
  else if(image)page.drawImage(image,{x:0,y:0,width:W,height:H});
  else if(first){
   // Built-in letterhead when none is configured.
   const x=margins.left*MM;
   page.drawText(organization.name,{x,y:H-22*MM,size:17,font:fonts.bold,color:accent});
   const details=[organization.registration&&'Registration '+organization.registration,organization.address,organization.email,organization.website].filter(Boolean).join('  ·  ');
   if(details)page.drawText(wrap(details,fonts.regular,8.5,W-2*x)[0]||'',{x,y:H-28*MM,size:8.5,font:fonts.regular,color:muted});
   page.drawLine({start:{x,y:H-32*MM},end:{x:W-margins.right*MM,y:H-32*MM},thickness:1.2,color:accent});
  }
  if(draft)page.drawText('DRAFT PREVIEW - NOT FOR SIGNATURE',{x:110,y:250,size:34,font:fonts.bold,color:rgb(0.85,0.2,0.2),opacity:0.13,rotate:degrees(45)});
 };
 const L=new Layout(doc,fonts,margins.left*MM,margins.right*MM,top,margins.bottom*MM+14,background);

 // Heading in the style of a formal committee resolution.
 L.paragraph(('Resolution of the '+r.body+' of '+organization.name).toUpperCase(),{font:fonts.bold,size:12.5,align:'center',gap:3});
 L.paragraph(r.title,{font:fonts.bold,size:11.5,align:'center',gap:14,color:accent});
 const passed=r.kind==='Meeting'?'At the '+(meetingTitle||'meeting')+(meetingDate?' held on '+resolutionDateLabel(meetingDate):''):'By written resolution of the '+r.body;
 if(organization.registration)L.paragraph(organization.registration,{hanging:'Registration No.:',size:10,gap:2});
 // Resolution number and date side by side, as on a printed form.
 L.ensure(16);L.y-=10*1.45;
 const half=L.left+L.width/2;
 for(const [x,label,value] of [[L.left,'Resolution No.:',r.number],[half,'Date:',resolutionDateLabel(r.date)]] as const){
  L.page.drawText(label,{x,y:L.y,size:10,font:fonts.bold,color:ink});
  L.page.drawText(value,{x:x+fonts.bold.widthOfTextAtSize(label+' ',10),y:L.y,size:10,font:fonts.regular,color:ink});
 }
 L.y-=2;
 L.paragraph(passed,{hanging:'Passed:',size:10,gap:2});
 L.y-=8;
 L.page.drawLine({start:{x:L.left,y:L.y+4},end:{x:W-L.right,y:L.y+4},thickness:0.6,color:rule});
 L.y-=6;
 if(r.preamble)L.paragraph(r.preamble,{gap:10});
 for(const recital of r.recitals||[])L.paragraph(recital.replace(/^whereas[,:]?\s*/i,''),{hanging:'WHEREAS',gap:8});
 L.paragraph(r.recitals?.length?'NOW, THEREFORE, IT IS RESOLVED THAT:':'RESOLVED THAT:',{font:fonts.bold,gap:6,size:10.5});
 const clauses:string[]=r.clauses||[];
 if(clauses.length===1)L.paragraph(clauses[0],{gap:8});
 else clauses.forEach((clause,i)=>L.paragraph(clause,{hanging:(i+1)+'.',indent:8,gap:8}));

 // Details table ("Label: value" rows), e.g. the particulars of an authorised person.
 const rows:{label:string;value:string}[]=r.particulars||[];
 if(rows.length){
  const labelWidth=Math.min(170,Math.max(...rows.map(x=>fonts.bold.widthOfTextAtSize(x.label,10)))+18);
  const valueWidth=L.width-labelWidth-16;
  L.y-=2;
  for(const row of rows){
   const values=wrap(row.value,fonts.regular,10,valueWidth);
   const labels=wrap(row.label,fonts.bold,10,labelWidth-14);
   const height=Math.max(values.length,labels.length)*14.5;
   L.ensure(height+2);
   labels.forEach((t,i)=>L.page.drawText(t,{x:L.left+8,y:L.y-12-i*14.5,size:10,font:fonts.bold,color:ink}));
   values.forEach((t,i)=>L.page.drawText(t,{x:L.left+8+labelWidth,y:L.y-12-i*14.5,size:10,font:fonts.regular,color:ink}));
   L.y-=height;
  }
  L.y-=10;
 }
 if(r.closing)for(const para of String(r.closing).split(/\n\s*\n/))L.paragraph(para.trim(),{gap:8});

 L.y-=4;
 L.ensure(30+122);
 L.paragraph((r.body+' approval').toUpperCase(),{font:fonts.bold,size:10.5,gap:2});

 // Three signature blocks per row; a block never splits across pages.
 const boxes:SignatureBox[]=[];const gutter=18,perRow=3,columnWidth=(L.width-gutter*(perRow-1))/perRow,blockHeight=112;
 const fit=(text:string,font:PDFFont,size:number)=>{let n=size;while(n>7&&font.widthOfTextAtSize(text,n)>columnWidth)n-=0.5;return n;};
 r.signers.forEach((s:any,i:number)=>{
  const column=i%perRow;
  if(column===0)L.ensure(blockHeight);
  const x=L.left+column*(columnWidth+gutter),top=L.y;
  const page=L.pages.length-1,lineY=top-58;
  L.page.drawLine({start:{x,y:lineY},end:{x:x+columnWidth,y:lineY},thickness:0.8,color:ink});
  L.page.drawText(s.name,{x,y:lineY-13,size:fit(s.name,fonts.bold,10),font:fonts.bold,color:ink});
  L.page.drawText(s.office,{x,y:lineY-26,size:fit(s.office,fonts.regular,9),font:fonts.regular,color:muted});
  L.page.drawText('Date:',{x,y:lineY-40,size:9,font:fonts.regular,color:muted});
  boxes.push({signerId:s.id,page,x,y:lineY+2,width:columnWidth,height:46,dateX:x+28,dateY:lineY-40});
  if(column===perRow-1||i===r.signers.length-1)L.y-=blockHeight;
 });
 if(r.stampBox){
  // A compact dashed box with its label inside, so it rarely forces a new page.
  L.ensure(66);
  L.page.drawRectangle({x:L.left,y:L.y-62,width:140,height:58,borderColor:rule,borderWidth:0.8,borderDashArray:[3,3]});
  L.page.drawText('Official stamp',{x:L.left+6,y:L.y-14,size:8,font:fonts.regular,color:muted});
  L.y-=66;
 }

 const pages=doc.getPages();
 pages.forEach((page,i)=>{
  const y=margins.bottom*MM-4;
  page.drawText(r.number+'  ·  '+r.title.slice(0,70),{x:margins.left*MM,y,size:7.5,font:fonts.regular,color:muted});
  const label='Page '+(i+1)+' of '+pages.length;
  page.drawText(label,{x:W-margins.right*MM-fonts.regular.widthOfTextAtSize(label,7.5),y,size:7.5,font:fonts.regular,color:muted});
  page.drawText('Document ID '+r.id,{x:margins.left*MM,y:y-10,size:6.5,font:fonts.regular,color:muted});
 });
 return {bytes:await doc.save(),boxes};
}

export type SignatureStamp={signerId:string;png?:Uint8Array;typedName?:string;signedAt:string};
export type CertificateEvent={at:string;actor:string;action:string;detail:string};

const maldivesTime=(iso:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Indian/Maldives'}).format(new Date(iso))+' MVT';

/** Stamps signatures onto the exact sent PDF and appends a certificate of completion. */
export async function completeResolution({sent,resolution:r,stamps,events,organization:org}:{sent:Uint8Array;resolution:Entry;stamps:SignatureStamp[];events:CertificateEvent[];organization:Organization}){
 const organization={name:plainOr(org.name,'the organization')};
 const doc=await PDFDocument.load(sent);
 const fonts:Fonts={regular:await doc.embedFont(StandardFonts.Helvetica),bold:await doc.embedFont(StandardFonts.HelveticaBold),italic:await doc.embedFont(StandardFonts.HelveticaOblique),script:await doc.embedFont(StandardFonts.TimesRomanBoldItalic)};
 const pages=doc.getPages();
 for(const stamp of stamps){
  const box=(r.boxes as SignatureBox[]).find(b=>b.signerId===stamp.signerId);check(box&&pages[box.page],'A signature position is missing.');
  const page=pages[box!.page];
  if(stamp.png){
   const img=await doc.embedPng(stamp.png);const scale=Math.min(box!.width/img.width,box!.height/img.height);
   page.drawImage(img,{x:box!.x,y:box!.y,width:img.width*scale,height:img.height*scale});
  } else {
   const name=plain(stamp.typedName);let size=24;while(size>10&&fonts.script.widthOfTextAtSize(name,size)>box!.width)size--;
   page.drawText(name,{x:box!.x,y:box!.y+8,size,font:fonts.script,color:rgb(0.05,0.15,0.45)});
  }
  page.drawText(maldivesTime(stamp.signedAt),{x:box!.dateX,y:box!.dateY,size:9,font:fonts.regular,color:ink});
  page.drawText('Electronically signed · signer ID '+stamp.signerId.slice(0,8),{x:box!.x,y:box!.dateY-11,size:6.5,font:fonts.regular,color:muted});
 }
 // Certificate of completion.
 const L=new Layout(doc,fonts,22*MM,22*MM,25*MM,22*MM,()=>{});
 L.paragraph('Certificate of completion',{font:fonts.bold,size:16,color:accent,gap:4});
 L.paragraph(organization.name+' · Atoll Commons Operations electronic signature record',{size:9,color:muted,gap:14});
 const facts:[string,string][]=[['Resolution',r.number+' · '+r.title],['Document ID',r.id],['Sent',maldivesTime(r.sentAt)+' by '+plain(r.sentBy)],['Completed',maldivesTime(new Date().toISOString())],['Signing order',r.sequential?'Sequential':'Any order'],['Sent document SHA-256',r.documentSha256],...(r.previousDocuments||[]).map((x:any,i:number):[string,string]=>['Earlier version '+(i+1)+' SHA-256',x.sha256+' (replaced '+maldivesTime(x.replacedAt)+')'])];
 for(const [k,v] of facts)L.paragraph(v,{hanging:k+':',size:9.5,gap:3});
 L.y-=10;L.paragraph('Signatories',{font:fonts.bold,size:12,gap:6});
 for(const s of r.signers){
  L.ensure(70);
  L.paragraph(s.name+' · '+s.office,{font:fonts.bold,size:10,gap:1});
  L.paragraph(plain(s.email),{size:9,color:muted,gap:1});
  L.paragraph('Signed '+maldivesTime(s.signedAt)+' · '+(s.method==='drawn'?'drawn signature':'typed signature')+' · '+(s.channel==='email link'?'personal link emailed to this address':s.channel==='connected app'?'connected app authorized by this signed-in account, on the signer\'s instruction':'authenticated workspace login'),{size:9,gap:1});
  if(s.signedBy)L.paragraph(plain('Signed on behalf of '+s.name+' by '+s.signedBy.name+' ('+s.signedBy.email+'), under a signing delegation from '+s.delegation?.from+(s.delegation?.until?' to '+s.delegation.until:' with no end date')+' set up by '+s.name),{size:9,gap:1});
  L.paragraph(plain('IP '+(s.ip||'not recorded')+' · '+(s.userAgent||'device not recorded')),{size:8,color:muted,gap:1});
  if(s.documentSha256&&s.documentSha256!==r.documentSha256)L.paragraph('Signed on the earlier version SHA-256 '+s.documentSha256+' (same wording; reissued after a signatory change)',{size:7.5,color:muted,gap:1});
  L.paragraph('Signature image SHA-256 '+s.signatureSha256,{size:7.5,color:muted,gap:8});
 }
 if(r.replacedSigners?.length){
  L.y-=4;L.paragraph('Replaced signatories',{font:fonts.bold,size:12,gap:6});
  for(const x of r.replacedSigners){L.ensure(40);L.paragraph(plain(x.name+' · '+x.office+' · '+x.email),{font:fonts.bold,size:9.5,gap:1});L.paragraph(plain('Replaced '+maldivesTime(x.replacedAt)+' by '+x.replacedBy+' before signing · '+x.reason),{size:8.5,color:muted,gap:6});}
 }
 L.y-=6;L.paragraph('Event history',{font:fonts.bold,size:12,gap:6});
 for(const e of events)L.paragraph(plain(e.actor+' · '+e.action+' · '+e.detail),{hanging:maldivesTime(e.at),hangingFont:fonts.regular,size:8.5,gap:2});
 L.y-=8;
 L.paragraph('Each signatory either signed in to the organization workspace with their assigned email account (directly, or through a connected app they authorized and instructed) or opened a personal signing link sent only to their email address, and confirmed their intent to sign electronically. The signatures above were applied to the document identified by the SHA-256 value shown; the pages before this certificate are that document with signatures added. This record does not by itself establish that any meeting, quorum or other procedural requirement was met.',{size:8.5,color:muted,font:fonts.italic});
 doc.setModificationDate(new Date());
 return doc.save();
}

function check(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message)}
