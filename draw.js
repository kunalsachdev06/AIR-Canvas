'use strict'
const $=selector=>document.querySelector(selector)
const ink=$('#ink'), ctx=ink.getContext('2d'), overlay=$('#preview').getContext('2d')
const video=$('video'), dots=$('#hand').getContext('2d'), inset=$('aside'), note=$('output')
const W=ink.width,H=ink.height, initial=note.textContent
let timeout
function notify(text,duration=2800){
 clearTimeout(timeout)
 note.textContent=text
 if(duration)timeout=setTimeout(()=>note.textContent='',duration)
}

const colors={blue:'#0000ff',pink:'#ff69b4',green:'#00ff00'}
let mode='paint',color=colors.blue,thickness=4,anchor,last,stable,since,rest,draft=false
function clear(c){c.clearRect(0,0,W,H)}
function finish(){
 if(draft){
  ctx.save();ctx.globalCompositeOperation='lighter';ctx.drawImage(overlay.canvas,0,0);ctx.restore()
  clear(overlay);draft=false
 }
 anchor=last=stable=rest=null
}
const near=(a,b)=>a && Math.abs(a.x-b.x)<10 && Math.abs(a.y-b.y)<10
function draw(p,time,air){
 if(rest&&near(rest,p))return
 rest=null
 if(mode==='paint'||mode==='erase'){
  ctx.save()
  if(mode==='erase')ctx.globalCompositeOperation='destination-out'
  ctx.lineCap='round';ctx.strokeStyle=color;ctx.lineWidth=mode==='erase'?40:thickness
  ctx.beginPath();ctx.moveTo((last||p).x,(last||p).y);ctx.lineTo(p.x,p.y);ctx.stroke()
  ctx.restore()
 }else{
  if(!anchor){anchor=stable=p;since=time;return}
  clear(overlay)
  const dx=p.x-anchor.x,dy=p.y-anchor.y
  overlay.strokeStyle=color;overlay.lineWidth=thickness;overlay.lineCap='round'
  overlay.beginPath()
  if(mode==='circle')overlay.arc(anchor.x,anchor.y,Math.hypot(dx,dy),0,Math.PI*2)
  else if(mode==='rectangle')overlay.rect(anchor.x,anchor.y,dx,dy)
  else{overlay.moveTo(anchor.x,anchor.y);overlay.lineTo(p.x,p.y)}
  overlay.stroke();draft=true
  if(!near(stable,p)){stable=p;since=time}
  else if(air&&time-since>=1000){finish();rest=p;return}
 }
 last=p
}
function command(word){
 if(!['paint','straight','erase','circle','rectangle','clear','pink','green','blue','thicker','thinner'].includes(word))return false
 finish()
 if(word==='clear'){clear(ctx);mode='paint'}
 else if(word in colors)color=colors[word]
 else if(word==='thicker')thickness=Math.min(10,thickness+2)
 else if(word==='thinner')thickness=Math.max(1,thickness-2)
 else mode=word
 return true
}

// Browser speech recognition may use the browser vendor's speech service.
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
let voice=null
function mute(){
 const old=voice;voice=null;old?.abort()
 window.speechSynthesis?.cancel()
}
function listen(){
 if(!Recognition||voice)return
 const s=voice=new Recognition()
 s.lang='en-US';s.continuous=false
 let reply=''
 s.onresult=e=>{
  if(voice!==s)return
  const word=e.results[0][0].transcript.toLowerCase().replace(/[^a-z ]/g,'').trim()
  if(command(word))reply='Switched to '+word+' mode'
 }
 s.onerror=e=>{
  if(voice===s&&e.error!=='no-speech'){mute();notify('Voice unavailable · Use keyboard shortcuts')}
 }
 s.onend=()=>{
  if(voice!==s)return
  const resume=()=>setTimeout(()=>{if(voice===s){voice=null;listen()}},200)
  if(reply&&window.speechSynthesis){
   const speech=new SpeechSynthesisUtterance(reply)
   speech.onend=speech.onerror=resume
   speechSynthesis.speak(speech)
  }else resume()
 }
 try{s.start()}catch{mute()}
}

let stream,tracker,active=false,session=0,request,prevTime=-1,working=false
const edges=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]
function track(hand,t){
 dots.clearRect(0,0,200,150)
 if(!hand){if(!pointer)finish();return}
 dots.strokeStyle='white';dots.lineWidth=1
 for(const path of edges){
  dots.beginPath()
  for(const i of path)dots.lineTo((1-hand[i].x)*200,hand[i].y*150)
  dots.stroke()
 }
 dots.fillStyle='#ff3a39'
 for(const point of hand){
  dots.beginPath();dots.arc((1-point.x)*200,point.y*150,2,0,Math.PI*2);dots.fill()
 }
 if(pointer)return
 const tip=hand[8]
 draw({x:(1-tip.x)*W,y:tip.y*H},t,true)
}
function schedule(){
 request=video.requestVideoFrameCallback?video.requestVideoFrameCallback(tick):requestAnimationFrame(tick)
}
async function tick(now){
 if(!active||!tracker)return
 schedule()
 if(working||video.readyState<2||video.currentTime===prevTime)return
 prevTime=video.currentTime
 const id=session
 working=true
 try{
  const hand=await tracker.detect(video,now)
  if(session===id)track(hand,now)
 }catch{
  if(id===session){stop();notify('Tracking stopped · Tap to retry or drag to draw')}
 }finally{if(session===id)working=false}
}
function stop(){
 session++;active=working=false;prevTime=-1
 if(video.cancelVideoFrameCallback)video.cancelVideoFrameCallback(request)
 else cancelAnimationFrame(request)
 mute();finish()
 stream?.getTracks().forEach(track=>track.stop())
 stream=null;video.srcObject=null;inset.hidden=true;dots.clearRect(0,0,200,150)
 tracker?.close();tracker=null
 notify(initial,0)
}
async function start(){
 if(active)return
 if(!navigator.mediaDevices?.getUserMedia){notify('Camera unavailable · Drag to draw');return}
 const id=++session
 active=true
 notify('Allow the camera to draw with your fingertip',0)
 try{
  const media=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30},facingMode:'user'},audio:false})
  if(session!==id){media.getTracks().forEach(t=>t.stop());return}
  stream=media;video.srcObject=media;inset.hidden=false
  media.getVideoTracks()[0].onended=()=>{if(session===id)stop()}
  await video.play()
  if(session!==id)return
  notify('Starting hand tracking…',0)
  const api=await import('./tracking.js')
  if(session!==id)return
  const model=await api.createTracker()
  if(id!==session){model.close();return}
  tracker=model
  listen()
  notify(Recognition?'Point to draw · Say “circle” or “paint” · Q to stop':'Point to draw · Q to stop')
  schedule()
 }catch(e){
  if(id!==session)return
  const error=stream?'Hand tracking needs WebGL and a connection':'Camera unavailable'
  stop();notify(error+' · Drag to draw or tap to retry',4500)
 }
}
addEventListener('pagehide',stop)
document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)stop()})

// A tap starts tracking. A drag is always local pointer input.
let pointer=null
function point(e){
 const r=pointer.rect
 return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}
}
ink.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0)return
 finish();notify('');ink.setPointerCapture(e.pointerId)
 pointer={id:e.pointerId,rect:ink.getBoundingClientRect()}
 pointer.start=point(e)
}
function move(e){
 if(!pointer||e.pointerId!==pointer.id)return
 const p=point(e)
 if(!pointer.drag){
  if(Math.hypot(p.x-pointer.start.x,p.y-pointer.start.y)<3)return
  pointer.drag=true;draw(pointer.start,e.timeStamp,false)
 }
 draw(p,e.timeStamp,false)
}
ink.onpointermove=e=>{
 const points=e.getCoalescedEvents?.()
 if(points?.length)points.forEach(move)
 else move(e)
}
ink.onpointerup=e=>{
 if(!pointer||pointer.id!==e.pointerId)return
 move(e)
 const tap=!pointer.drag
 finish();pointer=null
 if(tap&&!active)start()
}
ink.onlostpointercapture=e=>{if(pointer?.id===e.pointerId){pointer=null;finish()}}
const keys={p:'paint',l:'straight',e:'erase',c:'circle',r:'rectangle',x:'clear',b:'blue',g:'green',k:'pink','+':'thicker','=':'thicker','-':'thinner'}
document.onkeydown=e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return
 const k=e.key.toLowerCase()
 if(k==='q'||k==='escape')stop()
 else if(k==='enter')start()
 else if(k==='v'&&active){if(voice)mute();else listen()}
 else if(k==='o')$('input').click()
 else if(k==='s')save()
 else if(command(keys[k]))notify(keys[k],750)
}
function save(){
 finish()
 const page=document.createElement('canvas');page.width=W;page.height=H
 const g=page.getContext('2d');g.fillRect(0,0,W,H);g.drawImage(ink,0,0)
 page.toBlob(blob=>{
  if(!blob)return
  const a=document.createElement('a')
  a.download='air-canvas.png';a.href=URL.createObjectURL(blob);a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 })
}
async function insert(file){
 if(!file||!/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(file.type))return
 const img=new Image(),url=URL.createObjectURL(file)
 try{
  img.src=url;await img.decode()
  const scale=Math.min(W/img.width,H/img.height),w=img.width*scale,h=img.height*scale
  finish();ctx.drawImage(img,(W-w)/2,(H-h)/2,w,h);notify('')
 }catch{notify('Could not open this image')}
 finally{URL.revokeObjectURL(url)}
}
$('input').onchange=e=>{insert(e.target.files[0]);e.target.value=''}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{e.preventDefault();insert(e.dataTransfer.files[0])}
document.onpaste=e=>insert(e.clipboardData.files[0])
