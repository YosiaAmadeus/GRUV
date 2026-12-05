"use client";

import { useId, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import {
  MAX_BPM,
  MIN_BPM,
  TIME_SIGNATURES,
  formatDuration,
  parseDuration,
  parseSig,
  sigLabel,
  coerceSubdivision,
  subdivisionName,
  subdivisionsFor,
} from "@/lib/music";
import { usePlayer } from "@/lib/store/player";
import { useSettings } from "@/lib/store/settings";
import type { Track } from "@/lib/types";
import { LIMITS, parseTrackInput, type TrackInput } from "@/lib/validation";

interface FormState {
  title: string;
  artist: string;
  bpm: string;
  sig: string;
  subdivision: number;
  countIn: boolean;
  duration: string;
  notes: string;
}

function fromTrack(track: Track): FormState {
  return {
    title: track.title,
    artist: track.artist ?? "",
    bpm: String(track.bpm),
    sig: sigLabel(track.timeSignature, track.beatUnit),
    subdivision: track.subdivision,
    countIn: track.countIn,
    duration: formatDuration(track.durationSec),
    notes: track.notes ?? "",
  };
}

function fromDefaults(): FormState {
  const d = useSettings.getState();
  return {
    title: "",
    artist: "",
    bpm: String(d.defaultBpm),
    sig: sigLabel(d.defaultBeats, d.defaultBeatUnit),
    subdivision: coerceSubdivision(d.defaultSubdivision, d.defaultBeatUnit),
    countIn: false,
    duration: "",
    notes: "",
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
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const sig = parseSig(form.sig);
    const duration = parseDuration(form.duration);
    if (Number.isNaN(duration)) return setError("Duration should look like 3:58 (or seconds).");
    const parsed = parseTrackInput({
      title: form.title,
      artist: form.artist,
      bpm: /^\d+$/.test(form.bpm.trim()) ? Number(form.bpm) : NaN,
      timeSignature: sig?.beats,
      beatUnit: sig?.unit,
      subdivision: form.subdivision,
      countIn: form.countIn,
      durationSec: duration,
      notes: form.notes,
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
      <Field label="Artist (optional)" htmlFor={`${uid}-artist`}>
        <Input id={`${uid}-artist`} value={form.artist} maxLength={LIMITS.artistMax} onChange={(e) => set("artist", e.target.value)} placeholder="Artist or band" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label={`BPM (${MIN_BPM}–${MAX_BPM})`} htmlFor={`${uid}-bpm`}>
          <Input id={`${uid}-bpm`} inputMode="numeric" value={form.bpm} onChange={(e) => set("bpm", e.target.value.replace(/\D/g, "").slice(0, 3))} />
        </Field>
        <Field label="Time Signature" htmlFor={`${uid}-sig`}>
          <Select id={`${uid}-sig`} className="h-11" value={form.sig}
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
        <Field label="Length (optional)" htmlFor={`${uid}-dur`}>
          <Input id={`${uid}-dur`} value={form.duration} onChange={(e) => set("duration", e.target.value)} placeholder="3:58" inputMode="numeric" />
        </Field>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2.5">
        <label htmlFor={`${uid}-cue`} className="text-sm">
          <span className="block font-semibold">Count-in cue</span>
          <span className="text-xs text-muted-foreground">Two spoken bars before the click starts.</span>
        </label>
        <Switch id={`${uid}-cue`} checked={form.countIn} onCheckedChange={(v) => set("countIn", v)} />
      </div>

      <Field label="Notes (optional)" htmlFor={`${uid}-notes`}>
        <Textarea id={`${uid}-notes`} value={form.notes} maxLength={LIMITS.notesMax} onChange={(e) => set("notes", e.target.value)} placeholder="Feel, dynamics, cues…" rows={3} />
      </Field>

      {error && (
        <p role="alert" className="text-sm text-stop">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" size="sm" onClick={() => setForm((f) => fromPlayer(f))} className="self-start sm:self-auto">
          Use current player settings
        </Button>
        <div className="flex gap-2">
          <Button variant="surface" size="lg" className="flex-1 sm:flex-none" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1 sm:flex-none" disabled={saving || !form.title.trim()}>
            {saving ? <LoaderCircle className="animate-spin" /> : track ? "Save" : "Add song"}
          </Button>
        </div>
      </div>
    </form>
  );
}
