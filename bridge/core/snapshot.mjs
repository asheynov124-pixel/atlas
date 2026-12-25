// Takes a snapshot of the repository's public state with `gh api`. Run: node snapshot.mjs
// Keeps only what a signed-out visitor to the repository can see. No names, no emails.
import {execFile} from 'node:child_process'; import {promisify} from 'node:util'; import {writeFileSync} from 'node:fs';
const run=promisify(execFile), R='repos/asheynov124-pixel/atlas';
const api=async(p,soft)=>{for(let i=0;i<3;i++){try{return JSON.parse((await run('gh',['api',p],{maxBuffer:1e8})).stdout)}catch(e){if(soft&&i==2)return null;if(i==2)throw e;await new Promise(r=>setTimeout(r,800))}}};
const pool=async(xs,f,n=8)=>{const o=[];let i=0;await Promise.all(Array(n).fill(0).map(async()=>{while(i<xs.length){const k=i++;o[k]=await f(xs[k])}}));return o};
const clean=s=>(s||'').replace(/\r/g,'').replace(/<!--[\s\S]*?-->/g,'').replace(/Co-Authored-By:.*|Claude-Session:.*|🤖.*|https:\/\/claude\.ai\/\S*/gi,'').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,'').trim();
const takenAt=new Date().toISOString();
const [prs,brs]=[await api(`${R}/pulls?state=all&per_page=100`),await api(`${R}/branches?per_page=100`)];
const checksOf=async sha=>{const [c,s]=[await api(`${R}/commits/${sha}/check-runs?per_page=100`,1),await api(`${R}/commits/${sha}/status`,1)];
 const runs=(c?.check_runs||[]).map(r=>({name:r.name,status:r.status,conclusion:r.conclusion,at:r.completed_at||r.started_at,url:r.html_url}));
 for(const x of s?.statuses||[])runs.push({name:x.context,status:x.state==='pending'?'in_progress':'completed',conclusion:x.state==='pending'?null:x.state==='success'?'success':'failure',at:x.updated_at,url:x.target_url});
 return runs};
const branches=await pool(brs.filter(b=>b.name!=='main'),async b=>{const [c,k]=[await api(`${R}/compare/main...${encodeURIComponent(b.name)}`,1),await api(`${R}/commits?sha=${b.commit.sha}&per_page=100`,1)];
 const own=(c?.commits||[]).map(x=>({sha:x.sha.slice(0,7),at:x.commit.committer.date,msg:clean(x.commit.message).split('\n')[0].slice(0,140)}));
 const dirs={};for(const f of c?.files||[]){const d=f.filename.includes('/')?f.filename.split('/')[0]:'(root)';dirs[d]=(dirs[d]||0)+1}
 return {name:b.name,sha:b.commit.sha,at:k?.[0]?.commit.committer.date,msg:clean(k?.[0]?.commit.message).split('\n')[0].slice(0,140),ahead:c?.ahead_by??null,behind:c?.behind_by??null,commits:own.slice(-60),folders:Object.entries(dirs).sort((a,b)=>b[1]-a[1]).slice(0,4).map(x=>x[0]),checks:await checksOf(b.commit.sha)}});
const pulls=await pool(prs,async p=>{let d=await api(`${R}/pulls/${p.number}`);for(let i=0;i<5&&p.state==='open'&&d.mergeable===null;i++){await new Promise(r=>setTimeout(r,1500));d=await api(`${R}/pulls/${p.number}`)}const rv=await api(`${R}/pulls/${p.number}/reviews?per_page=50`,1);
 return {number:p.number,title:clean(p.title),state:p.merged_at?'merged':p.state,draft:p.draft,branch:p.head.ref,sha:p.head.sha,createdAt:p.created_at,updatedAt:p.updated_at,mergedAt:p.merged_at,closedAt:p.closed_at,additions:d.additions,deletions:d.deletions,files:d.changed_files,commits:d.commits,comments:d.comments,reviewComments:d.review_comments,mergeable:d.mergeable_state,reviews:(rv||[]).map(r=>({state:r.state,at:r.submitted_at})),body:clean(p.body).slice(0,p.state==='open'?700:220)}});
const mc=await api(`${R}/commits?sha=main&per_page=100`);
const main=mc.map(x=>({sha:x.sha.slice(0,7),at:x.commit.committer.date,msg:clean(x.commit.message).split('\n')[0].slice(0,140)}));
writeFileSync(new URL('snapshot.json',import.meta.url),JSON.stringify({repo:'asheynov124-pixel/atlas',takenAt,pulls,branches,main}));
console.log(takenAt,pulls.length,branches.length);
