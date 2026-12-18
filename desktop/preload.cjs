const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('onUpdate',callback=>{
  ipcRenderer.on('updateState',(_,state)=>callback(state))
})
contextBridge.exposeInMainWorld('desk',Object.fromEntries(['mcpConfig','ports','usb','catalog','image','videoPixels','export','validate','updateState','updateCheck','updateApply','updateInstall'].map(k=>[k,(...args)=>ipcRenderer.invoke(k,...args)])))
