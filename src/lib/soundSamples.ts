/**
 * Sample kits from the "Professional Metronomes for Ableton Live" pack, used as-is (original files, no processing).
 * Files: public/sounds/kits/<id>-high.wav (downbeat) and <id>-low.wav (other beats). `gain` matches their loudness to the synth kits.
 */
export const SAMPLE_KITS: { id: string; label: string; high: number; low: number }[] = [
  { id: "pk-synk", label: "Beep", high: 1.21, low: 1.02 },
  { id: "pk-clp1", label: "Clap", high: 0.99, low: 1.37 },
  { id: "pk-clp2", label: "Clap Trap", high: 1.19, low: 1.03 },
  { id: "pk-clav3", label: "Claves", high: 5.38, low: 4.55 },
  { id: "pk-cwbl", label: "Cowbell", high: 4.55, low: 4.62 },
  { id: "pk-cube", label: "Cubase", high: 0.98, low: 0.9 },
  { id: "pk-dm808", label: "Drum Kit 808", high: 1.26, low: 4.38 },
  { id: "pk-dmkt", label: "Drum Kit Standard", high: 1.01, low: 15.74 },
  { id: "pk-dstx", label: "Drumsticks", high: 0.99, low: 1.01 },
  { id: "pk-hh2", label: "Hi-Hat", high: 1.15, low: 1.05 },
  { id: "pk-rim2", label: "Jazz Rimshot", high: 1.07, low: 1.16 },
  { id: "pk-kick5", label: "Kick Acoustic Garage", high: 0.98, low: 0.98 },
  { id: "pk-mt-a", label: "MetroTimer A", high: 1.06, low: 1.65 },
  { id: "pk-fp-30", label: "Roland FP-30", high: 1.1, low: 1.11 },
  { id: "pk-dj-sr", label: "Serato Studio", high: 1.03, low: 1.11 },
  { id: "pk-shkr", label: "Shaker", high: 3.69, low: 4.32 },
];
