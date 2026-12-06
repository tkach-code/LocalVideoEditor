async function sha256Hex(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function sampledFingerprint(file: Blob) {
  const size = 65536;
  const starts = [0, Math.max(0, Math.floor((file.size - size) / 2)), Math.max(0, file.size - size)];
  const samples = await Promise.all(starts.map(start => file.slice(start, start + size).arrayBuffer()));
  const bytes = await new Blob(samples).arrayBuffer();
  return sha256Hex(bytes);
}

/** Version 1 hashes the big-endian byte length followed by ordered 4 MiB SHA-256 digests. */
export async function fullSourceDigest(file: Blob, progress: (percent: number, bytesHashed: number) => void) {
  const blockSize = 4 * 1024 * 1024;
  const manifest = new Uint8Array(8 + 32 * Math.ceil(file.size / blockSize));
  new DataView(manifest.buffer).setBigUint64(0, BigInt(file.size));
  let lastPercent = 0;
  for (let offset = 0, index = 0; offset < file.size; offset += blockSize, index++) {
    const end = Math.min(file.size, offset + blockSize);
    const bytes = await file.slice(offset, end).arrayBuffer();
    if (bytes.byteLength !== end - offset) throw new Error('The source ended during verification.');
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    // Drop this block's backing store before requesting another block.
    bytes.transfer?.(0);
    manifest.set(new Uint8Array(digest), 8 + index * 32);
    const percent = Math.floor(100 * end / file.size);
    if (percent !== lastPercent) progress(percent, end);
    lastPercent = percent;
  }
  return sha256Hex(manifest);
}
