"use client";

import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/PageBits";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { MAX_BPM, MIN_BPM, SOUND_KITS, TIME_SIGNATURES, clampBpm, coerceSubdivision, isSoundKit, parseSig, sigLabel, subdivisionName, subdivisionsFor, type Subdivision } from "@/lib/music";
import { usePlayer } from "@/lib/store/player";
import { useSettings } from "@/lib/store/settings";
import { toast } from "@/lib/store/toast";

function Row({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <label htmlFor={id} className="min-w-0 text-sm">
        <span className="block font-semibold">{title}</span>
        {description && <span className="text-muted-foreground">{description}</span>}
      </label>
      <div className="shrink-0 sm:w-56">{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel divide-y divide-border px-4 sm:px-5">
      <h2 className="eyebrow py-3">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsView() {
  const s = useSettings();
  const playing = usePlayer((p) => p.playing);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-5 md:px-8 md:py-8">
      <PageHeader eyebrow="Preferences" title="Settings" description="Saved on this device." />

      <Section title="Defaults">
        <Row id="def-bpm" title="Starting tempo" description="Used for Free Tempo and new songs.">
          <Input
            id="def-bpm"
            inputMode="numeric"
            value={s.defaultBpm}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, 3);
              if (digits) s.update({ defaultBpm: Number(digits) });
            }}
            onBlur={() => s.update({ defaultBpm: clampBpm(s.defaultBpm) })}
            aria-describedby="def-bpm-range"
          />
          <span id="def-bpm-range" className="sr-only">{`${MIN_BPM} to ${MAX_BPM}`}</span>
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
        <Row id="def-sound" title="Click sound" description={playing ? "Stop playback to change the live sound." : undefined}>
          <Select
            id="def-sound"
            className="h-11"
            value={s.defaultSound}
            onChange={(e) => {
              if (!isSoundKit(e.target.value)) return;
              s.update({ defaultSound: e.target.value });
              if (!playing) usePlayer.getState().setSound(e.target.value);
            }}
          >
            {SOUND_KITS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </Select>
        </Row>
      </Section>

      <Section title="Count-in">
        <Row id="cue-voice" title="Spoken count-in" description="Say “intro, 2, 1 2 3 4”. Off plays clicks only.">
          <Switch id="cue-voice" checked={s.countInVoice} onCheckedChange={(v) => s.update({ countInVoice: v })} />
        </Row>
      </Section>

      <Section title="Stage mode">
        <Row id="stage-contrast" title="High contrast" description="Brighter secondary text on the stage screen.">
          <Switch id="stage-contrast" checked={s.stageHighContrast} onCheckedChange={(v) => s.update({ stageHighContrast: v })} />
        </Row>
        <Row id="stage-next" title="Show next song" description="Display the upcoming song and its tempo.">
          <Switch id="stage-next" checked={s.stageShowNext} onCheckedChange={(v) => s.update({ stageShowNext: v })} />
        </Row>
        <Row id="wake-lock" title="Keep screen awake" description="While playing and on the stage screen.">
          <Switch id="wake-lock" checked={s.wakeLock} onCheckedChange={(v) => s.update({ wakeLock: v })} />
        </Row>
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
