'use client';

import { useGame } from '@/presentation/store/game';
import { useSettings, type Quality } from '@/presentation/store/settings';

const QUALITIES: { id: Quality; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

export function SettingsPanel() {
  const close = useGame((s) => s.closeSettings);
  const s = useSettings();

  return (
    <div className="backdrop settings-backdrop">
      <section className="settings" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
        <header className="settings-head">
          <h1 id="settings-heading" className="heading-32">
            Settings
          </h1>
          <span className="small dim">Saved on this device</span>
        </header>

        <div className="settings-grid">
          <section className="card">
            <h2 className="label">CONTROLS</h2>
            <div className="stack-8">
              <span id="src-label" className="field-label">
                Input source
              </span>
              <div role="group" aria-labelledby="src-label" className="segmented">
                <button type="button" aria-pressed="true" className="on">
                  Keyboard
                </button>
                <button type="button" disabled title="Arrives in Phase 2">
                  USB controller <span className="seg-note">Phase 2</span>
                </button>
                <button type="button" disabled title="Planned after Phase 2">
                  Bluetooth <span className="seg-note">Later</span>
                </button>
              </div>
            </div>
            <div className="stack-8">
              <label htmlFor="sens" className="field-label between">
                Sensitivity <span className="amber">{s.sensitivity.toFixed(1)}×</span>
              </label>
              <input
                id="sens"
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={s.sensitivity}
                onChange={(e) => s.set({ sensitivity: Number(e.target.value) })}
              />
            </div>
            <div className="stack-8 disabled-field">
              <label htmlFor="dz" className="field-label between">
                Dead zone <span className="amber">{s.deadZone}°</span>
              </label>
              <input id="dz" type="range" min={0} max={10} step={1} value={s.deadZone} disabled readOnly />
            </div>
            <div className="stack-8 disabled-field">
              <label htmlFor="tilt" className="field-label between">
                Max tilt (full input) <span className="amber">{s.maxTilt}°</span>
              </label>
              <input id="tilt" type="range" min={15} max={60} step={1} value={s.maxTilt} disabled readOnly />
              <span className="small dim">Dead zone and max tilt are for the tilt controller in Phase 2.</span>
            </div>
            <label htmlFor="inv" className="check-row">
              <span className="stack-2">
                <span className="field-label">Invert pitch</span>
                <span className="small dim">{s.invertPitch ? 'W / ↑ pulls the nose up' : 'S / ↓ pulls the nose up, like a flight stick'}</span>
              </span>
              <input id="inv" type="checkbox" checked={s.invertPitch} onChange={(e) => s.set({ invertPitch: e.target.checked })} />
            </label>
          </section>

          <div className="stack-24">
            <section className="card">
              <h2 className="label">GRAPHICS &amp; SOUND</h2>
              <div className="stack-8">
                <span id="q-label" className="field-label">
                  Graphics quality
                </span>
                <div role="group" aria-labelledby="q-label" className="segmented">
                  {QUALITIES.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      aria-pressed={s.quality === q.id}
                      className={s.quality === q.id ? 'on' : undefined}
                      onClick={() => s.set({ quality: q.id })}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <span className="small dim">
                  Medium runs smoothly on laptop graphics. High adds sharper edges and is meant for a dedicated graphics card.
                </span>
              </div>
              <div className="stack-8">
                <label htmlFor="vol" className="field-label between">
                  Volume <span className="amber">{Math.round(s.volume * 100)}%</span>
                </label>
                <input
                  id="vol"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(s.volume * 100)}
                  onChange={(e) => s.set({ volume: Number(e.target.value) / 100 })}
                />
              </div>
            </section>
            <section className="card">
              <h2 className="label">KEYBOARD</h2>
              <div className="keys">
                <span>
                  <b>A / D</b> or ← / → bank
                </span>
                <span>
                  <b>W / S</b> or ↑ / ↓ pitch
                </span>
                <span>
                  <b>Space</b> boost
                </span>
                <span>
                  <b>Enter</b> start
                </span>
                <span>
                  <b>C</b> recalibrate
                </span>
                <span>
                  <b>Esc / P</b> pause
                </span>
              </div>
            </section>
          </div>
        </div>

        <footer className="row-end">
          <button type="button" className="btn btn-secondary" onClick={s.reset}>
            Reset to defaults
          </button>
          <button type="button" className="btn btn-primary" onClick={close} autoFocus>
            Done <kbd>Esc</kbd>
          </button>
        </footer>
      </section>
    </div>
  );
}
