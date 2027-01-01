'use client';

import { useEffect } from 'react';
import { autopilot } from '@/game/autopilot';
import { nextRing } from '@/game/session';
import { KeyboardInput } from '@/input/keyboard';
import Scene from '@/presentation/scene/Scene';
import { runtime } from '@/presentation/scene/runtime';
import { useGame } from '@/presentation/store/game';
import { useSettings } from '@/presentation/store/settings';
import { Hud } from './Hud';
import { Pause, RECALIBRATE_TOAST } from './Pause';
import { Results } from './Results';
import { SettingsPanel } from './SettingsPanel';
import { sfx } from './sfx';
import { Title } from './Title';
import { Toast } from './Toast';

/** The whole game: the 3D scene with the screens on top of it. */
export default function Game() {
  const phase = useGame((s) => s.phase);
  const settingsOpen = useGame((s) => s.settingsOpen);

  // Keyboard flight input (the Phase 2 serial controller will plug in here too).
  useEffect(() => {
    const keyboard = new KeyboardInput({
      invertPitch: () => useSettings.getState().invertPitch,
      sensitivity: () => useSettings.getState().sensitivity,
    });
    void keyboard.connect();
    runtime.input = keyboard;
    if (process.env.NODE_ENV !== 'production') {
      // Dev-only handle for debugging from the browser console; not in the built game.
      (window as unknown as { __omni: unknown }).__omni = { runtime, useGame, keyboard, autopilot, nextRing };
    }
    useGame.getState().loadScores();
    return () => {
      keyboard.disconnect();
      runtime.input = null;
    };
  }, []);

  // Menu keys, and auto-pause when the window loses focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      sfx.unlock();
      if (e.repeat) return;
      const g = useGame.getState();
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (g.settingsOpen) {
          if (e.code === 'Escape') g.closeSettings();
        } else if (g.phase === 'playing') {
          g.pause();
        } else if (g.phase === 'paused') {
          g.resume();
        }
      } else if (e.code === 'KeyC' && (g.phase === 'playing' || g.phase === 'paused') && !g.settingsOpen) {
        g.showToast(RECALIBRATE_TOAST);
      }
    };
    const onPointer = () => sfx.unlock();
    const onHide = () => useGame.getState().pause();
    const onVisibility = () => {
      if (document.hidden) onHide();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('blur', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('blur', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <main className="game">
      <Scene />
      <div className="overlay">
        {phase === 'title' && !settingsOpen && <Title />}
        {(phase === 'playing' || phase === 'paused') && <Hud />}
        {phase === 'paused' && !settingsOpen && <Pause />}
        {phase === 'results' && <Results />}
        {settingsOpen && <SettingsPanel />}
        <Toast />
      </div>
    </main>
  );
}
