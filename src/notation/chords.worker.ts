import { analyzeSong } from './chords';
import type { Song } from '../songs/types';

self.onmessage = ({ data }: MessageEvent<Song>) => {
  self.postMessage(analyzeSong(data));
};
