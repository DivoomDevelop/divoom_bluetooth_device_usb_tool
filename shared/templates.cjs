'use strict'
const {scenery}=require('./scenery.cjs')
const rows=[
  ['远山 · 早晨','#102737','#faf4d9','#f8a677',4,153],
  ['夏夜 · 数字','#18223f','#92f1db','#7a8bef',5,6],
  ['日落 · 星期','#672642','#ffe3a0','#ffb4a2',4,12],
  ['松林 · 日期','#103d39','#caffb2','#a1d5bc',5,153],
  ['暮色 · 极简','#30294d','#f0dbff','#ed97ce',4,6],
  ['纯黑 · 经典','#101112','#ffffff','#ff843a',5,153]
]
function templates(w=160,h=128,font=2){
  return rows.map(([name,color,fg,sub,time,date],index)=>{
    const item=(type,y,height,c)=>({type,x:0,w,y:Math.floor(h*y),h:Math.floor(h*height),color:c,align:3,font})
    return {name,w,h,color,description:'',frames:scenery(index,w,h),delay:100,items:[
      item(time,index%2 ? .36 : .18,time===4 ? .36 : .28,fg),item(date,index%2 ? .18 : .54,.15,sub)
    ]}
  })
}
module.exports={templates}
