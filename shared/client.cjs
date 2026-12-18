'use strict'
const net=require('node:net'),os=require('node:os'),path=require('node:path')
const {spawn}=require('node:child_process')
const {createHash}=require('node:crypto')
const user=createHash('sha256').update(os.homedir()).digest('hex').slice(0,12)
const socket=process.platform==='win32'?'\\\\.\\pipe\\divoom-watchface-'+user:path.join(os.tmpdir(),'divoom-'+user+'.sock')
let idleVideo
function send(req) {
  return new Promise((resolve,reject)=>{
    const keep=req.op==='video'
    const reuse=keep&&idleVideo?.writable&&!idleVideo.destroyed&&!idleVideo.readableEnded
    const c=reuse?idleVideo:net.createConnection(socket)
    if(keep)idleVideo=null
    c.ref()
    let data=''
    c.setEncoding('utf8')
    const timeout=()=>c.destroy(Error('USB 请求超时'))
    c.setTimeout(600000,timeout)
    let connected=false
    const write=()=>{
      connected=true
      c.write(JSON.stringify({...req,keep})+'\n')
    }
    const read=part=>{
      data+=part
      if(keep&&data.endsWith('\n'))finish(true)
    }
    const fail=e=>{
      if(!connected&&['ENOENT','ECONNREFUSED','EBUSY'].includes(e.code))e.retryConnect=true
      reject(e)
    }
    const end=()=>finish(false)
    function finish(reusable){
      c.off('data',read).off('end',end).off('error',fail).off('timeout',timeout)
      if(reusable&&!idleVideo&&c.writable){
        idleVideo=c
        c.unref().setTimeout(2000)
      }else c.destroy()
      try{
        const r=JSON.parse(data)
        if(r.error)reject(Object.assign(Error(r.error),{code:r.code}))
        else resolve(r.data)
      }catch(e){reject(e)}
    }
    if(!reuse){
      c.on('timeout',()=>{if(c===idleVideo)c.destroy()})
      c.on('error',()=>{})
      c.on('close',()=>{if(idleVideo===c)idleVideo=null})
    }
    c.on('data',read).once('end',end).once('error',fail)
    if(reuse)write()
    else c.once('connect',write)
  })
}
async function request(client,op,args={}){
  for(let i=0;i<50;i++){
    try{return await send({client,op,args})}
    catch(e){
      if(!e.retryConnect)throw e
      if(!i){
        const p=spawn(process.execPath,[path.join(__dirname,'broker.cjs')],{
          env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},detached:true,stdio:'ignore',windowsHide:true})
        p.unref()
      }
      await new Promise(r=>setTimeout(r,100))
    }
  }
  throw Error('无法启动本地 USB 代理')
}
module.exports={request,socket}
