import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const TRIES = 3;
/** Milliseconds before the second try. The third waits twice as long. */
const WAIT = 600;

/** A model file that did not arrive is asked for again: one dropped connection must not leave a plain box in the room. */
export class ModelLoader extends GLTFLoader {
  override load(...[url, onLoad, onProgress, onError]: Parameters<GLTFLoader['load']>): void {
    const attempt = (n: number) =>
      super.load(url, onLoad, onProgress, (error) => {
        if (n < TRIES) setTimeout(attempt, WAIT * n, n + 1);
        else onError?.(error);
      });
    attempt(1);
  }
}
