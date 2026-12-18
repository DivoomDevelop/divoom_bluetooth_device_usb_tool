'use strict'
const {api,handshake,check}=require('./protocol.cjs')
const {compile}=require('./media.cjs')
function service(transport){
  const queues=new Map(),targets=new Map(),streams=new Map()
  const keyOf=d=>d.serialNumber||d.path
  const close=async link=>{link.bulk?.close();await link.close()}
  function enqueue(device,fn,stream=false){
    const key=keyOf(device)
    const action=(queues.get(key)||Promise.resolve()).catch(()=>{}).then(async()=>{
      let open=streams.get(key)
      if(open){
        clearTimeout(open.timer);streams.delete(key)
        if(!stream||open.path!==device.path){await close(open.link);open=null}
      }
      const link=open?.link||await transport.open(device)
      let keep=false
      try{
        const p=open?.p||await handshake(link)
        const r=await fn(link,p)
        if(stream===true||(stream==='info'&&open)){
          const timer=setTimeout(()=>{
            const last=streams.get(key)
            if(last?.timer===timer){
              streams.delete(key)
              close(link).catch(()=>{})
            }
          },1200)
          timer.unref()
          streams.set(key,{path:device.path,p,link,timer})
          keep=true
        }
        return r
      }finally{if(!keep)await close(link)}
    })
    queues.set(key,action)
    return action.finally(()=>{if(queues.get(key)===action)queues.delete(key)})
  }
  let lastSignature
  async function discover({paths,legacy,signature}){
    const issues=[]
    if(legacy)issues.push({code:'NO_FACE_HID',message:'已发现 USB 控制接口，缺少表盘接口 FF02/02。请确认设备固件支持 USB 表盘。'})
    if(!paths.length&&!legacy)issues.push({code:'OFFLINE',message:'未发现 USB 表盘设备。请检查数据线和设备开机状态。'})
    const devices=await Promise.all(paths.map(d=>enqueue(d,(_,info)=>({d,info})).catch(e=>({error:e.message}))))
    const next=new Map()
    for(const {d,info} of devices){
      if(!info)continue
      if(next.has(info.DeviceId)){
        targets.clear()
        throw Error('检测到重复的设备 ID')
      }
      next.set(info.DeviceId,d)
    }
    for(const d of devices)if(d.error)issues.push({code:'HANDSHAKE_FAILED',message:'表盘接口握手失败，请重新连接后刷新 USB。'})
    targets.clear()
    next.forEach((v,k)=>targets.set(k,v))
    lastSignature=signature
    return {devices:devices.map(r=>r.info).filter(Boolean),issues}
  }
  return async({client,op,args:a={}},connected=()=>true)=>{
    check(['Editor','MCP'].includes(client),'未知客户端')
    const cached=(op==='video'||op==='info')&&targets.get(a.DeviceId)
    const scan=cached&&streams.has(keyOf(cached))?{paths:[cached],signature:lastSignature}:
      transport.inspect?await transport.inspect():{paths:await transport.candidates()}
    let id=a.DeviceId
    if(op==='devices'||op==='status'||!targets.has(id)||lastSignature!==scan.signature){
      const result=await discover(scan)
      if(op==='status')return result
      if(op==='devices')return result.devices
      check(result.devices.length,result.issues[0]?.message||'请连接设备')
      if(id==null){
        check(result.devices.length===1,'已连接多台设备，请指定 deviceId')
        id=result.devices[0].DeviceId
      }
    }
    const known=targets.get(id)
    const target=known&&scan.paths.find(d=>d.path===known.path&&d.serialNumber===known.serialNumber)
    check(target,'未找到指定的 DeviceId，请刷新 USB')
    return enqueue(target,async(link,p)=>{
      check(connected(),'请求已取消')
      if(id!==p.DeviceId){
        targets.delete(id)
        throw Error('USB 设备已更换，请刷新')
      }
      const usb=api(link,p,client)
      if(op==='info')return p
      if(op==='catalog')return usb.catalog()
      if(op==='list')return usb.list() // read-only across the two clients
      if(op==='fonts')return usb.list('Font')
      if(op==='video'&&a.codec&&a.codec!=='hid')return require('./bulk.cjs').send(link,p,client,target.serialNumber,a)
      if(op==='video')return usb.video(a.data,a.scale,a.holdMs,connected,client==='Editor')
      if(op==='stopVideo'){
        const metrics=await link.bulk?.stats().catch(()=>null)
        const reply=await usb.stopVideo()
        link.bulk?.close();delete link.bulk
        return metrics?{...reply,metrics}:reply
      }
      if(op==='layout')return usb.read(60000,true)
      if(op==='read')return usb.read(client==='MCP'?60000:a.ClockId)
      if(op==='write'||op==='patch'){
        let doc=a.project, ClockId=a.ClockId, BaseVersion=a.BaseVersion, layer
        if(client==='MCP'){
          check(p.canMcp,'此设备未声明兼容 MCP 表盘')
          ClockId=60000
          const patch=op==='patch'
          const current=await (patch?usb.read(60000,true):usb.inspect(60000)).catch(e=>{if(e.code!=='NOT_FOUND')throw e})
          BaseVersion=current?.Version
          if(op==='patch')check(current,'请先创建 MCP 表盘')
          const sameImage=doc.frames?.length&&current?.layered&&doc.imageKey&&doc.imageKey===current.project.imageKey
          const sameFill=doc.frames?.length===0&&current?.frameCount===0&&doc.color?.toLowerCase()===current.project.color?.toLowerCase()
          const reuse=patch&&(sameImage||sameFill||doc.frames===undefined)&&(current.layered||current.frameCount>0)
          doc={...(patch?current.project:{}),...doc}
          if(p.layers){
            layer={reuse:!!reuse,frameCount:reuse?current.frameCount:doc.frames.length,
              imageKey:reuse?current.project.imageKey:a.project.imageKey}
          }
        }
        if(!Array.isArray(doc.items))throw Error('组件列表无效')
        if(doc.items.some(i=>typeof i.type==='number')){
          const fonts=await usb.list('Font')
          check(doc.items.every(i=>typeof i.type!=='number'||fonts.includes(i.font)),'设备缺少所选字体，请重新选择')
        }
        const data=await compile(doc,p,layer)
        check(connected(),'请求已取消')
        try{
          const result=await usb.write({ClockId,BaseVersion,...data})
          return result
        }catch(e){
          if(e.code==='VERSION_CONFLICT'&&ClockId&&client==='Editor'){
            const latest=await usb.read(ClockId).catch(err=>{if(err.code!=='NOT_FOUND')throw err})
            return {conflict:true,latest:latest?.project,Version:latest?.Version,ClockId,DeviceId:id}
          }
          throw e
        }
      }
      try{return await usb.command(op,a)}
      catch(e){
        if(e.code==='CHANGE_BOOT_FIRST')throw Error('CHANGE_BOOT_FIRST · 请先选择其他开机表盘')
        if(e.code==='VERSION_CONFLICT')throw Error('VERSION_CONFLICT · 设备版本已变化，已停止操作，请重新读取设备表盘')
        throw e
      }
    },op==='stopVideo'?'stop':op==='info'?'info':op==='video')
  }
}
module.exports={service}
