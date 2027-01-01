'use client';

import dynamic from 'next/dynamic';

/** WebGL and the keyboard only exist in the browser, so the game is never rendered on the server. */
const Game = dynamic(() => import('./Game'), {
  ssr: false,
  loading: () => (
    <div className="loading" role="status">
      <span className="brand">WISHVA'S FLIGHT SIMULATOR</span>
      <span className="muted">Loading…</span>
    </div>
  ),
});

export default function GameLoader() {
  return <Game />;
}
