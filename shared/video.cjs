'use strict'
function rgb565(rgba){
  if(!rgba.length||rgba.length%4)throw Error('RGBA 像素长度错误')
  const out=Buffer.alloc(rgba.length/2)
  for(let i=0;i<rgba.length;i+=4){
    out[i/2]=(rgba[i]&248)|(rgba[i+1]>>5)
    out[i/2+1]=((rgba[i+1]&28)<<3)|(rgba[i+2]>>3)
  }
  return out
}
// Run codes carry literal pixels, one repeated colour, unchanged pixels,
// or a span copied from the preceding scanline of the new RGB565 frame.
function encodeRuns(buf,width,prev,soft=false){
  const n=buf.length/2,out=[]
  const word=(b,i)=>(b[i*2]<<8)|b[i*2+1]
  const px=i=>word(buf,i)
  if(prev&&prev.length!==buf.length)prev=null
  if(soft&&prev){
    // Suppress tiny codec fluctuations only for continuous camera/video output.
    for(let i=0;i<n;i++){
      const a=px(i),b=word(prev,i)
      if(Math.abs((a>>11)-(b>>11))<=1&&Math.abs(((a>>5)&63)-((b>>5)&63))<=2&&Math.abs((a&31)-(b&31))<=1)
        buf.writeUInt16BE(b,2*i)
    }
  }
  const tag=(op,count)=>{
    if(count<64)out.push((op<<6)|(count-1))
    else out.push((op<<6)|63,count>>8,count&255)
  }
  let start=0,usesPrevious=false
  const flush=end=>{
    if(end===start)return
    tag(0,end-start)
    for(let k=2*start;k<2*end;k++)out.push(buf[k])
  }
  for(let i=0;i<n;){
    let op=0,end=i
    if(prev&&px(i)===word(prev,i)){
      while(end<n&&px(end)===word(prev,end))end++
      op=2
    }else if(i>=width&&px(i)===px(i-width)){
      while(end<n&&px(end)===px(end-width))end++
      if(end-i>=2)op=3
    }
    if(!op){
      const v=px(i);end=i+1
      while(end<n&&px(end)===v)end++
      if(end-i>=2)op=1
    }
    if(!op){i++;continue}
    flush(i);tag(op,end-i)
    if(op===1)out.push(buf[i*2],buf[i*2+1])
    if(op===2)usesPrevious=true
    start=i=end
  }
  flush(n)
  return out.length<buf.length?{bytes:Buffer.from(out),packed:true,usesPrevious}:{bytes:buf,packed:false}
}
module.exports={rgb565,encodeRuns}
