'use strict';
const path=require('node:path');
const months={JAN:1,FEB:2,MAR:3,APR:4,MAY:5,JUN:6,JUL:7,AUG:8,SEP:9,OCT:10,NOV:11,DEC:12};
const decoder=new TextDecoder('windows-1252');
const fixed=(s,start,length)=>s.slice(start-1,start-1+length).trim();
function ddmmm(v,year){let m=/^(\d\d)([A-Z]{3})$/.exec(String(v||'').trim().toUpperCase());if(!m||!months[m[2]]||!year)return null;let iso=`${year}-${String(months[m[2]]).padStart(2,'0')}-${m[1]}`;return Number.isFinite(Date.parse(iso+'T12:00:00Z'))?iso:null;}
function parseM5(l){const item=fixed(l,3,2),nameItem=fixed(l,5,2),link=l.slice(6,7).trim();const raw=l.slice(7).trim();const parts=raw.split('/').map(s=>s.trim());const last=parts[parts.length-1]||'';const slashCarrier=/^[A-Z0-9]{2}$/.test(parts[0]||'')&&/^\d{8,13}$/.test(parts[1]||'');if(slashCarrier)parts.splice(0,2,parts[0]+'#'+parts[1]);const isEmd=last==='EMD';const isTicket=last==='E'||/^E[-@]/.test(last);const hotel=/\*TTHTL/i.test(last)||/^XPEDIA/i.test(parts[0]||'');let fare=null,taxes=[],unit=null,doc=parts[0],commission=null;
if(isTicket||isEmd){if(parts.length>=8){commission=parts[1];fare=amount(parts[2]);taxes=[amount(parts[3]),amount(parts[4]),amount(parts[5])];unit=parts[6];}}
else if(hotel){let p=parts.findIndex(x=>/^P?\d+(\.\d+)?$/.test(x) && x!==parts[0]); // no confiar en esta posición; formato XPEDIA/FPT/P0/base/tax1/tax2/ONE
 if(parts[1]==='FPT'){fare=amount(parts[3]);taxes=[amount(parts[4]),amount(parts[5])];unit=parts[6];}}
let m=/\bCA\s*(\d+)\.\d+/.exec(raw);let passenger=m?Number(m[1]):Number(nameItem);
const carrier=/^([A-Z0-9]{2})[#/](\d{8,13})$/.exec(doc);let ticket=carrier?carrier[1]+'-'+carrier[2]:null;
return {item,nameItem,link,raw,parts,document:doc,ticket,passenger,kind:isEmd?'emd':isTicket?'ticket':hotel?'hotel':'other',fare,taxes,unit,commission};}
function amount(s){if(s==null)return null;const t=String(s).trim().replace(/^D/,'').replace(/^P/,'');return /^-?\d+(\.\d+)?$/.test(t)?Number(t):null;}
function parseIur(buffer,filename='archivo.FIL',yearFallback=null){const text=decoder.decode(buffer);const lines=text.split(/\r\n|\n|\r/);const a=lines.find(x=>x.startsWith('AA')&&x.includes('M0'))||'';
if(!a||a.length<230)throw Error('No se encontró cabecera IUR AA/M0 válida');
const pnr=fixed(a,54,8)||path.basename(filename).slice(0,6);const type=fixed(a,14,1);const counts={m1:Number(fixed(a,187,3)||0),m3:Number(fixed(a,193,3)||0),m5:Number(fixed(a,199,3)||0)};
const m1=[],m3=[],m5=[],m8=[],m9=[],mg=[],mx=[];
for(const l of lines){if(/^M1\d\d/.test(l)){m1.push({id:Number(fixed(l,3,2)),name:fixed(l,5,64)})}
else if(/^M3\d\d/.test(l)){const code=fixed(l,15,3),id=Number(fixed(l,3,2)),link=fixed(l,6,1);if(code==='AIR')m3.push({id,link,kind:'air',status:fixed(l,8,2),dateRaw:fixed(l,10,5),year:Number(fixed(l,236,4))||null,origin:fixed(l,19,3),destination:fixed(l,39,3),airline:fixed(l,59,2),flight:fixed(l,61,5),selected:fixed(l,233,1)==='1'});
else if(['HHT','HHL','HHX','HTL'].includes(code)){const extra=l.slice(code==='HHT'||code==='HTL'?35:103).split('/');const txt=l.slice(35);const name=code==='HHT'||code==='HTL'?extra[2]:fixed(l,61,32);const room=code==='HHT'||code==='HTL'?extra[3]:'';let rate=code==='HHT'||code==='HTL'?extra[4]:null;const end=(extra[1]||'').match(/OUT(\d\d[A-Z]{3})/);m3.push({id,link,kind:'hotel',code,status:fixed(l,8,2),dateRaw:fixed(l,10,5),name:name||'',roomType:room||'',rooms:Number(fixed(l,19,2))||1,confirmation:fixed(l,21,15),checkOutRaw:end?end[1]:null,rate:rate||null,description:txt});}
else m3.push({id,kind:'other',code,status:fixed(l,8,2)});}
else if(/^M5\d\d/.test(l))m5.push(parseM5(l));
else if(/^M8\d\d/.test(l))m8.push(l.slice(5).trim());
else if(/^M9\d\d/.test(l))m9.push(l.slice(5).trim());
else if(/^MG/.test(l))mg.push(l);
else if(/^MX/.test(l)&&l.length>12)mx.push(l);}
const yearCandidates=m3.filter(v=>v.kind==='air'&&v.year>=2020&&v.year<=2100).map(v=>v.year);
const year=yearCandidates.length?yearCandidates.sort((x,y)=>x-y)[0]:yearFallback;
const creationRaw=fixed(a,226,5)||a.slice(2,7);
const creation=ddmmm(creationRaw,year);
return {filename:path.basename(filename),pnr,transactionType:type,duplicate:fixed(a,88,1)==='D',previouslyInvoiced:fixed(a,32,1)==='Y',creationRaw,creation,year,yearSource:yearCandidates.length?'segmento AIR':yearFallback?'año configurado':null,invoiceSabre:fixed(a,37,7),m1,m3,m5,m8,m9,mg,mx,counts,warnings:[]};}
module.exports={parseIur,ddmmm,amount};
