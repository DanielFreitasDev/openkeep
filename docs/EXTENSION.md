# Browser extension — Save to OpenKeep

A small Manifest V3 extension that saves the page you are reading, the text you selected on it, or an image from it, as a note in **your own** OpenKeep instance. It is OpenKeep's counterpart of Google Keep's Chrome extension. It lives in `apps/extension` and needs **no server changes**: it talks to the public REST API with a personal access token.

> **Status.** Built, tested and validated locally (Chromium). It is **not published** to the Chrome Web Store or Firefox Add-ons yet — see [Public distribution](#public-distribution-not-done-yet) for what the maintainer has to do. Firefox: the same code builds as a Firefox package that passes `web-ext lint`, but it has not been exercised inside a running Firefox.

## What it does

| Way to save | What you get |
| --- | --- |
| **Toolbar button** → popup | A note titled with the page title, the page address as a link, the selected text as a quote (you can untick it), optional text of your own, and optionally one of your existing labels. After saving, the popup shows **Open note**, a link to the note in your instance. |
| **Right-click** a selection → *Save selection to OpenKeep* | A note with the page title, the source link and the selection as a quote. A small notice appears in the corner of the page with an **Open note** link; the toolbar icon shows ✓ (or ! on failure) until the tab navigates. |
| **Right-click** an image → *Save image to OpenKeep* | A note with the page title and the source link (the same shape as a selection clip), and the **image uploaded as an attachment** of that note. The notice says *Image saved to OpenKeep.* If the picture's bytes cannot be had, the note is still saved, with the image's address as a second link, and the notice says so (see [Saving an image](#saving-an-image)). |
| **Right-click the toolbar icon** → *New blank note* | An empty note that is **not tied to the page**: no title, address or selection is filled in. A popup opens where you type a title and text (and pick a label), and the note is created **only when you press Save** (see [New blank note](#new-blank-note)). |
| **Keyboard shortcut** `Alt+Shift+K` | Saves the current page, with whatever is selected, without opening anything. Same notice as the context menu. `Alt+Shift+O` opens the popup. Change both at `chrome://extensions/shortcuts`. |

### Same features as Keep's Chrome extension, with OpenKeep's name

These three menu items are the ones Google Keep's Chrome extension offers ([Help Center article 3003125](https://support.google.com/keep/answer/3003125)). The only deliberate difference is the brand: where Keep says "Keep", the menus say **OpenKeep**. The English titles are:

| Context | Title here | Keep's title |
| --- | --- | --- |
| image | `Save image to OpenKeep` | `Save image to Keep` |
| selection | `Save selection to OpenKeep` | `Save selection to Keep` |
| toolbar icon (`action`) | `New blank note` | `New blank note` (pt-BR: *Nova nota em branco*) |

The extension's own text is English only (it has no locale files), so the pt-BR wording is not used.

A note looks like this in the instance:

```
Title:  A Field Guide to Lighthouses
Body:   https://example.com/lighthouses            ← a link
        Check the lens history                      ← your own text (optional)
        ┃ The Fresnel lens bends light into …       ← the selection (optional)
```

Limits follow the API: titles up to 999 characters, bodies up to 20,000 characters of text. A longer selection is cut with “…” and the popup says so. Text is always escaped, so a page cannot inject markup into a note.

### Saving an image

The extension needs the picture's bytes to attach it, and it gets them **without any extra permission**, in two tries:

1. The extension fetches the image address itself, with no cookies. This works for `data:` addresses, for servers that allow cross-origin reads, and, thanks to `activeTab` (granted by the right-click), for the page's own origin.
2. If that fails, a tiny function injected into the frame that shows the image (`scripting`, again under `activeTab`) fetches it with the page's own access. This covers `blob:` addresses and images that need the page's cookies.

The bytes are checked **by their content**, never by what the server claims: JPEG, PNG, GIF and WebP only, at most 10 MB (the server's `LIMITS.imageMaxBytes`; a unit test keeps them equal). An SVG, an AVIF, a huge file or a site that blocks both tries is not an upload. Then the note is **still saved**, with the page link, the image's address as a second link (only for `http(s)` addresses; a `data:` address *is* the image and would bloat the note), and a notice that reads, for example, *The image itself could not be saved (the website does not let the extension read it), so the note links to it instead.* If the note is created but the upload is then refused (storage quota, attachment limit), the notice says *The note was saved, but the image could not be attached: …*. Nothing fails silently.

### New blank note

*What* it does: a right-click on the toolbar icon (the `action` context) offers **New blank note**, which opens the extension's popup in a blank mode (`popup.html?blank=1`): empty title and note fields, the label picker, no page address, no selection.

*Why this way:* creating the note first and opening it for editing would leave an **empty note on the board** whenever someone changes their mind. The extension can only write through the REST API (it cannot open the web app's editor on a note that does not exist yet), so the least surprising behaviour is to **create nothing until the person saves**. Pressing Save with no title and no text is refused ("Write a title or some text first."), so an empty note cannot be made by accident either.

*How it opens:* where the browser can open the toolbar popup from code (`chrome.action.openPopup`, Chrome 127+, Firefox), the extension points the popup at the blank page **for that tab only**, opens it, and puts the normal popup back immediately, so a later click on the icon is the usual *Save to OpenKeep* popup. Where it cannot (older browsers, or no window to attach to), a small popup **window** shows the same page.

## Build it

Prerequisites are the repository's own (Node 24 and pnpm 11 through `mise`); no extra tool is needed.

```sh
pnpm install
pnpm --filter @openkeep/extension build
```

The build is part of `pnpm build` (Turborepo), so CI compiles it on every push. It writes, under `apps/extension/dist/`:

| Output | Use |
| --- | --- |
| `chromium/` | The unpacked extension for Chrome, Edge, Brave, Opera, Vivaldi… |
| `firefox/` | The unpacked extension for Firefox (background event page instead of a service worker, plus Firefox add-on settings) |
| `openkeep-clipper-<version>-chromium.zip`, `…-firefox.zip` | The packages a store takes |

The output is **reproducible**: same sources, same bytes (sorted entries, fixed timestamps, no minification beyond dead-code removal), which a store reviewer can verify by rebuilding. The version is the repository's release version (`scripts/set-version.mjs` keeps it in step).

## Install it unpacked (local validation)

**Chrome / Edge / Brave:** open `chrome://extensions` (`edge://extensions`), turn on **Developer mode**, **Load unpacked**, and choose `apps/extension/dist/chromium`. Pin the icon from the puzzle-piece menu if you want it on the toolbar. After a rebuild, press the extension's reload button.

**Firefox:** open `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on…**, and choose `apps/extension/dist/firefox/manifest.json`. A temporary add-on is removed when Firefox closes.

## Configure it

1. In OpenKeep, open the account menu → **API tokens**, create a token and copy the `okp_…` secret (it is shown once).
2. Open the extension's **options** (right-click the icon → *Options*, or `chrome://extensions` → *Details* → *Extension options*).
3. Enter the **instance address** (for example `https://keep.example.com`) and the **token**, then **Save and test connection**.

What happens on that click:

- The address is checked locally: `https://` required (plain `http://` only for `localhost`, private network addresses, `.local` names and single-label hosts such as `nas`), no username or password, no path.
- The browser asks **once** for permission to reach **that address only**. Decline and nothing is saved.
- The extension calls `GET /api/meta` (public: proves it is OpenKeep) and `GET /api/labels` (needs the token: proves the token works). Only if both succeed are the address and token stored.

**Disconnect** removes the token from the browser and revokes the permission. Pointing the extension at a new address revokes the old one's permission.

## Permissions, one by one

| Permission | Why |
| --- | --- |
| `activeTab` | Read the title, address and selected text of the tab **you just acted on** (button, menu item or shortcut), and show the notice in it. Nothing is read from tabs you did not act on, and no permission to see all your tabs is requested. |
| `scripting` | Run those tiny read/notice functions in that tab, and, only when you save an image the extension could not download itself, read that image inside the page. |
| `contextMenus` | The three items: *Save image to OpenKeep*, *Save selection to OpenKeep* and, on the toolbar icon, *New blank note*. |
| `storage` | Remember the address, the token and the last label in this browser (`storage.local`; never `sync`, so it is not copied to your browser account). |
| Optional host access (`https://*/*`, `http://*/*`) | Declared as **optional**: it grants nothing by itself. At save time on the options page the browser is asked for exactly **one** origin — your instance — and the extension can reach nothing else. Remove it any time from the extension's details page. |

No `tabs`, no `<all_urls>`, no content scripts. The extension talks to your instance, and, **only when you choose *Save image to OpenKeep***, it downloads that one image from the address the page shows it at (an ordinary request, no cookies, no token). *New blank note* adds no permission: `chrome.action.openPopup` and `setPopup` need none.

## Privacy

- **No telemetry**, no analytics, no crash reports, no remote code, no third-party service.
- The **token stays in the extension's storage** in your browser. It leaves only as the `Authorization` header of requests to your own instance.
- The extension sends the token **only to the configured origin**: every request URL is built from it (`src/lib/api.ts`), requests carry no cookies (`credentials: 'omit'`), and redirects are **not followed** (a redirect would carry the token to an address you did not choose). A test checks that no other address is baked into the bundle.
- The one other request it can make is the image download above, started by your *Save image* click, to the address of the image you clicked. It carries neither the token nor your cookies, and its bytes go only to your instance.
- It reads a page only when you ask it to save it.

## Troubleshooting

| You see | Likely cause and fix |
| --- | --- |
| “The address must start with https://” / “Use https://…” | Type the address as you open OpenKeep in the browser. Plain `http://` is only accepted on your own network. |
| “Access to … was not granted” | You dismissed the permission prompt. Save again and click **Allow**. |
| “Could not reach …” | Wrong address, instance down, no network, or an `https://` certificate the browser does not trust. Open the address in a tab to check. |
| “… did not answer in time” | The instance is reachable but slow or blocked (a proxy dropping the request). The limit is 15 seconds. |
| “… does not look like an OpenKeep instance” | The address answers, but not with OpenKeep's API: a wrong port, a landing page, or a proxy path. OpenKeep must be served from the root of its address. |
| “… redirects somewhere else” | The address redirects (for example `http://` → `https://`, or to `www.`). Enter the final address. |
| “The instance did not accept the token” | The token was revoked, expired or mistyped. Create a new one (account menu → **API tokens**) and paste it. |
| “The instance refused the request as cross-site” | The server only accepts the address it is configured with (`APP_URL`). Use exactly that address (same scheme, host and port). |
| “The browser no longer lets this extension reach …” | The host access was removed (extension details page). Open the options and save again. |
| “OpenKeep is not set up yet” | Do the [Configure](#configure-it) steps. |
| The note was saved but “the label could not be added” | The label was deleted in the meantime. The note is in OpenKeep; add a label there. |
| *Save image* says the note links to the image instead | The picture could not be attached: the site blocks other sites from reading it, it is larger than 10 MB, or it is not a JPEG, PNG, GIF or WebP. The note and the image link are saved; download the image and attach it in OpenKeep if you need the file. |
| *New blank note* opens a small window instead of the toolbar popup | The browser cannot open the toolbar popup from code (it needs Chrome 127+ or Firefox and a focused window). The window is the same blank form. |
| The right-click menu or shortcut does nothing visible | On pages the browser keeps extensions out of (`chrome://…`, the web store) the notice cannot be shown; the icon badge still tells you ✓ or !. Another extension may own the shortcut: check `chrome://extensions/shortcuts`. |

## How it talks to OpenKeep

All calls are from the extension itself (service worker and extension pages), server-to-server style, with `Authorization: Bearer okp_…`; nothing runs inside the instance's web page. There is **no CORS** involved (DECISIONS #8): with host permission, the browser lets extension code read the responses.

| Call | For |
| --- | --- |
| `GET /api/meta` | Is this OpenKeep? (public) |
| `GET /api/labels` | Token check and the label picker |
| `POST /api/notes` | Create the note (`type: "text"`, `title`, `bodyHtml`) |
| `PUT /api/notes/{id}/labels/{labelId}` | Attach the chosen label |
| `POST /api/notes/{id}/attachments` | Upload the image of *Save image* (multipart, field `file`; the same personal-token authentication as the calls above) |

Chrome marks these requests `Sec-Fetch-Site: none`, which the server's cross-site guard accepts. The link after saving is `<instance>/?note=<id>`, which opens the note's editor. The app rewrites that old-style address in place to Keep's `/#NOTE/<id>` (DECISIONS #64), so the extension needed no change.

## Tests

- **Unit** (`pnpm --filter @openkeep/extension test`, part of `pnpm test`): building the note (escaping, limits, truncation, non-web URLs), address and permission validation, error mapping (401, 403 cross-site, 404, 429, 5xx, network, timeout, redirect), the API client (token header, no cookies, origin pinning, label failures), the save flow, settings storage, the context-menu handlers (registration and contexts, saving an image with its attachment, the link fallback, the blank-note popup and its window fallback) and the shortcut handler, the image reader (type sniffing, the size ceiling, the page fallback), the multipart upload, the page notice, the manifest (minimal permissions, Chromium and Firefox variants), the zip writer and build reproducibility.
- **End to end** (`e2e/tests/extension.spec.ts`, Playwright project `extension`): a real Chromium loads the unpacked **test build**, is configured against the local dev instance with a token created through the API, and saves a selection, a whole page and an image (attachment included) from a local test page; the notes are then read back through the API (title, text, source link, label). It also covers the image fallback (an SVG and a missing file still give a note with the image link and a notice), the blank note (nothing is created until it is saved, and an empty save is refused), a wrong address, a site that is not OpenKeep, a bad and a revoked token, an offline instance, disconnecting, an accessibility scan (axe, WCAG 2.2 AA) and reflow at 320 px.

  ```sh
  # dev database up and migrated, API and web dev servers running (or let Playwright start them)
  pnpm --filter @openkeep/e2e exec playwright test extension --project=extension
  ```

  It is also part of a plain `pnpm test:e2e` (CI), and `--project=chromium` never runs it. What it **cannot** drive, and how that is covered:
  - *The browser's permission prompt.* The test build (`node apps/extension/scripts/build.mjs --e2e`, `dist-e2e/`) grants `localhost` and `127.0.0.1` up front, so the options page finds access already granted. Check the real prompt by hand once per release: save the options with a fresh address and see that the browser asks for **that address only**.
  - *The native context menu and the keyboard shortcut.* The test build exposes the handlers they call (`menuClick`, `imageClick`, `blankNoteClick`, `command`) and the list of registered menu items (`menus`); the tests invoke them. That the real menu shows the items on the right-click is a manual check: right-click an image, a selection and the toolbar icon once per release. The blank-note test cannot see the toolbar popup itself (headless Chromium has none), so it checks that the handler opened the popup or the window without creating a note, then drives `popup.html?blank=1` directly.

  The test build is never published: `dist-e2e/` is git-ignored, and a unit test asserts the release bundle contains no test hook.

## Public distribution (not done yet)

Everything above is **local validation**: loading an unpacked build you made yourself. Publishing for other people is a separate, manual job that needs the maintainer's accounts, and **has not been done**. Nothing in this repository publishes anything.

**Chrome Web Store** (also accepts Edge Add-ons with the same zip):
1. Register a developer account (one-time fee) and, ideally, a group publisher.
2. Run `pnpm --filter @openkeep/extension build` on the release tag and upload `openkeep-clipper-<version>-chromium.zip`. Each upload needs a higher `version` than the last, which the release version provides.
3. Fill in the listing: description, at least one 1280×800 screenshot (the popup, options page and notice), a 440×280 small promo tile, the icon (`apps/extension/icons`), category *Productivity*, and the **single purpose** (“save web pages and selections as notes in the user's own OpenKeep instance”).
4. Privacy tab: a public **privacy policy URL** (publish the *Privacy* section above as a page), the data-handling disclosure (authentication information is stored locally only; nothing is collected, sold or transferred), and a **justification for each permission** (use the table above, including why optional host access exists). State that no remote code is used.
5. Submit for review (a host-permission request can lengthen it).

**Firefox Add-ons (AMO):**
1. Create an account and submit `openkeep-clipper-<version>-firefox.zip` as *listed* (public) or *unlisted* (self-distributed, signed).
2. The code is bundled by esbuild, so AMO asks for the **source**: upload the repository archive and these instructions — Node 24, pnpm 11, `pnpm install --frozen-lockfile`, `pnpm --filter @openkeep/extension build`; the output is reproducible.
3. The add-on ID (`{3f6c1a3e-6a0b-4a3a-9f55-0c0d6c2f7a11}`, in `scripts/manifest.mjs`) becomes permanent once published. `data_collection_permissions` is already declared as `none`.
4. First run it in Firefox yourself: only `web-ext lint` has been run on this package.

**Before either store:** pick the support contact and privacy-policy hosting, take screenshots on the final UI, and decide whether to ship from this repository's releases (attach the zips to the GitHub release) or only through the stores.
