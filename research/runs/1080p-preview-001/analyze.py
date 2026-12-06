"""Compare burned frame labels and mixed audio from a Chromium tab capture."""
import array
import json
import math
from pathlib import Path
import subprocess
import sys


def output(*args):
    return subprocess.check_output(args)


def labels(path, start=None, crop=None):
    frame_bytes = 65 * 28
    seek = [] if start is None else ['-ss',str(start)]
    duration = [] if start is None else ['-t','14']
    pixels = output('ffmpeg', '-v', 'error', *seek, '-i', str(path), *duration, '-an', '-vsync', '0',
                    '-vf', crop+',scale=65:28,format=gray', '-f', 'rawvideo', '-')
    assert len(pixels) % frame_bytes == 0
    threshold = bytes(int(i >= 140) for i in range(256))
    return [int.from_bytes(pixels[i:i+frame_bytes].translate(threshold), 'little')
            for i in range(0, len(pixels), frame_bytes)]


def frame_times(path):
    result = output('ffprobe', '-v', 'error', '-select_streams', 'v', '-show_frames',
                    '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', str(path))
    return [float(f['best_effort_timestamp_time']) for f in json.loads(result)['frames']]


def audio_windows(path):
    samples = array.array('h')
    samples.frombytes(output('ffmpeg', '-v', 'error', '-copyts', '-i', str(path), '-vn',
                             '-af', 'aresample=48000:async=1:first_pts=0',
                             '-ac', '1', '-f', 's16le', '-'))
    n = 480
    def weights(freq):
        return [complex(math.cos(2*math.pi*freq*i/48000),
                        math.sin(2*math.pi*freq*i/48000)) for i in range(n)]
    pilot, marker = weights(400), weights(1200)
    windows = []
    for i in range(0,len(samples)-n+1,n):
        chunk = samples[i:i+n]
        def amplitude(kernel):
            return 2*abs(sum(s*w for s,w in zip(chunk,kernel)))/(32768*n)
        windows.append((i/48000, amplitude(pilot), amplitude(marker)))
    return windows


def intervals(windows, predicate):
    result = []
    for start, pilot, beep in windows:
        if predicate(pilot,beep):
            if result and abs(result[-1][1]-start) < 0.0001:
                result[-1][1] = round(start+0.01,2)
            else:
                result.append([start,round(start+0.01,2)])
    return result


source, folder = Path(sys.argv[1]), Path(sys.argv[2])
hour = json.loads(output('ffprobe','-v','error','-show_entries','format=duration','-of','json',str(source)))['format']['duration']
is_hour=float(hour)>60
cut_in=1390 if is_hour else 7
base=cut_in-1
crop='crop=89:24:8:8' if is_hour else 'crop=130:55:16:16'
reference=labels(source,base,crop)
assert len(reference)==350
analysis = {}
for file in sorted(folder.glob('*.webm')):
    mode=file.stem
    frames = []
    times = frame_times(file)
    observed = labels(file,crop=crop)
    assert len(times)==len(observed)
    for t,pixels in zip(times,observed):
        scores=sorted(((pixels ^ ref).bit_count(),i) for i,ref in enumerate(reference))
        score,number=scores[0]
        frames.append(dict(t=t,id=base*25+number,error=score,margin=scores[1][0]-score))
    windows=audio_windows(file)
    analysis[mode]=dict(frames=frames,markers=intervals(windows,lambda p,b:b>0.10),
                        quiet=intervals(windows,lambda p,b:p<0.008 and b<0.05))
    print(mode, 'markers',analysis[mode]['markers'],'quiet',analysis[mode]['quiet'])
    print('join',[(f['id'],f['t'],f['error'],f['margin']) for f in frames if cut_in*25-4<=f['id']<=cut_in*25+2 or (cut_in+10)*25-2<=f['id']<=(cut_in+10)*25+3])
(folder/'analysis.json').write_text(json.dumps(analysis,indent=2))
