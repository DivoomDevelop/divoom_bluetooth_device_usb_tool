'use strict'
const net=require('node:net'),fs=require('node:fs')
const {socket}=require('./client.cjs')
const handle=require('./service.cjs').service(require('./hid.cjs'))
let clients=0,timer
function idle(){
  clearTimeout(timer)
  if(!clients)timer=setTimeout(()=>server.close(()=>process.exit(0)),30000)
}
const server=net.createServer(c=>{
  clients++;idle()
  c.on('error',()=>{})
  c.on('close',()=>{clients--;idle()})
  c.setEncoding('utf8')
  let line='',done=false
  c.on('data',async part=>{
    if(done)return
    line+=part
    if(line.length>96*1024*1024)return c.destroy()
    if(!line.includes('\n'))return
    done=true
    try{
      const req=JSON.parse(line);line=''
      const data=await handle(req,()=>!c.destroyed)
      if(!c.destroyed&&req.keep&&req.op==='video'){
        done=false
        c.write(JSON.stringify({data})+'\n')
      }else if(!c.destroyed)c.end(JSON.stringify({data}))
    }catch(e){
      if(!c.destroyed)c.end(JSON.stringify({error:e.message,code:e.code}))
    }
  })
})
process.umask(0o077)
server.on('error',e=>{
  if(e.code!=='EADDRINUSE')throw e
  if(process.platform==='win32')process.exit(0)
  const probe=net.connect(socket,()=>process.exit(0))
  probe.on('error',err=>{
    if(err.code==='ECONNREFUSED'&&fs.lstatSync(socket).isSocket()){
      fs.unlinkSync(socket);server.listen(socket,idle)
    }else process.exit(0)
  })
})
server.listen(socket,idle)
