"""Compare complete decoded pictures on the packet-copied spans of a hybrid export."""
import argparse
import json
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser()
for key in ('source','output','report'):parser.add_argument(key)
args=parser.parse_args()
short=Path(args.source).name.startswith('short')
a,b=(175,425) if short else (34750,35000)
def frames(file):
    cmd=['ffmpeg','-nostdin','-v','error','-xerror','-threads','3','-i',file,'-an','-vsync','0',
         '-pix_fmt','yuv420p','-f','framehash','-hash','adler32','-']
    with subprocess.Popen(cmd,stdout=subprocess.PIPE,text=True) as proc:
        for line in proc.stdout:
            if not line.startswith('#'):yield line.rstrip().split(',')[-1].strip()
        assert proc.wait()==0
copied=0;encoded=0
out=iter(frames(args.output))
for i,original in enumerate(frames(args.source)):
    if a<=i<b:continue
    got=next(out)
    if i<(a//128)*128 or i>=((b+127)//128)*128:
        assert got==original,i
        copied+=1
    else:encoded+=1
assert next(out,None) is None
report=dict(matchingCopiedFrames=copied,reencodedFrames=encoded)
Path(args.report).write_text(json.dumps(report,indent=2));print(report)
