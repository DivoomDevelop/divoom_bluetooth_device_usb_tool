'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {profile,api}=require('../shared/protocol.cjs')
const {expand565}=require('../shared/bulk.cjs')
const {encode}=require('../shared/bulk-encode.cjs')
const {rgb565}=require('../shared/video.cjs')
const {zstdDecompressSync}=require('node:zlib')
const base={DeviceId:12345,Protocol:1,Hardware:999,CanvasWidth:160,CanvasHeight:128,
  MaxChunkBytes:768,MaxJsonBytes:2048,Capabilities:['Video565']}
test('LCD dimensions have priority, canvas fallback stays compatible',()=>{
  const dims=i=>{const p=profile(i);return [p.videoWidth,p.videoHeight]}
  assert.deepEqual(dims(base),[160,128])
  assert.deepEqual(dims({...base,ScreenWidth:96,ScreenHeight:48}),[96,48])
  assert.deepEqual(dims({...base,LcdWidth:240,LcdHeight:320}),[240,320])
  for(const n of [0,-1,NaN,5000,2.5,undefined])assert.throws(()=>profile({...base,LcdWidth:n,LcdHeight:64}))
  assert.equal(profile({...base,ScreenCount:2}).video565,false)
})
for(const [w,h] of [[64,64],[128,160],[160,128],[240,320],[320,240],[480,480],[135,240]]){
  test('full LCD '+w+' x '+h+' high-byte-first, HID and Bulk payloads',async()=>{
    const p=profile({...base,LcdWidth:w,LcdHeight:h})
    const b=Buffer.alloc(w*h*2)
    b.writeUInt16BE(0xf800);b.writeUInt16BE(0x07e0,b.length-2)
    const rgba=expand565(b,w,h)
    assert.deepEqual(rgb565(rgba),b)
    assert.equal(encode('jpg',rgba,w,h)[1].length,w*h*4)
    if(zstdDecompressSync){
      assert.deepEqual(zstdDecompressSync(encode('zstd565',rgba,w,h)[1]),b)
      assert.equal(zstdDecompressSync(encode('zstd',rgba,w,h)[1]).length,w*h*3)
    }
    if(w%32||h%32)assert.throws(()=>encode('divoom',rgba,w,h))
    else assert.equal(encode('divoom',rgba,w,h)[1].length,w*h/1024*(8+6+128))
    let next=0
    const link={call:async(cmd,q)=>{
      assert.equal(cmd,'Device/PutVideoFrame')
      assert.equal(q.Offset,next)
      assert.deepEqual(Buffer.from(q.Data,'base64'),b.subarray(next,next+q.Length))
      next+=q.Length
      return {ReturnCode:0,DeviceId:p.DeviceId,NextOffset:next,Accepted:next===b.length}
    }}
    const usb=api(link,p,'MCP')
    const reply=await usb.video(b.toString('base64'),1,1000,()=>true)
    assert.deepEqual([reply.width,reply.height,next],[w,h,w*h*2])
    await assert.rejects(usb.video(b.subarray(2).toString('base64'),1,1000,()=>true))
    if(w%2)await assert.rejects(usb.video(b.toString('base64'),2,1000,()=>true))
  })
}
