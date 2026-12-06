import { spawn } from 'node:child_process';

// A kernel-held flock survives while this helper's stdin is open. If the Node
// owner dies, the pipe closes and the helper exits; the inode is never removed.
// Python's standard library supplies the same POSIX primitive on macOS/Linux.
const helper=`import fcntl,sys
f=open(sys.argv[1],'a')
try:
 fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
except BlockingIOError:
 sys.exit(73)
sys.stdout.write('LOCKED\\n')
sys.stdout.flush()
sys.stdin.buffer.read()
`;
// Unbuffered print() may emit the text and its newline as separate writes, so
// the reply is framed by newline rather than by the first stdout chunk.
const READY_LINE='LOCKED';

export async function acquireProcessFileLock(path, {timeoutMs=5000,onLost=()=>{process.kill(process.pid,'SIGTERM');}}={}) {
  if(typeof path!=='string' || !path || !Number.isInteger(timeoutMs) || timeoutMs<1) throw new Error('Lock inválido');
  const child=spawn('python3',['-u','-c',helper,path],{stdio:['pipe','pipe','ignore']});
  let ready=false,releasing=false;
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Tiempo de espera de lock agotado')),timeoutMs);
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',code=>{if(!ready){clearTimeout(timer);reject(new Error(code===73?'Otro proceso conserva el lock':'No se pudo adquirir el lock'));}});
      let reply='';
      const onData=data=>{
        reply+=data.toString();
        const end=reply.indexOf('\n');
        if(end<0 && reply.length<=READY_LINE.length)return;
        child.stdout.off('data',onData);
        if(end<0 || reply!==`${READY_LINE}\n`){clearTimeout(timer);reject(new Error('Respuesta de lock inválida'));return;}
        ready=true;clearTimeout(timer);resolve();
      };
      child.stdout.on('data',onData);
    });
  } catch(error) {child.kill();throw error;}
  child.once('exit',()=>{if(!releasing)onLost();});
  if(child.exitCode!==null || child.signalCode!==null) {onLost();throw new Error('Lock finalizó inesperadamente');}
  return async()=>{
    if(child.exitCode!==null || child.signalCode!==null)throw new Error('Lock finalizó inesperadamente');
    releasing=true;
    const exited=new Promise(resolve=>child.once('exit',resolve));
    child.stdin.end();await exited;
  };
}
