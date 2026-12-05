import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { acquireProcessFileLock } from '../lib/process-file-lock.mjs';

test('lock impide simultaneidad y se libera tras SIGKILL sin eliminar el archivo',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'radarrisas-c2-flock-')), path=join(dir,'lock');
  const url=new URL('../lib/process-file-lock.mjs',import.meta.url).href;
  const code=`import {acquireProcessFileLock} from ${JSON.stringify(url)};await acquireProcessFileLock(${JSON.stringify(path)});console.log('READY');setInterval(()=>{},1000);`;
  const owner=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});
  try {
    const [data]=await once(owner.stdout,'data');assert.match(data.toString(),/READY/);
    await assert.rejects(acquireProcessFileLock(path,{onLost:()=>{}}),/Otro proceso/);
    owner.kill('SIGKILL');await once(owner,'exit');
    let release;
    for(let i=0;i<50;i++){
      try {release=await acquireProcessFileLock(path,{onLost:()=>{}});break;}
      catch(error){if(!/Otro proceso/.test(error.message))throw error;await new Promise(resolve=>setTimeout(resolve,20));}
    }
    assert.ok(release,'El lock no se liberó tras SIGKILL');
    await assert.rejects(acquireProcessFileLock(path,{onLost:()=>{}}),/Otro proceso/);
    await release();
  } finally { if(owner.exitCode===null && owner.signalCode===null)owner.kill('SIGKILL');rmSync(dir,{recursive:true,force:true}); }
});

test('archivos de lock independientes no proporcionan exclusión distribuida',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'radarrisas-c2-separate-locks-'));
  let first,second;
  try {
    first=await acquireProcessFileLock(join(dir,'runner-a'),{onLost:()=>{}});
    second=await acquireProcessFileLock(join(dir,'runner-b'),{onLost:()=>{}});
    assert.ok(first && second);
  } finally {if(second)await second();if(first)await first();rmSync(dir,{recursive:true,force:true});}
});
