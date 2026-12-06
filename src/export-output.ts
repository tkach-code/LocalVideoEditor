// The second size check runs under the exclusive lock. Another writer may
// have populated the chosen file while this export was acquiring the handle.
export async function openEmptyOutput(handle: FileSystemFileHandle, signal: AbortSignal) {
  signal.throwIfAborted();
  if ((await handle.getFile()).size) throw new Error('Choose a new, empty output file.');
  signal.throwIfAborted();
  const stream = await handle.createWritable({ mode: 'exclusive' } as FileSystemCreateWritableOptions);
  try {
    if ((await handle.getFile()).size) throw new Error('The destination changed. Choose a new output file.');
    signal.throwIfAborted();
    return stream;
  } catch (error) {
    await stream.abort(error).catch(() => {});
    throw error;
  }
}
