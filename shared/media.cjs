'use strict'
const {createCanvas,loadImage,ImageData}=require('@napi-rs/canvas')
const {parseGIF,decompressFrames}=require('gifuct-js')
const {check,MAX_BYTES}=require('./protocol.cjs')
const clocks={1:'秒',2:'分',3:'时',4:'时 : 分',5:'时 : 分 : 秒',6:'星期 · EN',7:'年',8:'日',9:'月',12:'星期',15:'AM / PM',153:'年 / 月 / 日'}
const bounds=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max
function pack(frames,delay,w,h) {
  check(bounds(frames.length,1,255)&&bounds(delay,1,65535)&&!(w%16||h%16),'设备动画参数超限')
  const header=Buffer.from([31,frames.length,delay>>8,delay&255,h/16,w/16])
  const parts=[header]
  for(const data of frames){
    check(data.length<=102400&&data.readUInt16BE(0)===0xffd8&&data.readUInt16BE(data.length-2)===0xffd9,'JPEG 帧格式或长度不兼容')
    const size=Buffer.alloc(4);size.writeUInt32BE(data.length);parts.push(size,data)
  }
  const out=Buffer.concat(parts)
  check(out.length<=MAX_BYTES,'动画超过设备传输上限')
  return out
}
function unpack(b){
  check(b[0]===31&&b[1]&&b.length<=MAX_BYTES,'不支持的素材格式')
  const frames=[]
  let i=6
  for(let j=0;j<b[1];j++){
    const size=b.readUInt32BE(i);i+=4
    check(size>=4&&size<=102400&&i+size<=b.length&&b.readUInt16BE(i)===0xffd8&&b.readUInt16BE(i+size-2)===0xffd9,'动画帧已损坏')
    frames.push(b.subarray(i,i+size));i+=size
  }
  check(i===b.length,'动画长度不符')
  return {frames,delay:b.readUInt16BE(2),w:b[5]*16,h:b[4]*16}
}
function cover(ctx,image,w,h) {
  const z=Math.max(w/image.width,h/image.height)
  ctx.drawImage(image,(w-image.width*z)/2,(h-image.height*z)/2,image.width*z,image.height*z)
}
const dataUrl=(b,m='image/jpeg')=>'data:'+m+';base64,'+b.toString('base64')
async function importImage(b,w,h,icon=false){
  check(b.length<=MAX_BYTES&&bounds(w,1,4080)&&bounds(h,1,4080),'素材尺寸或文件大小超限')
  const frame=createCanvas(w,h),g=frame.getContext('2d')
  if(b.toString('ascii',0,3)==='GIF'){
    const gif=parseGIF(b),{width,height}=gif.lsd
    const count=gif.frames.filter(f=>f.image).length
    check(!icon&&bounds(count,1,255)&&width*height*count<40000000,'GIF 请用作底图。最多 255 帧，源图总像素需小于 4000 万')
    const c=createCanvas(width,height),ctx=c.getContext('2d')
    const frames=decompressFrames(gif,true),result=[]
    let delay=0
    for(const f of frames){
      const r=f.dims,prev=f.disposalType===3?ctx.getImageData(0,0,width,height):null
      const patch=createCanvas(r.width,r.height)
      patch.getContext('2d').putImageData(new ImageData(f.patch,r.width,r.height),0,0)
      ctx.drawImage(patch,r.left,r.top)
      g.fillStyle='#000';g.fillRect(0,0,w,h);cover(g,c,w,h)
      result.push(dataUrl(frame.toBuffer('image/jpeg',90)))
      if(prev) ctx.putImageData(prev,0,0)
      if(f.disposalType===2) ctx.clearRect(r.left,r.top,r.width,r.height)
      delay+=f.delay||100
    }
    return {frames:result,delay:Math.min(65535,Math.round(delay/result.length))}
  }
  check(b.readUInt16BE(0)===0xffd8||b.readUInt32BE(0)===0x89504e47,'请选择 PNG、JPG 或 GIF')
  const im=await loadImage(b)
  if(icon){g.drawImage(im,0,0,w,h);return dataUrl(frame.toBuffer('image/png'),'image/png')}
  cover(g,im,w,h)
  return {frames:[dataUrl(frame.toBuffer('image/jpeg',92))],delay:100}
}
function validate(project,p) {
  const {w,h,items,frames,name,delay}=project
  check(w===p.w&&h===p.h&&bounds(w,1,4080)&&bounds(h,1,4080),'请先适配设备画布')
  check(typeof name==='string'&&Buffer.byteLength(name)>0&&Buffer.byteLength(name)<=40,'表盘名称需为 1–40 字节')
  check(Array.isArray(items)&&items.length<=32,'最多 32 个组件')
  check(Array.isArray(frames)&&frames.length<=(p.animation?255:1)&&bounds(delay,1,65535),'设备不支持该动画')
  check(/^#[0-9a-f]{6}$/i.test(project.color),'背景颜色无效')
  for(const f of frames) check(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f),'底图格式错误')
  for(const item of items){
    const {x,y,w:iw,h:ih,type,color,font,align}=item
    check(bounds(x,0,w-1)&&bounds(y,0,h-1)&&bounds(iw,1,w-x)&&bounds(ih,1,h-y),'组件超出画布')
    check((Object.hasOwn(clocks,type)||type==='image'||type==='text')&&bounds(align,1,3)&&
      /^#[0-9a-f]{6}$/i.test(color)&&bounds(font,0,65535),'组件格式错误')
    if(type==='image') check(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(item.image),'图片组件无效')
    if(type==='text') check(typeof item.text==='string'&&item.text.length<256,'文字无效')
  }
}
async function compile(input,p,layer){
  const {w:width,h:height,name:title,description='',frames:images,color:fill,delay:interval}=input
  const project={w:width,h:height,name:title,description:String(description).slice(0,240),frames:images,color:fill,delay:interval,
    items:input.items.map(({type,x,y,w,h,font,align,color,image,text})=>({type,x,y,w,h,font,align,color,
      ...(type==='image'?{image}:type==='text'?{text}:{})}))}
  validate(project,p)
  const {w,h,frames,items,color,delay,name}=project
  const list=items.filter(i=>Object.hasOwn(clocks,i.type)).map(i=>
    [i.x,i.y,i.w,i.h,i.type,[0,4,5,3][i.align],1,i.font,i.color.slice(1),'000000',0,''].join(','))
  const canvas=createCanvas(w,h),g=canvas.getContext('2d')
  const icons=new Map()
  for(const i of items) if(i.type==='image')icons.set(i,await loadImage(Buffer.from(i.image.split(',')[1],'base64')))
  const baked=items.some(i=>['text','image'].includes(i.type))
  function drawStatic(){
    for(const i of items){
      if(i.type==='image')g.drawImage(icons.get(i),i.x,i.y,i.w,i.h)
      if(i.type==='text'){
        g.save();g.beginPath();g.rect(i.x,i.y,i.w,i.h);g.clip()
        g.fillStyle=i.color;g.textAlign=['','left','right','center'][i.align];g.textBaseline='middle'
        g.font='bold '+Math.max(1,Math.floor(i.h*.78))+'px sans-serif'
        g.fillText(i.text,i.x+(i.align===3?i.w/2:i.align===2?i.w:0),i.y+i.h/2,i.w)
        g.restore()
      }
    }
  }
  let extras={}
  if(layer){
    drawStatic()
    const {data}=g.getImageData(0,0,w,h),pixels=[]
    for(let j=0;j<data.length;j+=4){
      if(!data[j+3])continue
      const rgb=((data[j]&248)<<8)|((data[j+1]&252)<<3)|(data[j+2]>>3)
      pixels.push(j>>10,(j>>2)&255,rgb>>8,rgb&255,data[j+3])
    }
    const compact={...project,frames:[],imageKey:layer.imageKey}
    extras={project:compact,ink:Buffer.from(pixels),layers:{Layers:layer.reuse?'Reuse':'New',FrameCount:layer.frameCount,Delay:delay}}
    if(layer.reuse)return {...extras,config:{Name:name,ItemList:list}}
  }
  const output=[]
  for(const url of frames.length?frames:[null]){
    const raw=url&&Buffer.from(url.split(',')[1],'base64')
    const image=raw&&await loadImage(raw)
    if(image) check(image.width===w&&image.height===h,'图片尺寸不匹配')
    if(image&&(!baked||layer)){output.push(raw);continue}
    g.fillStyle=color;g.fillRect(0,0,w,h)
    if(image)g.drawImage(image,0,0)
    if(!layer)drawStatic()
    output.push(canvas.toBuffer('image/jpeg',92))
  }
  return {project,...extras,bg:pack(output,delay,w,h).toString('base64'),config:{Name:name,ItemList:list}}
}
module.exports={compile,validate,clocks,pack,unpack,importImage}
