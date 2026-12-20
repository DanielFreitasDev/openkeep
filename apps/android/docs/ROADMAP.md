# Android work remaining

1. Finish physical-device validation, including camera, microphone, notifications, widgets, accessibility and battery. Use an authorized S24 Ultra when available.
2. Test convergence after outages and access changes. Cover interrupted drawing transfers, remote deletion, larger queues and permission revocation during sync.
3. Review outstanding actions and edge cases in the [coverage matrix](parity/MATRIX.md). Exercise remaining server integrations with configured test services.
4. Obtain a production test account or confirmation of access from the owner. Confirm the distribution key backup can be recovered from storage independent of the development machine.
5. Validate a clean install and upgrade of the complete signed candidate. Run PR-safe CI and the signed release flow. Confirm the release assets and deploy against a synthetic account. See [release operations](RELEASE.md).
