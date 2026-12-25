import { useMemo } from 'react';
import { useSession } from '@openline3d/session';
import { showTab } from '../app/actions';
import { useStudio, type Studio } from '../app/studio';
import { canRun, changesSomething, runScenario, scenariosFor, type Scenario } from '../plant/scenarios';
import { Menu } from '../ui/Menu';

export function runNow(studio: Studio, x: Scenario): void {
  const r = runScenario(studio.session, x);
  studio.ui.setState({ scenario: { title: x.title, watch: r.ok ? x.watch : `The model refused: ${r.reason}.` } });
  showTab(studio, 'events');
}

/** Every device back to its drawn position, every source on, the clock at zero. */
export function resetPlant(studio: Studio): void {
  studio.session.getState().reset();
  studio.ui.setState({ scenario: null });
}

/** The scenarios that would do something now, and that the plant would not refuse. */
export function useScenarios(): Scenario[] {
  const { session } = useStudio();
  const model = useSession((s) => s.model);
  const solution = useSession((s) => s.solution);
  const views = useSession((s) => s.views);
  const { plant } = session.getState();
  return useMemo(() => scenariosFor(model).filter((x) => changesSomething(plant, x) && canRun({ plant, views }, x)), [model, plant, solution, views]);
}

export function ScenarioMenu() {
  const studio = useStudio();
  const list = useScenarios();
  return (
    <Menu
      label="Scenarios"
      icon="play"
      entries={[
        ...list.map((x) => ({ text: x.title, note: x.watch, onPick: () => runNow(studio, x) })),
        ...(list.length ? [{ kind: 'rule' as const }] : []),
        { text: 'Back to normal', note: 'Every device and source as drawn.', onPick: () => resetPlant(studio) },
      ]}
    />
  );
}
