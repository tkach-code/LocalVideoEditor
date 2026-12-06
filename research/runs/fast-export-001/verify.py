"""Compare every decoded frame checksum and presentation timestamp against the accepted ranges."""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
for key in ('source','output','first_end','second_start','report'):
    parser.add_argument(key)
args = parser.parse_args()
first, second = (int(Fraction(v)*25) for v in (args.first_end,args.second_start))

def checksums(file):
    # Adler-32 covers every plane of the full decoded yuv420p picture.
    cmd = ['ffmpeg','-nostdin','-v','error','-threads','4','-i',file,'-map','0:v:0',
           '-pix_fmt','yuv420p','-vsync','0','-f','framehash','-hash','adler32','-']
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, text=True) as proc:
        for line in proc.stdout:
            if line.startswith('#tb'):
                assert line.strip().endswith('1/25'), line
            if line.startswith('#'): continue
            fields = line.rstrip().split(',')
            yield int(fields[2]), fields[-1].strip()
        assert proc.wait()==0

out = iter(checksums(args.output))
count = 0
for frame,(pts,checksum) in enumerate(checksums(args.source)):
    assert pts == frame
    if first <= frame < second: continue
    actual = next(out)
    assert actual == (count,checksum), (frame,actual,count,checksum)
    count += 1
assert next(out,None) is None
probe = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries',
    'stream=codec_name,time_base,duration_ts,nb_frames','-of','json',args.output]))
for stream in probe['streams']:
    duration = Fraction(stream['time_base'])*int(stream['duration_ts'])
    tolerance = Fraction(1024,48000) if stream['codec_name']=='aac' else Fraction(stream['time_base'])
    assert abs(duration-Fraction(count,25))<=tolerance
report = dict(frames=count, sourceFrames=frame+1, removedFrames=[first,second],
              checksum='full decoded yuv420p Adler-32',streams=probe['streams'])
Path(args.report).write_text(json.dumps(report,indent=2))
print(report)
