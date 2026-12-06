"""Read the burned frame numbers and compare their sequence with the retained source IDs."""
from functools import lru_cache
import argparse
import json
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser()
for key in ('source','output','report'): parser.add_argument(key)
parser.add_argument('--keep', help='Comma-separated start:end source frame pairs, with exclusive ends')
args=parser.parse_args()
short=Path(args.source).name.startswith('short')
width,height,x,y=(44,50,16,16) if short else (18,20,8,8)
slots=3 if short else 5
cut,resume,total=(175,425,600) if short else (34750,35000,90000)
threshold=bytes(int(v>=160) for v in range(256))

def crops(file,limit=None):
    cmd=['ffmpeg','-nostdin','-v','error','-xerror','-threads','4','-i',file,'-an','-vsync','0',
         '-vf',f'crop={width*slots}:{height}:{x}:{y},format=gray']
    if limit:cmd+=['-frames:v',str(limit)]
    size=width*height*slots
    with subprocess.Popen(cmd+['-f','rawvideo','-'], stdout=subprocess.PIPE) as proc:
        while data:=proc.stdout.read(size):
            assert len(data)==size
            yield data.translate(threshold)
        assert proc.wait()==0

def glyph(mask,col):
    start=col*width
    return int.from_bytes(b''.join(mask[j+start:j+start+width] for j in range(0,len(mask),width*slots)),'little')

# Learn digit variants (including vertical alignment) from the first hundred source labels.
templates=[set() for _ in range(10)]
for i,mask in enumerate(crops(args.source,100)):
    for col,digit in enumerate(str(i)):templates[int(digit)].add(glyph(mask,col))
@lru_cache(maxsize=16384)
def recognize(observed):
    scores=sorted((min((observed^t).bit_count() for t in options),digit) for digit,options in enumerate(templates))
    return scores[:2]

retained = [(0, cut), (resume, total)]
if args.keep:
    retained = [tuple(map(int, pair.split(':'))) for pair in args.keep.split(',')]
expected = (i for first, end in retained for i in range(first, end))
count=0;worst=0;min_margin=None
for mask in crops(args.output):
    wanted=next(expected)
    digits=[]
    for col in range(len(str(wanted))):
        observed=glyph(mask,col)
        best,runner=recognize(observed)
        digits.append(str(best[1]))
        worst=max(worst,best[0]);margin=runner[0]-best[0]
        min_margin=margin if min_margin is None else min(margin,min_margin)
        assert margin>0,(count,col,best,runner)
    assert ''.join(digits)==str(wanted),(count,wanted,digits)
    count+=1
assert next(expected,None) is None
report=dict(frames=count,retainedSourceFrameRanges=retained,maxGlyphError=worst,minDigitMargin=min_margin)
if not args.keep:
    report.update(firstAfterCut=resume,lastBeforeCut=cut-1)
Path(args.report).write_text(json.dumps(report,indent=2));print(report)
