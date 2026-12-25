const fs=require('fs'),d=__dirname+'/src/';let h=fs.readFileSync(d+'0-head.html','utf8');let r='';for(let i=0;i<12;i++){const a=i/12*6.2832,b=a+.26;r+=`<path d="M60 60L${(60+90*Math.cos(a)).toFixed(1)} ${(60+90*Math.sin(a)).toFixed(1)}L${(60+90*Math.cos(b)).toFixed(1)} ${(60+90*Math.sin(b)).toFixed(1)}Z"/>`}
h=h.replace('PLACERAYS',r).replace('PORTRAIT',fs.readFileSync(d+'portrait.svg','utf8'));
fs.writeFileSync(__dirname+'/index.html',h+['1-geo','2-paint','3-types','4-ground','5-gl','6-live','7-hud'].map(f=>fs.readFileSync(d+f+'.js','utf8')).join('\n')+'\n</script></body></html>\n');
