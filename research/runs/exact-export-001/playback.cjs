const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.TEST_PLAYWRIGHT_PATH || 'playwright');
const {execFileSync}=require('node:child_process');

(async()=>{
  const [src,file,report]=process.argv.slice(2);
  const short=path.basename(src).startsWith('short');
  const times=short?[1,5.4,6.96,7,9,10.64]:[1,1387.8,1389.96,1390,1391,1394];
  const [x,y,w,h]=short?[16,16,130,50]:[8,8,90,20];
  const b=await chromium.launch({channel:'chromium',args:['--autoplay-policy=no-user-gesture-required']});
  const rows=[];
  try {
    const p=await b.newPage();
    await p.setContent('<input id="f" type="file"><video muted></video>');
    const s=await p.context().newCDPSession(p);
    const {root}=await s.send('DOM.getDocument');
    const {nodeId}=await s.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#f'});
    await s.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(file)]});
    await p.evaluate(()=>{document.querySelector('video').src=URL.createObjectURL(document.querySelector('input').files[0]);});
    for(const t of times){
      const mask=await p.evaluate(async({t,x,y,w,h})=>{
        const v=document.querySelector('video');
        const meta=await new Promise((resolve,reject)=>{
          let last=null;
          const timeout=setTimeout(()=>reject(Error('frame timeout at '+t+', last presented '+last+', media error '+(v.error?.message||'none'))),10000);
          const frame=(_,m)=>{
            last=m.mediaTime;
            if(Math.round(m.mediaTime*25)===Math.round(t*25)){clearTimeout(timeout);resolve(m.mediaTime);}
            else v.requestVideoFrameCallback(frame);
          };
          v.requestVideoFrameCallback(frame);v.currentTime=t;
        });
        const c=new OffscreenCanvas(w,h).getContext('2d');c.drawImage(v,x,y,w,h,0,0,w,h);
        const pixels=c.getImageData(0,0,w,h).data;
        return Array.from({length:w*h},(_,i)=>Number(.299*pixels[4*i]+.587*pixels[4*i+1]+.114*pixels[4*i+2]>=160));
      },{t,x,y,w,h});
      const sourceTime=t+(t>=(short?7:1390)?10:0);
      const ref=execFileSync('ffmpeg',['-v','error','-ss',(sourceTime-.04).toFixed(2),'-i',src,'-frames:v','3',
        '-vf','crop='+[w,h,x,y].join(':')+',format=gray','-f','rawvideo','-']);
      const errors=[0,0,0];
      for(let j=0;j<3;j++)for(let i=0;i<mask.length;i++)errors[j]+=mask[i]!==Number(ref[j*mask.length+i]>=160);
      assert.ok(errors[1]<errors[0] && errors[1]<errors[2],t+' frame mismatch '+errors);
      rows.push({output:t,source:sourceTime,errors});
    }
    await fs.writeFile(report,JSON.stringify(rows,null,2));console.log('Native compositor matched all',rows.length,'targets.');
  }catch(e){await fs.writeFile(report,JSON.stringify({rows,error:String(e)},null,2));throw e;}
  finally{await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
