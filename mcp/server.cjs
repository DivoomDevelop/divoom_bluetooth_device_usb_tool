'use strict'
const {Server}=require('@modelcontextprotocol/sdk/server/index.js')
const {StdioServerTransport}=require('@modelcontextprotocol/sdk/server/stdio.js')
const {ListToolsRequestSchema,CallToolRequestSchema,ListResourcesRequestSchema,ReadResourceRequestSchema}=require('@modelcontextprotocol/sdk/types.js')
const {request}=require('../shared/client.cjs')
const {templates}=require('../shared/templates.cjs')
const {clocks,importImage}=require('../shared/media.cjs')
const fs=require('node:fs/promises'),path=require('node:path')
const server=new Server({name:'divoom-usb',version:require('../package.json').version},{capabilities:{tools:{},resources:{}}})
const tools=[],actions=new Map()
const number={type:'integer'},str={type:'string'}
function register(name,description,action,fields={},required=[]){
  name='watchface_'+name
  tools.push({name,description,inputSchema:{type:'object',properties:{
    deviceId:{type:'integer',minimum:1,description:'USB DeviceId. Optional when a single device is connected.'},...fields},
    required,additionalProperties:false}})
  actions.set(name,action)
}
const call=(a,op,args)=>request('MCP',op,{DeviceId:a.deviceId,...args})
register('list_devices','列出本机已识别的 USB 设备',a=>call(a,'devices'))
register('usb_status','诊断 USB 连接，返回可用设备和未连接、缺少表盘接口或握手失败等信息。只读，不烧录。',()=>request('MCP','status'))
register('get_clock_state','读取当前显示和开机表盘 ID 及完整设备表盘清单，不切换显示',a=>call(a,'catalog'))
register('get_device_info','读取硬件、画布、协议、素材格式与设备能力',a=>call(a,'info'))
register('get_fonts_local','查询设备本地字体 ID',a=>call(a,'fonts'))
register('get_store_market_list','查询设备本地可切换的表盘，不访问网络',a=>call(a,'list'))
register('get_local','读取专用表盘 60000 的配置与版本。省略图像字节。',async a=>{
  const {project,Version,ClockId,frameCount}=await call(a,'layout')
  return {ClockId,Version,name:project.name,background:project.color,frameCount,
    itemList:project.items.map(({image,...i})=>i)}
})
register('set_clock_select','切换设备显示，保留开机设置',a=>call(a,'select',{ClockId:a.clockId}),{clockId:number},['clockId'])
register('get_brightness','查询当前亮度',a=>call(a,'light'))
register('set_brightness','设置设备亮度',a=>call(a,'light',{value:a.brightness}),{brightness:{...number,minimum:0,maximum:100}},['brightness'])
register('onoff_screen','1 开屏，0 关屏',a=>call(a,'power',{value:a.onOff}),{onOff:{...number,enum:[0,1]}},['onOff'])
register('get_screen_status','查询屏幕状态',a=>call(a,'power'))
register('video_frame','临时显示一帧本地视频。提供本机 PNG、JPEG、.rgb565 文件或 RGB565 高字节在前的 Base64。scale 取 1、2、4。无需音频。',async a=>{
  if(!!a.filePath===!!a.rgb565)throw Error('请选择 filePath 或 rgb565 其中一个')
  const scale=a.scale??1
  const codec=a.codec??'hid'
  if(!['hid','jpg','divoom','zstd','zstd565'].includes(codec)||codec!=='hid'&&scale!==1)throw Error('Bulk 仅支持原尺寸，请选择 scale 1')
  if(a.rgb565&&a.deviceId){
    if(Buffer.from(a.rgb565,'base64').toString('base64')!==a.rgb565)throw Error('RGB565 Base64 格式错误')
    return call(a,'video',{scale,holdMs:a.holdMs??5000,data:a.rgb565,codec})
  }
  const p=await call(a,'info')
  if(!p.video565)throw Error('请升级支持视频帧的固件')
  let data=a.rgb565
  if(a.filePath){
    const f=a.filePath
    if(!path.isAbsolute(f)||/^(\\\\|\/\/)/.test(f)||!/\.(png|jpe?g|rgb565)$/i.test(f))throw Error('请使用本机图片或 .rgb565 绝对路径')
    const s=await fs.stat(f)
    if(!s.isFile()||s.size>12582912)throw Error('文件无效或超过 12 MiB')
    const bytes=await fs.readFile(f)
    if(/\.rgb565$/i.test(f))data=bytes.toString('base64')
    else{
      if(bytes.readUInt16BE(0)!==0xffd8&&bytes.readUInt32BE(0)!==0x89504e47)throw Error('图片文件格式不符')
      const {createCanvas,loadImage}=require('@napi-rs/canvas')
      if(p.videoWidth%scale||p.videoHeight%scale)throw Error('LCD 尺寸不支持此缩放比例')
      const w=p.videoWidth/scale,h=p.videoHeight/scale,g=createCanvas(w,h).getContext('2d')
      const img=await loadImage(bytes),z=Math.min(w/img.width,h/img.height)
      g.fillStyle='#000';g.fillRect(0,0,w,h)
      g.drawImage(img,(w-z*img.width)/2,(h-z*img.height)/2,z*img.width,z*img.height)
      data=require('../shared/video.cjs').rgb565(g.getImageData(0,0,w,h).data).toString('base64')
    }
  }
  if(Buffer.from(data,'base64').toString('base64')!==data)throw Error('RGB565 Base64 格式错误')
  return call({deviceId:p.DeviceId},'video',{scale,holdMs:a.holdMs??5000,data,codec})
},{filePath:str,rgb565:str,codec:{type:'string',enum:['hid','jpg','divoom','zstd','zstd565'],description:'Windows 全尺寸 Bulk 支持 jpg、divoom、zstd、zstd565。默认 hid。'},scale:{...number,enum:[1,2,4]},holdMs:{...number,minimum:100,maximum:30000}})
register('stop_video','结束临时视频显示，恢复下层表盘或菜单',a=>call(a,'stopVideo'))
async function context(a){
  if(!a.deviceId && a.offline) return {rows:templates(),fonts:[2]}
  const p=await call(a,'info')
  const fonts=await call({deviceId:p.DeviceId},'fonts')
  return {p,fonts,rows:templates(p.w,p.h,fonts.includes(2)?2:fonts[0])}
}
register('disp_catalog','本地组件编号和名称',()=>clocks)
register('font_catalog','当前 USB 设备可用字体',a=>call(a,'fonts'))
register('clock_catalog','读取本地表盘列表',a=>call(a,'list'))
register('template_search','本地表盘模板，可按名称筛选',async a=>(await context({...a,offline:true})).rows.map(({frames,...t})=>t).filter(r=>r.name.includes(a.query||'')),{query:str})
register('layout_suggest','根据实际画布及可用字体建议时钟和日期位置',async a=>{const {frames,...layout}=(await context({...a,offline:true})).rows[0];return layout})
const fields={name:str,color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},imagePath:{type:'string',description:'本机 JPEG、PNG、GIF 绝对路径'},
  itemList:{type:'array',maxItems:32,description:'组件对象数组。type 4 为时分，5 为时分秒，153 为日期，text 为静态文字。',items:{type:'object',
  properties:{type:{anyOf:[number,{const:'text'}]},x:number,y:number,w:number,h:number,font:number,color:str,align:{...number,enum:[1,2,3]},text:str},
  required:['type','x','y','w','h'],additionalProperties:false}}}
for(const patch of [false,true]){
  register(patch?'patch_local':'create_local_clock',patch?'修改表盘 60000。改文字和组件色只传 itemList，省略 imagePath 和背景 color 可复用设备底图。':'创建或替换专用表盘 60000。自动先读后写，可使用默认模板。',async a=>{
    const {p,rows,fonts}=patch&&(!a.itemList||a.itemList.every(i=>i?.font!==undefined))?
      {p:await call(a,'info'),fonts:[]}:await context(a)
    if(!p.canMcp)throw Error('设备不支持 MCP 专用表盘')
    const project=patch?{}:{...rows[0],frames:[],name:'MCP'}
    if(a.name!==undefined)project.name=a.name
    if(a.color)Object.assign(project,{color:a.color,frames:[]})
    if(a.itemList)project.items=a.itemList.map(i=>({color:'#ffffff',font:fonts.includes(2)?2:fonts[0],align:3,...i}))
    if(a.imagePath){
      if(!path.isAbsolute(a.imagePath)||/^(\\\\|\/\/)/.test(a.imagePath)||!/\.(gif|png|jpe?g)$/i.test(a.imagePath))throw Error('请指定本地 JPG、PNG 或 GIF 文件')
      const stat=await fs.stat(a.imagePath)
      if(!stat.isFile()||stat.size>12582912)throw Error('素材过大或不是本地文件')
      const raw=await fs.readFile(a.imagePath)
      Object.assign(project,await importImage(raw,p.w,p.h))
      project.imageKey=require('node:crypto').createHash('sha256').update(raw).digest('hex')
    }
    return call({deviceId:p.DeviceId},patch?'patch':'write',{project})
  },fields)
}
const guide='先用 watchface_usb_status 查询 USB 设备和连接问题，再查询字体。写入中断后请用 watchface_get_clock_state 和 watchface_get_local 核对版本，勿直接重发。仅向 60000 写入。align 1 左、2 右、3 居中。使用设备返回的画布。素材仅从本机读取。'
register('protocol_quick_reference','查阅离线创作约束',()=>guide)
const resources={'divoom://usb/guide':guide,'divoom://usb/components':clocks,'divoom://usb/templates':templates().map(({frames,...t})=>t)}
server.setRequestHandler(ListResourcesRequestSchema,async()=>({resources:Object.keys(resources).map(uri=>({uri,name:uri.split('/').pop(),mimeType:'application/json'}))}))
server.setRequestHandler(ReadResourceRequestSchema,async({params:{uri}})=>{
  if(!Object.hasOwn(resources,uri))throw Error('未知资源')
  return {contents:[{uri,mimeType:'application/json',text:JSON.stringify(resources[uri])}]}
})
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools}))
server.setRequestHandler(CallToolRequestSchema,async({params:{name,arguments:a={}}})=>{
  try{
    const schema=tools.find(t=>t.name===name)?.inputSchema
    if(!schema||Object.keys(a).some(k=>!Object.hasOwn(schema.properties,k))||schema.required.some(k=>a[k]===undefined))throw Error('不支持的工具或参数')
    if(a.deviceId!==undefined&&(!Number.isSafeInteger(a.deviceId)||a.deviceId<=0))throw Error('设备 ID 无效')
    for(const [key,value] of Object.entries(a)){
      const f=schema.properties[key]
      if((f.type==='integer'&&(!Number.isSafeInteger(value)||value<f.minimum||value>f.maximum))||
         (f.enum&&!f.enum.includes(value))||(f.type==='string'&&(typeof value!=='string'||(f.pattern&&!new RegExp(f.pattern).test(value))))||
         (f.type==='array'&&(!Array.isArray(value)||value.length>f.maxItems)))throw Error('无效参数 '+key)
    }
    return {content:[{type:'text',text:JSON.stringify(await actions.get(name)(a))}]}
  }catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}
})
server.connect(new StdioServerTransport()).catch(e=>{console.error(e);process.exitCode=1})
