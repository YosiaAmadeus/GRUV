import { MetadataRoute } from 'next';

// Bump when an icon changes: a new URL keeps a phone from reusing an old copy from its service worker or HTTP cache.
const ICON_VERSION = 2;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GRUV',
    short_name: 'GRUV',
    description: 'Zero-latency metronome and sequencer for drummers.',
    start_url: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#0b0e0e',
    icons: [
      {
        src: `/logo/icon-192.png?v=${ICON_VERSION}`,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `/logo/icon-512.png?v=${ICON_VERSION}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `/logo/icon-512-maskable.png?v=${ICON_VERSION}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}