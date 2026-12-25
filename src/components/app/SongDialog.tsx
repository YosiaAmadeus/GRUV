"use client";

import { useId, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import {
  MAX_BPM,
  MIN_BPM,
  TIME_SIGNATURES,
  coerceSubdivision,
  parseSig,
  sigLabel,
  subdivisionName,
  subdivisionsFor,
} from "@/lib/music";
import { usePlayer } from "@/lib/store/player";
import { PLAYING_SONG_LOCKED } from "@/lib/store/selectors";
import { useSettings } from "@/lib/store/settings";
import type { Track } from "@/lib/types";
import { LIMITS, parseTrackInput, type TrackInput } from "@/lib/validation";

interface FormState {
  title: string;
  bpm: string;
  sig: string;
  subdivision: number;
  countIn: boolean;
  /** Duration is two separate fields, so there is never any doubt which digits are minutes and which are seconds. */
  minutes: string;
  seconds: string;
}

function fromTrack(track: Track): FormState {
  const total = track.durationSec ?? 0;
  return {
    title: track.title,
    bpm: String(track.bpm),
    sig: sigLabel(track.timeSignature, track.beatUnit),
    subdivision: track.subdivision,
    countIn: track.countIn,
    minutes: total > 0 ? String(Math.floor(total / 60)) : "",
    seconds: total > 0 ? String(total % 60).padStart(2, "0") : "",
  };
}

/** Digits only, at most two, and never above `max`. A value that can't be right is simply not accepted. */
function digitsUpTo(raw: string, max: number): string | null {
  const digits = raw.replace(/\D/g, "").slice(0, 2);
  return digits === "" || Number(digits) <= max ? digits : null;
}

function fromDefaults(): FormState {
  const d = useSettings.getState();
  return {
    title: "",
    bpm: String(d.defaultBpm),
    sig: sigLabel(d.defaultBeats, d.defaultBeatUnit),
    subdivision: coerceSubdivision(d.defaultSubdivision, d.defaultBeatUnit),
    countIn: d.defaultCountIn,
    minutes: "",
    seconds: "",
  };
}

function fromPlayer(base: FormState): FormState {
  const p = usePlayer.getState();
  return { ...base, bpm: String(p.bpm), sig: sigLabel(p.beats, p.beatUnit), subdivision: p.subdivision, countIn: p.countIn };
}

/** Add or edit a song. Pass `track` to edit; omit it to add. The form resets each time it opens. */
export function SongDialog({
  open,
  onClose,
  track,
  prefillFromPlayer = false,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  track?: Track | null;
  /** For a new song: start from the metronome's current tempo, meter, subdivision and count-in. */
  prefillFromPlayer?: boolean;
  onSubmit: (input: TrackInput) => Promise<boolean>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={track ? "Edit song" : "Add song"} className="max-w-lg">
      {/* Mounted only while open, so state starts fresh from `track` every time. */}
      {open && <SongForm key={track?.id ?? "new"} track={track ?? null} prefillFromPlayer={prefillFromPlayer} onClose={onClose} onSubmit={onSubmit} />}
    </Dialog>
  );
}

function SongForm({
  track,
  prefillFromPlayer,
  onClose,
  onSubmit,
}: {
  track: Track | null;
  prefillFromPlayer: boolean;
  onClose: () => void;
  onSubmit: (input: TrackInput) => Promise<boolean>;
}) {
  const uid = useId();
  const [form, setForm] = useState<FormState>(() => (track ? fromTrack(track) : prefillFromPlayer ? fromPlayer(fromDefaults()) : fromDefaults()));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The song can start playing while this is open (the setlist moves on to it by itself), and then it can't be saved until it stops.
  const locked = usePlayer((s) => !!track && s.playing && s.currentTrackId === track.id);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || locked) return;
    const sig = parseSig(form.sig);
    const totalSeconds = (Number(form.minutes) || 0) * 60 + (Number(form.seconds) || 0);
    const parsed = parseTrackInput({
      title: form.title,
      bpm: /^\d+$/.test(form.bpm.trim()) ? Number(form.bpm) : NaN,
      timeSignature: sig?.beats,
      beatUnit: sig?.unit,
      subdivision: form.subdivision,
      countIn: form.countIn,
      durationSec: totalSeconds > 0 ? totalSeconds : null,
    });
    if (!parsed.ok) return setError(parsed.error);
    setError(null);
    setSaving(true);
    const ok = await onSubmit(parsed.value);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="Title" htmlFor={`${uid}-title`}>
        <Input id={`${uid}-title`} autoFocus value={form.title} maxLength={LIMITS.titleMax} onChange={(e) => set("title", e.target.value)} placeholder="Song title" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label={`BPM (${MIN_BPM}–${MAX_BPM})`} htmlFor={`${uid}-bpm`}>
          <Input id={`${uid}-bpm`} inputMode="numeric" value={form.bpm} onChange={(e) => set("bpm", e.target.value.replace(/\D/g, "").slice(0, 3))} />
        </Field>
        <Field label="Time Signature" htmlFor={`${uid}-sig`}>
          <Select
            id={`${uid}-sig`}
            className="h-11"
            value={form.sig}
            onChange={(e) => {
              const next = parseSig(e.target.value);
              setForm((f) => {
                const subdivision = !next ? f.subdivision : coerceSubdivision(f.subdivision, next.unit);
                return { ...f, sig: e.target.value, subdivision };
              });
            }}
          >
            {TIME_SIGNATURES.map((s) => (
              <option key={sigLabel(s.beats, s.unit)} value={sigLabel(s.beats, s.unit)}>
                {sigLabel(s.beats, s.unit)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subdivision" htmlFor={`${uid}-sub`}>
          <Select id={`${uid}-sub`} className="h-11" value={form.subdivision} onChange={(e) => set("subdivision", Number(e.target.value))}>
            {subdivisionsFor(parseSig(form.sig)?.unit ?? 4).map((v) => (
              <option key={v} value={v}>
                {subdivisionName(v, parseSig(form.sig)?.unit ?? 4)}
              </option>
            ))}
          </Select>
        </Field>
        <div role="group" aria-labelledby={`${uid}-dur`} className="flex flex-col gap-1.5">
          <span id={`${uid}-dur`} className="eyebrow">
            Duration (optional)
          </span>
          {/* Minutes (0-60) and seconds (0-59) are separate, digit-only fields; a value that can't be right is never accepted. */}
          <div className="flex items-center gap-1.5">
            <Input
              aria-label="Minutes"
              inputMode="numeric"
              autoComplete="off"
              placeholder="min"
              maxLength={2}
              value={form.minutes}
              className="min-w-0 px-2 text-center"
              onChange={(e) => {
                const next = digitsUpTo(e.target.value, 60);
                if (next === null) return;
                // 60:00 is the longest song, so nothing can follow 60 minutes.
                setForm((f) => ({ ...f, minutes: next, seconds: Number(next) >= 60 ? "" : f.seconds }));
              }}
              onBlur={() => form.minutes !== "" && set("minutes", String(Number(form.minutes)))}
            />
            <span aria-hidden className="font-mono text-lg font-bold text-muted-foreground">
              :
            </span>
            <Input
              aria-label="Seconds"
              inputMode="numeric"
              autoComplete="off"
              placeholder="sec"
              maxLength={2}
              value={form.seconds}
              className="min-w-0 px-2 text-center"
              onChange={(e) => {
                const next = digitsUpTo(e.target.value, 59);
                if (next === null || (Number(form.minutes) >= 60 && Number(next) > 0)) return;
                set("seconds", next);
              }}
              onBlur={() => form.seconds.length === 1 && set("seconds", `0${form.seconds}`)}
            />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2.5">
        <label htmlFor={`${uid}-cue`} className="text-sm">
          <span className="block font-semibold">Count-in cue</span>
          <span className="text-xs text-muted-foreground">Spoken count-in before the click starts.</span>
        </label>
        <Switch id={`${uid}-cue`} checked={form.countIn} onCheckedChange={(v) => set("countIn", v)} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-stop">
          {error}
        </p>
      )}
      {locked && (
        <p role="status" className="text-sm font-semibold text-warning">
          {PLAYING_SONG_LOCKED}
        </p>
      )}

      <div className="flex gap-2 sm:justify-end">
        <Button variant="surface" size="lg" className="flex-1 sm:flex-none" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="lg" className="flex-1 sm:flex-none" disabled={saving || locked || !form.title.trim()}>
          {saving ? <LoaderCircle className="animate-spin" /> : track ? "Save" : "Add song"}
        </Button>
      </div>
    </form>
  );
}
