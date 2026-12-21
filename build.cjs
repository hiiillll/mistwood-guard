// Bundle local art with the initial document to prevent partially rendered rounds on slow connections.
// Run "node build.cjs" after changing the web source. Only the printable kit and optional worker are lazy-loaded.
const fs=require('node:fs');
const src=file=>fs.readFileSync(file,'utf8');
const data=file=>'data:image/webp;base64,'+fs.readFileSync(file).toString('base64');
const images={forest:data('forest.webp'),sprites:data('sprites.webp')};
const code="'use strict';\nconst packedArt="+JSON.stringify(images)+";\n"+['scan.js','track.js','battle.js','paper.js','main.js'].map(src).join('\n;\n');
const html=src('shell.html').replace('<!--VISTA-->',()=>src('valley.svg')).replace('/*BUNDLE_CSS*/',()=>src('style.css')).replace('/*BUNDLE_JS*/',()=>code.replace(/<\/script/gi,'<\\/script'));
fs.writeFileSync('index.html',html.replace(/\r\n/g,'\n').trimEnd()+'\n');
