"""Copy an existing fixture to a new file using aligned, cache-bypassing writes."""
import os
import ctypes as C
from ctypes import wintypes as W
from pathlib import Path
import sys

kernel = C.WinDLL("kernel32", use_last_error=True)

def bind(name, result, *args):
    fn = getattr(kernel, name)
    fn.restype = result
    fn.argtypes = args
    return fn

create = bind("CreateFileW", W.HANDLE, W.LPCWSTR, W.DWORD, W.DWORD, C.c_void_p, W.DWORD, W.DWORD, W.HANDLE)
write = bind("WriteFile", W.BOOL, W.HANDLE, C.c_void_p, W.DWORD, C.POINTER(W.DWORD), C.c_void_p)
set_info = bind("SetFileInformationByHandle", W.BOOL, W.HANDLE, C.c_int, C.c_void_p, W.DWORD)
close = bind("CloseHandle", W.BOOL, W.HANDLE)
allocate = bind("VirtualAlloc", C.c_void_p, C.c_void_p, C.c_size_t, W.DWORD, W.DWORD)
release = bind("VirtualFree", W.BOOL, C.c_void_p, C.c_size_t, W.DWORD)

def copy(source, destination):
    # VirtualAlloc supplies a page-aligned buffer. The fixture volume uses NTFS.
    block = 16 * 1024 * 1024
    aligned = allocate(None, block, 0x3000, 0x04)
    if not aligned:
        raise C.WinError(C.get_last_error())
    buf = memoryview((C.c_ubyte * block).from_address(aligned)).cast("B")
    try:
        # GENERIC_WRITE, exclusive, CREATE_NEW, FILE_FLAG_NO_BUFFERING.
        handle = create(str(destination), 0x40000000, 0, None, 1, 0x20000000, None)
        if handle == C.c_void_p(-1).value:
            raise C.WinError(C.get_last_error())
        try:
            allocation = C.c_int64((source.stat().st_size + 4095) & ~4095)
            if not set_info(handle, 5, C.byref(allocation), C.sizeof(allocation)):
                raise C.WinError(C.get_last_error())
            total = 0
            with source.open("rb", buffering=0) as src:
                while count := src.readinto(buf):
                    total += count
                    padded = (count + 4095) & ~4095
                    if padded > count:
                        buf[count:padded] = bytes(padded - count)
                    written = W.DWORD()
                    if not write(handle, aligned, padded, C.byref(written), None):
                        raise C.WinError(C.get_last_error())
                    if written.value != padded:
                        raise IOError("Incomplete fixture write")
            # FileEndOfFileInfo sets the logical length without a buffered tail write.
            length = C.c_int64(total)
            if not set_info(handle, 6, C.byref(length), C.sizeof(length)):
                raise C.WinError(C.get_last_error())
        finally:
            close(handle)
    finally:
        buf.release()
        release(aligned, 0, 0x8000)
    if source.stat().st_size != destination.stat().st_size:
        raise IOError("Fixture length mismatch")

def copy_both_unbuffered(source, destination):
    fn = bind("CopyFileExW", W.BOOL, W.LPCWSTR, W.LPCWSTR, C.c_void_p, C.c_void_p,
              C.POINTER(W.BOOL), W.DWORD)
    if not fn(str(source), str(destination), None, None, None, 0x1000 | 0x0001):
        raise C.WinError(C.get_last_error())
    if source.stat().st_size != destination.stat().st_size:
        raise IOError("Fixture length mismatch")


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[1:])
    if os.environ.get("COPY_BOTH_UNBUFFERED") == "1":
        copy_both_unbuffered(source, destination)
    else:
        copy(source, destination)
