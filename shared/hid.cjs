'use strict'
const hid=require('node-hid')
const {check}=require('./protocol.cjs')
function match(d) {
  // JL vendor-defined collection. Avoid consumer controls and unrelated HID devices.
  return d.vendorId===0x4c4a&&d.usagePage===0xff02&&d.usage===2
}
function inventory(all) {
  const paths=all.filter(match)
  const controls=all.filter(d=>d.vendorId===0x4c4a&&d.productId===0x4e55&&d.usagePage===12&&d.usage===1)
  const legacy=controls.some(d=>!paths.some(p=>d.serialNumber?p.serialNumber===d.serialNumber:p.productId===d.productId))
  const signature=JSON.stringify([...paths,...controls].map(d=>[d.path,d.serialNumber]).sort())
  return {paths,legacy,signature}
}
async function inspect(){return inventory(await hid.devicesAsync())}
async function candidates(){return (await inspect()).paths}
function reports(body,max=2048){
  const b=Buffer.from(JSON.stringify(body)+'\n')
  check(b.length-1<=max,'请求过长')
  const parts=[]
  for(let pos=0;pos<b.length;pos+=64){
    const part=Buffer.alloc(65)
    b.copy(part,1,pos,pos+64)
    parts.push(part)
  }
  return parts
}
async function exchange(io,body,max=2048) {
  for(const report of reports(body,max))check(await io.write(report)>=64,'USB 写入失败')
  const stop=Date.now()+5000
  let buf=Buffer.alloc(0)
  while(Date.now()<stop){
    const block=await io.read(500)
    if(!block?.length) continue
    let payload=block.length===65&&block[0]===0?block.subarray(1):block
    const end=payload.indexOf(0)
    if(end>=0)payload=payload.subarray(0,end)
    buf=Buffer.concat([buf,payload])
    check(buf.length<=max+1,'USB 返回过长')
    const line=buf.indexOf(10)
    if(line>=0){
      const reply=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,line)))
      if(body.Command==='Device/PutVideoFrame'&&body.Quick===1&&reply.V===1){
        check(reply.I===body.RequestId&&reply.D===body.DeviceId,'视频帧确认不匹配')
        return reply
      }
      check(reply.Command===body.Command&&reply.RequestId===body.RequestId&&reply.Protocol===1,'USB 响应不匹配')
      return reply
    }
  }
  throw Error('USB 响应超时，请重新识别设备')
}
async function open(d) {
  check(match(d),'未知 USB 接口')
  const io=await hid.HIDAsync.open(d.path)
  let seq=0
  return {close:()=>io.close(),call:(Command,data)=>exchange(io,{Protocol:1,Command,RequestId:String(++seq),...data},Command==='Device/PutVideoFrame'?8704:2048)}
}
module.exports={inventory,inspect,candidates,open,exchange,reports,match}
