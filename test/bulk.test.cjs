'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {zstdDecompressSync}=require('node:zlib')
const {encode:encodeNative}=require('../shared/bulk-encode.cjs')
const encode=(codec,b)=>encodeNative(codec,b,160,128)
const {expand565:expandNative}=require('../shared/bulk.cjs')
const expand565=b=>expandNative(b,160,128)
const {rgb565}=require('../shared/video.cjs')
const raw=Buffer.alloc(160*128*4)
for(let i=0;i<raw.length;i+=4)raw.writeUInt32BE((i/4*171127+255)>>>0,i)
test('Bulk requires full frames and known formats',()=>{
  assert.throws(()=>encode('jpg',raw.subarray(4)))
  assert.throws(()=>encode('other',raw))
  assert.throws(()=>expand565(Buffer.alloc(40959)))
  assert.deepEqual(encode('jpg',raw),[1,raw])
})
test('Zstd full RGB565 BE and RGB888 round trip',{skip:!zstdDecompressSync},()=>{
  const pixels=rgb565(raw)
  assert.deepEqual(rgb565(expand565(pixels)),pixels)
  const [fmt,bytes]=encode('zstd565',raw)
  assert.equal(fmt,4)
  assert.deepEqual(zstdDecompressSync(bytes),pixels)
  const [full,compressed]=encode('zstd',Buffer.alloc(81920,51))
  assert.equal(full,3)
  assert.deepEqual(zstdDecompressSync(compressed),Buffer.alloc(61440,51))
  const noise=require('node:crypto').randomBytes(81920)
  const [fallback,payload]=encode('zstd',noise)
  assert.equal(fallback,4)
  assert.ok(payload.length<=47100)
  assert.deepEqual(zstdDecompressSync(payload),rgb565(noise))
})
test('Divoom uses 20 complete indexed 32x32 I-frames',()=>{
  for(const b of [raw,Buffer.alloc(raw.length)]){
    const [fmt,bytes]=encode('divoom',b)
    assert.equal(fmt,2)
    let off=0
    for(let i=0;i<20;i++){
      assert.equal(bytes[off],170)
      assert.equal(bytes[off+5],3)
      const n=bytes[off+6]
      assert.ok([2,4,8,16].includes(n))
      const len=bytes.readUInt16LE(off+1)
      assert.equal(len,8+3*n+128*Math.log2(n))
      off+=len
    }
    assert.equal(off,bytes.length)
  }
})
