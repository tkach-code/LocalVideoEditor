"""Sample Windows private committed bytes for a single process and its descendants."""
import ctypes as C
from ctypes import wintypes as W
import json
import os
from contextlib import ExitStack
from pathlib import Path
import sys
import threading
import queue
import time

class Entry(C.Structure):
    _fields_ = [('size', W.DWORD), ('usage', W.DWORD), ('pid', W.DWORD),
                ('heap', C.c_size_t), ('module', W.DWORD), ('threads', W.DWORD),
                ('parent', W.DWORD), ('priority', W.LONG), ('flags', W.DWORD),
                ('exe', W.WCHAR * 260)]

class Memory(C.Structure):
    _fields_ = [('size', W.DWORD), ('faults', W.DWORD)] + [
        (field,C.c_size_t) for field in ('peakWorking','working','peakPaged','paged',
        'peakNonPaged','nonPaged','pagefile','peakPagefile','private')]

kernel = C.WinDLL('kernel32', use_last_error=True)
psapi = C.WinDLL('psapi', use_last_error=True)
def bind(lib, name, args, restype):
    fn = getattr(lib,name)
    fn.argtypes, fn.restype = args, restype
    return fn

snapshot = bind(kernel,'CreateToolhelp32Snapshot',[W.DWORD,W.DWORD],W.HANDLE)
first = bind(kernel,'Process32FirstW',[W.HANDLE,C.POINTER(Entry)],W.BOOL)
next_entry = bind(kernel,'Process32NextW',[W.HANDLE,C.POINTER(Entry)],W.BOOL)
close = bind(kernel,'CloseHandle',[W.HANDLE],W.BOOL)
open_process = bind(kernel,'OpenProcess',[W.DWORD,W.BOOL,W.DWORD],W.HANDLE)
memory = bind(psapi,'GetProcessMemoryInfo',[W.HANDLE,C.POINTER(Memory),W.DWORD],W.BOOL)
root = int(sys.argv[1])
def sample():
    handle = snapshot(2,0)
    if handle == C.c_void_p(-1).value: raise C.WinError(C.get_last_error())
    children = {}
    try:
        entry=Entry()
        entry.size=C.sizeof(entry)
        ok=first(handle,C.byref(entry))
        while ok:
            children.setdefault(entry.parent,[]).append(entry.pid)
            ok=next_entry(handle,C.byref(entry))
    finally: close(handle)
    pending=[root]
    sizes={}
    missed=[]
    while pending:
        pid=pending.pop()
        pending.extend(children.get(pid,[]))
        h=open_process(0x1000,False,pid)
        if not h:
            missed.append(pid)
            continue
        try:
            counters=Memory()
            counters.size=C.sizeof(counters)
            if memory(h,C.byref(counters),counters.size): sizes[pid]=counters.private
            else: missed.append(pid)
        finally: close(h)
    return dict(t=time.time_ns()//1000000,private=sum(sizes.values()),pids=sizes,unreadable=missed)

stop=threading.Event()
def until_eof():
    sys.stdin.buffer.read()
    stop.set()
threading.Thread(target=until_eof,daemon=True).start()
ready=False
with ExitStack() as stack:
    log=stack.enter_context(Path(sys.argv[2]).open('w',encoding='utf8'))
    gpu=None
    if os.environ.get('PROFILE_GPU')=='1':
        from gpu_memory import GpuMemory
        gpu=GpuMemory()
        stack.callback(gpu.close)
    # Keep disk contention in the log writer from blocking the sampler itself.
    rows=queue.SimpleQueue()
    errors=[]
    def write_rows():
        try:
            while (row:=rows.get()) is not None:
                print(json.dumps(row),file=log)
        except Exception as error:
            errors.append(error)
    writer=threading.Thread(target=write_rows)
    writer.start()
    try:
        while not stop.is_set():
            start=time.monotonic()
            row=sample()
            if gpu:
                row['gpu']=gpu.sample(row['pids'])
            rows.put(row)
            if row['private']==0: raise RuntimeError('No process memory counters available')
            if not ready:
                ready=True
                print('ready',flush=True)
            stop.wait(max(0,0.1-(time.monotonic()-start)))
    finally:
        rows.put(None)
        writer.join()
    if errors:
        raise errors[0]
