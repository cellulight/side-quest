// rotate the hardware carousel and open the library for the selected system

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, LayoutGrid, Plus, Settings2 } from 'lucide-react';
import { systemArt, type ConsoleSystem } from './systems';
import { EmulatorStatus, useEmulator } from './EmulatorStatus';
import type { Emulator, Game, SystemId } from '../shared/types';
import './orbit.css';
import { AppFooter } from './AppFooter';

interface Props {
  systems: ConsoleSystem[];
  onConfigure: () => void;
  games: Game[];
  active: SystemId;
  reduced: boolean;
  revision: Emulator[];
  onChange: (id: SystemId) => void;
  onEnter: () => void;
  onAll: () => void;
  onAdd: () => void;
  onSettings: () => void;
}
export function ConsoleOrbit({
  systems,
  onConfigure,
  games,
  active,
  reduced,
  revision,
  onChange,
  onEnter,
  onAll,
  onAdd,
  onSettings,
}: Props) {
  const total = systems.length;
  const selected = Math.max(
    0,
    systems.findIndex((s) => s.id === active),
  );
  const station = systems[selected];
  const check = useEmulator(station.id, revision);
  const [rotation, setRotation] = useState(selected);
  const position = useRef(selected);
  const enter = useRef<HTMLButtonElement>(null);
  const lastWheel = useRef(0);
  function select(id: SystemId) {
    window.dispatchEvent(new Event('sq-audio-move'));
    onChange(id);
  }
  const rotate = (step: number) => select(systems[(selected + step + total) % total].id);
  useEffect(() => {
    enter.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const start = position.current;
    // take the shorter route when rotating past the end of the list
    const displacement = selected - start - Math.round((selected - start) / total) * total;
    const begin = performance.now();
    let frame = 0;
    function draw(now: number) {
      const t =
        reduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 1
          : Math.min(1, (now - begin) / 450);
      position.current = start + displacement * (1 - (1 - t) ** 3);
      setRotation(position.current);
      if (t < 1) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [selected, total, reduced]);
  const entries = games.filter((g) => g.system === station.id);
  const installed = entries.filter((g) => !g.demo).length;
  return (
    <main
      className="orbit-home"
      style={{ '--station': station.color } as CSSProperties}
    >
      <header className="orbit-header">
        <strong className="orbit-wordmark">
          <img
            className="brand-symbol"
            src="./art/icon.png"
            alt=""
          />
          SIDE QUEST
        </strong>
        <nav aria-label="Arcade controls">
          <button onClick={onAll}>
            <LayoutGrid size={18} />
            All Games
          </button>
          <button onClick={onAdd}>
            <Plus size={18} />
            Add Game
          </button>
          <button onClick={onSettings}>
            <Settings2 size={18} />
            Settings
          </button>
        </nav>
      </header>
      <section
        className="orbit-stage"
        aria-label="System selector"
        onWheel={(e) => {
          if (
            Math.abs(e.deltaY) + Math.abs(e.deltaX) > 5 &&
            performance.now() - lastWheel.current > 280
          ) {
            rotate((e.deltaX || e.deltaY) > 0 ? 1 : -1);
            lastWheel.current = performance.now();
          }
        }}
      >
        <div className="orbital-plane" />
        <div className="orbital-plane inner" />
        {systems.map((s, i) => {
          const offset = i - rotation - Math.round((i - rotation) / total) * total;
          // keep distant systems offstage as the collection grows
          const visible = Math.min(total, 9);
          if (Math.abs(offset) > visible / 2) return null;
          const angle = (offset * 2 * Math.PI) / visible;
          const depth = (Math.cos(angle) + 1) / 2;
          const scale = 0.25 + 0.75 * depth ** 2;
          return (
            <button
              className={'orbit-object ' + (i === selected ? 'front' : '')}
              aria-label={'Select ' + s.name}
              tabIndex={-1}
              key={s.id}
              data-orbit-move={i === selected ? undefined : true}
              style={
                {
                  left: 50 + Math.sin(angle) * 38 + '%',
                  top: 18 + depth * 51 + '%',
                  zIndex: Math.round(depth * 20) + 1,
                  opacity: 0.38 + 0.62 * depth,
                  transform: 'translate(-50%,-50%) scale(' + scale + ')',
                  '--hardware': s.color,
                } as CSSProperties
              }
              onClick={() => (i === selected ? onEnter() : select(s.id))}
            >
              <img
                src={systemArt(s)}
                alt={s.name}
              />
              <span>{s.short}</span>
            </button>
          );
        })}
      </section>
      <AppFooter />
      <section className="orbit-detail">
        <div className="orbit-title">
          <button
            data-orbit-move
            aria-label="Previous system"
            onClick={() => rotate(-1)}
          >
            <ChevronLeft />
          </button>
          <div>
            <small>{[station.company, station.year].filter(Boolean).join(' · ')}</small>
            <h1>{station.name}</h1>
          </div>
          <button
            data-orbit-move
            aria-label="Next system"
            onClick={() => rotate(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="orbit-game-count">
          {installed} installed
          {entries.length > installed
            ? ' · ' + (entries.length - installed) + ' showcase'
            : ''}
        </div>
        <button
          className="orbit-enter"
          ref={enter}
          data-orbit-enter
          onClick={onEnter}
        >
          Open Library <ChevronRight size={19} />
        </button>
        <EmulatorStatus
          system={station.id}
          check={check}
          onConfigure={onConfigure}
        />
      </section>
    </main>
  );
}
