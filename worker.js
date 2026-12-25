// A classic worker allows the WebAssembly loader to use importScripts.
let hands
self.onmessage=async({data})=>{
 try{
  if(data.init){
   hands=await (await import('./tracking.js')).localTracker()
   self.postMessage({ready:true})
  }else self.postMessage({hand:hands.detect(data.frame,data.time)})
 }catch{self.postMessage({failed:true})}
 finally{data.frame?.close()}
}
