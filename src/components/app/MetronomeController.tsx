"use client";

import { useEffect } from "react";
import { getEngine } from "@/lib/audio/engine";
import { installBackButton } from "@/lib/backButton";
import { useInstall, type BeforeInstallPromptEvent } from "@/lib/store/install";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { usePractice } from "@/lib/store/practice";
import { useSettings } from "@/lib/store/settings";
import { toast } from "@/lib/store/toast";
import { useUi } from "@/lib/store/ui";
import { useAuthStatus } from "@/lib/useAuthStatus";

/**
 * Renders nothing. Lives in the root layout so the audio engine, keyboard shortcuts,
 * wake lock and data loading keep working across page navigation.
 */
export function MetronomeController() {
  const { status } = useAuthStatus();
  const playing = usePlayer((s) => s.playing);
  const practicing = usePractice((s) => s.playing);
  const stage = useUi((s) => s.stage);
  const wakeLock = useSettings((s) => s.wakeLock);
  const libraryStatus = useLibrary((s) => s.status);
  const setlists = useLibrary((s) => s.setlists);

  // Restore saved settings/player state, then push everything into the engine.
  useEffect(() => {
    useUi.getState().restoreStage(); // a refresh while on stage returns to stage (stopped: sound needs a tap)
    void Promise.resolve(useSettings.persist.rehydrate()).then(() => {
      void Promise.resolve(usePlayer.persist.rehydrate()).then(() => {
        const settings = useSettings.getState();
        const player = usePlayer.getState();
        if (!player.activeSetlistId) {
          // Free Tempo always starts from the user's defaults.
          player.setBpm(settings.defaultBpm);
          player.setTimeSignature(settings.defaultBeats, settings.defaultBeatUnit);
          player.setSubdivision(settings.defaultSubdivision);
          player.setCountIn(settings.defaultCountIn);
        }
        getEngine().setCountInBars(settings.countInBars);
        player.syncEngine();
      });
    });
  }, []);

  // The phone's Back button closes the Stage, and can't leave GRUV by accident: it takes two presses, and none while the
  // metronome plays. After the effect above, so it starts from the Stage as it was restored.
  useEffect(() => installBackButton(), []);

  // The count-in length lives in Settings but is played by the engine.
  useEffect(
    () =>
      useSettings.subscribe((s, prev) => {
        if (s.countInBars !== prev.countInBars) getEngine().setCountInBars(s.countInBars);
      }),
    [],
  );

  // Remember the browser's "install this app" offer, which arrives long before the Settings page is opened.
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault(); // keep it for our own Install button instead of the browser's mini-bar
      useInstall.getState().setPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => useInstall.getState().markInstalled();
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // Changing a default in Settings shows up right away in Free Tempo (never under a loaded song or while playing).
  useEffect(
    () =>
      useSettings.subscribe((s, prev) => {
        const p = usePlayer.getState();
        if (p.activeSetlistId || p.playing) return;
        if (s.defaultBpm !== prev.defaultBpm) p.setBpm(s.defaultBpm);
        if (s.defaultBeats !== prev.defaultBeats || s.defaultBeatUnit !== prev.defaultBeatUnit) p.setTimeSignature(s.defaultBeats, s.defaultBeatUnit);
        if (s.defaultSubdivision !== prev.defaultSubdivision) p.setSubdivision(s.defaultSubdivision);
        if (s.defaultCountIn !== prev.defaultCountIn) p.setCountIn(s.defaultCountIn);
      }),
    [],
  );

  useEffect(() => getEngine().subscribe((position) => usePlayer.setState({ position })), []);

  // The engine asks the player what to do when a song's chart has played to its end (next song, or stop), and the
  // player keeps the engine told about the spoken cues of the loaded song whenever the song, guide or settings change.
  useEffect(() => {
    const engine = getEngine();
    engine.setChartHandlers(
      () => usePlayer.getState().chartEnded(),
      () => usePlayer.getState().finished(),
    );
    const refresh = () => usePlayer.getState().refreshPlan();
    const unsubscribe = [usePlayer.subscribe(refresh), useSettings.subscribe(refresh), useLibrary.subscribe(refresh)];
    refresh();
    return () => {
      engine.setChartHandlers(null, null);
      unsubscribe.forEach((u) => u());
    };
  }, []);

  // NextAuth redirects failed sign-ins to /?error=...; say what happened, then clean the URL.
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("error");
    if (!code) return;
    toast.error(
      code === "AccessDenied"
        ? "This Google account isn't on the invite list for GRUV."
        : "Sign-in didn't work. Please try again.",
    );
    url.searchParams.delete("error");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  // Build the audio graph now (suspended) so count-in voices are loaded by the time of the first tap.
  useEffect(() => getEngine().prepare(), []);

  // Browsers only allow audio after a user gesture.
  useEffect(() => {
    const unlock = () => {
      getEngine().unlock();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Load setlists when signed in; clear everything private when signed out.
  useEffect(() => {
    if (status === "authenticated") {
      void useLibrary.getState().load();
    } else if (status === "unauthenticated") {
      useLibrary.getState().clear();
      if (usePlayer.getState().activeSetlistId) usePlayer.getState().exitSetlist();
    }
  }, [status]);

  // Keep the player pointing at things that still exist (after deletes or reloads).
  useEffect(() => {
    if (libraryStatus === "ready") usePlayer.getState().reconcile(setlists);
  }, [libraryStatus, setlists]);

  // Recover from an OS audio interruption when the app comes back to the foreground.
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) getEngine().resume();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Ask before a reload or tab close would cut the music (only while playing or on stage).
  useEffect(() => {
    if (!(playing || stage)) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // some browsers still need this to show the prompt
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [playing, stage]);

  // Keep the screen on while playing (the metronome, or a recording on the Practice page) or on stage.
  useEffect(() => {
    if (!wakeLock || !(playing || practicing || stage) || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        const s = await navigator.wakeLock.request("screen");
        if (cancelled) void s.release().catch(() => {});
        else sentinel = s;
      } catch {
        // denied or unsupported
      }
    };
    void acquire();
    // The browser releases the lock when the tab is hidden; take it again on return.
    const reacquire = () => {
      if (!document.hidden && (!sentinel || sentinel.released)) void acquire();
    };
    document.addEventListener("visibilitychange", reacquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", reacquire);
      void sentinel?.release().catch(() => {});
    };
  }, [wakeLock, playing, practicing, stage]);

  // Keyboard shortcuts: Space play/stop, M mute, Esc stop (or leave stage).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el) {
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) return;
        if (el.closest("dialog[open]")) return;
        // Space on a focused button/link must activate it, not toggle the metronome.
        if (e.code === "Space" && (tag === "BUTTON" || tag === "A" || el.getAttribute("role") === "switch")) return;
      }
      const player = usePlayer.getState();
      if (e.code === "Space") {
        e.preventDefault();
        player.togglePlay();
      } else if (e.key === "m" || e.key === "M") {
        player.toggleMute();
      } else if (e.key === "Escape") {
        if (player.playing) player.stop();
        else if (useUi.getState().stage) useUi.getState().setStage(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Stop the engine if the whole app unmounts (e.g. hot reload).
  useEffect(() => () => getEngine().stop(), []);

  return null;
}
