'use strict'
const {createCanvas}=require('@napi-rs/canvas')
// Generated at the requested canvas size. Only the encoded frame is transferred.
function scenery(n,w,h){
  if(n===5||w*h>1000000)return []
  const palettes=[
    ['#102739','#164865','#ffa468','#375c6a','#173e53','#062337'],
    ['#0c1436','#222354','#6568e0','#443d90','#25306b','#101b42'],
    ['#46193f','#8b334c','#ff9958','#973743','#622a48','#261831'],
    ['#052732','#0e4744','#67bc92','#1b655d','#134849','#082e31'],
    ['#1e1439','#49366c','#ec83a1','#75486f','#433053','#241a36']
  ]
  const c=createCanvas(w,h),g=c.getContext('2d'),p=palettes[n]
  g.scale(w/160,h/128)
  const grad=g.createLinearGradient(0,0,0,128)
  grad.addColorStop(0,p[0]);grad.addColorStop(.59,p[1]);grad.addColorStop(.85,p[2]);grad.addColorStop(1,p[3])
  g.fillStyle=grad;g.fillRect(0,0,160,128)
  let seed=1237+n
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  for(let i=0;i<48;i++){
    g.fillStyle='rgba(255,255,230,'+(.25+rand()*.55)+')'
    g.fillRect(Math.floor(rand()*160),Math.floor(rand()*69),1,1)
  }
  const x=[124,27,34,125,80][n],y=n===1?22:99
  g.fillStyle=['#ffe6ad','#fbfcd6','#ffcd83','#ddfda5','#ffd7b1'][n]
  g.beginPath();g.arc(x,y,n===1?7:13,0,Math.PI*2);g.fill()
  if(n===1){g.fillStyle='#141e44';g.beginPath();g.arc(x+3,y-2,6,0,Math.PI*2);g.fill()}
  for(let layer=0;layer<3;layer++){
    const base=103+layer*9
    g.fillStyle=p[3+layer]
    g.beginPath();g.moveTo(0,128)
    for(let k=0;k<=160;k+=2){
      const peak=base+(Math.sin(k/13+n+layer*2)*6+Math.sin(k/32+n)*7)-rand()*3
      g.lineTo(k,peak)
    }
    g.lineTo(160,128);g.fill()
    if(layer===2)for(let i=0;i<20;i++){
      const a=rand()*160,b=126,top=b-(a<31||a>132?rand()*33:rand()*10)
      g.beginPath();g.moveTo(a-4,b+2);g.lineTo(a,top);g.lineTo(a+4,b+2);g.fill()
    }
  }
  return ['data:image/jpeg;base64,'+c.toBuffer('image/jpeg',94).toString('base64')]
}
module.exports={scenery}
