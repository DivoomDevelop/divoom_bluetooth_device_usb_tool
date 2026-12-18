'use strict'
const $=id=>document.getElementById(id), canvas=$('canvas'), ctx=canvas.getContext('2d')
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
const clone=structuredClone
let doc,index=-1,mode='mine',devices=[],p,fonts=[2,62,238],catalog,historyStack=[],future=[],paused=false,lines=false,busy=false,changed=false,drag,icon=false,zoom=1,autoFit=true
const images=new Map()
const status=(msg,error=false)=>{$('status').textContent=msg;$('status').classList.toggle('error',error)}
function report(e){status(String(e.message||e).replace(/^Error invoking remote method '[^']+': Error: /,''),true)}
window.addEventListener('unhandledrejection',e=>report(e.reason))
function click(id,fn){$(id).onclick=async()=>{try{await fn()}catch(e){report(e)}}}
function button(name,fn){const b=el('button',name);b.onclick=async()=>{try{await fn()}catch(e){report(e)}};return b}
function modal(title,msg,confirm=false){
  $('modalTitle').textContent=title;$('message').textContent=msg;$('cancel').hidden=!confirm
  return new Promise(resolve=>{$('modal').onclose=()=>resolve($('modal').returnValue==='ok');$('modal').showModal()})
}
let updateState
function showUpdate(s){
  updateState=s
  const b=$('update'),v='v'+s.currentVersion
  b.hidden=!s.enabled
  b.disabled=['checking','downloading','installing'].includes(s.status)
  b.classList.toggle('available',['available','ready'].includes(s.status))
  b.title='从 GitHub Releases 检查桌面应用更新。不会上传设备或工程数据。'
  b.textContent=({
    checking:v+' · 检查中',current:v+' · 已是最新版',checkFailed:v+' · 重试检查',
    available:(s.canInstall?'下载':'查看')+(s.prerelease?'测试版 ':'新版 ')+s.version,
    downloading:'下载更新 '+s.percent+'%',ready:'安装并重启 · '+s.version,
    installing:'正在安装',applyFailed:'重试更新 · '+s.version
  })[s.status]||v+' · 检查更新'
}
window.onUpdate(showUpdate)
desk.updateState().then(showUpdate).catch(report)
click('update',async()=>{
  if(busy)return status('请等待当前 USB 操作结束后再更新')
  const s=updateState
  if(s.status==='ready'){
    if(changed)return status('有未保存的设计，请先保存工程再安装更新',true)
    if(!await modal('安装更新','已完成 SHA-256 校验。请先关闭使用本工具的 MCP 客户端，确认后退出编辑器并启动安装程序。',true)||busy||changed)return
    await desk.updateInstall()
  }else if(['available','applyFailed'].includes(s.status)){
    if(await modal('桌面工具 '+s.version,(s.prerelease?'这是测试版本。':'')+(s.canInstall?'从 GitHub 下载安装包？下载完成后需再次确认安装。':'打开 GitHub 发布页下载对应的 Mac 安装包？'),true))await desk.updateApply()
  }else await desk.updateCheck()
})
const db=new Promise((resolve,reject)=>{
  const q=indexedDB.open('divoom.usb.projects',1)
  q.onupgradeneeded=()=>q.result.createObjectStore('projects',{keyPath:'id'})
  q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)
})
async function store(action,arg){
  const t=(await db).transaction('projects',action==='getAll'?'readonly':'readwrite')
  const r=t.objectStore('projects')[action](arg)
  return new Promise((res,rej)=>{t.oncomplete=()=>res(r.result);t.onabort=()=>rej(t.error)})
}
function fresh(a){return {...clone(a),id:crypto.randomUUID(),bindings:{}}}
async function save(){
  await desk.validate(doc);doc.modified=Date.now()
  await store('put',doc)
  changed=false
  metadata()
  if(mode==='mine')await shelf()
  status('已保存在本机 · '+doc.name)
}
async function replace(a,selected=0){
  if(changed&&!await modal('切换设计','当前修改尚未保存。放弃这些修改并继续？',true))return
  doc=a;index=doc.items.length?selected:-1;changed=false;autoFit=true
  images.clear();historyStack=[];future=[]
  render()
}
function remember(){historyStack.push(clone(doc));if(historyStack.length>32)historyStack.shift();future=[];changed=true}
function restore(src,to){
  if(!src.length)return
  to.push(doc);doc=src.pop();changed=true;index=Math.min(index,doc.items.length-1);render()
}
function typeName(t){return catalog.types[t]||({text:'文字',image:'图片'})[t]||'?'}
function stamp(i,d){
  const pad=n=>String(n).padStart(2,'0'),h=pad(d.getHours()),m=pad(d.getMinutes()),s=pad(d.getSeconds())
  const y=d.getFullYear(),mo=pad(d.getMonth()+1),day=pad(d.getDate())
  return ({1:s,2:m,3:h,4:h+':'+m,5:h+':'+m+':'+s,6:['SUN','MON','TUE','WED','THU','FRI','SAT'][d.getDay()],
    7:y,8:day,9:mo,12:'星期'+'日一二三四五六'[d.getDay()],15:+h<12?'AM':'PM',153:y+'/'+mo+'/'+day,text:i.text})[i.type]
}
function image(src,redraw){
  if(!src)return
  let im=images.get(src)
  if(!im){
    im=new Image();images.set(src,im);if(images.size>320)images.delete(images.keys().next().value)
    im.onload=()=>redraw?.();im.src=src
  }
  return im.naturalWidth?im:null
}
function draw(c,a,time,thumb=false){
  c.fillStyle=a.color;c.fillRect(0,0,a.w,a.h)
  const reload=thumb?()=>draw(c,a,time,true):null
  const frame=image(a.frames[thumb?0:Math.floor((paused||time)/a.delay)%a.frames.length],reload)
  if(frame)c.drawImage(frame,0,0,a.w,a.h)
  const d=new Date()
  for(const i of a.items){
    c.save();c.beginPath();c.rect(i.x,i.y,i.w,i.h);c.clip()
    if(i.type==='image'){
      const im=image(i.image,reload);if(im)c.drawImage(im,i.x,i.y,i.w,i.h)
    }else{
      c.fillStyle=i.color;c.textAlign=['','left','right','center'][i.align];c.textBaseline='middle'
      c.font='bold '+Math.max(1,Math.floor(i.h*.78))+'px '+(i.type==='text'?'sans-serif':'"Segoe UI",sans-serif')
      c.fillText(stamp(i,d),i.x+(i.align===3?i.w/2:i.align===2?i.w:0),i.y+i.h/2,i.w)
    }
    c.restore()
  }
  if(!thumb&&lines){
    c.fillStyle='#ffffff77';c.fillRect(0,a.h/2,a.w,.5);c.fillRect(a.w/2,0,.5,a.h)
  }
}
function fit(){
  if(!doc)return
  const s=$('stage')
  if(autoFit)zoom=Math.min(8,(s.clientWidth-68)/doc.w,(s.clientHeight-68)/doc.h)
  zoom=Math.max(.05,zoom)
  $('frame').style.width=doc.w*zoom+'px';$('frame').style.height=doc.h*zoom+'px'
  $('zoom').value=zoom;$('scale').textContent=Math.round(zoom*100)+'%'
  box()
}
function box(){
  const a=doc.items[index],s=$('box');s.hidden=!a
  if(a)Object.assign(s.style,{left:a.x*zoom+'px',top:a.y*zoom+'px',width:a.w*zoom+'px',height:a.h*zoom+'px'})
}
function metadata(){
  const b=doc.bindings[p?.DeviceId]
  $('heading').textContent=doc.name+(changed?' *':'')
  $('meta').textContent=doc.w+' × '+doc.h+(b?'  ·  ID '+b.ClockId:'')
  $('undo').disabled=!historyStack.length;$('redo').disabled=!future.length
  $('send').disabled=busy||!p?.canEdit||p.w!==doc.w||p.h!==doc.h||(!p.animation&&doc.frames.length>1)
  $('send').textContent=b?'更新 '+b.ClockId:'下发到设备'
  $('led').classList.toggle('on',!!p)
  const issue=issues[0]
  $('profile').textContent=p?'HW '+p.Hardware+'  ·  '+p.w+' × '+p.h:
    devices.length?'本地预览 · 未选择设备':({NO_FACE_HID:'缺少表盘接口',HANDSHAKE_FAILED:'USB 握手失败'})[issue?.code]||'本地预览 · USB 未连接'
  $('profile').title=p?'固件 '+(p.Software??'—')+' · DeviceId '+p.DeviceId:offlineHint()
}
function render(){
  const ratio=Math.max(1,Math.min(4,Math.floor(1024/Math.max(doc.w,doc.h))))
  canvas.width=doc.w*ratio;canvas.height=doc.h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0)
  for(const k of ['name','description','color','delay'])$(k).value=doc[k]||''
  $('thumb').style.background=doc.frames[0]?'center / cover url("'+doc.frames[0]+'")':doc.color
  $('bgInfo').textContent=doc.frames.length?doc.frames.length+' 帧 · '+doc.w+' × '+doc.h:'JPG · PNG · GIF'
  $('delayLabel').hidden=$('play').hidden=doc.frames.length<2
  metadata();items();fit();draw(ctx,doc,performance.now())
}
function limit(i){
  const clamp=(x,n,m)=>Math.max(n,Math.min(m,Math.round(x)||0))
  i.w=clamp(i.w,1,doc.w);i.h=clamp(i.h,1,doc.h)
  i.x=clamp(i.x,0,doc.w-i.w);i.y=clamp(i.y,0,doc.h-i.h)
}
function field(i,k,t,opts){
  const l=el('label',t),e=el(opts?'select':'input');l.append(e)
  if(opts)for(const [key,name] of opts)e.add(new Option(name,key))
  else e.type=k==='text'?'text':k==='color'?'color':'number'
  e.value=i[k]
  e.onchange=()=>{remember();i[k]=['color','text'].includes(k)?e.value:Number(e.value);limit(i);render()}
  return l
}
function items(){
  const panel=$('items'),f=$('fields')
  panel.replaceChildren();f.replaceChildren();$('amount').textContent=' / '+doc.items.length
  doc.items.forEach((item,n)=>{
    const b=button('',()=>{index=n;items();box()})
    const sw=el('i');sw.style.background=item.color
    b.append(sw,document.createTextNode(typeName(item.type)),el('small',item.x+', '+item.y))
    if(index===n)b.className='selected'
    panel.append(b)
  })
  const i=doc.items[index]
  for(const b of ['copy','del','up','down'])$(b).disabled=!i
  if(!i){f.append(el('p','单击画布中的元素，或从上方新增。'));return}
  for(const [a,b,la,lb] of [['x','y','X','Y'],['w','h','宽','高']]){
    const line=el('div');line.className='row';line.append(field(i,a,la),field(i,b,lb));f.append(line)
  }
  if(i.type==='text')f.append(field(i,'text','文字'))
  if(i.type!=='image'){
    f.append(field(i,'color','颜色'),field(i,'align','对齐',[[1,'左对齐'],[3,'居中'],[2,'右对齐']]))
    if(i.type!=='text'){
      const ids=[...new Set([i.font,...fonts])]
      f.append(field(i,'font','设备字体',ids.map(k=>[k,'ID '+k+(p&&!fonts.includes(k)?' · 不可用':'')])),
        el('p','电脑用系统字体预览，设备按所选字体 ID 显示。'))
    }else f.append(el('p','固定文字与图片合入底图，动态时间组件显示在上层。'))
  }
  const line=el('div');line.className='row'
  for(const [lab,key] of [['水平居中','x'],['垂直居中','y']])line.append(button(lab,()=>{
    remember();i[key]=Math.round((key==='x'?doc.w-i.w:doc.h-i.h)/2);render()
  }))
  f.append(line)
}
function addItem(type,pic){
  if(doc.items.length>=32)throw Error('最多 32 个组件')
  const i={type,x:0,y:0,w:pic?32:doc.w,h:pic?32:24,color:'#ffffff',align:3,font:fonts.includes(2)?2:fonts[0]||2}
  if(pic)i.image=pic
  if(type==='text')i.text='Hello'
  i.y=(doc.h-i.h)/2;i.x=(doc.w-i.w)/2;limit(i)
  remember();index=doc.items.push(i)-1;render()
}
function pos(e){const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)/zoom,(e.clientY-r.top)/zoom]}
canvas.onpointerdown=e=>{
  const [x,y]=pos(e)
  const cur=doc.items[index]
  const resize=cur&&Math.abs(cur.x+cur.w-x)<8/zoom&&Math.abs(cur.y+cur.h-y)<8/zoom
  if(!resize)index=doc.items.findLastIndex(i=>x>=i.x&&x<=i.x+i.w&&y>=i.y&&y<=i.y+i.h)
  if(index>=0){drag={x,y,resize,orig:clone(doc.items[index])};canvas.setPointerCapture(e.pointerId)}
  items();box()
}
canvas.onpointermove=e=>{
  if(!drag)return
  if(!drag.moved){remember();drag.moved=true}
  const [x,y]=pos(e),i=doc.items[index],o=drag.orig
  if(drag.resize){i.w=o.w+x-drag.x;i.h=o.h+y-drag.y}
  else{i.x=o.x+x-drag.x;i.y=o.y+y-drag.y}
  limit(i);box()
}
canvas.onpointercancel=canvas.onpointerup=()=>{drag=null;items();metadata()}
canvas.onkeydown=e=>{
  const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key],i=doc.items[index]
  if(i&&d){e.preventDefault();remember();i.x+=d[0];i.y+=d[1];limit(i);render()}
}

let generation=0,preferred,issues=[],retryScan=2
function offlineHint(){
  if(devices.length)return preferred?'上次选择的设备不在线，请手动选择设备。':'请选择要连接的设备。'
  return issues[0]?.message||'未发现 USB 表盘设备。'
}
async function shelf(){
  const seq=++generation
  const list=$('library');list.replaceChildren()
  for(const id of ['mine','templates','remote'])$(id).classList.toggle('active',mode===id)
  $('shelfTitle').textContent=$(mode).textContent
  $('localActions').hidden=mode!=='mine';$('empty').hidden=true;$('count').textContent=''
  if(mode==='remote'){
    if(!p){
      const note=el('div');note.className='remoteRow connection'
      note.append(el('strong',devices.length?'尚未选择设备':'离线编辑'),el('p',offlineHint()),
        el('p','可以继续编辑和保存本地工程。连接后需要手动下发，草稿不会自动写入设备。'),
        button('重新识别 USB',()=>job('识别',refresh)))
      list.append(note)
      return
    }
    const target=p.DeviceId
    const {Items:rows,CurrentClockId,PowerOnClockId}=await usb('catalog')
    if(seq!==generation)return
    $('count').textContent=rows.length+' 个'
    const state=el('div');state.className='remoteRow connection'
    state.append(el('strong','当前 '+(CurrentClockId??'—')+'  ·  开机 '+(PowerOnClockId??'—')),
      el('p','切换显示会保留开机设置。'),button('刷新列表',()=>job('刷新',shelf)))
    list.append(state)
    for(const r of rows){
      const node=el('div');node.className='remoteRow'
      const id=r.ClockId,canEdit=p.canEdit&&id>=p.min&&id<=p.max
      node.append(el('div',(id===60000?'MCP':canEdit?'自制':'内置')+'  ·  '+id+(r.Version?'  /  '+r.Version.slice(0,6):'')))
      if(id===CurrentClockId)node.classList.add('showing')
      if(p.select&&id!==CurrentClockId)node.append(button('切换',()=>job('切换',async()=>{
        await usb('select',{ClockId:id});await shelf()
      })))
      if(canEdit)node.append(button('读回编辑',()=>job('读回',async()=>{
        const v=await usb('read',r);await desk.validate(v.project)
        const a=fresh(v.project);a.bindings[p.DeviceId]={ClockId:id,Version:v.Version}
        await replace(a)
      })))
      if(p.boot&&id!==60000&&id!==PowerOnClockId)node.append(button('设为开机',async()=>{
        if(await modal('开机表盘','将 '+id+' 设为下次开机显示的表盘？',true)&&target===p?.DeviceId)
          await job('设置',async()=>{await usb('boot',{ClockId:id});await shelf()})
      }))
      if(canEdit)node.append(button('删除',async()=>{
        if(!await modal('删除设备表盘','从设备删除 '+id+'？电脑工程将保留。',true))return
        if(target!==p?.DeviceId)return
        await job('删除',async()=>{
          try{await usb('delete',{ClockId:id,BaseVersion:r.Version})}
          catch(e){await shelf();throw e}
          if(doc.bindings[p.DeviceId]?.ClockId===id)delete doc.bindings[p.DeviceId]
          await shelf()
        })
      }))
      list.append(node)
    }
    return
  }
  const rows=mode==='templates'?catalog.templates:(await store('getAll')).sort((a,b)=>b.modified-a.modified)
  if(seq!==generation)return
  $('count').textContent=rows.length+' 个';$('empty').hidden=!!rows.length
  for(const r of rows){
    const tile=el('div');tile.className='tile'+(r.id===doc.id?' selected':'')
    const thumb=el('canvas');thumb.width=r.w;thumb.height=r.h
    const b=button('',async()=>{await replace(r.id?clone(r):fresh(r));await shelf()})
    b.append(thumb,document.createTextNode(r.name));tile.append(b);list.append(tile);draw(thumb.getContext('2d'),r,0,true)
    if(r.id){
      const del=button('×',async()=>{if(await modal('删除本地工程','只删除这台电脑上的“'+r.name+'”？',true)){
        await store('delete',r.id);if(doc.id===r.id){doc.id=crypto.randomUUID();changed=true;metadata()}await shelf()
      }})
      del.className='remove';del.title='删除本地工程';tile.append(del)
    }
  }
}
function usb(op,args={}){return desk.usb(op,{...args,DeviceId:p.DeviceId})}
async function job(label,fn){
  if(busy)return
  busy=true;metadata();$('refresh').disabled=true;$('device').disabled=true
  document.querySelector('main').inert=true
  for(const b of document.querySelectorAll('header button,#undo,#redo,#save'))b.disabled=true
  status(label+'中，请保持 USB 连接…')
  try{const msg=await fn();status(typeof msg==='string'?msg:label+'完成')}
  catch(e){report(e)}
  finally{
    busy=false;document.querySelector('main').inert=false
    for(const b of document.querySelectorAll('header button,#save,#device,#refresh'))b.disabled=false
    metadata()
  }
}
async function connect(){
  const next=devices.find(d=>String(d.DeviceId)===$('device').value)
  p=null
  if(mode==='remote'){$('library').replaceChildren();generation++}
  const ids=next?await desk.usb('fonts',{DeviceId:next.DeviceId}):[2,62,238]
  catalog=await desk.catalog(next?.w||160,next?.h||128,ids.includes(2)?2:ids[0]||2)
  fonts=ids;p=next
  const caps={jpg:'BulkJpeg1',divoom:'BulkDivoom32',zstd:'BulkZstd',zstd565:'BulkZstd'}
  const bulk=navigator.platform.startsWith('Win')&&p?.video565
  const w=p?.videoWidth,h=p?.videoHeight
  for(const o of $('videoCodec').options)o.disabled=o.value!=='hid'&&!(bulk&&p.Capabilities?.includes(caps[o.value])&&
    (o.value!=='divoom'||!(w%32||h%32)))
  for(const o of $('videoScale').options){
    const k=Number(o.value)
    o.disabled=!p?.video565||!!(w%k||h%k)
    o.textContent=k===1?'原尺寸':k===2?'半尺寸':'四分之一'
    if(!o.disabled)o.textContent+=' '+w/k+'×'+h/k
  }
  $('videoScale').value='1'
  $('videoCodec').value=bulk&&p.Capabilities?.includes('BulkJpeg1')?'jpg':'hid'
  $('videoCodec').onchange=()=>{
    const fast=$('videoCodec').value!=='hid'
    $('videoScale').disabled=fast
    if(fast)$('videoScale').value='1'
    $('videoHint').textContent=p?.video565?'LCD '+w+' × '+h+(fast?' · 全尺寸，访问受限可选 HID':' · 结束后恢复原显示'):'连接支持视频的设备后识别 LCD 尺寸'
  }
  $('videoCodec').onchange()
  if(p)preferred=p.DeviceId
  if(p&&(p.w!==doc.w||p.h!==doc.h)){
    const old=doc // keep saved projects bound to their original devices
    if(changed)await save()
    doc=fresh(catalog.templates[0]);historyStack=[];future=[];index=0;autoFit=true
    if(old.id&&old.modified)status('已切换画布，旧设计保留在本机')
  }
  render();await shelf()
  return p?'已连接 '+p.Model+' · '+p.DeviceId+(p.canEdit?'':' · 仅提供兼容功能'):('离线编辑 · '+offlineHint())
}
async function refresh(){
  p=null;devices=[];issues=[]
  if(mode==='remote'){$('library').replaceChildren();generation++}
  $('device').replaceChildren(new Option('离线编辑',''))
  const result=await desk.usb('status')
  devices=result.devices;issues=result.issues
  if(!issues.some(i=>i.code==='HANDSHAKE_FAILED'))retryScan=0
  for(const d of devices)$('device').add(new Option(d.Model+' · '+d.DeviceId,d.DeviceId))
  $('device').value=devices.find(d=>d.DeviceId===preferred)?.DeviceId??(preferred===undefined&&devices.length===1?devices[0].DeviceId:'')
  return connect()
}
async function push(){
  const b=doc.bindings[p.DeviceId]||{}
  if(!p.canEdit)throw Error('当前设备不能写入表盘')
  const {original,bindings,id,modified,...project}=doc
  const result=await usb('write',{ClockId:b.ClockId,BaseVersion:b.Version,project})
  if(result.conflict){
    const draft=fresh(doc);draft.modified=Date.now();await store('put',draft)
    if(result.latest){
      await desk.validate(result.latest)
      doc={...result.latest,id:doc.id,bindings:doc.bindings};index=doc.items.length?0:-1
    }else{delete doc.bindings[p.DeviceId]}
    historyStack=[];future=[]
    if(result.latest)doc.bindings[p.DeviceId]={ClockId:result.ClockId,Version:result.Version}
    await save();render();await shelf()
    return '版本冲突，已采用设备状态。未提交草稿保留在本机。'
  }
  doc.bindings[p.DeviceId]={ClockId:result.ClockId,Version:result.Version}
  historyStack=[];future=[];await save();await shelf()
  return '已写入设备 · ID '+result.ClockId+' · '+result.Version.slice(0,8)
}
for(const id of ['mine','templates','remote'])click(id,()=>{mode=id;return shelf()})
click('refresh',()=>job('识别',refresh));$('device').onchange=()=>{
  preferred=$('device').value?Number($('device').value):null
  return job('连接',connect)
}
let stopStream=false
click('videoPick',()=>{
  if(busy)return
  if(!p?.video565)throw Error('请连接支持 RGB565 视频帧的设备')
  $('videoFile').click()
})
click('videoStop',()=>{stopStream=true;status('将在当前帧结束后恢复表盘')})
$('videoFile').onchange=e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file||busy||!p?.video565)return
  return job('打开本地视频',async()=>{
    const v=document.createElement('video'),url=URL.createObjectURL(file)
    const codec=$('videoCodec').value
    const scale=Number($('videoScale').value),w=p.videoWidth/scale,h=p.videoHeight/scale
    const c=document.createElement('canvas');c.width=w;c.height=h
    const g=c.getContext('2d',{willReadFrequently:true})
    let count=0,start=0,decoded=-1,last=0,wire=0
    stopStream=false
    $('videoStop').hidden=false
    try{
      v.muted=true;v.playsInline=true;v.src=url
      v.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:black;z-index:2'
      $('frame').append(v)
      let presented=0
      const tick=()=>{presented++;if(v.isConnected)v.requestVideoFrameCallback(tick)}
      v.requestVideoFrameCallback(tick)
      await v.play()
      const z=Math.min(w/v.videoWidth,h/v.videoHeight),iw=z*v.videoWidth,ih=z*v.videoHeight
      start=performance.now()
      while(!stopStream&&!v.ended){
        if(v.error)throw Error('无法解码该视频')
        const frames=presented,now=performance.now()
        if(!frames||now-last<24||decoded===frames){
          await new Promise(ok=>setTimeout(ok,5))
          continue
        }
        last=now;decoded=frames
        g.fillStyle='#000';g.fillRect(0,0,w,h)
        g.drawImage(v,(w-iw)/2,(h-ih)/2,iw,ih)
        // Capture the latest image only. Never enqueue a backlog of stale frames.
        const packet=await desk.videoPixels(p.DeviceId,scale,g.getImageData(0,0,w,h).data.buffer,codec)
        wire+=packet.wireBytes??packet.bytes
        const fps=++count*1000/(performance.now()-start)
        status('视频投屏 · '+(packet.channel?packet.channel+' '+packet.codec.toUpperCase():'HID RGB565')+' · '+w+' × '+h+' · '+count+' 帧 · '+fps.toFixed(2)+' 帧/秒 · '+Math.round(wire/count)+' B/帧')
      }
      if(!stopStream&&!count)throw Error('视频未解码出可用画面')
      if(!stopStream&&count)await new Promise(ok=>setTimeout(ok,300))
      const result=count?await usb('stopVideo'):null
      const sent=count;count=0
      const m=result?.metrics
      if(m&&!m.frames)throw Error('未检测到 LCD 送屏，请检查设备')
      return '投屏结束 · '+(m?'LCD '+m.frames+' 帧 · '+m.fps+' 帧/秒 · 发送 '+sent+' 帧':'共 '+sent+' 帧')+'，已恢复设备画面'
    }finally{
      $('videoStop').hidden=true
      v.pause();v.remove();v.removeAttribute('src');v.load();URL.revokeObjectURL(url)
      if(count)await usb('stopVideo').catch(()=>{})
    }
  })
}
click('send',()=>job('写入表盘',push))
click('save',save)
click('new',async()=>{await replace(fresh({...catalog.templates[0],name:'新表盘',items:[],frames:[]}));await shelf()})
click('import',()=>$('projectFile').click())
click('export',async()=>{if(await desk.export({...doc,bindings:{}}))status('已导出本地工程')})
$('projectFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return
  const a=JSON.parse(await file.text());await desk.validate(a);await replace(fresh(a))
}
click('undo',()=>restore(historyStack,future));click('redo',()=>restore(future,historyStack))
click('pick',()=>{icon=false;$('assetFile').accept='.jpg,.jpeg,.png,.gif';$('assetFile').click()})
click('clearBg',()=>{remember();doc.frames=[];delete doc.original;images.clear();render()})
$('assetFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  if(file.size>12582912)throw Error('请选择小于 12 MB 的图片')
  const image=await desk.image(await file.arrayBuffer(),icon?32:doc.w,icon?32:doc.h,icon)
  if(icon)addItem('image',image)
  else{
    const original=await new Promise((ok,err)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=err;reader.readAsDataURL(file)})
    remember();Object.assign(doc,image,{original});images.clear();render()
  }
}
click('guide',()=>lines=!lines)
click('play',()=>{paused=paused?false:performance.now();$('play').textContent=paused?'播放':'暂停'})
click('fit',()=>{autoFit=true;fit()});$('zoom').oninput=e=>{autoFit=false;zoom=+e.target.value;fit()}
for(const k of ['color','name','description','delay'])$(k).onchange=()=>{
  remember();doc[k]=k==='delay'?Math.min(65535,Math.max(1,Math.round(+$(k).value))):$(k).value;render()
}
click('add',()=>{
  const t=$('type').value
  if(t==='image'){icon=true;$('assetFile').accept='.jpg,.jpeg,.png';$('assetFile').click()}
  else addItem(t==='text'?t:Number(t))
})
click('del',()=>{remember();doc.items.splice(index,1);index=Math.min(index,doc.items.length-1);render()})
click('copy',()=>{
  if(doc.items.length>=32)throw Error('最多 32 个组件')
  remember();const i=clone(doc.items[index]);i.y+=6;limit(i);index=doc.items.push(i)-1;render()
})
for(const k of ['up','down'])click(k,()=>{
  const n=index+(k==='up'?-1:1)
  if(n<0||n>=doc.items.length)return
  remember();[doc.items[index],doc.items[n]]=[doc.items[n],doc.items[index]];index=n;render()
})
click('mcpConfig',async()=>{await desk.mcpConfig();status('已复制本机 MCP 配置，请粘贴到 MCP 客户端。移动应用后需重新复制。')})
click('about',()=>modal('Divoom · USB 表盘编辑器','选择内置模板或新建设计。拖动右下角调整大小，用方向键微调。\\n保存工程只写入本机。连接设备后，首次下发由设备分配编号。修改开机表盘请进入设备表盘。\\n设备需要支持 USB JSON 协议。显示字体以设备为准。'.replaceAll('\\n','\n')))
window.onbeforeunload=e=>{
  if(busy){e.preventDefault();e.returnValue=false;status("请等待当前 USB 操作完成后退出");return}
  if(changed){e.preventDefault();e.returnValue=false;modal('有未保存的设计','放弃当前修改并退出？',true).then(ok=>{if(ok){changed=false;window.close()}})}
}
;(async()=>{
  catalog=await desk.catalog(160,128,2)
  for(const [id,t] of Object.entries({...catalog.types,text:'文字',image:'图片'}))$('type').add(new Option(t,id))
  $('type').value='4'
  doc=fresh(catalog.templates[0]);index=0;render()
  mode='templates';await shelf()
  new ResizeObserver(fit).observe($('stage'))
  setInterval(()=>draw(ctx,doc,performance.now()),40)
  let lastPorts=await desk.ports().catch(()=>null)
  await job('识别',refresh)
  setInterval(async()=>{
    if(busy||drag||$('modal').open)return
    try{
      const ports=await desk.ports()
      if(busy||drag||$('modal').open||document.activeElement.matches('input,textarea'))return
      if(ports!==lastPorts)retryScan=2
      if(ports!==lastPorts||(retryScan>0&&issues.some(i=>i.code==='HANDSHAKE_FAILED'))){
        if(ports===lastPorts)retryScan--
        lastPorts=ports
        await job('USB 设备变更',refresh)
      }
    }catch(e){report(e)}
  },3000)
})()
