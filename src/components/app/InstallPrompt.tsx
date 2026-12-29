"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, ExternalLink } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { isAndroidShortcutBrowser, isIosDevice, isStandalone, noopSubscribe, openInChromeUrl, subscribeDisplayMode } from "@/lib/installEnv";
import { useInstall } from "@/lib/store/install";
import { usePlayer } from "@/lib/store/player";
import { useUi } from "@/lib/store/ui";

const SEEN_KEY = "gruv-install-offer-seen";

const hasSeen = () => {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
};
const markSeen = () => {
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    // private mode: the offer may show again on the next page load, which is harmless
  }
};

/** On Samsung Internet or Firefox for Android: install from Chrome instead, for the full app. */
export function ChromeHint() {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm">
      <p>
        For the best app on Android, install GRUV from <span className="font-semibold">Chrome</span>: open this page in Chrome, tap{" "}
        <span className="font-semibold">⋮</span>, then <span className="font-semibold">Install app</span>. This browser adds a plain shortcut instead,
        and it may darken GRUV&apos;s colors.
      </p>
      <a href={openInChromeUrl()} className={buttonClass("surface", "default", "self-start")}>
        <ExternalLink /> Open in Chrome
      </a>
    </div>
  );
}

/**
 * Our own "Install GRUV" offer, shown once each time the site is opened in a browser tab.
 * Never inside the installed app, never while playing or on stage. Settings keeps an Install row for later.
 */
export function InstallPrompt() {
  const promptEvent = useInstall((s) => s.promptEvent);
  const installedNow = useInstall((s) => s.installed);
  const install = useInstall((s) => s.install);
  const standalone = useSyncExternalStore(subscribeDisplayMode, isStandalone, () => true);
  const ios = useSyncExternalStore(noopSubscribe, isIosDevice, () => false);
  const shortcutBrowser = useSyncExternalStore(noopSubscribe, isAndroidShortcutBrowser, () => false);
  const playing = usePlayer((s) => s.playing);
  const stage = useUi((s) => s.stage);
  const [open, setOpen] = useState(false);

  const canOffer = !standalone && !installedNow && (!!promptEvent || ios || shortcutBrowser);

  useEffect(() => {
    if (!canOffer || playing || stage || hasSeen()) return;
    const timer = window.setTimeout(() => {
      markSeen();
      setOpen(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [canOffer, playing, stage]);

  // the offer is gone (installed from elsewhere, or the browser took the event back)
  const visible = open && canOffer;
  const close = () => setOpen(false);

  return (
    <Dialog
      open={visible}
      onClose={close}
      title="Install GRUV"
      description="Add GRUV to your device to open it like an app: full screen, no browser bar, and quick to launch."
    >
      <div className="flex flex-col gap-4">
        {shortcutBrowser ? (
          <ChromeHint />
        ) : promptEvent ? null : (
          <p className="rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm">
            On iPhone and iPad: tap <span className="font-semibold">Share</span>, then <span className="font-semibold">Add to Home Screen</span>.
          </p>
        )}
        <p className="text-sm text-muted-foreground">Changed your mind? You can always install later from Settings.</p>
        <div className="flex justify-end gap-2">
          <Button variant="surface" onClick={close}>
            Not now
          </Button>
          {promptEvent && (
            <Button
              onClick={() => {
                close();
                void install();
              }}
            >
              <Download /> Install
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
