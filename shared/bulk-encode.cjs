'use strict'
const zlib=require('node:zlib')
const {rgb565}=require('./video.cjs')
const {check}=require('./protocol.cjs')
function zstd(raw){
  check(typeof zlib.zstdCompressSync==='function','需要支持 Zstd 的本地运行环境')
  return zlib.zstdCompressSync(raw,{params:{[zlib.constants.ZSTD_c_compressionLevel]:1}})
}
// Tivoo Mini's I-frame decoder accepts square tiles. A 5 x 4 grid keeps
// the native LCD resolution. Quantize to at most 16 colours per tile.
function divoom(rgba,w,h){
  check(!(w%32||h%32),'DIVOOM 编码要求宽高均为 32 的倍数')
  const dst=Buffer.alloc(w*h/1024*(8+48+512)),tile=new Uint16Array(1024)
  const hist=new Uint16Array(65536),index=new Uint8Array(65536)
  let pos=0
  for(let top=0;top<h;top+=32)for(let left=0;left<w;left+=32){
    const colors=[]
    for(let j=0;j<1024;j++){
      const k=4*((top+(j>>5))*w+left+(j&31))
      const p=((rgba[k]&248)<<8)|((rgba[k+1]&252)<<3)|(rgba[k+2]>>3)
      if(!hist[p]++)colors.push(p)
      tile[j]=p
    }
    colors.sort((x,y)=>hist[y]-hist[x])
    const bits=Math.max(1,Math.ceil(Math.log2(Math.min(16,colors.length)))),n=1<<bits
    const size=8+n*3+128*bits
    dst[pos]=170;dst.writeUInt16LE(size,pos+1);dst.writeUInt16LE(40,pos+3)
    dst[pos+5]=3;dst[pos+6]=n
    for(let j=0;j<Math.min(n,colors.length);j++){
      const v=colors[j];index[v]=j;dst.writeUInt16BE(v,pos+8+j*3)
    }
    for(let j=n;j<colors.length;j++){
      const v=colors[j];let limit=1e6,pick=0
      for(let m=0;m<n;m++){
        const p=colors[m],r=(v>>11)-(p>>11),g=((v>>5)&63)-((p>>5)&63),b=(v&31)-(p&31)
        const d=4*r*r+g*g+4*b*b
        if(d<limit){limit=d;pick=m}
      }
      index[v]=pick
    }
    const start=pos+8+n*3
    for(let j=0;j<1024;j++){
      const v=index[tile[j]],off=j*bits,k=start+(off>>3)
      dst[k]|=v<<(off&7)
      if((off&7)+bits>8)dst[k+1]|=v>>(8-(off&7))
    }
    for(const v of colors)hist[v]=0
    pos+=size
  }
  return dst.subarray(0,pos)
}
function encode(codec,data,w,h){
  check([w,h].every(n=>Number.isInteger(n)&&n>0&&n<=4096)&&data.length===w*h*4,'帧尺寸与 LCD 不符')
  if(codec==='jpg')return [1,data]
  if(codec==='divoom')return [2,divoom(data,w,h)]
  if(codec==='zstd565')return [4,zstd(rgb565(data))]
  check(codec==='zstd','未知视频编码')
  const raw=Buffer.allocUnsafe(w*h*3)
  for(let j=0,k=0;j<data.length;j+=4){
    raw[k++]=data[j];raw[k++]=data[j+1];raw[k++]=data[j+2]
  }
  const bytes=zstd(raw)
  return bytes.length<=47100?[3,bytes]:[4,zstd(rgb565(data))]
}
module.exports={encode}
