const { _electron:electron }=require('playwright-core')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
;(async()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'dial-ui-'))
 const errors=[]
 const exe=process.env.DIAL_EXE
 const app=await electron.launch({executablePath:exe||require('electron'),args:[...(!exe?['.']:[]),'--user-data-dir='+folder,'--disable-gpu'],timeout:20000})
 try{
   const page=await app.firstWindow()
   page.setDefaultTimeout(10000)
   page.on('pageerror',e=>errors.push(e.message))
   page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
   await page.waitForSelector('.tile')
   await page.waitForFunction(()=>!document.getElementById('refresh').disabled)
   console.log(await page.locator('#status').innerText())
   const file=path.join(folder,'editor.png')
   await page.screenshot({path:file})
   console.log(file)
   await page.click('#remote')
   await page.waitForSelector('#library .connection')
   if(await page.locator('#device option').count()===1){
     assert.equal(await page.locator('#send').isDisabled(),true)
     assert.match(await page.innerText('#library'),/草稿不会自动写入设备/)
   }
   await page.click('#mine')
   await page.locator('#name').fill('离线测试')
   await page.locator('#name').press('Tab')
   await page.click('#refresh')
   await page.waitForFunction(()=>!document.getElementById('refresh').disabled)
   assert.equal(await page.inputValue('#name'),'离线测试')
   await page.click('#save')
   await page.waitForSelector('#library .tile')
   await page.selectOption('#type','text');await page.click('#add')
   assert.equal(await page.locator('#items button').count(),3)
   await page.click('#undo')
   assert.equal(await page.locator('#items button').count(),2)
   await page.click('#redo');await page.click('#del')
   const rect=await page.locator('#canvas').boundingBox()
   const x=rect.x+rect.width/2,y=rect.y+rect.height*.35
   const prev=await page.locator('#items button small').first().innerText()
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+30);await page.mouse.up()
   assert.notEqual(await page.locator('#items button small').first().innerText(),prev)
   const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
   await page.locator('#assetFile').setInputFiles({name:'tiny.gif',mimeType:'image/gif',buffer:gif})
   await page.waitForFunction(()=>document.getElementById('bgInfo').textContent.includes('1 帧'))
   // The previous save has identical status text. Wait for this transaction before reloading.
   await page.waitForFunction(()=>changed&&!busy)
   await page.click('#save')
   await page.waitForFunction(()=>!changed&&!busy&&document.getElementById('status').textContent.includes('已保存'))
   await page.reload();await page.waitForSelector('.tile')
   await page.click('#mine');await page.locator('.tile button').first().click()
   assert.equal(await page.inputValue('#name'),'离线测试')
   // Exercise connection changes in this isolated test window. Never write to physical USB.
   await app.evaluate(({ipcMain})=>{
     ipcMain.removeHandler('usb')
     ipcMain.removeHandler('ports')
     let current=60000
     globalThis.testFaceId=123
     ipcMain.handle('ports',()=>String(globalThis.testFaceId))
     ipcMain.handle('usb',(_,op,args)=>{
       const DeviceId=globalThis.testFaceId
       const device={DeviceId,Hardware:343,Model:'Test',w:160,h:128,canEdit:true,select:true,boot:true,min:60001,max:69999}
       if(op==='status')return {devices:DeviceId?[device]:[],issues:[]}
       if(args.DeviceId!==DeviceId)throw Error('Wrong target')
       if(op==='fonts')return [2]
       if(op==='catalog')return {CurrentClockId:current,PowerOnClockId:60001,Items:[{ClockId:60000},{ClockId:60001}]}
       if(op==='select'){current=args.ClockId;return {}}
       throw Error('Unexpected action '+op)
     })
   })
   await page.waitForFunction(()=>!busy&&!changed)
   await page.reload()
   await page.waitForSelector('#led.on')
   await page.click('#remote')
   await page.waitForSelector('.remoteRow.showing')
   assert.match(await page.innerText('.connection'),/当前 60000.*开机 60001/)
   assert.match(await page.innerText('.showing'),/MCP/)
   await page.getByRole('button',{name:'切换',exact:true}).click()
   await page.waitForFunction(()=>document.querySelector('.showing')?.innerText.includes('60001'))
   assert.match(await page.innerText('.connection'),/当前 60001.*开机 60001/)
   await app.evaluate(()=>{globalThis.testFaceId=456})
   await page.waitForFunction(()=>document.querySelector('#device option[value="456"]'))
   assert.equal(await page.inputValue('#device'),'')
   assert.equal(await page.isDisabled('#send'),true)
   await app.evaluate(()=>{globalThis.testFaceId=123})
   await page.waitForSelector('#led.on')
   assert.equal(await page.inputValue('#device'),'123')
   assert.deepEqual(errors,[])
   console.log('UI PASS')
 } finally {await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
