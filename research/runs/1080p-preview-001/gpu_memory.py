"""Read WDDM process GPU memory counters independently of private committed bytes."""
import ctypes as C
from ctypes import wintypes as W
import re


class RawCounter(C.Structure):
    _fields_ = [('status', W.DWORD), ('timestamp', W.FILETIME),
                ('first', C.c_int64), ('second', C.c_int64), ('multiple', W.DWORD)]


class Instance(C.Structure):
    _fields_ = [('name', W.LPWSTR), ('value', RawCounter)]


def check(status):
    if status:
        raise OSError(f'Windows performance counter error 0x{status & 0xffffffff:08x}')


class GpuMemory:
    def __init__(self):
        self.pdh = C.WinDLL('pdh')
        self.query = W.HANDLE()
        self.counters = {}
        check(self.pdh.PdhOpenQueryW(None, 0, C.byref(self.query)))
        try:
            for name in ('Dedicated Usage', 'Shared Usage'):
                counter = W.HANDLE()
                check(self.pdh.PdhAddEnglishCounterW(self.query, rf'\GPU Process Memory(*)\{name}',
                                                     0, C.byref(counter)))
                self.counters[name] = counter
        except BaseException:
            self.close()
            raise

    def close(self):
        check(self.pdh.PdhCloseQuery(self.query))

    def values(self, counter, pids):
        size, count = W.DWORD(), W.DWORD()
        get = self.pdh.PdhGetRawCounterArrayW
        status = get(counter, C.byref(size), C.byref(count), None)
        while status & 0xffffffff == 0x800007d2:  # PDH_MORE_DATA
            buffer = C.create_string_buffer(size.value)
            status = get(counter, C.byref(size), C.byref(count), buffer)
        check(status)
        total = 0
        if not count.value:
            return total
        for item in (Instance * count.value).from_buffer(buffer):
            match = re.match(r'^pid_(\d+)_', item.name)
            if match and int(match.group(1)) in pids:
                check(item.value.status if item.value.status != 1 else 0)
                total += item.value.first
        return total

    def sample(self, pids):
        check(self.pdh.PdhCollectQueryData(self.query))
        return {name: self.values(counter, pids) for name, counter in self.counters.items()}
