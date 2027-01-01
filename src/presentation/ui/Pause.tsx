'use client';

import { SCORE } from '@/game/config';
import { useGame } from '@/presentation/store/game';
import { formatScore } from './format';

export const RECALIBRATE_TOAST = 'Recalibrate is for the tilt controller (Phase 2). The keyboard needs no calibration.';

export function Pause() {
  const hud = useGame((s) => s.hud);
  const resume = useGame((s) => s.resume);
  const openSettings = useGame((s) => s.openSettings);
  const quitToTitle = useGame((s) => s.quitToTitle);
  const showToast = useGame((s) => s.showToast);

  return (
    <div className="backdrop">
      <section className="panel pause-panel" role="dialog" aria-modal="true" aria-labelledby="pause-heading">
        <div className="stack-6">
          <h1 id="pause-heading" className="heading-40">
            Paused
          </h1>
          <span className="muted">
            Score {formatScore(hud.score)} · ×{hud.multiplier} · {hud.misses} of {SCORE.maxMisses} misses
          </span>
        </div>
        <nav aria-label="Pause menu" className="stack-10">
          <button type="button" className="btn btn-primary" onClick={resume} autoFocus>
            Resume <kbd>Esc</kbd>
          </button>
          <button type="button" className="btn btn-secondary between" onClick={() => showToast(RECALIBRATE_TOAST)}>
            Recalibrate controller <span className="muted small">C</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={openSettings}>
            Settings
          </button>
          <button type="button" className="btn btn-secondary" onClick={quitToTitle}>
            Quit to title
          </button>
        </nav>
        <span className="small dim">The world is frozen. Your run is kept until you quit.</span>
      </section>
    </div>
  );
}
