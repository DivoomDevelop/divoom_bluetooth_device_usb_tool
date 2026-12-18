'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {inventory}=require('../shared/hid.cjs')
const {service}=require('../shared/service.cjs')
const a={path:'one',vendorId:0x4c4a,productId:0x4e55,serialNumber:'A',usagePage:0xff02,usage:2}
const controls={...a,path:'controls',usagePage:12,usage:1}
function setup(){
  let ports=[],busy=0,peak=0
  const calls=[]
  const run=service({
    inspect:async()=>inventory(ports),
    open:async d=>{
      assert.equal(d.usagePage,0xff02)
      peak=Math.max(peak,++busy)
      let first=true
      return {
        close:async()=>{busy--},
        call:async(Command,q)=>{
          calls.push([d.path,Command])
          if(first)assert.equal(Command,'Device/GetHardwareVersion')
          first=false
          if(d.fail)throw Error('failed')
          await new Promise(ok=>setImmediate(ok))
          const info={DeviceId:d.id||123,Hardware:343,Protocol:1,CanvasWidth:160,CanvasHeight:128,
            ReturnCode:0,Capabilities:['LocalClock','Brightness']}
          if(Command==='Device/GetLocalClockList'){
            return q.Cursor?{...info,Items:[{ClockId:60001}]}:
              {...info,CurrentClockId:60000,PowerOnClockId:60001,Items:[{ClockId:60000}],NextCursor:1}
          }
          if(Command==='Channel/SetBrightness')return {...info,Brightness:q.Brightness}
          return info
        }
      }
    }
  })
  return {set:v=>{ports=v},calls,peak:()=>peak,go:(op,args={},client='Editor')=>run({client,op,args})}
}
test('offline, consumer control and failed handshakes stay distinct',async()=>{
  const t=setup()
  assert.equal((await t.go('status')).issues[0].code,'OFFLINE')
  t.set([controls])
  assert.equal((await t.go('status')).issues[0].code,'NO_FACE_HID')
  assert.deepEqual(t.calls,[])
  t.set([controls,{...a,fail:true}])
  assert.equal((await t.go('status')).issues[0].code,'HANDSHAKE_FAILED')
  t.set([controls,a])
  assert.deepEqual((await t.go('status')).issues,[])
})
test('reconnect by DeviceId, never send to a replacement device',async()=>{
  const t=setup()
  t.set([a])
  await t.go('devices')
  t.set([{...a,path:'two'}])
  assert.equal((await t.go('light',{DeviceId:123,value:45},'MCP')).Brightness,45)
  assert.deepEqual(t.calls.at(-1),['two','Channel/SetBrightness'])
  t.set([{...a,path:'two',id:456}])
  await assert.rejects(t.go('light',{DeviceId:123,value:12},'MCP'),/更换/)
  assert.equal((await t.go('info',{DeviceId:456})).DeviceId,456)
  t.set([{...a,path:'two',serialNumber:'B',id:456}])
  await assert.rejects(t.go('light',{DeviceId:123,value:12},'MCP'),/DeviceId/)
  t.set([a,{...a,path:'three',serialNumber:'B',id:456}])
  await assert.rejects(t.go('light',{value:12},'MCP'),/多台/)
  t.set([a,{...a,path:'duplicate',serialNumber:'C'}])
  await assert.rejects(t.go('devices'),/重复/)
  assert.equal(t.calls.filter(c=>c[1]==='Channel/SetBrightness').length,1)
})
test('two clients share a queue and preserve current and startup IDs across pages',async()=>{
  const t=setup()
  t.set([a])
  await t.go('devices')
  const args={DeviceId:123}
  const [state,rows]=await Promise.all([t.go('catalog',args,'MCP'),t.go('list',args)])
  assert.equal(t.peak(),1)
  assert.deepEqual(state,{CurrentClockId:60000,PowerOnClockId:60001,Items:[{ClockId:60000},{ClockId:60001}]})
  assert.deepEqual(rows,state.Items)
})
