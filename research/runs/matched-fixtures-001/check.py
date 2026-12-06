"""Check indexed frame counts and GOP spacing for Cutroom's matched 1080p fixtures."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
from fractions import Fraction


def inspect(path):
    args = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
            "stream=codec_name,width,height,avg_frame_rate,nb_frames,duration,time_base:packet=pts,flags",
            "-of", "json", str(path)]
    data = json.loads(subprocess.check_output(args))
    stream = data["streams"][0]
    rate = Fraction(stream["avg_frame_rate"])
    tick = Fraction(stream["time_base"])
    packets = data["packets"]
    keys = sorted(int(p["pts"]) * tick * rate for p in packets if "K" in p["flags"])
    count = int(stream["nb_frames"])
    assert rate == 25 and count == len(packets) == 90000
    assert (stream["width"], stream["height"], stream["codec_name"]) == (1920, 1080, "h264")
    assert Fraction(stream["duration"]) == 3600 and keys == list(range(0, count, 128))
    return dict(name=path.name, bytes=path.stat().st_size, stream=stream,
                packetCount=len(packets), syncFrames=len(keys), fullGopFrames=128,
                finalGopFrames=count-int(keys[-1]))


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    print(json.dumps(dict(freeBytes=shutil.disk_usage(folder).free,
                          fixtures=[inspect(folder / f"hour{n}-1080.mp4") for n in (1, 10)]), indent=2))
