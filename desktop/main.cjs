'use strict'
{
  const {app,BrowserWindow,dialog,ipcMain,Menu,clipboard,shell}=require('electron')
  const path=require('node:path'),fs=require('node:fs/promises')
  const {pathToFileURL}=require('node:url')
  const {request}=require('../shared/client.cjs')
  const media=require('../shared/media.cjs'),{templates}=require('../shared/templates.cjs')
  const html=path.join(__dirname,'../editor/index.html')
  const url=pathToFileURL(html).href
  const handler=(name,fn)=>ipcMain.handle(name,async(e,...args)=>{
    if(e.senderFrame.url!==url)throw Error('来源无效')
    return fn(...args)
  })
  handler('mcpConfig',()=>{
    const command=process.execPath
    const args=[path.join(__dirname,'../mcp/server.cjs')]
    const config={mcpServers:{'divoom-usb':{command,args,env:{ELECTRON_RUN_AS_NODE:'1'}}}}
    clipboard.writeText(JSON.stringify(config,null,2))
    return true
  })
  handler('usb',(op,a)=>request('Editor',op,a))
  handler('videoPixels',(DeviceId,scale,pixels,codec='hid')=>{
    const src=Buffer.from(pixels),rgba=codec!=='hid'
    const data=(rgba?src:require('../shared/video.cjs').rgb565(src)).toString('base64')
    return request('Editor','video',{DeviceId,scale,holdMs:7000,data,rgba,codec})
  })
  handler('ports',async()=> (await require('../shared/hid.cjs').inspect()).signature)
  handler('catalog',(w,h,font)=>({types:media.clocks,templates:templates(w,h,font)}))
  handler('image',async(data,w,h,icon)=>media.importImage(Buffer.from(data),w,h,icon))
  handler('export',async p=>{
    const result=await dialog.showSaveDialog({defaultPath:'watchface.json',filters:[{name:'表盘工程',extensions:['json']}]})
    if(result.canceled)return false
    await fs.writeFile(result.filePath,JSON.stringify(p,null,2),'utf8')
    return true
  })
  handler('validate',p=>{
    media.validate(p,{w:p.w,h:p.h,animation:true})
    return true
  })
  function open(){
    const w=new BrowserWindow({width:1480,height:940,minWidth:940,minHeight:650,backgroundColor:'#f5f6f8',show:false,
      webPreferences:{preload:path.join(__dirname,'preload.cjs'),backgroundThrottling:false,contextIsolation:true,sandbox:true,nodeIntegration:false}})
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    w.webContents.on('will-navigate',e=>e.preventDefault())
    w.webContents.session.setPermissionRequestHandler((_,__,callback)=>callback(false))
    w.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,cb)=>cb({cancel:true}))
    w.once('ready-to-show',()=>w.show())
    w.loadFile(html)
  }
  app.whenReady().then(()=>{
    const updater=require('./updates.cjs').createDesktopUpdater({app,shell,fetch:globalThis.fetch,
      notify:state=>{
        for(const w of BrowserWindow.getAllWindows())if(w.webContents.getURL()===url)w.webContents.send('updateState',state)
      }})
    handler('updateState',updater.getState)
    handler('updateCheck',updater.check)
    handler('updateApply',updater.apply)
    handler('updateInstall',updater.install)
    void updater.check()
    Menu.setApplicationMenu(process.platform==='darwin'?Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]):null)
    open()
    app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)open()})
  })
  app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()})
}
