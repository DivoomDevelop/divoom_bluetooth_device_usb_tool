'use strict'
// Deterministic GIF fixture for the 160 x 128 display. No files or network required.
function metro(dusk=false){
  const w=160,h=128,frames=32,colors=[]
  const ink=s=>{colors.push(...s.match(/../g).map(x=>parseInt(x,16)));return colors.length/3-1}
  const dark=ink('081630'),deep=ink('102146'),indigo=ink('243663'),far=ink(dusk?'783f68':'354c77')
  const lit=ink('ffd394'),cream=ink('fff3bd'),dim=ink('627699'),cyan=ink('67e2db'),coral=ink('ff795c')
  const roof=ink(dusk?'fe865d':'40c4c1'),shade=ink('141e39'),rail=ink('535784'),lamp=ink('fffbd8')
  const sky=[]
  const ramp=dusk?[[20,18,53],[70,28,82],[235,96,103],[255,166,108]]:[[8,18,48],[20,45,83],[72,114,159],[243,160,151]]
  for(let y=0;y<104;y++){
    const k=y<56?0:y<84?1:2,frac=(y-[0,56,84][k])/[56,28,20][k]
    sky.push(colors.length/3)
    colors.push(...ramp[k].map((x,i)=>Math.round(x+(ramp[k+1][i]-x)*frac)))
  }
  const out=[...Buffer.from('GIF89a'),w,0,h,0,247,0,0,...colors,...Array(768-colors.length).fill(0),
    33,255,11,...Buffer.from('NETSCAPE2.0'),3,1,0,0,0]
  for(let f=0;f<frames;f++){
    const px=new Uint8Array(w*h),phase=f*Math.PI/16
    const rect=(x,y,a,b,c)=>{
      x=Math.round(x);y=Math.round(y)
      if(x+a<=0||x>=w)return
      for(let j=Math.max(0,y);j<Math.min(y+b,h);j++)
        px.fill(c,j*w+Math.max(0,x),j*w+Math.min(w,x+a))
    }
    function circle(x,y,r,c){
      for(let j=-r;j<=r;j++){const d=Math.floor(Math.sqrt(r*r-j*j));rect(x-d,y+j,d*2+1,1,c)}
    }
    for(let y=0;y<104;y++)rect(0,y,w,1,sky[y])
    let seed=9901
    const rnd=n=>(seed=seed*16807%2147483647)%n
    for(let i=0;i<60;i++){
      const x=rnd(w),y=rnd(76)
      if(y>12&&y<60&&x>15&&x<145)continue
      rect(x,y,1,1,(f+i*3)%32<4?cream:dim)
    }
    const mx=133,my=72+Math.round(Math.sin(phase))
    circle(mx,my,11,cream)
    if(!dusk)circle(mx-5,my-4,10,sky[my])
    for(let a=0;a<3;a++)for(let x=-80+a*24+(f*2)%80;x<180;x+=80)
      rect(x,70+a*6,23-a*4,1,sky[75+a*6])
    for(let i=0;i<2;i++)for(let x=-2;x<160;){
      const wb=5+rnd(9),yb=76+rnd(16)+i*7
      rect(x,yb,wb,110-yb,i?deep:far)
      if(rnd(4)===0){rect(x+3,yb-5,1,5,indigo);rect(x+3,yb-6,1,1,f%16<8?coral:dim)}
      for(let y=yb+3;y<104;y+=4)for(let j=1;j<wb-1;j+=4)
        if(rnd(3))rect(x+j,y,2,1,rnd(4)?dim:lit)
      x+=wb+1
    }
    rect(0,104,160,24,dark)
    for(let y=109;y<128;y++)for(let i=0;i<8;i++)
      rect(i*20+Math.sin(phase+0.6*y+i)*4+rnd(9),y,rnd(10)+2,1,rnd(6)?indigo:rail)
    for(let x=-160+5*f;x<160;x+=160){
      for(let c=0;c<3;c++){
        const k=x+c*32
        rect(k,93,31,10,cream);rect(k+1,92,29,2,roof)
        rect(k,100,31,3,roof);rect(k+1,102,29,1,shade)
        for(let j=0;j<5;j++){rect(k+2+6*j,95,4,4,shade);rect(k+2+6*j,96,3,2,j%3?lit:cyan)}
        rect(k+4,103,4,2,dark);rect(k+24,103,4,2,dark)
        for(let y=111;y<126;y+=3)rect(k+rnd(6)+Math.sin(phase+y)*2,y,18+rnd(10),1,y%2?far:rail)
      }
      rect(x+95,98,3,2,lamp);rect(x-1,98,2,2,coral)
    }
    rect(0,104,w,1,rail);rect(0,105,w,4,shade)
    for(let x=5;x<w;x+=40){rect(x,108,6,16,dark);rect(x-2,108,10,3,dark);rect(x+1,106,2,1,lit)}
    // Literal LZW blocks reset before the code width grows past nine bits.
    out.push(33,249,4,4,10,0,0,0,44,0,0,0,0,w,0,h,0,0,8)
    const data=[];let bits=0,n=0
    const code=x=>{bits|=x<<n;n+=9;while(n>=8){data.push(bits&255);n-=8;bits>>>=8}}
    for(let i=0;i<px.length;i++){if(i%250===0)code(256);code(px[i])}
    code(257);if(n)data.push(bits)
    for(let i=0;i<data.length;i+=255){const block=data.slice(i,i+255);out.push(block.length,...block)}
    out.push(0)
  }
  return Buffer.from([...out,59])
}
module.exports={metro}
