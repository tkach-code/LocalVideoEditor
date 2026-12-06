"""Report process-private deltas by role at the whole-tree peak in an editor profile."""
from collections import Counter
import json
from pathlib import Path
import sys


def roles(sample, types):
    totals = Counter()
    for pid, private in sample['pids'].items():
        totals[types.get(pid, 'unclassified')] += private
    return totals


def summarize(folder):
    run = json.loads((folder / 'profile.json').read_text())
    samples = [json.loads(row) for row in (folder / 'memory.ndjson').read_text().splitlines()]
    idle = next(s for s in samples if run['baselineStart'] <= s['t'] < run['baselineEnd']
                and s['private'] == run['baseline'])
    peak = next(s for s in samples if s['t'] >= run['baselineEnd'] and s['private'] == run['peak'])
    changes = roles(peak, run['processTypes'])
    changes.subtract(roles(idle, run['processTypes']))
    assert sum(changes.values()) == run['delta']
    return dict(file=run['fixture'], cycles=len(run['cycles']), switches=sum(c['preparedSwitch'] for c in run['cycles']),
                peakDeltaBytes=run['delta'], afterIdleDeltaBytes=run['afterIdle'] - run['baseline'],
                peakDeltaByRoleBytes=dict(changes), unreadableSamples=run['unreadableSamples'])


if __name__ == '__main__':
    print(json.dumps([summarize(Path(arg)) for arg in sys.argv[1:]], indent=2))
