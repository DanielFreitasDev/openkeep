# Reference components, states and motion

The table links decoded layouts and methods to measurements declared in
the S24 Ultra APK export. All distances are dp unless marked sp, px, a
percentage or a time. Example pixel values use a 480 dpi display at 1.0 font
scale (3 px per dp). They are conversions for planning. Actual device bounds
and insets belong in the capture logs. The [static inventory](STATIC.md) covers
every packaged layout, including variants outside these principal flows.

## Board and navigation

|Component|Evidence|Declaration and behavior to verify|
|---|---|---|
|Chrome|`KeepAppThemeGM3`, `BrowseActivity`|Edge-to-edge opt-out false, status/navigation contrast enforcement false, light system-bar flags switch at night. Main activity requests adjustResize and supports multi-instance entry.|
|Search and account|`browse_search_bar_layout`, `KeepSearchBar`, `SelectedAccountDisc.OpenSearchBar`|4 outer horizontal margin, 48 × 48 menu (144 × 144 px), 8 horizontal and 4 vertical search margins, 56 minimum field height (168 px), navigation icon hidden inside search, account disc capped at 42 with 3 end padding.|
|View picker|`jan`, `browse_search_bar_menu`, `browse_classic_menu`|Grid, list and compact mode constants with filled and outlined variants. Search menu declares sorting. Classic menu contains label rename/delete and empty trash. Which branch opens depends on configuration.|
|Drawer|`DrawerLandingPageItemStyle`, `drawer_item_background`|320 width (960 px), landing rows 55 high with 28 side padding, 24 icons, 16 text margins. Highlight margin 12, radius 40.|
|Notes|`browse_classic_coordinatorlayout`, `browse_fragment`, `iyb.c`|Swipe-refresh, RecyclerView, app bar lift tied to notes. Default grid margins 4 start/end and 8 vertical. Item decoration adds half of the 8 card margin on each side and the full margin below.|
|Wider configurations|`values-sw600dp-w840dp`, `values-sw720dp`, `values-sw1000dp`|18 start, 10 end, 12 vertical in the first qualifier. Card margin 12 at sw720 and 22 at sw1000. The sw1000 vertical grid margin is 32. A bidirectional divider and alternate editor containers are packaged.|
|Section headings|`BrowseSectionHeaderStyle`|Top 12, bottom 8, start 16 and end 50. See [type roles](FONTS.md).|
|Card|`browse_index_list_note`, `iyu.n`, `iyu.k`|Minimum height 36, background minimum 64, incoming shared minimum 128. Interior padding 16, spacing 8. Default outline 1, activated 3. Elevation 0, activated/focused 6, dragged 8. Outlined card theme resolves medium radius 12.|
|Text clipping|`BrowseNoteBodyLayout.onMeasure`, `dispatchDraw`|Height-limited branch caps content at 184 (552 px) plus top/bottom padding. A separate overflow flag controls a bottom gradient spanning 60 (180 px).|
|Card checklist|`IndexListItemLayout.setChecked`, `browse_list_text_item`|11 sp check image span (33 px), 4 sp end margin, baseline-aligned row, indent 16. The checked state enables the strike-through paint flag.|
|Pin and metadata|`browse_note_pinned_icon`, `LabelStyle`, `jaa.f`|18 pin container with 15 icon and 4 top/end margins. Text can reserve 24 at the end. On sw1000 those 18 and 24 values become 24 and 30. Metadata chip height 20, circle 24, gap 4, line spacing 8, label padding 8 horizontal and 4 vertical.|
|Creation actions|`jhs.a` and `kox.aa`|Five Compose call sites in order for image, drawing, audio, list and text, each with label, drawable and content description. Four manifest shortcuts cover note, list, photo and audio.|
|Selection|`selection_context_menu`|16 actions include pin, reminders, color, labels, archive, restore, trash, permanent deletion, removal of a link annotation, copy, new window, send, Docs and Markdown. Availability depends on selected notes.|
|Filtering|`zero_search_*`, `jtz`|Default tile 88 wide, minimum height 92, icon minimum height 56, horizontal inset 8, bottom padding 24. Categories include reminders, lists, images, audio, drawings and URLs.|
|Empty, loading and errors|`browse_empty_view`, `browse_loading_spinner`, `browse_touch_layer_error`|Empty text centers with 14 side padding, 8 top, 16 drawable gap and a polite live region. A separate starter-notes Compose view starts hidden. The overlay resolves to black at alpha 0x99 with white text at 0xCC.|

## Editor and related surfaces

|Component|Evidence|Declaration and behavior to verify|
|---|---|---|
|Header and editor|`editor_menu_expressive`, `editor_toolbar`, `editor_title_view`, `jnk.s`|Pin, reminder, collaborator, archive and unarchive action layouts. Title minimum 48, top padding 12, start 20 and end 6. Conditional title margins 42 and 56.|
|Text and checklist|`note_content_layout`, `checkbox_item`, `EditorTextStyle`|48 grabber, minimum 48 checkbox with −8 start margin, 48 minimum text height and 48 delete button. Text padding 6 horizontal and 2 vertical. Indent 38, drag limit 30 and drag elevation 2. Edge scroll 2,000 dp/s within 56, viewport buffer factor 2.|
|Bottom and formatting bars|`editor_docked_toolbar`, `editor_docked_toolbar_default_controls`|72 height (216 px), 12 vertical padding. Add, background, formatting, undo, redo and action slots. Formatting uses 48 buttons with 24 icons and a 1 × 32 divider after H1, H2 and normal. Bold, italic, underline and clear scroll horizontally next to the dismiss control. Alternate toolbar controls also ship.|
|Keyboard and find|`BottomBarBehavior`, `jln`|A layout-dependent branch translates the bar below its height or measured inset. Another branch resets translation to zero. Find-in-note and default toolbar have separate restoration states. Floating toolbar height 80 and bottom clearance 24.|
|Palette and art|`editor_bs_color_panel`, `editor_bs_background_panel`, `ikd`, `ijw`|Palette inset 12 sides, 8 top and 16 bottom. Nine named art themes each reference a thumbnail, night asset and main drawable. The card and editor use matrix-based crop views.|
|Media and OCR|`EditorImagesLayout`, `editor_audio_player`, `gallery_menu`|Up to three images per row, spacing 4, multi-image radius 8, editor side padding 20. Audio chip 56 high with play, progress, duration and delete. Gallery menu declares draw, extracted text, copy, send and delete.|
|Drawing|`drawing_editor_fragment_low_latency`, `drawing_editor_menu`, `ink_bottom_tool_bar`|Ink icons 24, active diameter 32, inactive 20, menu 48, toolbar elevation 6, max width 410, landscape 360. Menu includes undo, redo, create, grid, text extraction, copy, send and delete.|
|Labels, archive, trash and links|`label_editor_*`, `browse_trash_banner`, `weblink_annotation_popup_menu`|Label entry minimum 56. Archive, unarchive, restore and purge are distinct actions. Link preview menu includes remove and copy URL. Separate trash and label layouts ship for larger landscapes.|
|Reminders and pickers|`DateTimePickerDialogThemeGM3Expressive`, `date_picker_dialog`, `material_timepicker`|Reminder dialog side padding 24, time panel vertical margin 10, drop-down minimum 48. Date and clock resources include landscape variants.|
|Sharing|`share_fragment_toolbar`, `share_editor`|Account row 48 with 16 side margin, dialog padding 24, avatar 24, title height 56 or 64 for Web, bottom padding 20. Pending-invitation banner starts hidden with 16 padding.|
|Settings|`SettingsHeaderStyle`, `SettingsDividerStyle`|24 top heading padding, 16 side padding, divider 1 high with 24 top and 16 bottom margin.|
|Widgets|`appwidget_info`, `quick_edit_widget_info`, `singlenotewidget_info`|Three providers. Collection minimum 180 × 110, quick actions 180 × 40, single note 210 × 210 with 110 × 110 resize floor and 4 × 3 target cells.|

## Color resolution

In the DEX, `ipd.X` selects `KeepAppThemeGM3`. `BrowseActivity.w` invokes
`qhc.b` before inflating `browse_activity`. The same helper appears on the
gallery, welcome, share receiver, secure drawing and widget configuration
paths. It checks platform support, including an API 31 floor and a conditional
vendor test, then applies `dynamicColorThemeOverlay`. API 31 resources route
through dynamic palettes. API 34 entries for the roles below point at Android
system colors. This establishes a code path. The active device palette, the
actual branch taken and the final composited pixels require runtime evidence.

|Role|Static light|Static night|API 34 overlay suffix before light/dark|
|---|---|---|---|
|Background|#FFFFFF|#131314|system_background|
|Surface|#FFFFFF|#131314|system_surface|
|Surface bright|#FFFFFF|#37393B|system_surface_bright|
|Container|#F0F4F9|#1E1F20|system_surface_container|
|Container high|#E9EEF6|#282A2C|system_surface_container_high|
|On surface|#1F1F1F|#E3E3E3|system_on_surface|
|On surface variant|#444746|#C4C7C5|system_on_surface_variant|
|Outline|#747775|#8E918F|system_outline|
|Outline variant|#C4C7C5|#747775|system_outline_variant|
|Primary|#0B57D0|#A8C7FA|system_primary|
|Primary container|#D3E3FD|#0842A0|system_primary_container|

`KeepSearchBar` and `KeepDockedToolbar` resolve to surface bright. The drawer
selection resolves to primary container. `iyu.n` uses outline variant for the
default note, the corresponding fill for a colored note and primary for
activation. The docked action selectors use on-surface at 0.10 alpha for
disabled controls. The checkbox text selector resolves to 0.38 for checked
and 0.12 for disabled. The default note uses surface. Named note fills have
fixed qualified resources, which also drive separate button and selection
palettes via `ikd`.

|Note|Day|Night|Button day|Button night|
|---|---|---|---|---|
|Coral|#FAAFA8|#77172E|#FDA49C|#8F4A54|
|Peach|#F39F76|#692B17|#FFB693|#8F4C37|
|Sand|#FFF8B8|#7C4A03|#EEE58C|#683D00|
|Mint|#E2F6D3|#264D3B|#C4EFAC|#006656|
|Sage|#B4DDD3|#0C625D|#83D5C5|#004F50|
|Fog|#D4E4ED|#256377|#E0F4FF|#004D61|
|Storm|#AECCDC|#284255|#BEE9FF|#004B6F|
|Dusk|#D3BFDB|#472E5B|#F4D8FF|#583A6F|
|Blossom|#F6E2DD|#6C394F|#FFEDE8|#8B4B66|
|Clay|#E9E3D4|#4B443A|#DFDACC|#6E5D40|
|Chalk|#EFEFF1|#232427|#D7DADF|#3E4758|

## Motion and open checks

The base has 41 animation IDs with two additional RTL files, 34 animator IDs,
25 interpolators, 2 transitions and 4 raw JSON animation files. `jrt.N`
conditionally sets a fragment slide pair. Entry translates 8% of height to
zero over 350 ms, with a 200 ms opacity ramp, both quintic deceleration.
Exit translates to 8% over 250 ms with quintic acceleration and fades linearly
for 150 ms after 100 ms. The editor call passes the slide flag as false.
`jln.dm` has another conditional path for a fade and start-edge slide, both
using the platform short animation duration. An editor replacing another
editor skips the fade in that branch. These durations cannot be assigned to
every card transition.

The Material checkbox animated selectors contain 150 ms scale and 50 ms fill
alpha animators. The reference enables back callbacks in its manifest. Full
gesture timelines, haptic patterns, predictive-back progress, scroll decay,
overscroll, animated check marks, live announcement order, IME insets, frame
timing, notification delivery and launcher resizing need paired runtime
tests. The screen list also includes gated setup, secure note, account,
retail, survey, AI, link resolution, extra-window and sharing flows. Runtime
availability for these entries is unresolved. OpenKeep server selection,
sign-in and account isolation have separate acceptance checks.
