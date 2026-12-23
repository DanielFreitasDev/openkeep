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

## Runtime findings (V3)

The provider delivered `Google_Sans_Text-400/500/700` and `Google_Sans-400` to the reference
(its process maps them from Play services' font cache) and serves the same families to
OpenKeep when each Play services certificate is passed as its own set. OpenKeep requests
them at launch (`Fonts.kt`, at most 1.5 s, off the main thread) and reads the descriptors for
that run only; the OFL Google Sans is the fallback.

Measured on screen at 1.0 font scale (glyph widths compared with renders of the provider
files):

|Element|Family|Weight|Size|Line metrics|
|---|---|---:|---:|---|
|Card title|Google Sans Text|500|16 sp|Font padding, natural pitch (65 px box at 2.625)|
|Card body and list rows|Google Sans Text|400|14 sp|First baseline 1.105 em, pitch 0.966 + 0.286 em, 0.381 em under the last line, each truncated to whole pixels (54 px single line)|
|Board section heading|Google Sans Text|500|12 sp|Tracking 0.00833 em|
|Card label chip|Google Sans Text|400|12 sp|Tracking 0.0333 em|
|Search hint|Google Sans Text|400|16 sp||
|Drawer rows and Labels heading|Google Sans Text|400|14 sp|Not the LabelLarge 500 the static chain suggests|
|Drawer Edit|Google Sans Text|400|12 sp||
|Drawer Create new label|Google Sans Text|500|12 sp||
|Section view title|Product Sans (bundled in the reference)|400|18 sp|OpenKeep: Google Sans 17.5 sp, same width|
|Editor title|Google Sans|400|24 sp||
|Editor body and checklist|Google Sans Text|400|16 sp||
|Sheet rows|Google Sans Text|400|16 sp|"Edited …" heading 500|
|Search headings and tiles|Google Sans Text|500|14 sp, 12 sp||
|Settings headings|Google Sans|500|24 sp||
|Settings rows|System sans-serif|400|16 sp|Hint 14 sp italic|

Residual: Product Sans is not served by the provider and is not redistributable, so section
titles use Google Sans; it matches the width but not every glyph shape.
