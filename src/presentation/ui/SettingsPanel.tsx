'use client';

import { webSerial } from '@/input/tilt';
import { isTiltSource } from '@/input/types';
import { CONTROLLER_HOST } from '@/input/wifi';
import { isLiveInfo, useController } from '@/presentation/store/controller';
import { useGame } from '@/presentation/store/game';
import { useSettings, type Quality } from '@/presentation/store/settings';

const QUALITIES: { id: Quality; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

export function SettingsPanel() {
  const close = useGame((s) => s.closeSettings);
  const openConnect = useGame((s) => s.openConnect);
  const s = useSettings();
  const info = useController((c) => c.info);
  // USB needs Web Serial (Chrome / Edge); Wi-Fi works in any browser.
  const supported = webSerial() !== null;
  const tilt = isTiltSource(s.inputSource);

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
                <button
                  type="button"
                  aria-pressed={!tilt}
                  className={tilt ? undefined : 'on'}
                  onClick={() => s.set({ inputSource: 'keyboard' })}
                >
                  Keyboard
                </button>
                <button
                  type="button"
                  aria-pressed={s.inputSource === 'serial'}
                  className={s.inputSource === 'serial' ? 'on' : undefined}
                  disabled={!supported}
                  title={supported ? 'ESP32 tilt controller over USB' : 'Needs Chrome or Edge (Web Serial)'}
                  onClick={() => s.set({ inputSource: 'serial' })}
                >
                  USB controller {!supported && <span className="seg-note">Chrome / Edge</span>}
                </button>
                <button
                  type="button"
                  aria-pressed={s.inputSource === 'wifi'}
                  className={s.inputSource === 'wifi' ? 'on' : undefined}
                  title={`ESP32 tilt controller over its own Wi-Fi (${CONTROLLER_HOST})`}
                  onClick={() => s.set({ inputSource: 'wifi' })}
                >
                  Wi-Fi controller
                </button>
              </div>
            </div>
            {tilt && (
              <div className="row-10">
                <button type="button" className="btn btn-secondary" onClick={openConnect}>
                  {isLiveInfo(info) ? 'Calibrate controller' : 'Connect controller'}
                </button>
                <span className="small dim">{isLiveInfo(info) ? `Connected · ${info.port ?? 'Serial port'}` : s.inputSource === 'wifi' ? 'Not connected · join the controller’s Wi-Fi' : 'Not connected'}</span>
              </div>
            )}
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
            <div className={tilt ? 'stack-8' : 'stack-8 disabled-field'}>
              <label htmlFor="dz" className="field-label between">
                Dead zone <span className="amber">{s.deadZone}°</span>
              </label>
              <input
                id="dz"
                type="range"
                min={0}
                max={10}
                step={1}
                value={s.deadZone}
                disabled={!tilt}
                onChange={(e) => s.set({ deadZone: Number(e.target.value) })}
              />
            </div>
            <div className={tilt ? 'stack-8' : 'stack-8 disabled-field'}>
              <label htmlFor="tilt" className="field-label between">
                Max tilt (full input) <span className="amber">{s.maxTilt}°</span>
              </label>
              <input
                id="tilt"
                type="range"
                min={15}
                max={60}
                step={1}
                value={s.maxTilt}
                disabled={!tilt}
                onChange={(e) => s.set({ maxTilt: Number(e.target.value) })}
              />
              <span className="small dim">
                {tilt
                  ? 'Tilts smaller than the dead zone are ignored. Tilting to max tilt gives full bank or pitch.'
                  : 'Dead zone and max tilt are for the tilt controller.'}
              </span>
            </div>
            <label htmlFor="inv" className="check-row">
              <span className="stack-2">
                <span className="field-label">Invert pitch</span>
                <span className="small dim">
                  {tilt
                    ? s.invertPitch
                      ? 'Tilting the front down pulls the nose up'
                      : 'Tilting the front up pulls the nose up'
                    : s.invertPitch
                      ? 'W / ↑ pulls the nose up'
                      : 'S / ↓ pulls the nose up, like a flight stick'}
                </span>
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
            {tilt && (
              <section className="card">
                <h2 className="label">CONTROLLER</h2>
                <div className="keys">
                  <span>
                    <b>Tilt</b> bank &amp; pitch
                  </span>
                  <span>
                    <b>Boost</b> hold to boost
                  </span>
                  <span>
                    <b>Start</b> tap to play
                  </span>
                  <span>
                    <b>Start</b> hold 1 s: this pose is level
                  </span>
                </div>
              </section>
            )}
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
