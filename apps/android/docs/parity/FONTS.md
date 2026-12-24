# Android V3 typography

The reference app resolves most text through theme attributes. The table
follows the light and night branches of `KeepAppThemeGM3` through
`Theme.GoogleMaterial3Expressive.DayNight.NoActionBar`, then resolves the
widget style, text appearance, family aliases and provider XML. Values are
declared sizes in sp and tracking in em. An empty line-height entry means
the inspected style chain supplies no explicit value.

|Element|Style or attribute|Requested family|Weight|Size|Line height|Tracking|
|---|---|---|---:|---:|---:|---:|
|Card title|`browse_note_title` → Subhead1|Google Sans Text|500|16||0|
|Card description|`IndexNoteDescriptionStyle` → Body2|Google Sans Text|400|14||0|
|Card list row|`IndexListItemTextStyle` → Body2|Google Sans Text|400|14||0|
|Board section|`BrowseSectionHeaderStyle` → Overline|Google Sans Text|500|12||0.00833333|
|Metadata label|`MetadataChipTextStyle` → Caption|Google Sans Text|400|12||0.00833333|
|Search field|`Material3.SearchBar` → BodyLarge|Google Sans Text|400|16|24|0|
|Empty state|`EmptyViewStyle` → Body2|Google Sans Text|400|14||0|
|Drawer label and label header|`DrawerTextStyle`, `DrawerLabelHeaderTextStyle` → LabelLarge|Google Sans Text|500|14|20|0|
|Editor title|`EditorTitleTextStyle` → Headline5 with a size override|Google Sans|400|24||0|
|Editor text and list item|`EditorTextStyle` → Body1|Google Sans Text|400|16||0|
|Settings heading|`SettingsHeaderStyle` → HeadlineSmallEmphasized|Google Sans|500|24|32|0|

The editor overrides the 22 sp Headline5 default with 24 sp. The title,
description and editor fields disable contextual alternates with
`fontFeatureSettings`. The card description sets simple line breaking and
end truncation. Its light alpha is 0.71 and night alpha is 1.0. The metadata
chip and search field use one line and end truncation. The card list style
declares three lines. DEX method `ize.q` also sets a line limit at runtime
from font metrics and available height in one branch. `jaa.f` switches the
title to a one-line end ellipsis in one mode and restores its original line
limit and ellipsis in another.

## Font sources

The four APK file lists contain one TTF and zero OTF files. The TTF is
Product Sans Regular in the base assets. FontTools reports 920 glyphs,
weight 400, 1,000 units per em, hhea ascent 960, descent −253, line gap 0,
GPOS and GSUB tables, and no variable axes. The DEX string for this file
occurs in the `ProductLockupView` constructor. The search bar layout
includes an `AnimatableProductLockupView`.

The base contains ten font-provider XML files, five default aliases, and a
qualified settings alias. The provider is `com.google.android.gms.fonts`.
The queries and system hints below are independent of successful delivery.

|Resource suffixes under `res/font/`|Provider query|System hint|
|---|---|---|
|`google_sans`, `google_sans_compat`|Google Sans|`google-sans`|
|`google_sans_medium`, `google_sans_medium_compat`|Google Sans:500|`google-sans-medium`|
|`google_sans_display`, `google_sans_display_compat`|Google Sans Display|Unspecified|
|`google_sans_text`, `google_sans_text_compat`|Google Sans Text|`google-sans-text`|
|`google_sans_text_medium_compat`|Google Sans Text:500|`google-sans-text-medium`|
|`google_sans_text_bold_compat`|Google Sans Text:700|`google-sans-text-bold`|

The default aliases select brand regular/medium and plain regular/medium/bold.
Styles outside this path also name `sans-serif` and `sans-serif-medium`.
Their concrete system fonts depend on the device. No Roboto binary is
bundled in these four APKs.

## The bundled fallback

Devices without the provider draw with the open-source Google Sans in
`app/src/main/res/font/google_sans.ttf` (SIL OFL 1.1, no reserved font name).
It has the provider's ascent and descent (966 and −286 per 1,000), but its
bounding box also has room for scripts with much taller letters: 1461 and
−989, where the provider's regular weight has 1105 and −381. A `TextView`
adds that room above its first line and below its last, so `yMax` and `yMin`
in the bundled file's `head` table carry the provider's numbers. Repeat that
after replacing the file:

```python
from fontTools.ttLib import TTFont

path = "app/src/main/res/font/google_sans.ttf"
font = TTFont(path, recalcBBoxes=False, recalcTimestamp=False)
font["head"].yMax, font["head"].yMin = 1105, -381
font.save(path)
```

## Runtime findings

The provider hands Keep `Google_Sans_Text-400/500/700` and `Google_Sans-400`: its process maps them
from the font cache of Play services. OpenKeep gets the same files when it passes each certificate
of Play services as a set of its own. It asks for them at launch (`Fonts.kt`), waits at most 1.5 s
off the main thread, and reads the descriptors for that run only. Without them it draws with the
bundled fallback.

These sizes make the same screens equal to the pixel on both apps, at font scale 1.0. A size in sp
is rounded to whole pixels, as Keep's text views do.

|Element|Family|Weight|Size|Tracking|
|---|---|---:|---:|---:|
|Card title|Google Sans Text|500|16 sp|0|
|Card text and list rows|Google Sans Text|400|14 sp|0|
|"+ 2 checked items" on a card|Google Sans Text|400|12 sp|0.00833 em|
|Labels, reminders and people on a card|Google Sans Text|400|12 sp|0.00833 em|
|Heading of a section ("Pinned", "Others")|Google Sans Text|500|12 sp|0.00833 em|
|Search field|Google Sans Text|400|16 sp|0|
|Search headings|Google Sans Text|500|14 sp|0|
|Search tiles|Google Sans Text|500|12 sp|0.00833 em|
|Title of a screen ("Archive", "Settings")|Google Sans|400|18 sp|0|
|Number of chosen notes|Google Sans|400|22 sp|0|
|Drawer rows|Google Sans Text|500|14 sp|0|
|Note title|Google Sans|400|24 sp|0|
|Note text and list items|Google Sans Text|400|16 sp|0|
|Sheet rows|Google Sans Text|400|16 sp|0|
|Title of a dialog|Google Sans|400|24 sp|0|
|Buttons of a dialog|Google Sans Text|500|14 sp|0|
|Settings headings|Google Sans|500|24 sp|0|

Two texts cannot be the same. Keep writes its own name with Product Sans, which it bundles and
nobody else may distribute. "OpenKeep" is set in Google Sans. The rows of Keep's settings and the
messages of a few platform dialogs use the font of the system, and so do ours.
