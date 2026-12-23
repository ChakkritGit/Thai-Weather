/** Draws the relief off the main thread (lib/flatRelief.ts): with no JIT (Lockdown Mode) a picture takes a while. */
import { march, type MarchJob } from './reliefMarch';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<MarchJob>) => void) | null;
  postMessage: (message: ReturnType<typeof march>, transfer: Transferable[]) => void;
};

scope.onmessage = ({ data }) => {
  const done = march(data);
  scope.postMessage(done, [done.pixels.buffer, done.rows.buffer]);
};
