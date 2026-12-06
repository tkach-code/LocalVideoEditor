"""Verify retained AAC packet data, continuity and marker locations using independent tools."""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import re
import subprocess

parser=argparse.ArgumentParser()
for key in ('source','output','first_end','second_start','report'): parser.add_argument(key)
args=parser.parse_args()
first,second=[int(Fraction(v)*48000) for v in (args.first_end,args.second_start)]

def packets(file):
    cmd=['ffprobe','-v','error','-select_streams','a','-show_packets','-show_data_hash','SHA256',
         '-show_entries','packet=pts,dts,duration,data_hash','-of','json',file]
    return json.loads(subprocess.check_output(cmd))['packets']

def markers(file, duration):
    cmd=['ffmpeg','-nostdin','-hide_banner','-i',file,'-vn','-af',
         'bandpass=f=1200:t=q:w=8,silencedetect=n=-26dB:d=0.03','-f','null','-']
    log=subprocess.run(cmd,capture_output=True,text=True,check=True).stderr
    events=re.findall(r'silence_(start|end): ([-.\d]+)',log)
    active=0
    bursts=[]
    for kind,number in events:
        t=float(number)
        if kind=='start':
            if active is not None and t-active>0.02: bursts.append(active)
            active=None
        else: active=t
    if active is not None and duration-active>0.04: bursts.append(active)
    return bursts

source=packets(args.source)
out=packets(args.output)
expected=[]
for packet in source:
    pts=int(packet['pts'])
    if first<=pts<second or (first==0 and pts<0):continue
    dest=pts if pts<first else pts-(second-first)
    expected.append((dest,int(packet['duration']),packet['data_hash']))
actual=[(int(p['pts']),int(p['duration']),p['data_hash']) for p in out]
assert expected==actual
assert all(int(p['pts'])==int(p['dts']) for p in out)
assert all(a[0]+a[1]==b[0] for a,b in zip(actual,actual[1:]))
duration=(int(source[-1]['pts'])+int(source[-1]['duration']))/48000
before=markers(args.source,duration)
assert len(before)==3,before
expected_bursts=[t if t<first/48000 else t-(second-first)/48000 for t in before if t<first/48000 or t>=second/48000]
after=markers(args.output,duration-(second-first)/48000)
assert len(after)==len(expected_bursts) and all(abs(x-y)<=1024/48000 for x,y in zip(after,expected_bursts)),(before,expected_bursts,after)
report=dict(audioPackets=len(out),sourceMarkers=before,exportMarkers=after,expectedMarkers=expected_bursts,
            contiguous=True,allRetainedPacketHashesMatch=True)
Path(args.report).write_text(json.dumps(report,indent=2))
print(report)

