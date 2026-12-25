/**
 * How often the room is drawn. While something moves that a person looks at, a camera or a door, every
 * frame. Else, when only the arrows on the cables or a pump shaft go on, a few frames a second. And none
 * at all while nobody can see the pane.
 */
import type { View } from './view';

/** milliseconds between two pictures of a room in which only marks move */
export const SLOW = 90;

export class Pace {
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private readonly view: Pick<View, 'awake' | 'resting'>,
    private readonly draw: () => void,
  ) {}
  /** Somebody wants a new picture. */
  readonly ask = (): void => {
    if (this.view.resting) return;
    if (this.view.awake) {
      this.stop();
      this.draw();
      return;
    }
    this.timer ??= setTimeout(() => {
      this.timer = null;
      if (!this.view.resting) this.draw();
    }, SLOW);
  };
  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
