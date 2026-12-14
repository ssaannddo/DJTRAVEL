'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {parseIur}=require('./iur');const {readZip}=require('./zip');const {toXlsx}=require('./xlsx');
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const eq=(a,b,tol=0.02)=>a!=null&&b!=null&&Math.abs(a-b)<=tol;
function loadFiles(paths){const out=[];const recurse=p=>{const stat=fs.statSync(p);if(stat.isDirectory()){for(const n of fs.readdirSync(p))recurse(path.join(p,n));return;}if(/\.zip$/i.test(p)){for(const f of readZip(p))out.push({name:f.name,source:path.basename(p)+'/'+f.name,data:f.data});}else if(/\.(fil|pnr)$/i.test(p))out.push({name:path.basename(p),source:p,data:fs.readFileSync(p)});};for(const p of paths)recurse(path.resolve(p));return out;}
function issue(out,code,severity,msg,extra={}){out.issues.push({code,severity,message:msg,...extra});}
function row(key,pnr,product,quantity,price,observPart,cfg,kind,source){const r=Array(25).fill(null);r[0]=key;r[1]=null;r[2]=pnr.creation;r[3]=pnr.pnr;r[4]=product;r[5]=quantity;r[6]=price;r[12]=kind==='tua'?cfg.esquemaTua:cfg.esquemaGravado;r[16]=kind==='tua'?cfg.impuesto4Tua:cfg.impuesto4Gravado;r[21]=`PNR ${pnr.pnr} | SABRE ${pnr.filename} | SERIE ${key.replace(/[0-9]+$/,'')}`;r[22]=observPart;return r;}
function flightType(pnr){const air=pnr.m3.filter(x=>x.kind==='air'&&!['XX','HX','UC','UN'].includes(x.status));if(!air.length)return null;const first=air[0],last=air[air.length-1];return {air,roundTrip:air.length>=2&&first.origin===last.destination};}
function getEmdCategory(pnr,m5){const text=pnr.m8.concat(pnr.m9).join(' ').toUpperCase();const seat=/\bASIENTO\b|\bSEAT\b|\bSEATS\b/.test(text);const bag=/\bEQUIPAJE\b|\bBAGGAGE\b|\bMALETA\b/.test(text);if(pnr.m5.filter(m=>m.kind==='emd').length!==1||seat===bag)return null;return seat?'asiento':'equipaje';}
function plan(pnr,cfg){const out={pnr:pnr.pnr,source:pnr.filename,issues:[],lines:[],series:null,creation:pnr.creation,documentos:pnr.m5.length};if(!pnr.creation)issue(out,'FECHA','bloqueante','No se pudo determinar año y fecha del IUR');if(pnr.duplicate)issue(out,'DUP_IUR','bloqueante','IUR indica duplicado (IU0DUP)');
if(['3','5','C','F','G','7'].includes(pnr.transactionType))issue(out,'TRANSACCION','bloqueante',`Tipo ${pnr.transactionType}: no corresponde a una nueva venta`);
const fl=flightType(pnr);const hotels=pnr.m3.filter(x=>x.kind==='hotel');const hasAir=!!fl,hasHotel=hotels.length>0;out.series=hasAir&&hasHotel?'VH':hasAir?'V':hasHotel?'H':null;
if(!out.series)issue(out,'SIN_SERVICIOS','bloqueante','No contiene vuelos u hoteles reconocidos');
if(pnr.yearSource==='año configurado')issue(out,'ANIO_CONFIGURADO','aviso','Año de la fecha IUR inferido por configuración; no aparece explícito en el registro de hotel');
if(pnr.previouslyInvoiced)issue(out,'FACTURADO','aviso','IU0PIV indica previamente facturado; comprobar si procede nuevo pedido');
if(pnr.counts.m5!==pnr.m5.length)issue(out,'COUNT_M5','aviso',`Conteo M5 ${pnr.counts.m5} vs ${pnr.m5.length}`);
const candidates=[];
for(const doc of pnr.m5){let context={documento:doc.document,archivo:pnr.filename};
if(!Number.isFinite(doc.fare)||doc.fare<=0||!doc.unit||doc.unit!=='ONE'){issue(out,'M5_INDETERMINADO','bloqueante','Documento M5 sin base positiva interpretable o unidad ONE',context);continue;}
if(doc.kind==='ticket'){
 if(!fl){issue(out,'BOLETO_SIN_AIR','bloqueante','Boleto sin segmentos AIR para describirlo',context);continue;}
 const [t1,t2,t3]=doc.taxes;const ivaExpected=round(doc.fare*.16);
 // Caso validado: 0 / IVA 16% / TUA. También permite IVA 16% y TUA cero.
 if(!eq(t1,0)||!eq(t2,ivaExpected)||t3==null||t3<0){issue(out,'IMPUESTOS_AIRE_NO_VALIDADOS','bloqueante',`Patrón fuera de regla validada: base=${doc.fare}, impuestos=${JSON.stringify(doc.taxes)}; no se distribuye automáticamente`,context);continue;}
 const route=fl.air.map(x=>`${x.airline}${x.flight} ${x.origin}-${x.destination} ${x.dateRaw}${x.year||''}`).join(' / ');
 const pname=pnr.m1.find(v=>v.id===doc.passenger)?.name||'';
 const baseObs=`VUELO ${fl.roundTrip?'REDONDO':'SENCILLO'} ${route}; PNR ${pnr.pnr}; BOLETO ${doc.ticket||doc.document}`+(pname?`; PASAJERO ${pname}`:'');
 candidates.push({kind:'air',sku:fl.roundTrip?cfg.productos.vueloRedondo:cfg.productos.vueloSencillo,price:doc.fare,qty:1,obs:baseObs,doc:doc.ticket||doc.document});
 if(t3>0)candidates.push({kind:'tua',sku:cfg.productos.tua,price:t3,qty:1,obs:`TUA BOLETO ${doc.ticket||doc.document}; ${route}; PNR ${pnr.pnr}`,doc:(doc.ticket||doc.document)+'_TUA'});
 }
 else if(doc.kind==='hotel'){
 let matches=hotels.filter(h=>doc.link&&h.link===doc.link);if(matches.length!==1&&hotels.length===1&&pnr.m5.filter(x=>x.kind==='hotel').length===1)matches=[hotels[0]];
 if(matches.length!==1){issue(out,'HOTEL_SIN_RELACION','bloqueante','No es posible asociar de forma única M5 a un hotel M3',context);continue;}
 const h=matches[0];const [t1,t2]=doc.taxes; if(!eq(t1,0)||!eq(t2,round(doc.fare*.16))){issue(out,'IMPUESTOS_HOTEL_NO_VALIDADOS','bloqueante','Impuestos hoteleros M5 no concuerdan con 16%; requiere validación',context);continue;}
 const sku=/SGL/.test(h.roomType)?cfg.productos.hotelSencillo:/DBL/.test(h.roomType)?cfg.productos.hotelDoble:cfg.productos.hotelGenerico;
 candidates.push({kind:'hotel',sku,qty:1,price:doc.fare,doc:doc.document,obs:`HOSPEDAJE ${h.name||'SIN NOMBRE'}; ${h.dateRaw||''}-${h.checkOutRaw||''}; HAB ${h.roomType||'NO INDICADO'}; ${h.rooms} HABITACION(ES); CONF ${h.confirmation||'NO INDICADA'}; PNR ${pnr.pnr}`});
 }
 else if(doc.kind==='emd'){
 let cat=getEmdCategory(pnr,doc);if(!cat){issue(out,'EMD_SIN_CLASIFICACION','bloqueante','EMD sin asociación inequívoca a ASIEN o EQUIP; no se inventa el artículo',context);continue;}
 issue(out,'EMD_TEXTO','aviso','Clasificación EMD basada en observación textual; confirmar código de motivo de emisión MG');const [t1,t2,t3]=doc.taxes;if(!eq(t1,0)||!eq(t2,round(doc.fare*.16))||!eq(t3,0)){issue(out,'EMD_IMPUESTOS_NO_VALIDADOS','bloqueante','Impuestos EMD fuera de regla validada',context);continue;}
 candidates.push({kind:'emd',sku:cfg.productos[cat],qty:1,price:doc.fare,doc:doc.ticket||doc.document,obs:`EMD ${cat==='asiento'?'ASIENTO':'EQUIPAJE'}; DOCUMENTO ${doc.ticket||doc.document}; PNR ${pnr.pnr}`});
 }
 else issue(out,'M5_NO_SOPORTADO','bloqueante',`Formato M5 no clasificado: ${doc.document}`,context);
}
if(!pnr.m5.length)issue(out,'SIN_M5','bloqueante','PNR sin líneas contables M5');
if(!candidates.length)issue(out,'SIN_PARTIDAS','bloqueante','Ninguna partida cuenta con precio seguro para exportación');
out.candidates=candidates;out.hasBlocking=out.issues.some(x=>x.severity==='bloqueante');return out;}
function processFiles(files,cfg,opts={}){const records=[],problems=[],seenFiles=new Set();for(const f of files){const sha=crypto.createHash('sha256').update(f.data).digest('hex');if(seenFiles.has(sha)){problems.push({file:f.source,code:'ARCHIVO_REPETIDO',detail:'Contenido duplicado exacto; omitido'});continue;}seenFiles.add(sha);try{const p=parseIur(f.data,f.name,cfg.yearFallback);p.source=f.source;records.push(p);}catch(e){problems.push({file:f.source,code:'LECTURA',detail:e.message});}}
const grouped=new Map();for(const r of records){const k=r.pnr; if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(r);}const all=[],plans=[],counters={V:cfg.folioInicial,H:cfg.folioInicial,VH:cfg.folioInicial},seenDocs=new Map();
for(const [pnr,group] of grouped){let selected=group[0];const union=[...selected.m5];const docs=new Set(union.map(v=>v.document+'|'+v.kind+'|'+v.fare));for(const another of group.slice(1)){for(const m of another.m5){const sig=m.document+'|'+m.kind+'|'+m.fare;if(!docs.has(sig)){union.push(m);docs.add(sig);}}}
selected={...selected,m5:union};const result=plan(selected,cfg);result.sources=group.map(x=>x.source);if(group.length>1)issue(result,'PNR_REPETIDO','aviso',`Se agruparon ${group.length} archivos del PNR; revisar transacciones múltiples`);
// Evitar exportar un boleto/EMD repetido entre distintos PNR.
for(const c of result.candidates){if(!c.doc||c.kind==='hotel')continue;if(seenDocs.has(c.doc)){issue(result,'DOCUMENTO_DUPLICADO','bloqueante',`Documento también presente en ${seenDocs.get(c.doc)}`,{documento:c.doc});}else seenDocs.set(c.doc,pnr);}
result.hasBlocking=result.issues.some(x=>x.severity==='bloqueante');const eligible=!!result.series&&result.creation&&result.candidates.length>0&&!result.hasBlocking;const canExport=eligible||opts.includeReview&&result.candidates.length>0&&result.series&&result.creation&&!selected.duplicate&&!['3','5','C','F','G','7'].includes(selected.transactionType);
result.status=eligible?'LISTO':canExport?'REVISION_EXPORTADA':'REVISION';if(canExport){let series=result.series,key=series+String(counters[series]++);result.clave=key;for(const c of result.candidates){if(!c.sku||!Number.isFinite(c.price))continue;all.push(row(key,selected,c.sku,c.qty,c.price,c.obs,cfg,c.kind));}}
plans.push(result);}
const totals={archivos:files.length,registrosValidos:records.length,pnr:plans.length,pedidosExportados:plans.filter(x=>x.clave).length,partidas:all.length,pendientes:plans.filter(x=>x.status==='REVISION').length,erroresLectura:problems.length,series:counters};return {rows:all,plans,problems,totals};}
function run(inputPaths,outDir,cfg,opts={}){const files=loadFiles(inputPaths);if(!files.length)throw Error('No se encontraron archivos .FIL / .PNR');const result=processFiles(files,cfg,opts);fs.mkdirSync(outDir,{recursive:true});const excel=path.join(outDir,'Layout_SAE_25_columnas.xlsx'),report=path.join(outDir,'Reporte_validacion.json'),summary=path.join(outDir,'Incidencias.csv');fs.writeFileSync(excel,toXlsx(result.rows));fs.writeFileSync(report,JSON.stringify({...result,rows:undefined},null,2),'utf8');const csv=[['PNR','Archivo','Estado','Clave','Codigo','Severidad','Detalle'].join(',')];function q(v){return '"'+String(v??'').replace(/"/g,'""')+'"';}for(const p of result.plans){if(!p.issues.length)csv.push([p.pnr,p.source,p.status,p.clave,'SIN_INCIDENTES','',''].map(q).join(','));for(const i of p.issues)csv.push([p.pnr,p.source,p.status,p.clave,i.code,i.severity,i.message].map(q).join(','));}for(const x of result.problems)csv.push(['',x.file,'ERROR','',x.code,'bloqueante',x.detail].map(q).join(','));fs.writeFileSync(summary,'\ufeff'+csv.join('\r\n'),'utf8');return {...result,paths:{excel,report,summary}};}
module.exports={loadFiles,processFiles,plan,run};
