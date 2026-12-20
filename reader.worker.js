importScripts('scan.js');
self.onmessage=e=>{
  const {width,height,bytes,serial}=e.data;
  const result=readPhoto({width,height,data:new Uint8ClampedArray(bytes)});
  postMessage({result,serial});
};
