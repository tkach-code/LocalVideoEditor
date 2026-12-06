// Diagnostic half-size still for the 8-bit SDR fixture. No worker canvas is required.
async function halfSizeBmp(frame){
  const held=frame.clone();
  try {
    const format=held.format;
    if(!['I420','NV12'].includes(format))throw Error('Unsupported native pixel layout '+format);
    const yuv=new Uint8Array(held.allocationSize());
    const planes=await held.copyTo(yuv);
    const width=Math.floor(held.visibleRect.width/2),height=Math.floor(held.visibleRect.height/2);
    const bytes=new Uint8Array(54+4*width*height);
    const view=new DataView(bytes.buffer);
    bytes.set([66,77]);
    view.setUint32(2,bytes.length,true);view.setUint32(10,54,true);view.setUint32(14,40,true);
    view.setInt32(18,width,true);view.setInt32(22,-height,true);
    view.setUint16(26,1,true);view.setUint16(28,32,true);
    const color=held.colorSpace, limited=!color.fullRange;
    if(color.matrix && !['bt709','bt470bg','smpte170m'].includes(color.matrix))
      throw Error('Unsupported SDR color matrix '+color.matrix);
    const kr=color.matrix==='bt709'?0.2126:0.299,kb=color.matrix==='bt709'?0.0722:0.114;
    const kg=1-kr-kb;
    const pixel=new Uint8ClampedArray(bytes.buffer);
    for(let y=0,dst=54;y<height;y++){
      const luma=planes[0].offset+y*2*planes[0].stride;
      const uv=planes[1].offset+y*planes[1].stride;
      const vrow=planes[2] ? planes[2].offset+y*planes[2].stride : 0;
      for(let x=0;x<width;x++,dst+=4){
        const Y=(yuv[luma+2*x]-(limited?16:0))*(limited?255/219:1);
        const U=(yuv[uv+(format==='NV12'?2*x:x)]-128)*(limited?255/224:1);
        const V=(yuv[format==='NV12'?uv+2*x+1:vrow+x]-128)*(limited?255/224:1);
        pixel[dst]=Y+2*(1-kb)*U;
        pixel[dst+1]=Y-2*(kb*(1-kb)*U+kr*(1-kr)*V)/kg;
        pixel[dst+2]=Y+2*(1-kr)*V;
        pixel[dst+3]=255;
      }
    }
    return {image:new Blob([bytes],{type:'image/bmp'}),format,width,height};
  } finally {held.close();}
}

let file, reader;
self.onmessage=async({data})=>{
  try {
    if(data.file){
      file=data.file;
      const {videoIndex,frameReader}=await import(data.moduleUrl);
      const index=data.packets ? {plan:()=>data.packets,decoderConfig:data.config} : await videoIndex(file);
      if(data.mode?.endsWith('low-delay'))index.decoderConfig.optimizeForLatency=true;
      if(data.mode?.endsWith('hardware'))index.decoderConfig.hardwareAcceleration='prefer-hardware';
      if(data.mode?.includes('software'))index.decoderConfig.hardwareAcceleration='prefer-software';
      async function display(frame){
        if(data.mode.endsWith('image')){
          self.postMessage(await halfSizeBmp(frame));
        } else if(data.mode.endsWith('rgba')){
          const held=frame.clone();
          try {
            const options={format:'RGBA',colorSpace:'srgb'};
            const rgba=new Uint8ClampedArray(held.allocationSize(options));
            await held.copyTo(rgba,options);
            self.postMessage({rgba,width:held.visibleRect.width,height:held.visibleRect.height},[rgba.buffer]);
          } finally {held.close();}
        } else if(data.mode.endsWith('bitmap')){
          const bitmap=await createImageBitmap(frame);
          self.postMessage({bitmap},[bitmap]);
        } else self.postMessage({frame},[frame]);
      }
      const present=data.draw ? display : undefined;
      const decodeMode=data.mode.split('-').at(-1);
      reader=frameReader(index,decodeMode,present);
      if(data.packets){
        try {self.postMessage({seek:await reader.seek(file,data.seconds)});}
        finally {reader.close();}
      } else self.postMessage({metadataBytes:index.metadataBytes,width:index.decoderConfig.codedWidth,height:index.decoderConfig.codedHeight});
    } else {
      const seek=await reader.seek(file,data.seconds);
      self.postMessage({seek});
    }
  } catch(error){self.postMessage({error:String(error)});}
};
