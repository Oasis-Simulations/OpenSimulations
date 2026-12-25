import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createSession, SessionProvider, startClock } from '@openline3d/session';
import { RoomView } from '@openline3d/viewer';
import { drawing, readings as first } from './company';
import { CompanyView } from './CompanyView';
import { toOneLine, toStates } from './map';

function App() {
  // what the product keeps anyway: the selected item and the readings of the control system
  const [selected, setSelected] = useState<string | null>(null);
  const [readings, setReadings] = useState(first);
  const [online, setOnline] = useState(true);
  const seen = useRef(Date.now());

  // one session for each drawing, and one clock for each session
  const session = useMemo(() => createSession(toOneLine(drawing)), []);
  useEffect(() => startClock(session), [session]);

  // the selection goes both ways. Neither side answers a value that it already has, so nothing circles
  useEffect(() => session.subscribe((now, before) => now.selected !== before.selected && setSelected(now.selected)), [session]);
  useEffect(() => {
    if (session.getState().selected !== selected) session.getState().select(selected);
  }, [session, selected]);

  // readings go one way, from the product into the room. They go again and again, also when nothing
  // changed: that is how the room learns that the control system has stopped answering
  useEffect(() => {
    const send = () => {
      if (online) seen.current = Date.now();
      const report = session.getState().feed(toStates(readings, seen.current));
      if (report.error || report.unknownIds.length) console.warn('The room did not take everything:', report);
    };
    send();
    const timer = setInterval(send, 2000);
    return () => clearInterval(timer);
  }, [session, readings, online]);

  const item = drawing.items.find((i) => i.id === selected);
  const open = item && readings[item.id]?.status === 'O';
  const operate = () => item && setReadings((r) => ({ ...r, [item.id]: { ...r[item.id], status: open ? 'C' : 'O' } }));

  return (
    <SessionProvider session={session}>
      <section>
        <header>
          <strong>{item?.tagNo ?? 'Nothing selected'}</strong>
          {item?.cat === 'CB' && <button onClick={operate}>{open ? 'Report it closed' : 'Report it open'}</button>}
          <button onClick={() => setOnline(!online)}>{online ? 'Cut the link to the control system' : 'Restore the link'}</button>
        </header>
        <CompanyView drawing={drawing} readings={readings} selected={selected} onSelect={setSelected} />
      </section>
      <RoomView className="room" />
    </SessionProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
