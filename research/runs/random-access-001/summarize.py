"""Summarize timed and profiled opens without pooling cache or preview modes."""
import json
import math
from pathlib import Path
import statistics
import sys

def summary(values):
    if not values:
        return None
    values=sorted(values)
    result=dict(n=len(values), minimum=values[0], median=statistics.median(values), maximum=values[-1])
    if len(values)>=20:
        result["p95"]=values[math.ceil(0.95*len(values))-1]
    return result

def summarize(path):
    run=json.loads(path.read_text())
    groups=[]
    for size in (1,10):
        for phase in ("fresh-browser","immediate-reopen"):
            trials=[t for t in run["trials"] if (t["size"],t["phase"])==(size,phase)]
            if not trials: continue
            ok=[t for t in trials if not t.get("error")]
            groups.append(dict(sizeGB=size,phase=phase,attempted=len(trials),failures=len(trials)-len(ok),
                               openMs=summary([t["open"]["ms"] for t in ok]),
                               seekMs={str(s):summary([v["ms"] for t in ok for v in t["seeks"] if v["seconds"]==s])
                                       for s in (1,1800,3599)},
                               volumeReadBytes=summary([t["volumeReadBytes"] for t in trials if "volumeReadBytes" in t]),
                               sampledPeakDelta=summary([t["memory"]["peak"]-t["memory"]["baseline"] for t in ok if "memory" in t])))
    return dict(previewURL=run["url"],cachePreparation=run["osCache"],groups=groups)

if __name__=="__main__":
    print(json.dumps({Path(p).stem:summarize(Path(p)) for p in sys.argv[1:]},indent=2))
