import { inspectMp4 } from './mp4.js';
import { fullSourceDigest } from './source-digest.js';

self.onmessage = async ({data}: MessageEvent<{operation: 'inspect' | 'verify'; file: File}>) => {
  try {
    const result = data.operation === 'inspect'
      ? await inspectMp4(data.file)
      : await fullSourceDigest(data.file, (percent, bytesHashed) => self.postMessage({percent, bytesHashed}));
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error: error instanceof Error ? error.message : 'Source operation failed.'});
  }
};
