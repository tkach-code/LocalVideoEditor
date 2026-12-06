"""Report cumulative volume read bytes via Windows PDH for each input line."""
import ctypes as C
from ctypes import wintypes as W
import sys

class Raw(C.Structure):
    _fields_ = [('status', W.DWORD), ('time', W.FILETIME), ('first', C.c_int64),
                ('second', C.c_int64), ('multiple', W.DWORD)]

def check(code):
    if code:
        raise OSError(hex(code & 0xffffffff))

pdh = C.WinDLL('pdh')
query = W.HANDLE()
counter = W.HANDLE()
check(pdh.PdhOpenQueryW(None, 0, C.byref(query)))
try:
    check(pdh.PdhAddEnglishCounterW(query, rf'\LogicalDisk({sys.argv[1]})\Disk Read Bytes/sec', 0, C.byref(counter)))
    for _ in sys.stdin:
        check(pdh.PdhCollectQueryData(query))
        raw = Raw()
        check(pdh.PdhGetRawCounterValue(counter, None, C.byref(raw)))
        if raw.status not in (0, 1):
            raise OSError(hex(raw.status))
        print(raw.first, flush=True)
finally:
    pdh.PdhCloseQuery(query)
