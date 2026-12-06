import json
from pathlib import Path
import math
import sys

def summarize(data, cut_in):
    last=cut_in*25-1
    first=(cut_in+10)*25
    def times(v):
        return {f['id']:f['t'] for f in reversed(v['frames'])}
    control=times(data['control'])
    control_markers=data['control']['markers']
    rows=[]
    for mode,value in data.items():
        if mode=='control': continue
        t=times(value)
        seq=[f['id'] for f in value['frames']]
        markers=value['markers']
        different=[n for i,n in enumerate(seq) if i==0 or n!=seq[i-1]]
        clean=(last,first) in zip(different,different[1:]) and not any(last<x<first for x in seq)
        excess=round(1000*(t[first]-t[last])-40) if clean else None
        dropouts=[round(1000*(b-a)) for a,b in value['quiet'] if clean and a<t[first]+0.25 and b>t[last]-0.12]
        slip=None
        if first+6 in t and first+6 in control and len(markers)==2 and len(control_markers)==3:
            slip=round(1000*((markers[1][0]-t[first+6])-(control_markers[2][0]-control[first+6])))
        rows.append(dict(mode=mode,retainedFrames=clean,visualExcessMs=excess,quietMs=max(dropouts,default=0),
                         markers=len(markers),relativeAVerrorMs=slip,
                         markerSpacingExcessMs=round(1000*(markers[1][0]-markers[0][0])-480) if len(markers)==2 else None,
                         worstLabelError=max(f['error'] for f in value['frames']),
                         closestLabelMargin=min(f['margin'] for f in value['frames'])))
    return rows

if __name__=='__main__':
    folder=Path(sys.argv[1])
    rows=summarize(json.loads((folder/'analysis.json').read_text()),int(sys.argv[2]))
    (folder/'summary.json').write_text(json.dumps(rows,indent=2))
    print('Trials',len(rows),'correct boundary pairs',sum(r['retainedFrames'] for r in rows),
          'with two markers',sum(r['markers']==2 for r in rows))
    for k in ['visualExcessMs','quietMs','relativeAVerrorMs','markerSpacingExcessMs']:
        vals=sorted(abs(r[k]) if k=='relativeAVerrorMs' else r[k] for r in rows if r[k] is not None)
        if vals: print(k, 'n',len(vals),'p95',vals[math.ceil(.95*len(vals))-1], 'range',vals[0],vals[-1])
