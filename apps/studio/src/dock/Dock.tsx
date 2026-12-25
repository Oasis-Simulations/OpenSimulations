import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useEdge, useNode, useSession } from '@openline3d/session';
import { useStudio, useUi } from '../app/studio';
import type { Tab } from '../app/ui';
import { BuildingPanel } from '../building/BuildingPanel';
import { Inspector } from '../inspector/Inspector';
import { PlantOverview } from '../inspector/PlantOverview';
import { markOf, nameOf } from '../plant/words';
import { ProcedurePanel } from '../procedure/ProcedurePanel';
import { IconButton } from '../ui/Button';
import { Guard } from '../ui/Guard';
import { ToneMark } from '../ui/Marks';
import { Events } from './Events';
import { FeedPanel } from './FeedPanel';
import { Problems } from './Problems';
import { useTally } from './tally';

/** One line that stays when the panels are closed. */
function ClosedHeading() {
  const id = useSession((s) => s.selected);
  const v = useNode(id);
  const e = useEdge(id ?? '');
  const g = useSession((s) => (id ? s.groups[id] : undefined));
  const model = useSession((s) => s.model);
  const tone = (v && markOf(v)) ?? e?.tone ?? g?.tone;
  return (
    <div className="dock-head">
      <h2 aria-live="polite">
        {tone && <ToneMark tone={tone} size={12} />}
        {id ? nameOf(model, id) : 'Plant'}
      </h2>
    </div>
  );
}

function Item() {
  const id = useSession((s) => s.selected);
  return id ? <Inspector id={id} /> : <PlantOverview />;
}

function Body({ tab }: { tab: Tab }) {
  switch (tab) {
    case 'item':
      return <Item />;
    case 'problems':
      return <Problems />;
    case 'events':
      return <Events />;
    case 'procedure':
      return <ProcedurePanel />;
    case 'feed':
      return <FeedPanel />;
    case 'building':
      return <BuildingPanel />;
  }
}

/** A panel that shows something else starts at its top, and not where the one before was scrolled to. */
function useTop(what: string, sign?: unknown): RefObject<HTMLDivElement | null> {
  const body = useRef<HTMLDivElement>(null);
  // in braces: newer browsers answer a scroll with a promise, and an effect must not return one
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [what, sign]);
  return body;
}

const STANDARD = 196;

/** The height of the panels in pixels: what the person chose, or the same for every tab. A panel that grows moves the next thing to click away. */
export function useDockHeight(tabbed: boolean, noted: boolean): number {
  const chosen = useUi((s) => s.height);
  // a row for the tabs, and one for the sentence that is in the status bar of a wide page
  return chosen ?? STANDARD + (tabbed ? 24 : 0) + (noted ? 24 : 0);
}

/** Below the panes, so that nothing here ever covers what is being looked at. With `tabbed` the item is one of the tabs; without `item` it is not shown. */
export function Dock({ tabbed, tabs: allowed, item: withItem = true }: { tabbed: boolean; tabs?: readonly Tab[]; item?: boolean }) {
  const { ui } = useStudio();
  const chosen = useUi((s) => s.tab);
  const open = useUi((s) => s.dock);
  const building = useUi((s) => s.building !== null);
  const item = useSession((s) => (s.selected ? nameOf(s.model, s.selected) : 'Plant'));
  const selected = useSession((s) => s.selected);
  const { critical, warning } = useTally();
  const has = (t: Tab) => !allowed || allowed.includes(t);
  const tabs: { id: Tab; text: string; count?: number }[] = [
    ...(tabbed && withItem ? [{ id: 'item' as const, text: item }] : []),
    { id: 'problems' as const, text: 'Problems', count: critical + warning },
    { id: 'events' as const, text: 'Events' },
    { id: 'procedure' as const, text: 'Procedure' },
    { id: 'feed' as const, text: 'Live feed' },
    ...(building ? [{ id: 'building' as const, text: 'Building' }] : []),
  ].filter((t) => t.id === 'item' || has(t.id));
  // a click in the room asks for the item: without one, the steps stay
  const rest = !withItem && has('procedure') ? 'procedure' : (tabs[0]?.id ?? 'item');
  const tab = tabs.some((t) => t.id === chosen) ? chosen : rest;
  const side = tabs.length > 0;
  const step = useSession((s) => (s.procedure ? `${s.procedure.procedure.id} ${s.procedure.index}` : ''));
  const asked = useUi((s) => s.asked);
  const scenario = useUi((s) => s.scenario);
  const itemBody = useTop(`${selected}`);
  // a list of problems stays where it is while the person goes through its items
  const sideBody = useTop(`${tab} ${tab === 'item' ? selected : tab === 'procedure' ? `${step} ${asked}` : ''}`, tab === 'events' ? scenario : null);
  const toggle = (
    <IconButton
      icon={open ? 'down' : 'up'}
      name={open ? 'Hide the panels (I)' : 'Show the panels (I)'}
      className="push"
      aria-expanded={open}
      onClick={() => ui.setState({ dock: !open })}
    />
  );
  return (
    <aside className="dock" data-open={open} data-side={side} data-tabbed={tabbed || !withItem} aria-label="Selected item, problems, events and procedures">
      {!tabbed && withItem && (
        <section className="dock-item" aria-label="Selected item">
          {open ? (
            <div className="dock-body" ref={itemBody}>
              <Guard what="This item" reset={selected}>
                <Item />
              </Guard>
            </div>
          ) : (
            <ClosedHeading />
          )}
        </section>
      )}
      {side && (
        <section className="dock-side">
          <div className="dock-head">
            <div
              className="tabs"
              role="tablist"
              aria-label="Panels"
              onKeyDown={(e) => {
                const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                if (!by) return;
                const next = tabs[(tabs.findIndex((t) => t.id === tab) + by + tabs.length) % tabs.length]!;
                ui.setState({ tab: next.id, dock: true });
                (e.currentTarget.children[tabs.indexOf(next)] as HTMLElement).focus();
              }}
            >
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={t.id === tab}
                  aria-controls="dock-panel"
                  tabIndex={t.id === tab ? 0 : -1}
                  onClick={() => ui.setState({ tab: t.id, dock: true })}
                >
                  {t.text}
                  {!!t.count && <span className="num count">{t.count}</span>}
                </button>
              ))}
            </div>
            {toggle}
          </div>
          {open && (
            <div className="dock-body" ref={sideBody} id="dock-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
              <Guard what="This panel" reset={`${tab} ${selected}`}>
                <Body tab={tab} />
              </Guard>
            </div>
          )}
        </section>
      )}
    </aside>
  );
}
