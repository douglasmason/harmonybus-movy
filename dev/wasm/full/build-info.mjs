/** Identify the compiled binary independently of publication and site packaging. */
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const git=(cwd,...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8'}).trim();
const modified=cwd=>!!git(cwd,'status','--porcelain','--untracked-files=no');
const json=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));

// candidate_release.py tags this tree, then advances release.json in a separate
// installer-only commit. Both the hardware package and browser use this candidate.
const candidate=await json('../../../integration/release-candidate.json');
const installer=await json('../../../release.json');
if(!candidate.version || !installer.version || ![candidate.previous_version,candidate.version].includes(installer.version))
 throw new Error('Browser source version and installer history disagree');

const {HB_SOURCE,SCHWUNG_SOURCE,GITHUB_RUN_ID}=process.env;
const hb=await json('../build/full/modules/midi_fx/harmonybus/module.json');
const harmonyBus={commit:git(HB_SOURCE,'rev-parse','HEAD'),version:hb.version};
const pinnedHB=(await readFile(new URL('../../../integration/harmonybus.ref',import.meta.url),'utf8')).trim();
if(!harmonyBus.version || harmonyBus.commit!==pinnedHB)throw new Error('Unexpected HarmonyBus source');
const schwungVersion=git(SCHWUNG_SOURCE,'show','HEAD:src/host/version.txt');
if(!schwungVersion)throw new Error('Missing Schwung version');
const wasm=await readFile(new URL('../build/full/engine.wasm',import.meta.url));
const info={
 schema:1,
 engineSource:{
  commit:git(root,'rev-parse','HEAD'),tree:git(root,'rev-parse','HEAD^{tree}'),
  dirty:modified(root)||modified(HB_SOURCE)||modified(SCHWUNG_SOURCE),
  integrationVersion:candidate.version,installerVersion:installer.version
 },
 harmonyBus,
 upstreamMovy:'5c01a4fe7745b730ee98111194fc64328ea2659b',
 schwung:git(SCHWUNG_SOURCE,'rev-parse','HEAD'),schwungVersion,
 nuSaw:'e3787739dfc099afe2eb447bab498d875afd8136',
 githubRunId:GITHUB_RUN_ID,
 rust:execFileSync('rustc',['--version'],{encoding:'utf8'}).trim(),
 emscripten:execFileSync('emcc',['--version'],{encoding:'utf8'}).split('\n')[0],
 engineRate:44100,wasmSha256:createHash('sha256').update(wasm).digest('hex')
};
await writeFile(new URL('../build/full/build-info.json',import.meta.url),JSON.stringify(info,null,2)+'\n');
