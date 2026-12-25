import { useStudio, useUi } from '../app/studio';
import { OPEN_UNITS } from '../app/ui';
import { toggleEquipment } from '../app/actions';
import { Button } from '../ui/Button';

/**
 * Which model stands in the room for this item. Only a build with a pack has two answers. A product
 * that the document does not name was chosen by its rating, and a person who sees it has to know that.
 */
export function Shown({ id }: { id: string }) {
  const studio = useStudio();
  const unit = useUi((s) => s.packUnits.find((u) => u.ids.includes(id)));
  const open = useUi((s) => s.equipment === OPEN_UNITS);
  const offered = useUi((s) => s.packOffers.includes(id));
  const other = useUi((s) => (s.packs.length === 1 ? s.packs[0]!.name : 'packs'));
  if (!unit && !(open && offered)) return null;
  return (
    <p className="ins-shown">
      {unit ? (
        <>
          In the room: <b>{unit.product}</b>. {unit.asked ? `The one-line names it: "${unit.asked.slice(0, 80)}".` : 'Chosen by rating. The one-line names no product.'}{' '}
        </>
      ) : (
        <>In the room: the generic open unit. </>
      )}
      <Button kind="link" title="Change the equipment (U)" onClick={() => toggleEquipment(studio)}>
        {unit ? 'Show the open unit' : `Show the one from the ${other}`}
      </Button>
    </p>
  );
}
