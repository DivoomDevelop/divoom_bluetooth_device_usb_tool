'use strict'
const { randomUUID } = require('node:crypto')
const { crc32 } = require('node:zlib')
const MAX_BYTES = 12 * 1024 * 1024
function check(ok, error) { if (!ok) throw Error(error) }
function profile(info) {
  const {DeviceId, Hardware, CanvasWidth:w, CanvasHeight:h, Protocol, ScreenCount=1} = info
  check(Number.isSafeInteger(DeviceId) && DeviceId>0 && Number.isInteger(Hardware) && Hardware>0, '设备标识无效')
  check(Protocol===1 && [w,h].every(n=>Number.isInteger(n)&&n>0&&n<=4096), '协议或画布尺寸不兼容')
  check(Hardware!==343 || (w===160 && h===128), 'Tivoo Mini 画布尺寸异常')
  // Older firmware reports only the canvas. A separate physical LCD may have a different aspect ratio.
  const pair=info.LcdWidth!=null||info.LcdHeight!=null?[info.LcdWidth,info.LcdHeight]:
    info.ScreenWidth!=null||info.ScreenHeight!=null?[info.ScreenWidth,info.ScreenHeight]:[w,h]
  const [videoWidth,videoHeight]=pair
  check(pair.every(n=>Number.isInteger(n)&&n>0&&n<=4096),'LCD 尺寸无效')
  const caps = new Set(Array.isArray(info.Capabilities)?info.Capabilities:[])
  const min=Math.max(60001,info.ToolClockMin), max=Math.min(69999,info.ToolClockMax)
  const common=ScreenCount===1 && caps.has('LocalClock') && info.ClockSchema===1 &&
    info.ComponentSet==='TivooMiniV1' && info.AssetFormats?.includes(31) &&
    !(w%16 || h%16) && w<=4080 && h<=4080 && Number.isInteger(info.MaxChunkBytes) &&
    info.MaxChunkBytes>=3 && Number.isInteger(info.MaxJsonBytes) && info.MaxJsonBytes>=512
  return {...info, w,h,videoWidth,videoHeight,min,max, canEdit:!!common && Number.isInteger(min)&&Number.isInteger(max)&&min<=max,
    canMcp:!!common && info.McpClockId===60000, animation:!!common && caps.has('Animation'),
    layers:!!common&&caps.has('McpLayers')&&w*h<=65536, video565:ScreenCount===1&&caps.has('Video565')&&Number.isInteger(info.MaxChunkBytes)&&info.MaxChunkBytes>=3&&info.MaxJsonBytes>=512,
    brightness:caps.has('Brightness'), power:caps.has('ScreenPower'), select:caps.has('ClockSelect'),
    boot:!!common && caps.has('PowerOnClock'), fonts:caps.has('FontList'),
    chunk:(common||caps.has('Video565')) ? 3*Math.floor(Math.min(768,info.MaxChunkBytes,(info.MaxJsonBytes-300)*.75)/3) : 0}
}
function failure(reply) {
  const e = Error(reply.Error||'USB '+reply.ReturnCode)
  Object.assign(e,{code:reply.Error,version:reply.Version})
  return e
}
async function handshake(link) {
  const r=await link.call('Device/GetHardwareVersion',{})
  if(r.ReturnCode!==0) throw failure(r)
  return profile(r)
}
function api(link,p,client) {
  const mcp=client==='MCP'
  const call=async(Command,values={})=>{
    const quick=Command==='Device/PutVideoFrame'&&p.Capabilities.includes('VideoAck')
    const r=await link.call(Command,{...values,DeviceId:p.DeviceId,Client:client,...(quick?{Quick:1}:{})})
    if(quick&&r.V===1){
      check(r.D===p.DeviceId&&[0,1].includes(r.A)&&Number.isInteger(r.N),'视频确认无效')
      return {NextOffset:r.N,Accepted:r.A===1}
    }
    check(r.DeviceId===p.DeviceId,'设备已更换')
    if(r.ReturnCode!==0) throw failure(r)
    return r
  }
  const idOk=id=>Number.isInteger(id)&&(mcp?p.canMcp&&id===60000:p.canEdit&&id>=p.min&&id<=p.max)
  async function catalog(kind='Clock') {
    const rows=[]
    if(kind==='Font'&&!p.fonts) return {Items:rows}
    if(kind==='Clock'&&!p.Capabilities.includes('LocalClock')) return {Items:rows}
    let Cursor=0,CurrentClockId,PowerOnClockId
    do {
      const q=await call('Device/GetLocal'+kind+'List',{Cursor})
      check(Array.isArray(q.Items),'列表格式错误')
      if(!Cursor&&kind==='Clock')({CurrentClockId,PowerOnClockId}=q)
      rows.push(...q.Items)
      if(!q.NextCursor) break
      check(q.NextCursor>Cursor && q.NextCursor<=100000,'列表游标异常')
      Cursor=q.NextCursor
    } while(true)
    return {Items:rows,CurrentClockId,PowerOnClockId}
  }
  async function list(kind){return (await catalog(kind)).Items}
  async function inspect(ClockId,layout=false){
    check(idOk(ClockId),'表盘不在可编辑范围')
    return call('Device/GetLocalClockInfo',{ClockId,...(layout?{LayoutOnly:1}:{})})
  }
  async function read(ClockId,layout=false) {
    check(idOk(ClockId),'表盘不在可编辑范围')
    const info=await inspect(ClockId,layout)
    const files={}
    for(const id of layout?['project']:['project','bg']) {
      const Size=info[id+'Size'], checksum=info[id+'Crc']
      check(Number.isSafeInteger(Size)&&Size>0&&Size<=MAX_BYTES,'文件大小异常')
      const data=Buffer.alloc(Size)
      for(let offset=0;offset<Size;) {
        const r=await call('Device/ReadClockChunk',{ClockId,Version:info.Version,AssetId:id,...(layout&&info.Compact?{Compact:1}:{}),Offset:offset,Length:Math.min(p.chunk,Size-offset)})
        const b=Buffer.from(r.Data,'base64')
        check(b.length>0&&offset+b.length<=Size&&r.NextOffset===offset+b.length&&r.Version===info.Version,'分片或版本不匹配')
        b.copy(data,offset);offset+=b.length
      }
      check(crc32(data)===checksum,'读回校验失败')
      files[id]=data
    }
    const project=JSON.parse(files.project.toString())
    return {ClockId,Version:info.Version,project,frameCount:info.FrameCount??project.frames.length,layered:!!info.Layered,
      ...(files.bg?{bg:files.bg.toString('base64')}:{})}
  }
  async function write({ClockId,BaseVersion,project,bg,config,ink,layers}) {
    if(mcp) ClockId=60000
    const create=!BaseVersion
    check(create&&!mcp?p.canEdit&&!ClockId:idOk(ClockId),'禁止写入此表盘')
    if(layers)check(p.layers&&mcp,'设备不支持分层更新')
    const files={project:Buffer.from(JSON.stringify(project)),...(layers?.Layers==='Reuse'?{}:{bg:Buffer.from(bg,'base64')}),
      config:Buffer.from(JSON.stringify(config)),...(ink?.length?{ink}:{})}
    const sizes=layers?{...layers,inkSize:0,inkCrc:0}:{}
    let total=0
    for (const [id,b] of Object.entries(files)){
      check(b.length>0 && b.length<=MAX_BYTES,'资源大小超限')
      sizes[id+'Size']=b.length;sizes[id+'Crc']=crc32(b);total+=b.length
    }
    check(files.config.length<=8192,'显示配置过大')
    const OperationId=randomUUID().replaceAll('-','')
    const start=await call('Device/BeginClockWrite',{...sizes,ClockId:ClockId||0,Mode:create?'Create':'Update',
      BaseVersion:BaseVersion||'',TotalBytes:total,OperationId})
    check(idOk(start.ClockId)&&(!ClockId || ClockId===start.ClockId)&&start.TransferId,'设备返回的编号不符')
    const tx={TransferId:start.TransferId,OperationId,ClockId:start.ClockId}
    let committing=false
    try {
      for(const [AssetId,b] of Object.entries(files)){
        for(let Offset=0;Offset<b.length;) {
          const part=b.subarray(Offset,Offset+p.chunk)
          const q=await call('Device/WriteClockChunk',{...tx,AssetId,Offset,Length:part.length,Data:part.toString('base64')})
          check(q.NextOffset===Offset+part.length,'设备写入偏移错误')
          Offset=q.NextOffset
        }
      }
      committing=true
      const done=await call(create?'Device/CreateLocalClock':'Device/PatchLocalClockInfo',tx)
      check(done.ClockId===tx.ClockId&&done.Version,'提交结果异常')
      return {ClockId:done.ClockId,Version:done.Version,DeviceId:p.DeviceId,...(layers?{backgroundBytes:files.bg?.length||0,layerBytes:ink.length,payloadBytes:total}:{})}
    } catch(e) {
      if(!committing) await call('Device/AbortClockWrite',tx).catch(()=>{})
      else if(!e.code) {
        const state=await call('Device/GetOperationStatus',tx).catch(()=>null)
        if(state?.Committed&&state.Version) return {ClockId:tx.ClockId,Version:state.Version,DeviceId:p.DeviceId}
        throw Error('提交结果未知，请重连并读取设备列表后再操作')
      }
      throw e
    }
  }
  const command=async(op,{ClockId,BaseVersion,value}={})=>{
    switch(op) {
      case 'delete': check(!mcp&&idOk(ClockId)&&BaseVersion,'不能删除该表盘');return call('Device/DeleteLocalClock',{ClockId,BaseVersion})
      case 'select': check(p.select&&Number.isInteger(ClockId)&&ClockId>0,'不能切换表盘');return call('Channel/SetClockSelectId',{ClockId})
      case 'boot': check(!mcp&&p.boot&&Number.isInteger(ClockId)&&ClockId>0,'不能设置开机表盘');return call('Channel/SetPowerOnClockId',{ClockId})
      case 'light': check(p.brightness,'不支持亮度控制')
        if(value===undefined) return call('Sys/GetBrightness')
        check(Number.isInteger(value)&&value>=0&&value<=100,'亮度范围 0–100');return call('Channel/SetBrightness',{Brightness:value})
      case 'power': check(p.power,'不支持屏幕控制')
        if(value===undefined) return call('Channel/GetOnOffScreen')
        check([0,1].includes(value),'屏幕状态必须为 0 或 1');return call('Channel/OnOffScreen',{OnOff:value})
      default:throw Error('不支持的操作')
    }
  }
  async function video(data,scale,holdMs,connected,soft=false){
    const {videoWidth:w,videoHeight:h}=p
    check(p.video565&&[1,2,4].includes(scale)&&w%scale===0&&h%scale===0,'设备不支持此视频尺寸')
    check(Number.isInteger(holdMs)&&holdMs>=100&&holdMs<=30000,'显示时间范围 100–30000 ms')
    const b=Buffer.from(data,'base64'),FrameId=randomUUID().replaceAll('-','')
    check(b.length===w*h*2/(scale*scale),'RGB565 帧长度错误')
    const runs=p.Capabilities.includes('VideoRuns')&&b.length<=131070
    const chunk=runs&&Number.isInteger(p.VideoChunkBytes)?
      Math.max(p.chunk,Math.min(p.VideoChunkBytes,6144,3*Math.floor((p.MaxJsonBytes-384)/4))):p.chunk
    async function transfer(base){
      const {bytes,packed,usesPrevious}=runs?require('./video.cjs').encodeRuns(b,w/scale,base?.raw,soft):{bytes:b}
      const meta={Scale:scale,HoldMs:holdMs,Crc:crc32(b)}
      if(packed)meta.RunBytes=bytes.length
      if(usesPrevious)meta.Prev=base.id
      let r
      for(let Offset=0;Offset<bytes.length;){
        check(connected(),'视频已停止')
        const part=bytes.subarray(Offset,Offset+chunk)
        r=await call('Device/PutVideoFrame',{FrameId,Offset,Length:part.length,Data:part.toString('base64'),
          ...(Offset?{}:meta)})
        check(r.NextOffset===Offset+part.length,'视频帧偏移错误')
        Offset=r.NextOffset
      }
      check(r.Accepted,'视频帧未提交')
      if(runs)link.lastVideo={id:FrameId,raw:b,scale,client}
      return {FrameId,width:w/scale,height:h/scale,bytes:b.length,wireBytes:bytes.length,delta:!!usesPrevious}
    }
    const prior=link.lastVideo
    try{return await transfer(prior?.scale===scale&&prior.client===client?prior:null)}
    catch(e){
      delete link.lastVideo
      if(e.code==='NEED_KEY')return transfer(null)
      throw e
    }
  }
  const stopVideo=()=>{check(p.video565,'设备不支持视频帧');return call('Device/StopVideo')}
  return {catalog,list,inspect,read,write,command,video,stopVideo}
}
module.exports={profile,api,handshake,check,MAX_BYTES}
