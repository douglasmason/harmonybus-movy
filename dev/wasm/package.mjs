/** Copy the static server whitelist into a self-contained website directory. */
import {mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {files} from './serve.mjs';
export const siteRoot=new URL('./build/site/',import.meta.url);
// This directory is generated solely from the whitelist. Drop retired assets.
await rm(siteRoot,{recursive:true,force:true});
for(const [route,source] of files){
 const target=new URL(route==='/'?'index.html':['/joint','/move'].includes(route)?route.slice(1)+'/index.html':route.slice(1),siteRoot);
 await mkdir(new URL('.',target),{recursive:true});
 await copyFile(new URL(source,import.meta.url),target);
}
const infoURL=new URL('wasm/build/full/build-info.json',siteRoot),info=JSON.parse(await readFile(infoURL));
const hash=createHash('sha256').update(await readFile(new URL('wasm/build/full/engine.wasm',siteRoot))).digest('hex');
if(hash!==info.wasmSha256)throw new Error('Compiled engine differs from its build identification; rebuild before packaging');
const git=(...args)=>execFileSync('git',['-C',fileURLToPath(new URL('../../',import.meta.url)),...args],{encoding:'utf8'}).trim();
info.hostSource={commit:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),dirty:!!git('status','--porcelain','--untracked-files=no')};
// Publishing a mixed checkout could report a new release over an old engine.
// Keep local UI-only development possible; CI artifacts must be one clean tree.
if(process.env.GITHUB_ACTIONS==='true' && (
 info.engineSource.dirty || info.hostSource.dirty || info.engineSource.commit!==info.hostSource.commit ||
 info.engineSource.tree!==info.hostSource.tree || info.githubRunId!==process.env.GITHUB_RUN_ID ||
 info.hostSource.commit!==process.env.GITHUB_SHA
))throw new Error('Browser CI requires a clean engine and UI from the triggering commit and run');
await writeFile(infoURL,JSON.stringify(info,null,2)+'\n');
await writeFile(new URL('index.html',siteRoot),'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/move/"><a href="/move/">Open browser Move / Movy</a>');
console.log('Static website packaged in dev/wasm/build/site (serve at origin root).');
