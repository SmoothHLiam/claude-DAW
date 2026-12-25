// Saving a file: a normal download, or the host page's own save when it provides one.
import { toast } from '../store.js';
import { zip } from '../../src/core/files.js';

let host = null;
const NO = 'This view can\'t save files. Open the page on claude.ai in a browser to save.';
/** Inside Claude, files are saved through the page's downloads capability. Takes the promise of it. */
export function setHost(downloads) {
  host = downloads;
}
export async function saveFile(name, blob) {
  if (host) {
    // the host can take its time to say no
    const h = await Promise.race([host, new Promise((ok) => setTimeout(ok, 4000))]);
    if (!h) {
      toast(NO);
      return false;
    }
    // the host accepts a fixed list of file types, and WAV and MIDI are not on it
    if (/\.(wav|midi?)$/i.test(name)) {
      const data = new Uint8Array(await blob.arrayBuffer());
      blob = new Blob([zip([{ name, data }])], { type: 'application/zip' });
      name = name.replace(/\.\w+$/, '.zip');
    }
    try {
      await h.save({ filename: name, data: blob });
      toast(`Saved ${name}`);
      return true;
    } catch (e) {
      toast({ declined: 'Not saved.', too_large: 'That file is too big to save here. Export a shorter range.', rate_limited: 'Another save is still open. Finish it, then try again.' }[e?.code] || NO);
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
