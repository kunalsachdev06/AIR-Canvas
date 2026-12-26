const base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32'
const modelAssetPath='https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export async function localTracker(){
 const {FilesetResolver,HandLandmarker}=await import(base+'/vision_bundle.mjs')
 const files=await FilesetResolver.forVisionTasks(base+'/wasm')
 const hands=await HandLandmarker.createFromOptions(files,{
  baseOptions:{modelAssetPath},runningMode:'VIDEO',numHands:1,
  minHandDetectionConfidence:0.7,minTrackingConfidence:0.7
 })
 return {
  detect:(source,time)=>hands.detectForVideo(source,time).landmarks[0],
  close:()=>hands.close()
 }
}
export async function createTracker(){
 if(!window.Worker||!window.OffscreenCanvas||!window.createImageBitmap)return localTracker()
 let worker,local,closed=false,pending
 function shutdown(){
  worker?.terminate()
  pending?.reject(Error('Stopped'));pending=null
 }
 try{
  worker=new Worker(new URL('worker.js',import.meta.url))
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Timed out')),25000)
   worker.onerror=()=>{clearTimeout(timer);reject(Error('Worker unsupported'))}
   worker.onmessage=({data})=>{clearTimeout(timer);if(data.ready)resolve();else reject(Error('Worker failed'))}
   worker.postMessage({init:true})
  })
 }catch{shutdown();return localTracker()}
 worker.onerror=()=>pending?.reject(Error('Frame failed'))
 worker.onmessage=({data})=>{
  if(data.failed)pending?.reject(Error('Tracking failed'))
  else pending?.resolve(data.hand)
  pending=null
 }
 return {
  async detect(video,time){
   if(local)return local.detect(video,time)
   try{
    const frame=await createImageBitmap(video)
    if(closed){frame.close();return}
    return await new Promise((resolve,reject)=>{
     pending={resolve,reject}
     try{worker.postMessage({frame,time},[frame])}catch(e){frame.close();reject(e)}
    })
   }catch{
    shutdown()
    if(closed)return
    local=await localTracker()
    if(closed){local.close();return}
    return local.detect(video,time)
   }
  },
  close(){closed=true;shutdown();local?.close()}
 }
}
