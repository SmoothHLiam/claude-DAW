// Saving a file: a normal download, or the host page's own save when it provides one.
import { toast } from '../store.js';
import { zip } from '../../src/core/files.js';

let host = null;
export const saver = { ready: null };
/** Inside Claude, files are saved through the page's downloads capability. */
export function setHost(d) {
  host = d;
}
export async function saveFile(name, blob) {
  if (host) {
    // the host accepts a fixed list of file types, and WAV and MIDI are not on it
    if (/\.(wav|midi?)$/i.test(name)) {
      const data = new Uint8Array(await blob.arrayBuffer());
      blob = new Blob([zip([{ name, data }])], { type: 'application/zip' });
      name = name.replace(/\.\w+$/, '.zip');
    }
    try {
      await host.save({ filename: name, data: blob });
      toast(`Saved ${name}`);
      return true;
    } catch (e) {
      toast(e.code === 'declined' ? 'Not saved.' : `Couldn't save: ${e.message || e.code}`);
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.split('/').pop();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  toast(`Saved ${name}`);
  return true;
}
