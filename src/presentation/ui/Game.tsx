'use client';

import { useEffect } from 'react';
import { autopilot } from '@/game/autopilot';
import { nextRing } from '@/game/session';
import { combineInputs } from '@/input/combined';
import { isTiltSource } from '@/input/types';
import { KeyboardInput } from '@/input/keyboard';
import { createController, recalibrate } from '@/presentation/controller';
import Scene from '@/presentation/scene/Scene';
import { runtime } from '@/presentation/scene/runtime';
import { useController } from '@/presentation/store/controller';
import { useGame } from '@/presentation/store/game';
import { useSettings } from '@/presentation/store/settings';
import { ConnectScreen } from './ConnectScreen';
import { Hud } from './Hud';
import { Pause } from './Pause';
import { Results } from './Results';
import { SettingsPanel } from './SettingsPanel';
import { sfx } from './sfx';
import { Title } from './Title';
import { Toast } from './Toast';

/** The whole game: the 3D scene with the screens on top of it. */
export default function Game() {
  const phase = useGame((s) => s.phase);
  const settingsOpen = useGame((s) => s.settingsOpen);
  const connectOpen = useGame((s) => s.connectOpen);

  // Flight input: the keyboard, plus the ESP32 tilt controller when it is the chosen source.
  useEffect(() => {
    const keyboard = new KeyboardInput({
      invertPitch: () => useSettings.getState().invertPitch,
      sensitivity: () => useSettings.getState().sensitivity,
    });
    void keyboard.connect();
    const controller = createController();
    runtime.controller = controller;
    runtime.input = combineInputs(keyboard, controller, () => isTiltSource(useSettings.getState().inputSource));
    // A player who flew with the controller last time gets it back without the port picker (USB) or a click (Wi-Fi).
    if (isTiltSource(useSettings.getState().inputSource)) void controller.reconnect();
    if (process.env.NODE_ENV !== 'production') {
      // Dev-only handle for debugging from the browser console; not in the built game.
      (window as unknown as { __omni: unknown }).__omni = { runtime, useGame, useSettings, useController, keyboard, controller, autopilot, nextRing };
    }
    useGame.getState().loadScores();
    return () => {
      keyboard.disconnect();
      controller.dispose();
      runtime.input = null;
      runtime.controller = null;
    };
  }, []);

  // Menu keys, and auto-pause when the window loses focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      sfx.unlock();
      if (e.repeat) return;
      const g = useGame.getState();
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (g.connectOpen) {
          // The Connect screen handles its own keys.
        } else if (g.settingsOpen) {
          if (e.code === 'Escape') g.closeSettings();
        } else if (g.phase === 'playing') {
          g.pause();
        } else if (g.phase === 'paused') {
          g.resume();
        }
      } else if (e.code === 'KeyC' && (g.phase === 'playing' || g.phase === 'paused') && !g.settingsOpen && !g.connectOpen) {
        recalibrate();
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
        {phase === 'title' && !settingsOpen && !connectOpen && <Title />}
        {(phase === 'playing' || phase === 'paused') && <Hud />}
        {phase === 'paused' && !settingsOpen && !connectOpen && <Pause />}
        {phase === 'results' && !connectOpen && <Results />}
        {settingsOpen && <SettingsPanel />}
        {connectOpen && <ConnectScreen />}
        <Toast />
      </div>
    </main>
  );
}
