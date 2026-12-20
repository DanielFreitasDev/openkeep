# Native OpenKeep

Follow the repository root instructions. Work in this module for native changes. Keep Web V6 and production data outside Android testing.

- Use the existing REST and WebSocket contracts. Document any server extension separately.
- Keep the application ID and production signer stable. Debug has its own package suffix.
- Use synthetic accounts and keep raw captures, original APKs and signing material outside Git.
- Validate account isolation and replay if a change touches persistence, authentication or attachments.
- Update docs/PROGRESS.md and the parity inventory with observed results. Keep implementation and validation status separate.
