import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const here=dirname(fileURLToPath(import.meta.url));
const vendor=join(here,'../../extension/vendor');
const {outputFiles,metafile}=await build({
  define:{process:'undefined'},absWorkingDir:here, entryPoints:['engine.js'],bundle:true,platform:'browser',
  target:'chrome111',supported:{'template-literal':false},format:'iife',globalName:'CCPi',minify:true,write:false,metafile:true,
  banner:{js:'/* Built by tools/pi/build.mjs. Licenses: pi.NOTICE.txt */'}
});
if (Object.values(metafile.outputs).some(output=>output.imports.length))
  throw Error('Unexpected external imports in Pi bundle');
const notices=[
  ['Pi AI, Pi Durable, Pi Schema, Pi Telemetry, Chord 1.10.0','LICENSE.pi'],
  ['TypeBox','node_modules/@earendil-works/pi-schema/THIRD_PARTY_NOTICES/typebox-LICENSE'],
  ['OpenAI SDK 7.59.0','node_modules/openai/LICENSE'],
  ['partial-json 0.1.7','node_modules/partial-json/LICENSE']
];
const licenses=await Promise.all(notices.map(async ([name,path])=>name+'\n'+await readFile(join(here,path),'utf8')));
await writeFile(join(vendor,'pi.NOTICE.txt'),licenses.join('\n'));
await writeFile(join(vendor,'pi.js'),outputFiles[0].contents);
console.log('Pi SDK bundle:',outputFiles[0].contents.length,'bytes');

// Package only reviewed Markdown instructions. No runtime file discovery or executable plugins.
const skills=[];
for (const name of ['subtitle-translation','subtitle-alignment']) {
  const doc=await readFile(join(here,'skills',name,'SKILL.md'),'utf8');
  const [,meta,body]=doc.replaceAll('\r\n','\n').split(/^---$/m);
  if (!meta?.includes('name: '+name+'\n') || !body?.trim()) throw Error('Invalid skill '+name);
  skills.push(body.trim().replace(/\s+/g,' '));
}
await writeFile(join(vendor,'../skills.js'),'// Generated from tools/pi/skills by tools/pi/build.mjs\nconst ccSubtitleSkills='+JSON.stringify(skills,null,2)+';\n');
