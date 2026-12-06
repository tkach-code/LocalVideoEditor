// Experimental reader for single-description, closed-GOP AVC in the matched fixtures.
export async function videoIndex(file) {
  const {inspectMp4}=await import(new URL('/dist/mp4.js',location.origin));
  const inspection=await inspectMp4(file);
  const start=inspection.moovOffset;
  const header=new DataView(await file.slice(start,start+8).arrayBuffer());
  const size=header.getUint32(0);
  if(size<8 || size>16*1024*1024 || start+size>file.size)throw Error('Unsupported movie metadata size');
  const bytes=new Uint8Array(await file.slice(start,start+size).arrayBuffer());
  const v=new DataView(bytes.buffer);
  const u32=at=>v.getUint32(at);
  const name=at=>String.fromCharCode(...bytes.subarray(at,at+4));
  function children(parent,skip=0){
    const boxes=[];
    for(let at=parent.data+skip;at<parent.end;){
      const size=u32(at);
      if(size<8 || at+size>parent.end)throw Error('Invalid child box');
      boxes.push({name:name(at+4),data:at+8,end:at+size});
      at+=size;
    }
    return boxes;
  }
  function child(parent,type,skip=0){
    const box=children(parent,skip).find(b=>b.name===type);
    if(!box)throw Error('Missing '+type);
    return box;
  }
  function rows(box,stride){
    const count=u32(box.data+4);
    if(box.data+8+stride*count!==box.end)throw Error('Malformed '+box.name);
    return count;
  }
  const tracks=children({data:8,end:size}).filter(b=>b.name==='trak');
  const track=tracks.find(t=>name(child(child(t,'mdia'),'hdlr').data+8)==='vide');
  const mdia=child(track,'mdia');
  const mdhd=child(mdia,'mdhd');
  if(bytes[mdhd.data]!==0)throw Error('Unsupported media-header version');
  const scale=u32(mdhd.data+12);
  const elst=child(child(track,'edts'),'elst');
  if(bytes[elst.data]!==0 || rows(elst,12)!==1 || u32(elst.data+16)!==65536)
    throw Error('Expected one unit-rate edit');
  const origin=v.getInt32(elst.data+12);
  if(origin<0 || !scale)throw Error('Unsupported media time');
  const table=child(child(mdia,'minf'),'stbl');
  const stsd=child(table,'stsd');
  if(u32(stsd.data+4)!==1)throw Error('Expected a single description');
  const entry=child(stsd,'avc1',8);
  const config=child(entry,'avcC',78);
  const description=bytes.slice(config.data,config.end);
  const codec='avc1.'+Array.from(description.slice(1,4),b=>b.toString(16).padStart(2,'0')).join('');
  const decoderConfig={codec,description,codedWidth:v.getUint16(entry.data+24),codedHeight:v.getUint16(entry.data+26)};
  const sizes=child(table,'stsz'), constant=u32(sizes.data+4), count=u32(sizes.data+8);
  if(!count || count>500000 || sizes.end-sizes.data!==12+(constant?0:4*count))
    throw Error('Unsupported sample count');
  const lengths=new Uint32Array(count);
  const offsets=new Float64Array(count);
  const times=new Float64Array(count);
  const chunks=children(table).find(b=>b.name==='stco' || b.name==='co64');
  const stride=chunks.name==='co64'?8:4;
  const chunkCount=rows(chunks,stride);
  const mapping=child(table,'stsc'), runs=rows(mapping,12);
  if(!runs || u32(mapping.data+8)!==1)throw Error('Invalid first chunk');
  let sample=0, run=0;
  for(let n=1;n<=chunkCount;n++){
    if(run+1<runs && n===u32(mapping.data+8+12*(run+1)))run++;
    const chunk=chunks.data+8+(n-1)*stride;
    let offset=stride===8?Number(v.getBigUint64(chunk)):u32(chunk);
    const perChunk=u32(mapping.data+12+run*12);
    if(!perChunk || sample+perChunk>count || u32(mapping.data+16+run*12)!==1)throw Error('Invalid chunk mapping');
    for(let j=0;j<perChunk;j++,sample++){
      const length=constant || u32(sizes.data+12+4*sample);
      if(!length || length>8*1024*1024 || !Number.isSafeInteger(offset) || offset+length>file.size)
        throw Error('Unsupported encoded sample');
      lengths[sample]=length; offsets[sample]=offset; offset+=length;
    }
  }
  if(sample!==count)throw Error('Incomplete chunk table');
  let dts=0;
  function expand(box,apply){
    let sample=0;
    for(let i=0,total=rows(box,8);i<total;i++){
      const at=box.data+8+i*8, end=sample+u32(at);
      if(end>count)throw Error('Timing table overflow');
      const value=box.name==='ctts' && bytes[box.data]===1?v.getInt32(at+4):u32(at+4);
      while(sample<end)apply(sample++,value);
    }
    if(sample!==count)throw Error('Incomplete timing table');
  }
  expand(child(table,'stts'),(s,delta)=>{times[s]=dts-origin;dts+=delta;});
  const ctts=children(table).find(b=>b.name==='ctts');
  if(ctts)expand(ctts,(s,offset)=>{times[s]+=offset;});
  const sync=child(table,'stss');
  const keys=Array.from({length:rows(sync,4)},(_,i)=>u32(sync.data+8+4*i)-1);
  if(keys[0]!==0 || keys.some((n,i)=>n>=count || i>0 && n<=keys[i-1]))throw Error('Invalid sync samples');
  function plan(seconds){
    const tick=Math.round(seconds*scale);
    const last=times.indexOf(tick);
    if(last<0)throw Error('Target is not an exact sample presentation time');
    const first=keys.findLast(s=>s<=last);
    if(last-first>1024)throw Error('Preroll exceeds experiment limit');
    return Array.from({length:last-first+1},(_,i)=>{
      const s=first+i;
      return {offset:offsets[s],length:lengths[s],key:i===0,timestamp:Math.round(times[s]/scale*1e6)};
    });
  }
  return {decoderConfig,plan,metadataBytes:inspection.bytesRead+8+size};
}

// Compact a single length-prefixed AVC sample in place for paused preview.
export function previewSample(sample, lengthBytes, skipNonReference = false) {
  if (![1, 2, 4].includes(lengthBytes)) throw Error('Unsupported AVC length field');
  let start = 0, kept = 0, hasNonReferenceSlice = false;
  while (start < sample.length) {
    if (sample.length - start <= lengthBytes) throw Error('Truncated AVC length field');
    let size = 0;
    for (let i = 0; i < lengthBytes; i++) size = size * 256 + sample[start + i];
    const payload = start + lengthBytes;
    const end = payload + size;
    if (!size || end > sample.length) throw Error('Invalid AVC unit length');
    // Type 12 filler_data carries padding. Keep slices, timing and parameter sets.
    const header = sample[payload];
    if (header !== 12) {
      // Only a non-reference slice and this fixture's single pic_timing message
      // may be dropped together. Preserve parameter changes and unknown metadata.
      const timingOnly = header === 6 && size === 7 && sample[payload + 1] === 1 &&
        sample[payload + 2] === 3 && sample[end - 1] === 0x80 &&
        !(sample[payload + 3] === 0 && sample[payload + 4] === 0 && sample[payload + 5] === 3);
      if (header === 1) hasNonReferenceSlice = true;
      else if (!timingOnly) skipNonReference = false;
      if (kept !== start) sample.copyWithin(kept, start, end);
      kept += end - start;
    }
    start = end;
  }
  return sample.subarray(0, skipNonReference && hasNonReferenceSlice ? 0 : kept);
}

// A flush drains reordered output. Each subsequent seek starts on a sync sample.
export function frameReader(index,mode,present) {
  let target,found,error,decoder,wake,presentation;
  if(mode!=='read'){
    decoder=new VideoDecoder({output(frame){
      try {
        if(frame.timestamp===target){
          if(present)presentation=Promise.resolve(present(frame)).catch(e=>{error=e;});
          found=true;
        }
      } catch(e){error=e;} finally {frame.close();}
    },error(e){error=e;wake?.();}});
    decoder.ondequeue=()=>wake?.();
    decoder.configure(index.decoderConfig);
  }

  async function seek(file,seconds) {
    const packets=index.plan(seconds);
    target=seconds*1e6;
    found=false;
    presentation=undefined;
    let encodedBytes=0, submittedBytes=0, submittedPackets=0, queuePeak=0;
    let readBytes=0, reads=0, largestRead=0;
    for(let i=0;i<packets.length;){
      const offset=packets[i].offset;
      let end=offset+packets[i].length, next=i+1;
      while(next<packets.length){
        const p=packets[next];
        if(p.offset<end || p.offset-end>65536 || p.offset+p.length-offset>2*1024*1024)break;
        end=p.offset+p.length;
        next++;
      }
      const data=await file.slice(offset,end).arrayBuffer();
      if(data.byteLength!==end-offset)throw Error('Incomplete encoded media read');
      reads++;readBytes+=data.byteLength;largestRead=Math.max(largestRead,data.byteLength);
      for(;i<next;i++){
        const packet=packets[i];
        encodedBytes+=packet.length;
        if(decoder){
          while(!error && decoder.decodeQueueSize>=4)await new Promise(r=>{wake=r;});
          if(error)throw error;
          let sample=new Uint8Array(data,packet.offset-offset,packet.length);
          if(mode==='compact' || mode==='references'){
            const disposable=mode==='references' && !packet.key && packet.timestamp!==target;
            sample=previewSample(sample,(index.decoderConfig.description[4]&3)+1,disposable);
          }
          if(!sample.byteLength)continue;
          submittedBytes+=sample.byteLength;
          submittedPackets++;
          decoder.decode(new EncodedVideoChunk({type:packet.key?'key':'delta',timestamp:packet.timestamp,data:sample}));
          queuePeak=Math.max(queuePeak,decoder.decodeQueueSize);
        }
      }
      data.transfer?.(0);
    }
    if(decoder){
      await decoder.flush();
      await presentation;
      if(error)throw error;
      if(!found)throw Error('Missing target frame');
    }
    return {packets:packets.length,encodedBytes,submittedBytes,submittedPackets,readBytes,reads,largestRead,queuePeak,firstByte:packets[0].offset,found};
  }
  return {seek,close(){if(decoder && decoder.state!=='closed')decoder.close();}};
}

export async function seekFrame(file,index,seconds,mode,canvas) {
  const present=mode.startsWith('draw') ? frame=>canvas.getContext('2d',{
    alpha:false,willReadFrequently:mode==='draw-cpu'
  }).drawImage(frame,0,0) : undefined;
  const reader=frameReader(index,mode,present);
  try {return await reader.seek(file,seconds);}
  finally {reader.close();}
}

