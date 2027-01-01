'use client';

import { SCORE } from '@/game/config';
import { runtime } from '@/presentation/scene/runtime';
import { useGame } from '@/presentation/store/game';
import { formatScore } from './format';
import { useInputBadge } from './InputBadge';
import { useSettings } from '@/presentation/store/settings';
import { isTiltSource } from '@/input/types';

const MissIcon = ({ used }: { used: boolean }) =>
  used ? (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FF6B6B" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
    </svg>
  ) : (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="2.5" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );

export function Hud() {
  const hud = useGame((s) => s.hud);
  const popup = useGame((s) => s.popup);
  const pause = useGame((s) => s.pause);
  const badge = useInputBadge();
  const tilt = useSettings((s) => isTiltSource(s.inputSource));

  const streakText =
    hud.ringsToNext > 0 ? `Streak ${hud.streak} · ${hud.ringsToNext} to ×${hud.multiplier + 1}` : `Streak ${hud.streak} · max multiplier`;
  const boostText =
    hud.boostState === 'ready' ? `${tilt ? 'Boost' : 'Space'} · ready` : hud.boostState === 'boosting' ? 'Boosting' : `Recharging · ${hud.boostSecondsLeft} s`;

  return (
    <>
      <div className="panel-sm hud-score">
        <span className="label">SCORE</span>
        <span className="num-44">{formatScore(hud.score)}</span>
        <div className="row-10">
          <span className="mult">×{hud.multiplier}</span>
          <span className="small light">{streakText}</span>
        </div>
      </div>

      <div className="hud-top-right">
        <div className="hud-box" role="img" aria-label={`Misses: ${hud.misses} of ${SCORE.maxMisses}`}>
          {Array.from({ length: SCORE.maxMisses }, (_, i) => (
            <MissIcon key={i} used={i < hud.misses} />
          ))}
        </div>
        <div className="hud-box strong">
          <span className={`dot ${badge.dot}`} aria-hidden="true" />
          {badge.label}
        </div>
        <button type="button" className="hud-box icon-btn" onClick={() => pause()} aria-label="Pause (Esc)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        </button>
      </div>

      <div
        className="marker"
        ref={(el) => {
          runtime.marker = el;
        }}
        aria-hidden="true"
      >
        <span
          className="marker-label"
          ref={(el) => {
            runtime.markerLabel = el;
          }}
        />
        <svg
          width="18"
          height="12"
          viewBox="0 0 18 12"
          ref={(el) => {
            runtime.markerArrow = el;
          }}
        >
          <path d="M1 1l8 9 8-9" fill="none" stroke="#FFC94D" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      {popup && (
        <div key={popup.id} className={`popup ${popup.kind}`} role="status">
          {popup.kind === 'pass' ? (
            <>
              <span className="popup-points">+{popup.points}</span>
              {popup.perfect && <span className="popup-tag">PERFECT</span>}
            </>
          ) : (
            <span className="popup-points miss">Missed</span>
          )}
        </div>
      )}

      <div className="panel-sm hud-speed">
        <span className="num-40">{hud.speedKmh}</span>
        <span className="muted">km/h · ×{hud.pace.toFixed(2)} pace</span>
      </div>

      <div className="panel-sm hud-boost">
        <div className="row-between">
          <span className="label">BOOST</span>
          <span className={`boost-state ${hud.boostState}`}>{boostText}</span>
        </div>
        <div className="meter" role="meter" aria-label="Boost" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hud.boost * 100)}>
          <div className={`meter-fill ${hud.boostState}`} style={{ width: `${Math.round(hud.boost * 100)}%` }} />
        </div>
      </div>
    </>
  );
}
