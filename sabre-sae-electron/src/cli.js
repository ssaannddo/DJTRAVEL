#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path');const {run}=require('./engine');
const args=process.argv.slice(2);if(!args.length||args.includes('--help')){console.log('Uso: node src/cli.js --input archivos.zip [otros.zip ...] --out ./salida [--year 2026] [--include-review]');process.exit(0)}
const i=args.indexOf('--input'),o=args.indexOf('--out'),y=args.indexOf('--year');if(i<0||i+1>=args.length)throw Error('Indica --input <archivo, directorio o ZIP>');const until=[o,y,args.indexOf('--include-review')].filter(x=>x>i).sort((a,b)=>a-b)[0]||args.length;const files=args.slice(i+1,until);const out=o>=0?args[o+1]:path.join(process.cwd(),'salida');const cfg=JSON.parse(fs.readFileSync(path.join(__dirname,'../config.json'),'utf8'));if(y>=0)cfg.yearFallback=Number(args[y+1]);const res=run(files,out,cfg,{includeReview:args.includes('--include-review')});console.log(JSON.stringify({resumen:res.totals,archivos:res.paths},null,2));
