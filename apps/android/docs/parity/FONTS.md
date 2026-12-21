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

## OpenKeep comparison

The V2 Compose theme relied on platform defaults. OpenKeep commit
`749951b` includes an OFL Google Sans variable font. Its font tables report
version 14.000, 1,000 units per em, hhea ascent 966, descent −286 and line
gap 0. The axes are optical size 17–18, weight 400–700 and grade −50–200.
The Compose theme requests optical size 17 for smaller text and 18 for
headings, with explicit weights 400, 500 and 700. The native field selects
18 for titles and 17 for body text.

OpenKeep's optical-size choice is an approximation to the provider families.
Actual delivered files, fallback, line breaks, first and last baselines,
Android font padding, kerning and antialiasing still require a device
comparison with identical text, locale and font scale. The hhea values above
describe the files and cannot establish matching runtime font metrics.
See the [static evidence index](STATIC.md) for the per-style lookup.
