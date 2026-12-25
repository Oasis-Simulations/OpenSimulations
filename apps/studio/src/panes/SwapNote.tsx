import { useSession } from '@openline3d/session';
import { otherEquipment, select, setEquipment } from '../app/actions';
import { useStudio, useUi } from '../app/studio';
import { equipmentChoices } from '../app/ui';
import { tagOf } from '../plant/words';
import { Button, IconButton } from '../ui/Button';

const LISTED = 8;

/** What the change of equipment did. It lies over the floor of the room, so that the picture keeps its size and can be compared. */
export function SwapNote() {
  const studio = useStudio();
  const swap = useUi((s) => s.swap);
  const packs = useUi((s) => s.packs);
  const model = useSession((s) => s.model);
  const selected = useSession((s) => s.selected);
  const packUnits = useUi((s) => s.packUnits);
  const other = useUi(otherEquipment);
  const offers = useUi((s) => s.packOffers.length > 0);
  if (!swap) return null;
  const now = equipmentChoices(packs).find((c) => c.value === swap.to)?.text ?? '';
  const n = swap.changed.length;
  // a breaker is selected, and its lineup is what changed
  const at = selected && (model.nodes.get(selected)?.assembly ?? selected);
  return (
    <div className="swap-note" role="status">
      <p>
        <b>{now}.</b>{' '}
        {n === 0
          ? `Nothing in the room changed: ${offers ? 'both choices show the same models here.' : 'no unit of this one-line has the ratings of a product in the pack.'}`
          : `${n} of ${swap.total} units ${n === 1 ? 'looks' : 'look'} different${packUnits.length ? '' : ' now'}:`}
      </p>
      {n > 0 && (
        <span className="swap-items">
          {swap.changed.slice(0, LISTED).map((key) => (
            <button key={key} type="button" className="item-link" aria-current={at === key || undefined} onClick={() => select(studio, key)}>
              <span className="tag">{tagOf(model, key)}</span>
            </button>
          ))}
          {n > LISTED && <span>and {n - LISTED} more</span>}
        </span>
      )}
      <Button kind="line" onClick={() => setEquipment(studio, swap.from)}>
        Change back {other === swap.from && <kbd>U</kbd>}
      </Button>
      <IconButton icon="close" name="Close this message" onClick={() => studio.ui.setState({ swap: null })} />
    </div>
  );
}
