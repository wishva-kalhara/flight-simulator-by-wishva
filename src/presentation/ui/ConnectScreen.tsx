'use client';

import { useEffect, useRef, useState } from 'react';
import { tipDegrees, type Vec3 } from '@/input/mount';
import { mapTilt, wrapDegrees } from '@/input/serialProtocol';
import { blockedByHttps, CONTROLLER_HOST, HOTSPOT_NAME, servedByController } from '@/input/wifi';
import { chooseLink, recalibrate, resetAxes, saveAxes, syncControllerLost, switchToKeyboard } from '@/presentation/controller';
import { runtime } from '@/presentation/scene/runtime';
import { isLiveInfo, useController } from '@/presentation/store/controller';
import { useGame } from '@/presentation/store/game';
import { useSettings } from '@/presentation/store/settings';

type StepState = 'todo' | 'active' | 'done';

function Step({ n, state, title, children }: { n: number; state: StepState; title: string; children: React.ReactNode }) {
  return (
    <li className={`connect-step ${state}`}>
      <span className="step-badge" aria-hidden="true">
        {state === 'done' ? '✓' : n}
      </span>
      <div className="stack-10">
        <span className="field-label">{title}</span>
        {children}
      </div>
    </li>
  );
}

const fmt = (deg: number) => `${deg >= 0 ? '+' : '−'}${Math.abs(deg).toFixed(1)}°`;

/** The live tilt preview: a plane outline that leans and pitches with the controller, drawn every frame. */
function TiltPreview() {
  const plane = useRef<HTMLDivElement>(null);
  const rollText = useRef<HTMLSpanElement>(null);
  const pitchText = useRef<HTMLSpanElement>(null);
  const rollBar = useRef<HTMLDivElement>(null);
  const pitchBar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const c = runtime.controller;
      if (!c) return;
      const raw = c.raw();
      const live = c.isLive();
      const off = useController.getState().offsets ?? { roll: 0, pitch: 0 };
      const s = useSettings.getState();
      const roll = live ? wrapDegrees(raw.roll - off.roll) : 0;
      const pitch = live ? wrapDegrees(raw.pitch - off.pitch) : 0;
      const m = { deadZone: s.deadZone, maxTilt: s.maxTilt, sensitivity: s.sensitivity };
      const rollIn = live ? mapTilt(raw.roll, off.roll, m) : 0;
      const pitchIn = live ? mapTilt(raw.pitch, off.pitch, m) * (s.invertPitch ? -1 : 1) : 0;

      if (plane.current) plane.current.style.transform = `rotateX(${(-pitch).toFixed(1)}deg) rotateZ(${roll.toFixed(1)}deg)`;
      if (rollText.current) rollText.current.textContent = live ? fmt(roll) : '—';
      if (pitchText.current) pitchText.current.textContent = live ? fmt(pitch) : '—';
      const bar = (el: HTMLDivElement | null, v: number) => {
        if (!el) return;
        el.style.left = v >= 0 ? '50%' : `${50 + v * 50}%`;
        el.style.width = `${Math.abs(v) * 50}%`;
      };
      bar(rollBar.current, rollIn);
      bar(pitchBar.current, pitchIn);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      <div className="tilt-view" aria-hidden="true">
        <div className="tilt-plane" ref={plane}>
          <svg viewBox="0 0 200 120" width="220" height="132">
            <path d="M100 18 L112 58 L190 72 L190 80 L112 74 L106 98 L124 106 L124 112 L100 108 L76 112 L76 106 L94 98 L88 74 L10 80 L10 72 L88 58 Z" fill="#FFB627" />
          </svg>
        </div>
      </div>
      <div className="tilt-readouts">
        <div className="stack-6">
          <span className="label">ROLL (BANK)</span>
          <span className="num-30" ref={rollText}>
            —
          </span>
          <div className="axis-bar">
            <div className="axis-fill" ref={rollBar} />
          </div>
        </div>
        <div className="stack-6">
          <span className="label">PITCH</span>
          <span className="num-30" ref={pitchText}>
            —
          </span>
          <div className="axis-bar">
            <div className="axis-fill" ref={pitchBar} />
          </div>
        </div>
      </div>
      <span className="small dim">To level it again while flying, pause and press Recalibrate (or C).</span>
    </>
  );
}

/** Tip at least this far in step 2 of Set up axes (well past MIN_TIP_DEGREES, so the front is clear). */
const NOSE_TIP_DEGREES = 35;
/** Step 2 saves once the pose holds still for this many checks (100 ms apart). */
const STEADY_CHECKS = 5;

type AxisStep = 'idle' | 'level' | 'nose';

/**
 * Set up axes: for a sensor mounted on its side, upside down or turned in the case. The player holds
 * the controller level, then tips the nose down; the game works out which sensor axes are which.
 */
function AxisSetup({ live }: { live: boolean }) {
  const mount = useController((s) => s.mount);
  const [step, setStep] = useState<AxisStep>('idle');
  const [level, setLevel] = useState<Vec3 | null>(null);
  const [counting, setCounting] = useState(false);
  const [tip, setTip] = useState(0);
  const [hasUp, setHasUp] = useState(false);
  const [failed, setFailed] = useState(false);
  const steady = useRef(0);

  useEffect(() => {
    const timer = setInterval(() => {
      const c = runtime.controller;
      const now = c?.up() ?? null;
      setHasUp(now !== null);
      if (step !== 'nose' || !level) return;
      const held = c?.steadyUp() ?? null;
      if (!now || !held) return;
      const t = tipDegrees(held, level);
      setTip(t);
      steady.current = t >= NOSE_TIP_DEGREES && tipDegrees(now, held) < 2 ? steady.current + 1 : 0;
      if (steady.current >= STEADY_CHECKS) {
        steady.current = 0;
        if (saveAxes(level, held)) {
          setStep('idle');
          setLevel(null);
        } else {
          setFailed(true);
        }
      }
    }, 100);
    return () => clearInterval(timer);
  }, [step, level]);

  // Losing the signal part way through starts the setup again.
  useEffect(() => {
    if (!live && step !== 'idle') {
      setStep('idle');
      setLevel(null);
    }
  }, [live, step]);

  const cancel = () => {
    setStep('idle');
    setLevel(null);
    setCounting(false);
  };

  const saveLevel = () => {
    if (counting) return;
    setCounting(true);
    setTimeout(() => {
      setCounting(false);
      const up = runtime.controller?.steadyUp() ?? null;
      if (!up) return;
      setLevel(up);
      setTip(0);
      setFailed(false);
      steady.current = 0;
      setStep('nose');
    }, 1000);
  };

  if (step === 'level') {
    return (
      <div className="axis-setup stack-10" role="group" aria-label="Set up axes">
        <span className="small">
          <strong>1 of 2</strong> · Hold the controller level, the way you hold it to fly, then press Next.
        </span>
        <div className="row-10">
          <button type="button" className="btn btn-secondary" disabled={!live || counting} onClick={saveLevel}>
            {counting ? 'Keep still…' : 'Next'}
          </button>
          <button type="button" className="link-btn small" onClick={cancel}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (step === 'nose') {
    const progress = Math.min(1, tip / NOSE_TIP_DEGREES);
    return (
      <div className="axis-setup stack-10" role="group" aria-label="Set up axes">
        <span className="small">
          <strong>2 of 2</strong> · Tip the nose (front) down about 45° and hold it there. It saves by itself.
        </span>
        <div className="axis-bar" aria-hidden="true">
          <div className="axis-fill" style={{ left: 0, width: `${progress * 100}%` }} />
        </div>
        <span className="small dim" role="status">
          {failed
            ? 'That tipped sideways more than forward. Tip the front straight down.'
            : progress >= 1
              ? 'Hold still…'
              : `${Math.round(tip)}° of ${NOSE_TIP_DEGREES}°`}
        </span>
        <button type="button" className="link-btn small" onClick={cancel}>
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="stack-6">
      <div className="row-10">
        <button type="button" className="btn btn-secondary" disabled={!live || !hasUp} onClick={() => setStep('level')}>
          Set up axes
        </button>
        <span className="small dim">{mount ? 'Your own axes are in use.' : 'Sensor flat, X arrow to the front.'}</span>
      </div>
      <span className="small dim">
        {live && !hasUp
          ? 'Needs controller firmware 0.6 or newer.'
          : 'Sensor on its side, upside down or turned in the case? Set up axes so tilting feels right.'}
      </span>
      {mount && (
        <button type="button" className="link-btn small" onClick={resetAxes}>
          Reset axes to the default (then calibrate again)
        </button>
      )}
    </div>
  );
}

/** Phase 2: connect the ESP32 over USB or Wi-Fi, save the level pose, then fly. */
export function ConnectScreen() {
  const info = useController((s) => s.info);
  const source = useSettings((s) => s.inputSource);
  const [link, setLink] = useState<'serial' | 'wifi'>(() => runtime.controller?.id ?? (source === 'wifi' ? 'wifi' : 'serial'));
  const wifi = link === 'wifi';
  const offsets = useController((s) => s.offsets);
  const phase = useGame((s) => s.phase);
  const [calibratedNow, setCalibratedNow] = useState(false);
  const [counting, setCounting] = useState(false);
  const supported = wifi || (runtime.controller?.supported ?? false);
  const https = wifi && blockedByHttps();
  // This page came from the controller over its hotspot: the Wi-Fi is already joined.
  const hosted = servedByController();
  const connected = info.status === 'connected';
  const live = isLiveInfo(info);
  const calibrated = calibratedNow || offsets !== null;

  // Try a port this site was allowed to use before, so a returning player skips the picker.
  useEffect(() => {
    void runtime.controller?.reconnect();
  }, []);

  const close = () => useGame.getState().closeConnect();

  const calibrate = () => {
    if (!live || counting) return;
    setCounting(true);
    // A short wait so the press itself does not shake the saved pose.
    setTimeout(() => {
      setCounting(false);
      if (recalibrate()) setCalibratedNow(true);
    }, 1000);
  };

  const pickLink = (kind: 'serial' | 'wifi') => {
    if (kind === link) return;
    setLink(kind);
    setCalibratedNow(false);
    chooseLink(kind);
  };

  const fly = () => {
    useSettings.getState().set({ inputSource: link });
    if (runtime.controller) runtime.controller.autoReconnect = true;
    syncControllerLost();
    const g = useGame.getState();
    g.closeConnect();
    if (phase === 'title' || phase === 'results') g.startRun();
    else if (phase === 'paused') g.resume();
  };

  const keyboard = () => {
    switchToKeyboard();
    close();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return;
      if (e.code === 'Escape') close();
      else if (e.code === 'KeyC') calibrate();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const statusText = !supported
    ? 'This browser has no Web Serial.'
    : connected
      ? [`Connected · ${info.port ?? 'Serial port'}`, info.firmware && `fw ${info.firmware}`].filter(Boolean).join(' · ')
      : info.status === 'connecting'
        ? wifi
          ? 'Looking for the controller…'
          : 'Connecting…'
        : 'Not connected';
  const signalText = !connected
    ? null
    : info.signal === 'live'
      ? `${info.packetsPerSecond || '—'} packets/s`
      : info.signal === 'waiting'
        ? 'Waiting for data… the board calibrates its gyro for 2 s after a reset. Keep it still.'
        : wifi
          ? 'No data for a moment. The controller may be out of Wi-Fi range.'
          : 'No data for a moment. Check the cable, or press the board’s EN button.';
  const dotClass = live ? 'dot-green' : info.status === 'error' || (connected && info.signal === 'lost') ? 'dot-red' : connected ? 'dot-cyan' : 'dot-off';

  return (
    <div className="backdrop settings-backdrop">
      <section className="settings connect" role="dialog" aria-modal="true" aria-labelledby="connect-heading">
        <header className="settings-head">
          <h1 id="connect-heading" className="heading-32">
            Connect your controller
          </h1>
          <span className="small dim">Phase 2 · ESP32 + MPU6050 · {wifi ? 'Wi-Fi' : 'USB'}</span>
        </header>

        <div className="settings-grid">
          <ol className="connect-steps">
            <li className="connect-link">
              <span id="link-label" className="field-label">
                How is it connected?
              </span>
              <div role="group" aria-labelledby="link-label" className="segmented">
                <button type="button" aria-pressed={!wifi} className={wifi ? undefined : 'on'} onClick={() => pickLink('serial')}>
                  USB cable
                </button>
                <button type="button" aria-pressed={wifi} className={wifi ? 'on' : undefined} onClick={() => pickLink('wifi')}>
                  Wi-Fi
                </button>
              </div>
            </li>
            {wifi ? (
              hosted ? (
                <Step n={1} state="done" title="You are on the controller’s Wi-Fi">
                  <span className="small dim">This page came from the controller itself, so there is nothing to set up.</span>
                </Step>
              ) : (
                <Step n={1} state={connected ? 'done' : 'active'} title="Join the controller’s Wi-Fi">
                  <ol className="small dim setup-list">
                    <li>Switch the controller on.</li>
                    <li>
                      On this device, join the Wi-Fi network <strong>{HOTSPOT_NAME}</strong>. It has no
                      password.
                    </li>
                    <li>
                      The game then opens by itself. If it does not, go to <strong>http://{CONTROLLER_HOST}</strong>.
                    </li>
                  </ol>
                </Step>
              )
            ) : (
              <Step n={1} state={connected ? 'done' : 'active'} title="Plug the ESP32 into this computer">
                <span className="small dim">Use a USB data cable. A charge-only cable gives no port to choose.</span>
              </Step>
            )}
            <Step n={2} state={live ? 'done' : 'active'} title={wifi ? 'Connect to it' : 'Choose the serial port'}>
              <div className="row-10">
                {connected ? (
                  <button type="button" className="btn btn-secondary" onClick={() => runtime.controller?.disconnect()}>
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!supported || https || info.status === 'connecting'}
                    onClick={() => void runtime.controller?.connect()}
                  >
                    Connect
                  </button>
                )}
                <span className="status-line" role="status">
                  <span className={`dot ${dotClass}`} aria-hidden="true" />
                  {statusText}
                </span>
              </div>
              {signalText && <span className="small dim">{signalText}</span>}
              {info.error && <span className="small error-text">{info.error}</span>}
              {https && (
                <span className="small error-text">
                  This page is on https, and browsers block the plain ws:// link the controller uses. Open the game over http, or use USB.
                </span>
              )}
              <span className="small dim">
                {wifi
                  ? 'Stay on the controller’s Wi-Fi while you play. If this device says “no internet”, choose to stay connected.'
                  : supported
                    ? 'Works in Chrome and Edge (Web Serial). 115200 baud.'
                    : hosted
                      ? 'USB needs the game running on a computer (npm run dev) in Chrome or Edge. Here, choose Wi-Fi.'
                      : 'Open the game in Chrome or Edge on a computer to use a USB cable, or choose Wi-Fi.'}
              </span>
            </Step>
            <Step n={3} state={calibratedNow ? 'done' : live ? 'active' : 'todo'} title="Hold it level, then calibrate">
              <div className="row-10">
                <button type="button" className="btn btn-secondary" disabled={!live || counting} onClick={calibrate}>
                  {counting ? 'Keep still…' : 'Calibrate'} <kbd>C</kbd>
                </button>
                <span className="small dim">
                  {calibratedNow ? 'Neutral pose saved' : offsets ? 'A saved pose is in use. Calibrate again any time.' : 'Keep still for 1 second'}
                </span>
              </div>
              <button type="button" className="link-btn small" disabled={!live} onClick={() => void runtime.controller?.rezeroGyro()}>
                Drifting? Re-zero the gyro (keep it still for 2 s)
              </button>
              <AxisSetup live={live} />
            </Step>
          </ol>

          <section className="card tilt-card" aria-label="Live tilt preview">
            <div className="row-between">
              <h2 className="label">LIVE TILT PREVIEW</h2>
              <span className="small dim">{live ? `${info.packetsPerSecond || '—'} packets/s` : 'No signal'}</span>
            </div>
            <TiltPreview />
          </section>
        </div>

        <footer className="row-end">
          <button type="button" className="btn btn-secondary" onClick={keyboard}>
            Use keyboard instead
          </button>
          <button type="button" className="btn btn-primary" disabled={!live || !calibrated} onClick={fly}>
            Fly with controller
          </button>
        </footer>
      </section>
    </div>
  );
}
