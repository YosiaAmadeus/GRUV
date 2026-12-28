"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { signIn, signOut } from "next-auth/react";
import { Check, Download, LoaderCircle, LogIn, LogOut, Square, Volume2 } from "lucide-react";
import { getMyAccount } from "@/actions/account";
import { UserAvatar } from "@/components/app/AccountButton";
import { PageHeader } from "@/components/app/PageBits";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { getEngine } from "@/lib/audio/engine";
import {
  MAX_BPM,
  MIN_BPM,
  TIME_SIGNATURES,
  bpmTyping,
  clampBpm,
  coerceSubdivision,
  formatBpm,
  parseBpm,
  parseSig,
  sigLabel,
  subdivisionName,
  subdivisionsFor,
  type Subdivision,
} from "@/lib/music";
import { isIosDevice, isStandalone, noopSubscribe, subscribeDisplayMode } from "@/lib/installEnv";
import { useInstall } from "@/lib/store/install";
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel divide-y divide-border px-4 sm:px-5">
      <h2 className="eyebrow py-3">{title}</h2>
      {children}
    </section>
  );
}

/** Who is signed in, since when, and the one place to sign out. */
function AccountSection() {
  const { session, status } = useAuthStatus();
  const [since, setSince] = useState<string | null>(null);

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
        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {status === "stalled" ? "Couldn't check your sign-in. Check your connection and reload." : "You're not signed in. Sign in to keep your setlists."}
          </p>
          <Button onClick={() => (status === "stalled" ? window.location.reload() : signIn("google"))}>
            {status === "stalled" ? "Reload" : <><LogIn /> Sign in</>}
          </Button>
        </div>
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
    </Section>
  );
}

// ----- install as an app


/** Offers to install the app, or says it already is. The text adapts to what this browser can do. */
function InstallRow() {
  const promptEvent = useInstall((s) => s.promptEvent);
  const installedNow = useInstall((s) => s.installed);
  const install = useInstall((s) => s.install);
  const standalone = useSyncExternalStore(subscribeDisplayMode, isStandalone, () => false);
  const ios = useSyncExternalStore(noopSubscribe, isIosDevice, () => false);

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
        : "If GRUV is already installed, open it from your apps. Otherwise use your browser's menu and choose Install app.",
    );
  };
  return (
    <Row id="install-app" title="Install app" description="Add GRUV to your device for a full-screen app without the browser bar.">
      <Button id="install-app" onClick={onInstall}>
        <Download /> Install
      </Button>
    </Row>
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
          description="How many bars the cue takes before the click starts, and before each section of a chart. The count-in opens with the first section of the song's chart, like “Verse 1, all in”; in one bar, the count takes the beats left after it. With no chart, two bars open with “Intro” and one bar just counts."
        >
          <Select
            id="count-bars"
            className="h-11"
            value={s.countInBars}
            onChange={(e) => {
              s.update({ countInBars: Number(e.target.value) === 1 ? 1 : 2 });
              if (preview.playing) preview.start(s.defaultCountIn); // hear the new length straight away
            }}
          >
            <option value={1}>1 bar</option>
            <option value={2}>2 bars</option>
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
          <p className="text-sm text-muted-foreground">
            GRUV is a chart sequencer with a built-in metronome, made for drummers. Line up your songs in a setlist, give each its own tempo (decimals too, like 72.5) and time signature, and let the metronome follow the set from song to song, so you can focus on playing instead of tapping your phone. A song you play again can be copied to another setlist, chart and notes included. Lay out each song as sections like Verse and Chorus, give a section a dynamic like All In or Build Up, and pin a note to any bar, like &ldquo;Drum fill&rdquo;. The stage shows where you are and the note when the song gets there. With the count-in cue on, the count-in opens with the first section of the chart, so a song that starts with a verse is counted in with &ldquo;Verse&rdquo;, in two bars or in one. After that the metronome says each next section and its dynamic (&ldquo;Verse 2A, all in&rdquo;) two bars before it, then counts you in, and when a chart ends it can move straight on to the next song. The phone&apos;s Back button won&apos;t close GRUV by accident: it takes two presses, and while the metronome plays it won&apos;t close GRUV at all. The song that is playing, its chart included, can&apos;t be changed until you stop it.
          </p>
          <p className="text-sm text-muted-foreground">
            The Practice page plays a song&apos;s recording with the click on top. Add a recording and GRUV finds its beat right on your device
            (nothing is uploaded), and the click follows it. The tempo is read a few bars at a time, so hits, pushes, fills and loud or quiet parts don&apos;t move it, and loud
            offbeats (like an open hi-hat on every &ldquo;and&rdquo;) don&apos;t pull the click off the beat. When a live band speeds up or slows down, so does the click, right into a
            last chord that slows down; a song recorded to a click gets a perfectly even one, and a part with no beat keeps the tempo around it. The click starts where the
            beat does, so an intro played freely gets none. The band&apos;s last hit gets a click, even one pushed a little early, and the click goes on over the last chord, so it
            doesn&apos;t stop dead: up to the End of song mark when there is one, or else for two more bars. The tempo comes from the recording itself, not
            from the song&apos;s settings, and it is offered for the song: as it is when the recording keeps one tempo, or as its average when it moves. If the click runs at
            double or half the speed, or the accent falls on the wrong beat, a tap puts it right, or you can play against a steady tempo instead.
            Mark the parts you want to work on, from the song&apos;s chart or by tapping as you listen, and each mark lands on the beat (on the bar line, when a tap comes a beat off it; a part that
            doesn&apos;t come out in whole bars is shown, so a mark that is a beat off is easy to find). The
            marks can then become the song&apos;s chart for the Play page, each part as many bars as were counted along the recording. Play from
            the top or jump to a part, counted in (with its name) in time with the recording, or loop it; once a part is marked, the click comes in with
            the count-in into the first one, never before it. As the song plays on, each part&apos;s
            name and dynamic is said before it, as on the Play page. Turn the click off in a part that has no beat (the
            part after it is counted in, so the click never comes in unannounced). The recording stays on the device you added it on; the
            marks and the click&apos;s fixes are saved with the song. A song deleted on another device has its recording cleared here too.
          </p>
          <p className="text-xs text-muted-foreground">Made by Yosia Amadeus.</p>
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
