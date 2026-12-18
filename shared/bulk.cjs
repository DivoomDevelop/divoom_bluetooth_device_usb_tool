'use strict'
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {randomInt}=require('node:crypto')
const path=require('node:path')
const {check}=require('./protocol.cjs')
const {encode}=require('./bulk-encode.cjs')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const cap={jpg:'BulkJpeg1',divoom:'BulkDivoom32',zstd:'BulkZstd',zstd565:'BulkZstd'}
function expand565(b,w,h){
  check(b.length===w*h*2,'Bulk 需要全尺寸 RGB565')
  const out=Buffer.allocUnsafe(b.length*2)
  for(let i=0;i<b.length;i+=2){
    const x=b.readUInt16BE(i)
    out[2*i]=(x>>11)*255/31+.5;out[2*i+1]=((x>>5)&63)*255/63+.5
    out[2*i+2]=(x&31)*255/31+.5;out[2*i+3]=255
  }
  return out
}
async function start(link,p,client,serial,holdMs){
  check(process.platform==='win32'&&/^[0-9a-f]{16}$/i.test(serial),'当前主机无法使用 Bulk，请选择 HID')
  const bin=__dirname.includes('app.asar')?path.resolve(__dirname,'../../divoom-video.exe'):path.resolve(__dirname,'../native-win/divoom-video.exe')
  const token=randomInt(1,0x7fffffff)
  const {videoWidth:width,videoHeight:height}=p
  const proc=spawn(bin,[serial,String(p.DeviceId),String(token),String(width),String(height)],{windowsHide:true,stdio:['pipe','pipe','ignore']})
  let failure,seq=0
  proc.on('error',e=>{failure=e})
  proc.stdin.on('error',e=>{failure=e})
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
  async function response(){
    let timer
    try{
      const line=await Promise.race([lines.next(),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Bulk 超时')),4500)
      })])
      check(!line.done&&!failure,'Bulk 助手未运行')
      if(line.value==='ERR open 5')throw Error('Windows 没有授予 Bulk 访问权限，可选择 HID 或以管理员身份重新打开')
      if(line.value==='ERR Bulk 121')throw Error('USB Bulk 传输超时。请检查连接，重新识别设备后选择 JPG 或 HID 再试')
      if(line.value.startsWith('ERR'))throw Error(line.value)
      return line.value
    }finally{clearTimeout(timer)}
  }
  const call=async(op,a={})=>{
    const r=await link.call('Device/'+op,{Client:client,DeviceId:p.DeviceId,...a})
    check(r.ReturnCode===0&&r.DeviceId===p.DeviceId,r.Error||'设备标识不符')
    return r
  }
  try{
    check(await response()==='READY','无法打开同一台设备的 Bulk 接口')
    const initial=await call('GetLocalDisplayStatus')
    const r=await call('StartBulkVideo',{Token:token,HoldMs:holdMs})
    check(r.Token===token&&Number.isInteger(r.MaxBytes)&&r.MaxBytes>=512,'视频会话不匹配')
    const packetLimit=Math.min(63488,Math.floor(r.MaxBytes/512)*512)
    const jpegLimit=Math.min(47100,Math.floor((packetLimit-160)/4)*3,r.MaxJpegBytes??12000)
    check(Number.isInteger(jpegLimit)&&jpegLimit>0,'JPG 帧上限无效')
    return {client,holdMs,
      async put(codec,raw){
        const [fmt,data]=encode(codec,raw,width,height)
        if(fmt!==1)check(data.length<=47100&&4*Math.ceil(data.length/3)+160<=Math.floor(r.MaxBytes/512)*512,'编码帧过大，请选择 JPG 或 HID')
        const h=Buffer.alloc(16);h.writeUInt32LE(fmt);h.writeUInt32LE(data.length,4)
        h.writeUInt32LE(packetLimit,8);h.writeUInt32LE(jpegLimit,12)
        proc.stdin.write(Buffer.concat([h,data]))
        const [ok,id,size,packet]=(await response()).split(' ')
        check(ok==='OK'&&Number(id)===++seq,'Bulk 帧序号不符')
        return {channel:'Bulk',codec:['','jpg','divoom','zstd','zstd565'][fmt],seq,bytes:+size,wireBytes:+packet,width,height}
      },
      async stats(){
        await sleep(95)
        const s=await call('GetLocalDisplayStatus')
        const frames=s.LcdVideo-initial.LcdVideo,ms=s.LcdLastMs-s.LcdFirstMs
        return {sent:seq,received:s.BulkRx,frames,decodes:s.JpegHw+s.Divoom+s.Zstd,errors:s.JpegBad,
          dropped:s.BulkDrop,jpeg:s.JpegHw,divoom:s.Divoom,zstd:s.Zstd,decodeMs:s.DecodeMs,
          lcdMs:ms,fps:ms>0&&frames>1?Math.round((frames-1)*100000/ms)/100:0,maxGap:s.LcdMaxGap}
      },
      close(){proc.stdin.end();if(proc.exitCode===null)proc.kill()}
    }
  }catch(e){proc.kill();throw e}
}
async function send(link,p,client,serial,a){
  check(p.video565&&a.scale===1&&p.Capabilities.includes(cap[a.codec]),'固件未声明所选 Bulk 编码')
  check(Number.isInteger(a.holdMs)&&a.holdMs>=100&&a.holdMs<=30000,'视频保持时间无效')
  if(link.bulk&&(link.bulk.client!==client||link.bulk.holdMs!==a.holdMs)){link.bulk.close();link.bulk=null}
  link.bulk??=await start(link,p,client,serial,a.holdMs)
  const b=Buffer.from(a.data,'base64')
  return link.bulk.put(a.codec,a.rgba?b:expand565(b,p.videoWidth,p.videoHeight))
}
module.exports={send,expand565}
