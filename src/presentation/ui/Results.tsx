'use client';

import { MAX_HIGH_SCORES } from '@/game/highscores';
import { useGame } from '@/presentation/store/game';
import { formatDate, formatDuration, formatScore } from './format';

export function Results() {
  const run = useGame((s) => s.lastRun);
  const highScores = useGame((s) => s.highScores);
  const startRun = useGame((s) => s.startRun);
  const quitToTitle = useGame((s) => s.quitToTitle);
  if (!run) return null;

  const reason = run.endReason === 'ground' ? 'You hit the ground' : 'Three rings missed';
  const rows = Array.from({ length: MAX_HIGH_SCORES }, (_, i) => highScores[i]);

  return (
    <div className="backdrop dark">
      <section className="panel results-panel" role="dialog" aria-modal="true" aria-labelledby="results-heading">
        <div className="row-between">
          <div className="stack-4">
            <h1 id="results-heading" className="heading-36">
              Game over
            </h1>
            <span className="muted">{reason}</span>
          </div>
          {run.rank === 0 && <span className="badge-best">New best!</span>}
        </div>

        <div className="results-grid">
          <div className="stack-20">
            <div className="stack-2">
              <span className="label">FINAL SCORE</span>
              <span className="num-72 amber">{formatScore(run.score)}</span>
            </div>
            <div className="stat-row">
              <div className="stat">
                <span className="small dim">Rings passed</span>
                <span className="num-28">{run.rings}</span>
              </div>
              <div className="stat">
                <span className="small dim">Best streak</span>
                <span className="num-28">{run.bestStreak}</span>
              </div>
              <div className="stat">
                <span className="small dim">Accuracy</span>
                <span className="num-28">{run.accuracy}%</span>
              </div>
            </div>
            <span className="small muted">
              {run.perfects} perfect {run.perfects === 1 ? 'pass' : 'passes'} · top multiplier ×{run.topMultiplier} ·{' '}
              {formatDuration(run.seconds)} airborne
            </span>
          </div>

          <div className="top5">
            <span className="label">TOP 5 · THIS BROWSER</span>
            <ol>
              {rows.map((h, i) => (
                <li key={i} className={i === run.rank ? 'mine' : undefined}>
                  <span>
                    {i + 1}
                    {h ? ` · ${i === run.rank ? 'You, just now' : formatDate(h.date)}` : ''}
                  </span>
                  <span className="grotesk">{h ? formatScore(h.score) : '—'}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="row-end">
          <button type="button" className="btn btn-secondary" onClick={quitToTitle}>
            Title
          </button>
          <button type="button" className="btn btn-primary" onClick={startRun}>
            Play again <kbd>Enter</kbd>
          </button>
        </div>
      </section>
    </div>
  );
}
