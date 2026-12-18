const {test}=require('node:test')
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {profile}=require('../shared/protocol.cjs')
const {reports,exchange,match}=require('../shared/hid.cjs')
const {compile,pack,unpack,importImage}=require('../shared/media.cjs')
const {service}=require('../shared/service.cjs')
const p={DeviceId:100001,Hardware:343,Protocol:1,CanvasWidth:160,CanvasHeight:128,ScreenCount:1,
  Capabilities:['LocalClock','Animation','Brightness'],ClockSchema:1,ComponentSet:'TivooMiniV1',
  McpClockId:60000,ToolClockMin:60001,ToolClockMax:69999,AssetFormats:[31],MaxChunkBytes:768,MaxJsonBytes:2048}
const doc={name:'早晨',w:160,h:128,color:'#492bad',delay:100,frames:[],items:[
  {type:4,x:0,y:40,w:160,h:48,font:2,align:3,color:'#ffffff'}]}
test('unknown model capabilities, cross-model isolation',()=>{
  const alt=profile({...p,Hardware:999,CanvasWidth:320,Capabilities:['LocalClock','Brightness']})
  assert.ok(alt.canEdit&&alt.canMcp&&!alt.animation&&alt.brightness)
  assert.ok(!profile({...p,Hardware:999,AssetFormats:[37]}).canEdit)
  assert.throws(()=>profile({...p,CanvasHeight:160}))
  assert.throws(()=>profile({...p,DeviceId:0}))
  assert.equal(match({vendorId:0x4c4a,usage:1,usagePage:12}),false)
})
test('UTF-8 across 64 byte reports, including malformed responses',async()=>{
  const msg={RequestId:'1',Command:'Device/GetHardwareVersion',Protocol:1,Name:'动画'.repeat(60)}
  const queue=reports(msg)
  const io={write:async b=>b.length,read:async()=>queue.shift()}
  assert.deepEqual(await exchange(io,msg),msg)
  queue.push(...reports({...msg,RequestId:'2'}))
  await assert.rejects(exchange(io,msg),/不匹配/)
  assert.throws(()=>reports({...msg,Name:'a'.repeat(2200)}))
})
test('device JPEG container round trip, no original bytes transmitted',async()=>{
  const data=await compile({...doc,original:'PRIVATE'},profile(p))
  const media=unpack(Buffer.from(data.bg,'base64'))
  assert.equal(media.frames.length,1)
  assert.ok(!('original' in data.project))
  const anim=pack([media.frames[0],media.frames[0]],90,160,128)
  assert.equal(unpack(anim).frames.length,2)
  assert.throws(()=>unpack(anim.subarray(1)))
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
  assert.equal((await importImage(gif,160,128)).frames.length,1)
})
test('actual firmware C parser, local storage, version conflicts and role isolation',{skip:!process.env.FACE_DRIVER},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tivoo-'))
  let child, seq=0, waiting
  function start(folder=dir){
    child=spawn(process.env.FACE_DRIVER,[],{cwd:folder,windowsHide:true})
    const lines=require('node:readline').createInterface({input:child.stdout})
    lines.on('line',s=>waiting(JSON.parse(s)))
    child.on('error',e=>{throw e})
  }
  start();t.after(()=>child.kill())
  const link={close:async()=>{},call:(Command,values)=>new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('timeout '+Command)),3000)
    waiting=r=>{clearTimeout(timeout);resolve(r)}
    child.stdin.write(JSON.stringify({Protocol:1,RequestId:String(++seq),Command,...values})+'\n')
  })}
  const api=service({open:async()=>link,candidates:async()=>[{path:'stdio'}]})
  const go=(op,args={},client='Editor')=>api({op,args:{DeviceId:100001,...args},client})
  assert.equal((await go('devices'))[0].Hardware,343)
  const a=await go('write',{project:doc})
  assert.equal(a.ClockId,60001)
  const b=await go('read',a)
  assert.equal(b.project.name,doc.name)
  const bg=unpack(Buffer.from(b.bg,'base64')).frames[0]
  const animation={...doc,frames:['data:image/jpeg;base64,'+bg.toString('base64'),'data:image/jpeg;base64,'+bg.toString('base64')]}
  const [mcp,c]=await Promise.all([go('write',{project:animation},'MCP'),go('write',{project:{...doc,name:'第二版'},ClockId:a.ClockId,BaseVersion:a.Version})])
  const last=await go('read',{},'MCP')
  assert.equal(unpack(Buffer.from(last.bg,'base64')).frames.length,2)
  const patch=await go('patch',{project:{name:'更新日期'}},'MCP')
  assert.equal(patch.ClockId,60000)
  assert.equal((await go('read',{},'MCP')).bg,last.bg)
  // Emulate the previous release which baked text into every JPEG.
  const legacy=require('../shared/protocol.cjs').api(link,await go('info'),'MCP')
  const stamp={type:'text',text:'BEFORE',color:'#ff2929',font:2,x:0,y:0,w:82,h:18,align:1}
  const before=await compile({...animation,items:[stamp,...doc.items]},profile(p))
  await assert.rejects(legacy.write({ClockId:60000,BaseVersion:patch.Version,...before}),/UPGRADE_CLIENT/)
  assert.equal((await go('read',{},'MCP')).bg,last.bg)
  // Start the legacy fixture with a separate, empty device filesystem.
  const mainDir=dir
  await new Promise(ok=>{child.once('exit',ok);child.kill()})
  const legacyDir=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-'))
  start(legacyDir)
  await legacy.write({ClockId:60000,...before})
  const calls=[],send=link.call
  link.call=(command,a)=>{calls.push([command,a.AssetId,a.Length]);return send(command,a)}
  const nextItems=[{...stamp,text:'AFTER'},...doc.items]
  const changed=await go('patch',{project:{items:nextItems}},'MCP')
  assert.equal(changed.backgroundBytes,0)
  assert.ok(changed.layerBytes>5)
  assert.ok(!calls.some(([,id])=>id==='bg'))
  const layout=await go('layout',{},'MCP')
  assert.equal(layout.frameCount,2)
  assert.equal(layout.project.items[0].text,'AFTER')
  assert.equal((await go('read',{},'MCP')).bg,last.bg)
  const m=await go('patch',{project:{items:doc.items}},'MCP')
  assert.equal(m.backgroundBytes,0);assert.equal(m.layerBytes,0)
  assert.equal((await go('read',{},'MCP')).bg,last.bg)
  const {rgb565}=require('../shared/video.cjs')
  assert.equal(rgb565([255,0,0,255,0,255,0,255,0,0,255,255]).toString('hex'),'f80007e0001f')
  const args={DeviceId:100001,Client:'MCP',FrameId:'b'.repeat(32),Scale:4,HoldMs:1000,Crc:0}
  const frame=Buffer.alloc(2560,16)
  for(let off=0;off<2560;off+=768){
    const b=frame.subarray(off,off+768)
    const r=await link.call('Device/PutVideoFrame',{...args,Offset:off,Length:b.length,Data:b.toString('base64')})
    assert.ok(!r.Accepted)
    if(off+b.length===2560)assert.equal(r.Error,'CRC_FAILED')
  }
  assert.equal((await go('video',{data:frame.toString('base64'),scale:4,holdMs:2000},'MCP')).bytes,2560)
  frame.writeUInt16BE(0x67f0,512)
  const one=await go('video',{data:frame.toString('base64'),scale:4,holdMs:2000},'MCP')
  assert.ok(one.delta&&one.wireBytes<16)
  const noisy=require('node:crypto').randomBytes(40960)
  const full=await go('video',{data:noisy.toString('base64'),scale:1,holdMs:2000},'MCP')
  assert.equal(full.wireBytes,40960)
  assert.ok(calls.some(([cmd,,length])=>cmd==='Device/PutVideoFrame'&&length===6144))
  for(let i=0;i<5;i++){
    noisy.fill(i,120+i*128,450+i*128)
    noisy.copy(noisy,1280,960,1280)
    const update=await go('video',{data:noisy.toString('base64'),scale:1,holdMs:2000},'MCP')
    assert.ok(update.delta&&update.wireBytes<512)
  }
  await go('stopVideo',{},'MCP')
  assert.equal((await go('layout',{},'MCP')).Version,m.Version)
  // A matching fallback colour must still replace an animation when explicitly requested.
  const fill={frames:[],color:doc.color}
  const solid=await go('patch',{project:fill},'MCP')
  assert.ok(solid.backgroundBytes>0)
  assert.equal((await go('layout',{},'MCP')).frameCount,0)
  assert.equal((await go('patch',{project:fill},'MCP')).backgroundBytes,0)
  link.call=send
  await new Promise(ok=>{child.once('exit',ok);child.kill()});start(mainDir)
  assert.deepEqual((await go('fonts')),[2,62])
  await go('select',{ClockId:60001},'MCP')
  assert.equal((await go('info')).canEdit,true)
  assert.equal(mcp.ClockId,60000)
  const conflict=await go('write',{project:doc,ClockId:a.ClockId,BaseVersion:a.Version})
  assert.equal(conflict.latest.name,'第二版')
  await assert.rejects(go('delete',{ClockId:60000,BaseVersion:mcp.Version}))
  await go('boot',c)
  await assert.rejects(go('delete',{ClockId:c.ClockId,BaseVersion:c.Version}),/CHANGE_BOOT_FIRST/)
  // Kill the host after beginning a replacement, before the commit point.
  const begin=await link.call('Device/BeginClockWrite',{Client:'Editor',DeviceId:100001,Mode:'Update',
    ClockId:60001,BaseVersion:c.Version,OperationId:'c'.repeat(32),projectSize:3,bgSize:4,configSize:5,
    projectCrc:0,bgCrc:0,configCrc:0})
  assert.equal(begin.ReturnCode,0)
  const rejected=await link.call('Device/WriteClockChunk',{Client:'Editor',DeviceId:100001,ClockId:60001,
    TransferId:begin.TransferId,AssetId:'bg',Offset:1,Length:1,Data:'AQ=='})
  assert.equal(rejected.Error,'BAD_RANGE')
  await new Promise(ok=>{child.once('exit',ok);child.kill()});start()
  assert.equal((await go('read',a)).Version,c.Version)
  assert.equal((await go('read',mcp,'MCP')).ClockId,60000)
  await go('delete',{ClockId:c.ClockId,BaseVersion:c.Version})
  fs.writeFileSync(path.join(dir,'full.flag'),'1',{flag:'wx'})
  await assert.rejects(go('write',{project:doc}),/NO_SPACE/)
  fs.unlinkSync(path.join(dir,'full.flag'))
  const next=await go('write',{project:doc})
  assert.equal(next.ClockId,60001)
  assert.notEqual(next.Version,a.Version)
  await assert.rejects(go('delete',{ClockId:next.ClockId,BaseVersion:a.Version}),/VERSION_CONFLICT/)
  assert.equal((await go('light',{value:54},'MCP')).Brightness,54)
  assert.equal((await go('power',{value:0},'MCP')).OnOff,0)
  assert.equal((await go('list')).length,2)
  const badId=await link.call('Device/BeginClockWrite',{DeviceId:100001,Client:'Editor',ClockId:70000,
    Mode:'Update',OperationId:'d'.repeat(32),BaseVersion:'a'.repeat(32)})
  assert.equal(badId.Error,'READ_ONLY')
  const wrong=await link.call('Channel/SetBrightness',{DeviceId:501,Client:'MCP',Brightness:95})
  assert.equal(wrong.Error,'DEVICE_MISMATCH')
  const {crc32}=require('node:zlib')
  // Build synthetic catalogs so the C allocator actually crosses the uint16 boundary.
  for(const first of [65535,65536,69999,70000]){
    await new Promise(ok=>{child.once('exit',ok);child.kill()})
    const data=Buffer.alloc(2508)
    data.writeUInt32LE(first*2,0)
    for(let n=0;n<first-60000;n++)data[4+(n>>2)]|=1<<((n%4)*2)
    data.writeUInt32LE(crc32(data.subarray(0,2504)),2504)
    const file=path.join(dir,'usb0.idx')
    if(fs.existsSync(file))assert.equal(fs.readFileSync(file).length,2508)
    fs.writeFileSync(file,data)
    start()
    if(first===70000)await assert.rejects(go('write',{project:doc}),/ID_EXHAUSTED/)
    else{
      const r=await go('write',{project:doc})
      assert.equal(r.ClockId,first)
      assert.equal((await go('read',r)).Version,r.Version)
    }
  }
})
