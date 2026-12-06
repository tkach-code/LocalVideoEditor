export async function runCycle({moduleUrl,workerSource,mode,seconds,samplePixels}) {
  const {videoIndex,seekFrame}=await import(moduleUrl);
  const picker=document.querySelector('#probe-file'),source=picker.files[0];
  const canvas=document.createElement('canvas');
  let worker,url,pending,index,metadataBytes;
  const draw=mode.includes('draw');
  const picture=mode.endsWith('image')?document.createElement('img'):null;
  let imageURL,imageReady,pixelLayout;
  const isolated=mode.startsWith('isolated-');
  if(isolated || mode.startsWith('worker-'))url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
  function startWorker(){
    worker=new Worker(url,{type:'module'});
    worker.onmessage=({data})=>{
      if(data.frame){
        try {canvas.getContext('2d',{alpha:false,willReadFrequently:true}).drawImage(data.frame,0,0);}
        finally {data.frame.close();}
      } else if(data.image){
        const previous=imageURL;imageURL=URL.createObjectURL(data.image);
        picture.src=imageURL;pixelLayout=data.format;
        imageReady=picture.decode().finally(()=>{if(previous)URL.revokeObjectURL(previous);});
      } else if(data.rgba){
        canvas.getContext('2d',{alpha:false,willReadFrequently:true}).putImageData(new ImageData(data.rgba,data.width,data.height),0,0);
      } else if(data.bitmap){
        canvas.getContext('bitmaprenderer').transferFromImageBitmap(data.bitmap);
      } else if(data.error)pending.reject(Error(data.error));
      else pending.resolve(data);
    };
    worker.onerror=e=>pending.reject(Error(e.message));
  }
  if(url && !isolated)startWorker();
  function ask(message){
    return new Promise((resolve,reject)=>{pending={resolve,reject};worker.postMessage(message);});
  }
  const seeks=[];
  try {
    if(worker){
      const info=await ask({file:source,moduleUrl,draw,mode});
      metadataBytes=info.metadataBytes;canvas.width=info.width;canvas.height=info.height;
    } else {
      index=await videoIndex(source);metadataBytes=index.metadataBytes;
      canvas.width=index.decoderConfig.codedWidth;canvas.height=index.decoderConfig.codedHeight;
    }
    if(draw)document.querySelector('.monitor').append(picture || canvas);
    for(const t of seconds){
      const start=performance.now();
      let seek;
      if(isolated){
        startWorker();
        try {
          const request={file:source,moduleUrl,draw,mode,seconds:t,
                         packets:index.plan(t),config:index.decoderConfig};
          seek=(await ask(request)).seek;
        } finally {worker.terminate();worker=undefined;}
      } else if(worker)seek=(await ask({seconds:t})).seek;
      else seek=await seekFrame(source,index,t,mode,canvas);
      if(picture){
        await imageReady;
        seek.picture={width:picture.naturalWidth,height:picture.naturalHeight,pixelLayout};
      }
      seek.ms=performance.now()-start;
      if(draw && samplePixels){
        let context;
        if(mode.endsWith('bitmap') || picture){
          const crop=new OffscreenCanvas(89,24);
          context=crop.getContext('2d',{willReadFrequently:true});
          context.imageSmoothingEnabled=false;
          if(picture)context.drawImage(picture,4,4,44.5,12,0,0,89,24);
          else context.drawImage(canvas,8,8,89,24,0,0,89,24);
        } else context=canvas.getContext('2d');
        const xy=mode.endsWith('bitmap') || picture?0:8;
        const rgba=context.getImageData(xy,xy,89,24).data;
        seek.label=Array.from({length:89*24},(_,i)=>Math.round(
          0.299*rgba[4*i]+0.587*rgba[4*i+1]+0.114*rgba[4*i+2]));
      }
      seeks.push(seek);
    }
    return {metadataBytes,seeks};
  } finally {worker?.terminate();if(url)URL.revokeObjectURL(url);if(imageURL)URL.revokeObjectURL(imageURL);picture?.remove();canvas.width=0;canvas.height=0;canvas.remove();picker.value='';}
}
