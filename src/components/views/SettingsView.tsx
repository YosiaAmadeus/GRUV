"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { Check, Download, LoaderCircle, LogOut, Square, Trash2, Volume2 } from "lucide-react";
import { deleteMyAccount, getMyAccount } from "@/actions/account";
import { UserAvatar } from "@/components/app/AccountButton";
import { ChromeHint } from "@/components/app/InstallPrompt";
import { ConfirmDialog, PageHeader } from "@/components/app/PageBits";
import { SignInButton } from "@/components/app/SignInButton";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { getEngine } from "@/lib/audio/engine";
import {
  COUNT_IN_BARS,
  MAX_BPM,
  MIN_BPM,
  TIME_SIGNATURES,
  bpmTyping,
  clampBpm,
  isCountInBars,
  coerceSubdivision,
  formatBpm,
  parseBpm,
  parseSig,
  sigLabel,
  subdivisionName,
  subdivisionsFor,
  type Subdivision,
} from "@/lib/music";
import { isAndroidShortcutBrowser, isIosDevice, isStandalone, noopSubscribe, subscribeDisplayMode } from "@/lib/installEnv";
import { deleteRecording } from "@/lib/recordings";
import { useInstall } from "@/lib/store/install";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { useSettings } from "@/lib/store/settings";
import { toast } from "@/lib/store/toast";
import { useAuthStatus } from "@/lib/useAuthStatus";

function Row({ id, title, description, children }: { id: string; title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <label htmlFor={id} className="min-w-0 text-sm">
        <span className="block font-semibold">{title}</span>
        {description && <span className="text-muted-foreground">{description}</span>}
      </label>
      {children && <div className="shrink-0 sm:w-56">{children}</div>}
    </div>
  );
}

/** Tempo field that can be cleared and retyped; the value is applied (and kept within range) when you leave it or press Enter. */
function BpmField({ value, onCommit }: { value: number; onCommit: (bpm: number) => void }) {
  const [text, setText] = useState(formatBpm(value));
  const commit = () => {
    const typed = parseBpm(text);
    if (!Number.isFinite(typed)) return setText(formatBpm(value)); // nothing (or no number) typed: keep the current value
    const bpm = clampBpm(typed);
    setText(formatBpm(bpm));
    if (bpm !== value) onCommit(bpm);
  };
  return (
    <>
      <Input
        id="def-bpm"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(bpmTyping(e.target.value))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        aria-describedby="def-bpm-range"
      />
      <span id="def-bpm-range" className="sr-only">{`${MIN_BPM} to ${MAX_BPM}`}</span>
    </>
  );
}

/**
 * Sample count-in for the Settings page. `start(spoken)` (re)starts it, `stop()` cuts it off, and it also
 * stops by itself when it ends or when you leave the page.
 */
function useCountInPreview() {
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | null>(null);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const stop = () => {
    clear();
    getEngine().stopPreview();
    setPlaying(false);
  };
  const start = (spoken: boolean) => {
    clear();
    getEngine().stopPreview();
    const seconds = getEngine().previewCountIn(spoken);
    if (!seconds) return setPlaying(false);
    setPlaying(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setPlaying(false);
    }, seconds * 1000);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      getEngine().stopPreview();
    },
    [],
  );
  return { playing, start, stop };
}

/** "1 2 3 4", kept on one line. */
const COUNT = "1\u00a02\u00a03\u00a04";

/** What GRUV does, for Settings → About: only what is built. */
const ABOUT: { title: string; points: string[] }[] = [
  {
    title: "Setlists",
    points: [
      "Each song has its own tempo (decimals too, like 72.5) and time signature.",
      "When a song's chart ends, the metronome moves on to the next song in the set.",
      "Copy a song to another setlist, with its chart and notes.",
      "Copy or share a song's chart and bar notes as text, one line per section, or every song of a setlist at once.",
    ],
  },
  {
    title: "Charts and cues",
    points: [
      "Lay a song out in sections like Verse and Chorus, with a dynamic like All In, Drums In or Half Time, and pin a note to any bar.",
      `A voice counts you in (1 to 4 bars), naming the first section, and calls each next section two bars ahead: “Verse 2A, all in”, then “${COUNT}”. A section's cue can say only the name: “Break”, then “Chorus 1” and ${COUNT} over a one-bar Break.`,
    ],
  },
  {
    title: "On stage",
    points: [
      "The stage view shows where you are in the song and the note for the bar.",
      "The Back button takes two presses to leave GRUV, and does nothing while the metronome plays. The song that is playing can't be changed until you stop it.",
    ],
  },
  {
    title: "Practice",
    points: [
      "Add a song's recording: GRUV finds the beat on your device (nothing is uploaded), and the click follows the band, even as it speeds up or slows down. In a song recorded to a click, it stays on that click through accents and fills.",
      "Click not right? Use half or double speed, This is 1, Half a beat or Timing, or a steady tempo. Tap This is 1 in a quiet intro to start the click there.",
      "Only some clicks off, around a fill or a held chord? Fix clicks moves just those, onto the band's hits or by hand, and can take one out or add one.",
      `Mark the parts to jump to or loop, each counted in with its name. As the song plays into a part, its name comes two bars ahead, with or without the ${COUNT}. The marks can become the song's chart.`,
      "The recording stays on the device you added it on. The marks and fixes are saved with the song.",
    ],
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel divide-y divide-border px-4 sm:px-5">
      <h2 className="eyebrow py-3">{title}</h2>
      {children}
    </section>
  );
}

/** Who is signed in, since when, and the one place to sign out or delete the account. */
function AccountSection() {
  const { session, status } = useAuthStatus();
  const [since, setSince] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const setlists = useLibrary((s) => s.setlists);
  const libraryReady = useLibrary((s) => s.status === "ready");

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    getMyAccount()
      .then((res) => {
        if (!cancelled && res.ok) setSince(res.data.createdAt);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [status]);

  if (status === "loading") {
    return (
      <Section title="Account">
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="size-4 animate-spin" /> Loading your account…
        </div>
      </Section>
    );
  }

  if (!session) {
    return (
      <Section title="Account">
        {status === "stalled" ? (
          <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">Couldn&apos;t check your sign-in. Check your connection and reload.</p>
            <Button onClick={() => window.location.reload()}>Reload</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 py-4">
            <p className="text-sm text-muted-foreground">You&apos;re not signed in. Sign up or sign in to keep your setlists.</p>
            <SignInButton />
          </div>
        )}
      </Section>
    );
  }

  const name = session.user?.name ?? session.user?.email ?? "Account";
  const email = session.user?.email;
  const sinceText = since ? new Date(since).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : null;
  return (
    <Section title="Account">
      <div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar image={session.user?.image} name={name} className="size-12 text-lg" />
          <div className="min-w-0">
            <div className="truncate font-semibold">{name}</div>
            {email && email !== name && <div className="truncate text-sm text-muted-foreground">{email}</div>}
            <div className="min-h-4 text-xs text-muted-foreground">{sinceText ? `Member since ${sinceText}` : ""}</div>
          </div>
        </div>
        <Button variant="surface" onClick={() => signOut()}>
          <LogOut /> Sign out
        </Button>
      </div>
      <Row id="delete-account" title="Delete account" description="Deletes your account and everything in it, for good.">
        <Button id="delete-account" variant="surface" className="w-full text-stop" onClick={() => setConfirmDelete(true)}>
          <Trash2 /> Delete account
        </Button>
      </Row>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete your account?"
        description={
          <>
            Your account and everything in it will be deleted for good:{" "}
            {libraryReady ? `${setlistCount(setlists.length)} with ${songCount(setlists)}` : "your setlists and songs"}, their charts, bar
            notes and practice marks. The song recordings on this device go too. This can&apos;t be undone. Signing in again later starts a
            new, empty account.
          </>
        }
        confirmLabel="Delete account"
        busy={deleting}
        onClose={() => setConfirmDelete(false)}
        onConfirm={deleteAccount}
      />
    </Section>
  );

  async function deleteAccount() {
    if (deleting) return;
    setDeleting(true);
    if (usePlayer.getState().playing) usePlayer.getState().stop();
    const trackIds = useLibrary.getState().setlists.flatMap((s) => s.tracks.map((t) => t.id));
    const res = await deleteMyAccount();
    if (!res.ok) {
      setDeleting(false);
      return toast.error(res.error);
    }
    await Promise.all(trackIds.map((id) => deleteRecording(id).catch(() => {})));
    useLibrary.getState().clear();
    setConfirmDelete(false);
    setDeleting(false);
    toast.success("Your account was deleted");
    await signOut({ redirect: false });
  }
}

const setlistCount = (n: number) => `${n} setlist${n === 1 ? "" : "s"}`;
const songCount = (setlists: readonly { tracks: readonly unknown[] }[]) => {
  const n = setlists.reduce((sum, s) => sum + s.tracks.length, 0);
  return `${n} song${n === 1 ? "" : "s"}`;
};

// ----- install as an app


/** Offers to install the app, or says it already is. The text adapts to what this browser can do. */
function InstallRow() {
  const promptEvent = useInstall((s) => s.promptEvent);
  const installedNow = useInstall((s) => s.installed);
  const install = useInstall((s) => s.install);
  const standalone = useSyncExternalStore(subscribeDisplayMode, isStandalone, () => false);
  const ios = useSyncExternalStore(noopSubscribe, isIosDevice, () => false);
  const shortcutBrowser = useSyncExternalStore(noopSubscribe, isAndroidShortcutBrowser, () => false);

  if (standalone || installedNow) {
    return (
      <Row id="install-app" title="Install app" description={standalone ? "Installed on this device. You're using the app." : "Installed on this device. Open it from your apps."}>
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
          <Check className="size-4" /> Installed
        </span>
      </Row>
    );
  }
  // The browser only sends its install offer when the app is not installed yet. When it didn't (already installed in
  // an earlier visit, or a browser without the offer), the button explains what to do instead.
  const onInstall = () => {
    if (promptEvent) return void install();
    toast.info(
      ios
        ? "Tap Share, then Add to Home Screen."
        : shortcutBrowser
          ? "Use this browser's menu and choose Add to Home screen, or install GRUV from Chrome for the full app."
          : "If GRUV is already installed, open it from your apps. Otherwise use your browser's menu and choose Install app.",
    );
  };
  // One block, so the Section's divider doesn't split the row from its hint.
  return (
    <div>
      <Row id="install-app" title="Install app" description="Add GRUV to your device for a full-screen app without the browser bar.">
        <Button id="install-app" onClick={onInstall}>
          <Download /> Install
        </Button>
      </Row>
      {shortcutBrowser && (
        <div className="pb-4">
          <ChromeHint />
        </div>
      )}
    </div>
  );
}

export function SettingsView() {
  const s = useSettings();
  const preview = useCountInPreview();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-5 md:px-8 md:py-8">
      <PageHeader eyebrow="Preferences" title="Settings" description="Saved on this device." />

      <AccountSection />

      <Section title="Defaults">
        <Row id="def-bpm" title="Starting tempo" description="Free Tempo starts here, and new songs start from it.">
          <BpmField key={s.defaultBpm} value={s.defaultBpm} onCommit={(bpm) => s.update({ defaultBpm: bpm })} />
        </Row>
        <Row id="def-sig" title="Time Signature">
          <Select
            id="def-sig"
            className="h-11"
            value={sigLabel(s.defaultBeats, s.defaultBeatUnit)}
            onChange={(e) => {
              const sig = parseSig(e.target.value);
              if (sig) {
                const subdivision = coerceSubdivision(s.defaultSubdivision, sig.unit);
                s.update({ defaultBeats: sig.beats, defaultBeatUnit: sig.unit, defaultSubdivision: subdivision });
              }
            }}
          >
            {TIME_SIGNATURES.map((t) => (
              <option key={sigLabel(t.beats, t.unit)} value={sigLabel(t.beats, t.unit)}>
                {sigLabel(t.beats, t.unit)}
              </option>
            ))}
          </Select>
        </Row>
        <Row id="def-sub" title="Subdivision">
          <Select id="def-sub" className="h-11" value={s.defaultSubdivision} onChange={(e) => s.update({ defaultSubdivision: Number(e.target.value) as Subdivision })}>
            {subdivisionsFor(s.defaultBeatUnit).map((v) => (
              <option key={v} value={v}>
                {subdivisionName(v, s.defaultBeatUnit)}
              </option>
            ))}
          </Select>
        </Row>
      </Section>

      <Section title="Count-in">
        <Row
          id="def-cue"
          title="Count-in cue"
          description="Counts you in out loud before the click, and in a song with a chart, calls out each section just before it comes. Off: no counting, just the click. Free Tempo and new songs start with this."
        >
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <Button
              variant="surface"
              size="sm"
              aria-label={preview.playing ? "Stop the count-in preview" : "Play a preview of the count-in"}
              onClick={() => (preview.playing ? preview.stop() : preview.start(s.defaultCountIn))}
            >
              {preview.playing ? <Square className="fill-current" /> : <Volume2 />} {preview.playing ? "Stop" : "Preview"}
            </Button>
            {/* Flipping the switch while a preview plays restarts it in the new mode, so you hear the difference at once. */}
            <Switch
              id="def-cue"
              checked={s.defaultCountIn}
              onCheckedChange={(v) => {
                s.update({ defaultCountIn: v });
                if (preview.playing) preview.start(v);
              }}
            />
          </div>
        </Row>
        <Row
          id="count-bars"
          title="Count-in length"
          description="How many bars the count-in takes before the click starts, and in Practice after a tap on a mark. It opens with “Intro”, or with the first section of the song's chart, like “Verse 1, all in”; one bar just counts. The cue before each next section takes two bars either way."
        >
          <Select
            id="count-bars"
            className="h-11"
            value={s.countInBars}
            onChange={(e) => {
              const bars = Number(e.target.value);
              s.update({ countInBars: isCountInBars(bars) ? bars : 2 });
              if (preview.playing) preview.start(s.defaultCountIn); // hear the new length straight away
            }}
          >
            {COUNT_IN_BARS.map((n) => (
              <option key={n} value={n}>
                {n} bar{n === 1 ? "" : "s"}
              </option>
            ))}
          </Select>
        </Row>
      </Section>

      <Section title="Charts">
        <Row
          id="auto-advance"
          title="Next song after the last bar"
          description="When a song with a chart reaches its last bar, carry on with the next song in the setlist, with its own tempo and count-in. After the last song it stops. Off: the click keeps going."
        >
          <Switch id="auto-advance" checked={s.autoAdvance} onCheckedChange={(v) => s.update({ autoAdvance: v })} />
        </Row>
      </Section>

      <Section title="Stage mode">
        <Row id="stage-contrast" title="High contrast" description="Brighter secondary text on the stage screen.">
          <Switch id="stage-contrast" checked={s.stageHighContrast} onCheckedChange={(v) => s.update({ stageHighContrast: v })} />
        </Row>
        <Row id="stage-next" title="Show next song" description="Show the upcoming song and its tempo. Only when a setlist is loaded.">
          <Switch id="stage-next" checked={s.stageShowNext} onCheckedChange={(v) => s.update({ stageShowNext: v })} />
        </Row>
        <Row
          id="stage-hold"
          title="Hold to exit"
          description="Hold the Exit button for a second to leave the stage, so a stray touch can't. While a song plays, the phone's Back button doesn't leave the stage either."
        >
          <Switch id="stage-hold" checked={s.stageHoldToExit} onCheckedChange={(v) => s.update({ stageHoldToExit: v })} />
        </Row>
        <Row id="wake-lock" title="Keep screen awake" description="While the metronome or a recording plays, and on the stage screen.">
          <Switch id="wake-lock" checked={s.wakeLock} onCheckedChange={(v) => s.update({ wakeLock: v })} />
        </Row>
      </Section>

      <Section title="App">
        <InstallRow />
      </Section>

      <Section title="About">
        <div className="space-y-2 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-display text-lg font-semibold">GRUV</p>
            <p className="text-xs text-muted-foreground">Version {process.env.NEXT_PUBLIC_APP_VERSION}</p>
          </div>
          <p className="text-sm font-semibold">Stage-Ready Chart Sequencer</p>
          <p className="text-sm text-muted-foreground">A metronome and chart sequencer for drummers who play live sets.</p>
          {ABOUT.map((group) => (
            <div key={group.title} className="pt-2">
              <p className="text-sm font-semibold">{group.title}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {group.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Made by Yosia Amadeus ·{" "}
            <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
              Privacy Policy
            </Link>{" "}
            ·{" "}
            <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">
              Terms
            </Link>
          </p>
        </div>
      </Section>

      <div>
        <Button
          variant="surface"
          onClick={() => {
            s.reset();
            toast.info("Settings reset to defaults");
          }}
        >
          Reset to defaults
        </Button>
      </div>
    </div>
  );
}
