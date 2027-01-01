'use client';

import dynamic from 'next/dynamic';

/** WebGL and the keyboard only exist in the browser, so the game is never rendered on the server. */
const Game = dynamic(() => import('./Game'), {
  ssr: false,
  loading: () => (
    <div className="loading" role="status">
      <span className="brand">FLIGHT SIMULATOR BY WISHVA</span>
      <span className="muted">Loading…</span>
    </div>
  ),
});

export default function GameLoader() {
  return <Game />;
}
