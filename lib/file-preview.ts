// Files the app can show in place: photos and scans of receipts, and PDFs.
// SVG is never previewed, because it can carry script.
const IMAGES=['image/png','image/jpeg','image/gif','image/webp'];
export function previewKind(f:{mime?:unknown}|Record<string,any>):'image'|'pdf'|null{
 const mime=String(f.mime||'').toLowerCase();
 return IMAGES.includes(mime)?'image':mime==='application/pdf'?'pdf':null;
}
