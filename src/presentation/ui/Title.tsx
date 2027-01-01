'use client';

import { useGame } from '@/presentation/store/game';
import { isTiltSource } from '@/input/types';
import { useSettings } from '@/presentation/store/settings';
import { formatScore } from './format';
import { useInputBadge } from './InputBadge';

export function Title() {
  const startRun = useGame((s) => s.startRun);
  const openSettings = useGame((s) => s.openSettings);
  const openConnect = useGame((s) => s.openConnect);
  const tilt = useSettings((s) => isTiltSource(s.inputSource));
  const badge = useInputBadge();
  const highScores = useGame((s) => s.highScores);
  const best = highScores[0]?.score ?? 0;
  const bestStreak = highScores.reduce((m, h) => Math.max(m, h.bestStreak), 0);

  return (
    <>
      <section className="panel title-panel" aria-labelledby="title-heading">
        <span className="brand">FLIGHT SIMULATOR BY WISHVA</span>
        <div className="stack-12">
          <h1 id="title-heading" className="title-heading">
            Thread the rings.
          </h1>
          <p className="muted lead">Your plane never stops. Bank and pitch through every ring to build your streak.</p>
        </div>
        <nav aria-label="Main menu" className="stack-12">
          <button type="button" className="btn btn-primary" onClick={startRun}>
            Play <kbd>Enter</kbd>
          </button>
          <button type="button" className="btn btn-secondary between" onClick={openConnect}>
            {tilt ? 'Controller & calibration' : 'Connect controller'} <span className="tag">ESP32</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={openSettings}>
            Settings
          </button>
        </nav>
        <div className="title-bests">
          <div className="stack-2">
            <span className="label">BEST SCORE</span>
            <span className="num-30 amber">{formatScore(best)}</span>
          </div>
          <div className="stack-2 right">
            <span className="label">BEST STREAK</span>
            <span className="num-30">{bestStreak}</span>
          </div>
        </div>
      </section>
      <div className="chip input-chip">
        <span className={`dot ${badge.dot}`} aria-hidden="true" />
        Input: {badge.label}
      </div>
      <div className="hint-bar" aria-label="Controls">
        {tilt ? (
          <>
            <span>
              <b>Tilt</b> bank &amp; pitch
            </span>
            <span>
              <b>Start</b> play · hold to recalibrate
            </span>
            <span>
              <b>Boost</b> button
            </span>
          </>
        ) : (
          <>
            <span>
              <b>W / S</b> pitch
            </span>
            <span>
              <b>A / D</b> bank
            </span>
            <span>
              <b>Space</b> boost
            </span>
          </>
        )}
        <span>
          <b>Esc</b> pause
        </span>
      </div>
    </>
  );
}
