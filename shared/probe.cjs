'use strict'
const {request}=require('./client.cjs')
;(async()=>{
  const {devices,issues}=await request('Editor','status')
  for(const issue of issues)console.error(issue.code,issue.message)
  for(const profile of devices)console.log(JSON.stringify(profile))
  if(!devices.length)process.exitCode=2
})().catch(e=>{console.error(e.message);process.exitCode=1})
