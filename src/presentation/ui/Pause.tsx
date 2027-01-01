'use client';

import { SCORE } from '@/game/config';
import { recalibrate, switchToKeyboard } from '@/presentation/controller';
import { useGame } from '@/presentation/store/game';
import { formatScore } from './format';

export function Pause() {
  const hud = useGame((s) => s.hud);
  const resume = useGame((s) => s.resume);
  const openSettings = useGame((s) => s.openSettings);
  const openConnect = useGame((s) => s.openConnect);
  const quitToTitle = useGame((s) => s.quitToTitle);
  const reason = useGame((s) => s.pauseReason);
  const lost = useGame((s) => s.controllerLost);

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

        {lost ? (
          <div className="notice notice-red" role="alert">
            <span className="field-label">Controller disconnected</span>
            <span className="small">Reconnect it, or switch to the keyboard to keep flying.</span>
            <div className="row-10">
              <button type="button" className="btn btn-primary" onClick={openConnect} autoFocus>
                Reconnect
              </button>
              <button type="button" className="btn btn-secondary" onClick={switchToKeyboard}>
                Use keyboard
              </button>
            </div>
          </div>
        ) : (
          reason === 'controller' && (
            <div className="notice notice-green" role="status">
              <span className="field-label">Controller reconnected</span>
              <span className="small">Press Start on the controller, or Resume.</span>
            </div>
          )
        )}

        <nav aria-label="Pause menu" className="stack-10">
          <button type="button" className="btn btn-primary" onClick={resume} disabled={lost} autoFocus={!lost}>
            Resume <kbd>Esc</kbd>
          </button>
          <button type="button" className="btn btn-secondary between" onClick={() => recalibrate()}>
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
