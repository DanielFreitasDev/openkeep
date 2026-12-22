# Android work remaining

1. Compare the remaining motion frame by frame: sheets and dialogs, checkbox, swipe to
   archive, drag reordering, overscroll and predictive back (see the V3 report).
2. Keyboard shortcuts for hardware keyboards, which the reference lists in its drawer.
3. Validate on a physical device with Play services (font provider, dynamic color from a
   real wallpaper, One UI system font in settings) and on one without them (OFL fallback).
4. Finish physical-device validation, including camera, microphone, notifications, widgets, accessibility and battery. Use an authorized S24 Ultra when available.
5. Test convergence after outages and access changes. Cover interrupted drawing transfers, remote deletion, larger queues and permission revocation during sync.
6. Review outstanding actions and edge cases in the [coverage matrix](parity/MATRIX.md). Exercise remaining server integrations with configured test services.
7. Obtain a production test account or confirmation of access from the owner. Confirm the distribution key backup can be recovered from storage independent of the development machine.
8. Validate a clean install and upgrade of the complete signed candidate. Run PR-safe CI and the signed release flow. Confirm the release assets and deploy against a synthetic account. See [release operations](RELEASE.md).
