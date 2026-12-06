import argparse
from fractions import Fraction
import json
from pathlib import Path
import re
import subprocess

parser=argparse.ArgumentParser()
for key in ('source','output','report'):parser.add_argument(key)
args=parser.parse_args()
short=Path(args.source).name.startswith('short')
cut,end,total=(7,17,24) if short else (1390,1400,3600)
expected=total-(end-cut)
def probe(file):
    return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries',
        'stream=codec_name,time_base,duration_ts:format=duration','-of','json',file]))
def markers(file):
    log=subprocess.run(['ffmpeg','-nostdin','-hide_banner','-i',file,'-vn','-af',
        'bandpass=f=1200:t=q:w=8,silencedetect=n=-26dB:d=0.03','-f','null','-'],
        capture_output=True,text=True,check=True).stderr
    return [float(v) for v in re.findall(r'silence_end: ([.\d]+)',log) if float(v)<(total if file==args.source else expected)-0.05]
info=probe(args.output);assert Fraction(info['format']['duration'])==expected
streamEnds={}
for t in info['streams']:
    tb=Fraction(t['time_base']);audio=t['codec_name']=='aac'
    streamDuration=tb*int(t['duration_ts'])
    assert abs(streamDuration-expected)<=(Fraction(5,1000) if audio else tb)
    cmd=['ffprobe','-v','error','-select_streams','a' if audio else 'v','-show_packets',
         '-show_entries','packet=pts,dts,duration','-of','json',args.output]
    packets=json.loads(subprocess.check_output(cmd))['packets']
    assert all(int(x['dts'])<int(y['dts']) for x,y in zip(packets,packets[1:]))
    if audio:
        assert all(int(x['pts'])+int(x['duration'])==int(y['pts']) for x,y in zip(packets,packets[1:]))
    else:
        assert sorted(int(x['pts'])*tb for x in packets)==[Fraction(i,25) for i in range(25*expected)]
    presentEnd=max(int(x['pts'])+int(x['duration']) for x in packets)*tb
    assert abs(presentEnd-expected)<=(Fraction(5,1000) if audio else tb),(presentEnd,expected)
    streamEnds[t['codec_name']]=float(presentEnd)
before=markers(args.source); after=markers(args.output)
assert len(before)==3 and len(after)==2,(before,after)
wanted=[t if t<cut else t-(end-cut) for t in before if t<cut or t>=end]
errors=[round((x-y)*1000,3) for x,y in zip(after,wanted)]
assert max(map(abs,errors))<=5,errors
report=dict(seconds=expected,presentedEndSeconds=streamEnds,sourceMarkers=before,markers=after,markerErrorMs=errors)
Path(args.report).write_text(json.dumps(report,indent=2));print(report)
