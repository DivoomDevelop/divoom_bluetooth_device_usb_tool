// Run an isolated copy of the real editor, broker and MCP against the host C driver.
// This test copy has no physical HID driver and uses its own IPC endpoint.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process'),assert=require('node:assert/strict')
const {_electron}=require('playwright-core')
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js')
const {unpack}=require('../shared/media.cjs')
const root=path.resolve(__dirname,'..')
assert.ok(process.env.FACE_DRIVER&&fs.existsSync(process.env.FACE_DRIVER),'Build the C driver first')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'usb-ui-'))
const env={...process.env,FACE_DRIVER:path.resolve(process.env.FACE_DRIVER)}
const modules=path.join(temp,'node_modules')
assert.ok(!fs.existsSync(modules))
fs.symlinkSync(path.join(root,'node_modules'),modules,process.platform==='win32'?'junction':'dir')
assert.equal(fs.realpathSync(modules),fs.realpathSync(path.join(root,'node_modules')))
function put(name,data){
  const file=path.join(temp,name)
  assert.ok(!fs.existsSync(file))
  fs.writeFileSync(file,data,{flag:'wx'})
  assert.deepEqual(fs.readFileSync(file),Buffer.from(data))
}
put('package.json',fs.readFileSync(path.join(root,'package.json')))
for(const folder of ['shared','desktop','editor','mcp']){
  fs.mkdirSync(path.join(temp,folder))
  for(const file of fs.readdirSync(path.join(root,folder))){
    const name=folder+'/'+file
    if(name==='shared/hid.cjs')continue
    let data=fs.readFileSync(path.join(root,name),'utf8')
    if(name==='shared/client.cjs'){
      const isolated=data.replace('update(os.homedir())','update(__dirname)')
      assert.notEqual(isolated,data)
      data=isolated
    }
    put(name,data)
  }
}
put('shared/hid.cjs',`const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path')
const cwd=path.dirname(__dirname)
let child,lines,index=0
function exchange(s){return new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('C driver timeout')),4000)
  lines.once('line',r=>{clearTimeout(t);resolve(JSON.parse(r))})
  child.stdin.write(s+'\\n')
})}
exports.inspect=async()=>({paths:[{path:'local-test'}],signature:'local-test'})
exports.open=async()=>{
  if(!child){
    child=spawn(process.env.FACE_DRIVER,[],{cwd,windowsHide:true})
    lines=require('node:readline').createInterface({input:child.stdout})
  }
  let seq=0
  return {close:async()=>{},call:async(Command,data)=>{
    const result=await exchange(JSON.stringify({Protocol:1,Command,RequestId:String(++seq),...data}))
    if(['Device/CreateLocalClock','Device/PatchLocalClockInfo','Device/DeleteLocalClock','Channel/SetClockSelectId'].includes(Command)&&!result.ReturnCode){
      const state=await exchange('!')
      const file=path.join(cwd,'state-'+(++index)+'.json')
      if(fs.existsSync(file))throw Error('duplicate trace')
      fs.writeFileSync(file,JSON.stringify(state),{flag:'wx'})
    }
    return result
  }}
}`)
const state=n=>JSON.parse(fs.readFileSync(path.join(temp,'state-'+n+'.json'),'utf8'))
const asset=row=>unpack(fs.readFileSync(path.join(temp,row.Background)))
const menu=(s,id)=>s.Menu.find(m=>m.ClockId===id)
;(async()=>{
  const client=new Client({name:'usb-test',version:'1.0'})
  const broker=spawn(process.execPath,[path.join(temp,'shared/broker.cjs')],{cwd:temp,env,windowsHide:true,stdio:'inherit'})
  let app
  try{
    app=await _electron.launch({executablePath:require('electron'),args:[temp,'--user-data-dir='+path.join(temp,'profile'),'--disable-gpu'],env,timeout:20000})
    const page=await app.firstWindow({timeout:9000})
    page.setDefaultTimeout(10000)
    page.on('pageerror',console.error)
    await page.waitForSelector('#led.on').catch(async e=>{console.error(await page.innerText('#status'));throw e})
    await page.click('#mine');await page.click('#new')
    const name=async s=>{await page.fill('#name',s);await page.press('#name','Tab')}
    await name('静态测试')
    await page.selectOption('#type','4');await page.click('#add')
    await page.click('#send')
    await page.waitForFunction(()=>document.getElementById('status').innerText.includes('已写入设备'))
    const first=state(1),a=menu(first,60001)
    assert.equal(first.Current,60001);assert.equal(first.Boot,1084)
    assert.equal(a.NameCn,'静态测试');assert.equal(a.ItemList.length,1)
    assert.equal(asset(a).frames.length,1)
    await page.click('#remote');await page.waitForSelector('.showing')
    assert.match(await page.innerText('.showing'),/60001/)
    await page.getByText('读回编辑',{exact:true}).click()
    await page.waitForFunction(()=>!document.getElementById('refresh').disabled)
    assert.equal(await page.inputValue('#name'),'静态测试')
    await name('改名测试')
    await page.selectOption('#type','153');await page.click('#add')
    const y=page.locator('#fields input[type=number]').nth(1)
    await y.fill('85');await y.press('Tab')
    await page.click('#send')
    await page.waitForFunction(()=>document.getElementById('status').innerText.includes('已写入设备'))
    const second=state(2),b=menu(second,60001)
    assert.equal(b.NameCn,'改名测试');assert.equal(b.ItemList.length,2)
    assert.match(b.ItemList[1],/^0,85,160,24,153,/)
    assert.notEqual(a.Background,b.Background)
    assert.equal(second.Menu.length,1);assert.equal(second.Current,60001)
    assert.equal(second.Refresh,1);assert.equal(second.Select,1)
    assert.equal(second.Boot,1084)
    console.log('Editor create, menu index, readback, rename, same-ID refresh PASS')
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(temp,'mcp/server.cjs')],env}))
    async function call(op,params={}){
      const r=await client.callTool({name:'watchface_'+op,arguments:{deviceId:100001,...params}})
      assert.ok(!r.isError,r.content[0].text)
      return JSON.parse(r.content[0].text)
    }
    const created=await call('create_local_clock',{name:'MCP测试',color:'#123456'})
    assert.equal(created.ClockId,60000)
    const third=state(3)
    assert.equal(third.Current,60000)
    const frame='21f904000a0000002c0000000001000100000202'
    put('two.gif',Buffer.from('47494638396101000100800000000000ffffff'+frame+'440100'+frame+'4c01003b','hex'))
    const patched=await call('patch_local',{name:'动画测试',imagePath:path.join(temp,'two.gif')})
    const fourth=state(4)
    assert.notEqual(patched.Version,created.Version)
    assert.equal(fourth.Refresh,2);assert.equal(fourth.Select,2)
    assert.equal(fourth.Current,60000);assert.equal(fourth.Boot,1084)
    assert.deepEqual(menu(fourth,60001),b)
    const images=asset(menu(fourth,60000)).frames
    assert.equal(images.length,2);assert.notDeepEqual(images[0],images[1])
    assert.equal((await call('get_local')).frameCount,2)
    await call('set_clock_select',{clockId:60001})
    await call('patch_local',{name:'切换更新'})
    assert.equal(state(6).Current,60000);assert.equal(state(6).Refresh,2)
    assert.equal(state(6).Select,4)
    const catalog=await call('get_clock_state')
    assert.equal(catalog.CurrentClockId,60000);assert.equal(catalog.PowerOnClockId,1084)
    assert.deepEqual(catalog.Items.map(i=>i.ClockId),[60000,60001])
    console.log('MCP static -> animation, active refresh, auto-select on update, boot preserved PASS',temp)
    const restart=()=>JSON.parse(require('node:child_process').execFileSync(env.FACE_DRIVER,[],{
      windowsHide:true,cwd:temp,input:'!\n',encoding:'utf8'}))
    const fromDisk=restart()
    assert.deepEqual(fromDisk.Menu,state(6).Menu)
    assert.equal(menu(fromDisk,60000).NameCn,'切换更新')
    assert.equal(menu(fromDisk,60001).NameCn,'改名测试')
    assert.equal(asset(menu(fromDisk,60000)).frames.length,2)
    await page.click('#refresh')
    await page.waitForSelector('.showing')
    assert.match(await page.innerText('.showing'),/60000/)
    await page.locator('#library .remoteRow').filter({hasText:'60001'}).getByText('删除',{exact:true}).click()
    await page.click('#ok')
    await page.waitForFunction(()=>document.getElementById('status').innerText.includes('删除完成'))
    assert.deepEqual(restart().Menu.map(row=>row.ClockId),[60000])
    console.log('Fresh driver reload, menu names, persisted frames and deletion PASS')
    const version=(await call('get_local')).Version
    const frameResult=await call('video_frame',{scale:4,rgb565:Buffer.alloc(2560,42).toString('base64')})
    assert.equal(frameResult.bytes,2560)
    await call('stop_video')
    if(process.env.DIAL_TEST_VIDEO){
      await page.setInputFiles('#videoFile',process.env.DIAL_TEST_VIDEO)
      await page.waitForFunction(()=>document.getElementById('status').textContent.includes('帧/秒'))
      await page.click('#videoStop')
      await page.waitForFunction(()=>document.getElementById('status').textContent.includes('已恢复设备画面'))
    }
    assert.equal((await call('get_local')).Version,version)
    console.log('RGB565 PASS',await page.innerText('#status'))
  }finally{
    await client.close()
    if(app)await app.close()
    broker.kill()
  }
})().catch(e=>{console.error(e,temp);process.exitCode=1})
