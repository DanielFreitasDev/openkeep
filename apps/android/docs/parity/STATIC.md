# Android V3 reference audit

This study uses the four files from the Galaxy S24 Ultra export of Google Keep
5.26.501.02.90 (220688024). The APK manifest requires ABI and density splits.
It reports package `com.google.android.keep`, minimum SDK 32, target SDK 37 and
compile SDK 37. The runtime comparison has a separate evidence trail. A packaged
layout can be dormant, device-specific or selected by an experiment.

## Independent checks

All four byte lengths and SHA-256 values matched the export manifest. Android SDK
Build Tools 36.0.0 `apksigner verify --verbose --print-certs` reported successful
v3 and v3.1 verification and a verified SourceStamp on all four inputs. REA MCP
read each APK with `inspect_apk_signature`. The connected package inspector lacked
the JADX JAR setting. The local Java 21 run used the JADX API from the headless
0.8.0 JAR with digest
`4b9a01c23845c123c217840182d2b5f2c26a7ca20dec3d08810b310fc80a2372`.

|APK|Files|DEX class definitions|Resource identifiers in this APK|REA MCP view|
|---|---:|---:|---:|---|
|base|2,282|22,628|11,803|`ev_f4e4a30151fd5f6fd64db5f2f30735e403d98584dbea28195f441ab0f88d172a`|
|config.arm64_v8a|6|0|0|`ev_48c14f989af1de28f3b0832cffd401ec867b49b81b64bcfcaf28a0835d76b071`|
|config.pt|3|0|1,566|`ev_5cfb368c1301c5e070de55126e188cd15da7a0272a100ac4640e24014dab54fb`|
|config.xxhdpi|191|0|188|`ev_ddf6467ffcc333ee817182b47cba6ba7dd41189c19ea24ffe02218967ec47c76`|

APK Analyzer supplied file lists, compiled manifests and the defined DEX
package tree. The four DEX headers contain 8,868, 12,478, 681 and 601 class
definitions. Their sum agrees with the APK Analyzer defined-class rows.
The old matrix used a different class-counting convention. JADX with inner
classes sees 22,650 entries in the base, including generated resource classes.
The PT and density splits yield four and three generated `R` entries
respectively despite containing zero DEX files.

Apktool 2.12.1 decoded each input separately. AAPT2 dumped badging for all
four and resources for each APK carrying `resources.arsc`. The ARM64 split
contains the manifest, stamp digest and four native libraries for drawing,
path operations, graphics and crash handling. The absent resource table
explains its resource-dump error. Native library internals remain unexamined.

Joining resource tables by numeric ID and checking the type/name pairs gives
11,990 distinct identifiers. Every Portuguese ID is shared with the base.
There are 1,321 general Portuguese strings and one plural resource in
`values-pt`. The Portugal-specific qualifier carries 1,546 strings, 12 plural
resources and eight arrays. The base has 1,635 default strings, 12 plurals and
14 arrays. Brazilian device tests must check actual locale fallback. The
export has no dedicated Spanish split.

The density split contributes 187 drawable IDs and one override of
`Base.Widget.AppCompat.DrawerArrowToggle` under the hdpi qualifier. Its
file inventory includes 183 PNGs, one optimized PNG, one WebP and three
drawable XMLs. The file qualifiers include xhdpi, xxhdpi, RTL and anydpi.
The base supplies all six launcher mipmap densities.

## Code and resource linkage

The manifest contains 45 activities, ten activity aliases, 21 receivers,
19 services, seven providers, 21 permission requests and four feature
declarations. The resource table has 489 layout IDs. The decoded tree has
483 default layouts and 32 qualified files, covering 2,281 XML elements.
The 9 menus, 2,049 styles, 1,575 dimension IDs and 1,676 color IDs include
Android support libraries and account components.

A JADX instruction scan read 94,686 methods with code. Matching literal
integers to the joined table found 6,018 candidate references to 4,215 IDs,
including 414 drawable, 312 layout, 348 dimension and 184 color IDs.
Matching literal `@type/name` references in decoded XML found 9,626 unique
resource/file pairs. Literal matches require inspection of the consuming
instruction. Computed IDs, indirect references and Compose-generated paths
can escape this count. The instruction traversal reported zero reader
exceptions. The two initial source reconstruction passes reported 9 and 27
JADX errors and 190 and 599 warnings. Obfuscated method names and branches
below apply to this build only.

|Question|Static evidence|Runtime status|
|---|---|---|
|Board geometry and presentation|[Component inventory](COMPONENTS.md), `iyb.c`, `iyu.n`, `BrowseNoteBodyLayout.onMeasure`|Requires matching note and viewport|
|Account, editor and system typography|[Font inventory](FONTS.md), theme resolution and DEX asset string|Provider result and line metrics need device observation|
|Artwork and action glyphs|[Icon inventory](ICONS.md), isolated path raster comparisons|Device tints, controls and transitions remain separate checks|
|Theme and motion|[Component inventory](COMPONENTS.md), `qhc`, `jrt.N`, `jln.dm`|Dynamic palette and chosen animation depend on the running device|

## Evidence location

The private evidence root is `~/.local/share/openkeep-android-lab/v3/static/`.
Preserve the raw input directory and file names to rerun the lab scripts.

- `decode.py`, `decode.log`, per-APK `.badging`, `.xml`, `.files`, `.verify`,
  `.table`, `.apktool` and `base.dex` hold the tool inputs and outputs.
- `Inventory.java`, `Focused.java`, `Color.java`, their logs and `source/`
  document the method scan, focused source reconstruction and dynamic color
  call sites. `ist` and `itc` were located under `gxq` and `iyz` respectively
  in the final class walk.
- `cross.py` joins `resources.tsv`, `calls.tsv` (method and instruction offset)
  and `edges.tsv` (XML reference sites). `summary.py` indexes every layout,
  animator, transition and interpolator node. `measure.py` resolves style
  parents and day/night aliases for the default and dynamic overlays.
- `graphics.json` records file hashes, vector properties, per-path hashes,
  bitmaps, XML and DEX references. The raw image pairs and APK resources
  stay in the lab. The committed tables contain comparison results.
