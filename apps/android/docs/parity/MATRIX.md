# Reference coverage

Static declarations may include gated features. Resource counts are from JADX. The machine-readable inventory tracks validation separately.

|APK|Classes|Resources|REA CLI evidence|
|---|---|---|---|
| base.apk|21559|2282|ev_0157e1175c797215952deed55b6558982148716b1fb460ef5e03f6b92931bad3 |
| split_config.arm64_v8a.apk|0|6|ev_eaad9ff20deb2f247d6ffeb1e6189cb6e48d77d65716982b2d48c6c3e57f5a5e |
| split_config.pt.apk|1|3|ev_55a938234dd19a36945edeaebc64812186ab9020810ae9d2af6a920d96861336 |
| split_config.xxhdpi.apk|1|191|ev_f36ba236c26834dbd434a746f8ce2c3c37ca97c646b6d6a107bf849ae1b464b9 |


See [the inventory](inventory.json) for source files, evidence references, known differences and next steps. No row has full functional and visual validation. Implementation status describes code presence only.


See [the inventory](inventory.json) for source files, evidence references, known differences and next steps. No row has full functional and visual validation. Implementation status describes code presence only.

|ID|Scope|Source|Implementation|Functional|Visual|
|---|---|---|---|---|---|
|Board.Search|Search|V2 §5–6 / Board|implemented|partially validated|untested|
|Board.Drawer|Drawer|V2 §5–6 / Board|implemented|untested|untested|
|Board.Avatar|Avatar|V2 §5–6 / Board|partial|partially validated|untested|
|Board.Grid|Grid|V2 §5–6 / Board|implemented|partially validated|untested|
|Board.List|List|V2 §5–6 / Board|implemented|untested|untested|
|Board.Selection|Selection|V2 §5–6 / Board|implemented|partially validated|untested|
|Board.Undo|Undo|V2 §5–6 / Board|implemented|untested|untested|
|Board.Loading|Loading|V2 §5–6 / Board|implemented|untested|untested|
|Board.Emptystate|Empty state|V2 §5–6 / Board|implemented|untested|untested|
|Board.Floatingactions|Floating actions|V2 §5–6 / Board|implemented|untested|untested|
|Board.Drag|Drag|V2 §5–6 / Board|partial|untested|untested|
|Board.Filters|Filters|V2 §5–6 / Board|partial|untested|untested|
|Board.Scrollbars|Scrollbars|V2 §5–6 / Board|implemented|untested|untested|
|Board.Menus|Menus|V2 §5–6 / Board|implemented|untested|untested|
|Board.Dialogs|Dialogs|V2 §5–6 / Board|implemented|untested|untested|
|Board.Tooltips|Tooltips|V2 §5–6 / Board|implemented|untested|untested|
|Board.Bottomsheets|Bottom sheets|V2 §5–6 / Board|implemented|untested|untested|
|Notes.Create|Create|V2 §5–6 / Notes|implemented|partially validated|untested|
|Notes.Edit|Edit|V2 §5–6 / Notes|implemented|untested|untested|
|Notes.Autosave|Autosave|V2 §5–6 / Notes|implemented|untested|untested|
|Notes.Copy|Copy|V2 §5–6 / Notes|implemented|untested|untested|
|Notes.Pin|Pin|V2 §5–6 / Notes|implemented|partially validated|untested|
|Notes.Unpin|Unpin|V2 §5–6 / Notes|implemented|untested|untested|
|Notes.Archive|Archive|V2 §5–6 / Notes|implemented|partially validated|untested|
|Notes.Unarchive|Unarchive|V2 §5–6 / Notes|implemented|partially validated|untested|
|Notes.Trash|Trash|V2 §5–6 / Notes|implemented|partially validated|untested|
|Notes.Restore|Restore|V2 §5–6 / Notes|implemented|partially validated|untested|
|Notes.Purge|Purge|V2 §5–6 / Notes|implemented|untested|untested|
|Notes.History|History|V2 §5–6 / Notes|partial|untested|untested|
|Notes.Manualordering|Manual ordering|V2 §5–6 / Notes|partial|untested|untested|
|Notes.Templates|Templates|V2 §5–6 / Notes|partial|untested|untested|
|Notes.Lockednotes|Locked notes|V2 §5–6 / Notes|partial|untested|untested|
|Editor.Title|Title|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Body|Body|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Richtext|Rich text|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Bold|Bold|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Italic|Italic|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Underline|Underline|V2 §5–6 / Editor|implemented|untested|untested|
|Editor.Headings|Headings|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Links|Links|V2 §5–6 / Editor|partial|untested|untested|
|Editor.Preview|Preview|V2 §5–6 / Editor|partial|untested|untested|
|Editor.Find|Find|V2 §5–6 / Editor|partial|untested|untested|
|Editor.Checklist|Checklist|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Hierarchy|Hierarchy|V2 §5–6 / Editor|implemented|untested|untested|
|Editor.Check|Check|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Reorder|Reorder|V2 §5–6 / Editor|implemented|untested|untested|
|Editor.Selection|Selection|V2 §5–6 / Editor|implemented|untested|untested|
|Editor.Keyboard|Keyboard|V2 §5–6 / Editor|implemented|untested|untested|
|Editor.Undo|Undo|V2 §5–6 / Editor|implemented|partially validated|untested|
|Editor.Redo|Redo|V2 §5–6 / Editor|implemented|partially validated|untested|
|Media.Camera|Camera|V2 §5–6 / Media|implemented|untested|untested|
|Media.Gallery|Gallery|V2 §5–6 / Media|implemented|untested|untested|
|Media.Image|Image|V2 §5–6 / Media|implemented|partially validated|untested|
|Media.Zoom|Zoom|V2 §5–6 / Media|implemented|untested|untested|
|Media.Audio|Audio|V2 §5–6 / Media|implemented|partially validated|untested|
|Media.Transcription|Transcription|V2 §5–6 / Media|partial|untested|untested|
|Media.OCR|OCR|V2 §5–6 / Media|implemented|untested|untested|
|Media.Drawing|Drawing|V2 §5–6 / Media|implemented|partially validated|untested|
|Media.Pen|Pen|V2 §5–6 / Media|implemented|partially validated|untested|
|Media.Marker|Marker|V2 §5–6 / Media|implemented|untested|untested|
|Media.Highlighter|Highlighter|V2 §5–6 / Media|implemented|untested|untested|
|Media.Eraser|Eraser|V2 §5–6 / Media|implemented|untested|untested|
|Media.Selection|Selection|V2 §5–6 / Media|partial|untested|untested|
|Media.Grid|Grid|V2 §5–6 / Media|implemented|untested|untested|
|Media.Thickness|Thickness|V2 §5–6 / Media|implemented|untested|untested|
|Media.Files|Files|V2 §5–6 / Media|implemented|untested|untested|
|Media.AI|AI|V2 §5–6 / Media|partial|untested|untested|
|Organize.Labels|Labels|V2 §5–6 / Organize|partial|partially validated|untested|
|Organize.Colors|Colors|V2 §5–6 / Organize|implemented|partially validated|untested|
|Organize.Backgrounds|Backgrounds|V2 §5–6 / Organize|implemented|partially validated|untested|
|Organize.Reminders|Reminders|V2 §5–6 / Organize|partial|partially validated|untested|
|Organize.Calendar|Calendar|V2 §5–6 / Organize|implemented|untested|untested|
|Organize.Settings|Settings|V2 §5–6 / Organize|partial|untested|untested|
|Organize.Accountswitching|Account switching|V2 §5–6 / Organize|implemented|partially validated|untested|
|Organize.Categories|Categories|V2 §5–6 / Organize|partial|untested|untested|
|Share.Invite|Invite|V2 §5–6 / Share|implemented|partially validated|untested|
|Share.Remove|Remove|V2 §5–6 / Share|implemented|partially validated|untested|
|Share.Roles|Roles|V2 §5–6 / Share|partial|untested|untested|
|Share.Remotechanges|Remote changes|V2 §5–6 / Share|implemented|partially validated|untested|
|Share.Conflicts|Conflicts|V2 §5–6 / Share|partial|partially validated|untested|
|Share.Send|Send|V2 §5–6 / Share|partial|untested|untested|
|Share.Receivetext|Receive text|V2 §5–6 / Share|implemented|partially validated|untested|
|Share.Receivelinks|Receive links|V2 §5–6 / Share|implemented|untested|untested|
|Share.Receiveimages|Receive images|V2 §5–6 / Share|partial|untested|untested|
|Android.Widgetlist|Widget list|V2 §5–6 / Android|partial|partially validated|untested|
|Android.Widgetsingle|Widget single|V2 §5–6 / Android|partial|partially validated|untested|
|Android.Widgetquick|Widget quick|V2 §5–6 / Android|partial|partially validated|untested|
|Android.Shortcuts|Shortcuts|V2 §5–6 / Android|implemented|untested|untested|
|Android.Notifications|Notifications|V2 §5–6 / Android|partial|partially validated|untested|
|Android.Deeplinks|Deep links|V2 §5–6 / Android|partial|partially validated|untested|
|Android.Rotation|Rotation|V2 §5–6 / Android|implemented|untested|untested|
|Android.Back|Back|V2 §5–6 / Android|implemented|untested|untested|
|Android.TalkBack|TalkBack|V2 §5–6 / Android|partial|partially validated|untested|
|Android.Light|Light|V2 §5–6 / Android|implemented|partially validated|untested|
|Android.Dark|Dark|V2 §5–6 / Android|implemented|partially validated|untested|
|Android.System|System|V2 §5–6 / Android|implemented|partially validated|untested|
|Android.Launcher|Launcher|V2 §5–6 / Android|implemented|untested|untested|
|Android.Splash|Splash|V2 §5–6 / Android|partial|partially validated|divergent|
|Android.Insets|Insets|V2 §5–6 / Android|implemented|untested|untested|
|Android.Haptics|Haptics|V2 §5–6 / Android|implemented|untested|untested|
|Android.Permissions|Permissions|V2 §5–6 / Android|implemented|untested|untested|
|Data.Instance|Instance|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Login|Login|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Sessionrenewal|Session renewal|V2 §5–6 / Data|partial|partially validated|untested|
|Data.Isolation|Isolation|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Offlinecreate|Offline create|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Offlineedit|Offline edit|V2 §5–6 / Data|implemented|untested|untested|
|Data.Offlinetrash|Offline trash|V2 §5–6 / Data|implemented|untested|untested|
|Data.Offlinesearch|Offline search|V2 §5–6 / Data|implemented|untested|untested|
|Data.Offlinelist|Offline list|V2 §5–6 / Data|implemented|untested|untested|
|Data.Offlinemedia|Offline media|V2 §5–6 / Data|partial|untested|untested|
|Data.Retry|Retry|V2 §5–6 / Data|implemented|untested|untested|
|Data.Reboot|Reboot|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Restart|Restart|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Outage|Outage|V2 §5–6 / Data|implemented|partially validated|untested|
|Data.Reconciliation|Reconciliation|V2 §5–6 / Data|partial|partially validated|untested|
|Manifest.com.google.android.apps.keep.ui.activities.BrowseActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.activities.BrowseActivity|activity-alias|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.WelcomeActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.RetailModeActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.ShareReceiverActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.activities.ShareReceiverActivity|activity-alias|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.GalleryActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.VoiceActionActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.keep.activities.VoiceActionActivity|activity-alias|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.ShortcutResolverActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.activities.ShortcutResolverActivity|activity-alias|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.WebUrlResolverActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.keep.activities.WebUrlResolverActivity|activity-alias|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.WebUrlResolverWithMimeTypeActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.keep.activities.WebUrlResolverWithMimeTypeActivity|activity-alias|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.SharingUrlResolverActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.SecureDrawingActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.SecureDrawingLauncherActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.MultiInstanceLauncherActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.shared.WidgetIntentResolverActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.homescreenwidget.WidgetIntentResolverActivity|activity-alias|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.shared.WidgetConfigureActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.homescreenwidget.WidgetConfigureActivity|activity-alias|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.quickadd.QuickWidgetConfigureActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.quickaddwidget.QuickWidgetConfigureActivity|activity-alias|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.shared.NoteTypePickerActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.activities.LinkResolverActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.shared.provider.KeepProviderImpl|provider|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.keep.appindexing.AppIndexingUpdateReceiver|receiver|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.keep.homescreenwidget.MemoryAppWidgetProvider|receiver|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.quickaddwidget.QuickAddWidgetProvider|receiver|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.keep.syncadapter.KeepSyncAdapterService|service|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.list.ListWidgetService|service|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.shared.docsexport.DocsExportService|service|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.messagingextension.bubble.BubbleFileProvider|provider|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.messagingextension.KeepMessagingExtensionAppService|service|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ramble.RambleActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.shared.account.activities.AccountChangeActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.shared.account.activities.SignInActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.shared.serviceenabler.EnablerBroadcastReceiver|receiver|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.system.ui.SystemLockscreenDrawingActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.system.ui.SystemLockscreenTextNoteActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.system.ui.SystemLauncherActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.system.ui.LockscreenOutOfBoxExperienceActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.system.ui.FloatingWindowOutOfBoxExperienceActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.system.upgrade.SystemMandatoryUpgradeActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.shared.foregroundresync.ForegroundResyncActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.osmigration.SourceEndpointService|service|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.picker.AddToListActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.playservices.PlayServicesUnavailableActivity|activity|base.apk AndroidManifest.xml|not started|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.singlenote.SingleNoteWidgetConfigureActivity|activity|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.singlenote.SingleNoteWidgetProvider|receiver|base.apk AndroidManifest.xml|partial|untested|untested|
|Manifest.com.google.android.apps.keep.ui.widgets.singlenote.SingleNoteWidgetService|service|base.apk AndroidManifest.xml|partial|untested|untested|
|Menu.gallery_menu.menu_draw|menu_draw|gallery_menu.xml|partial|untested|untested|
|Menu.gallery_menu.menu_show_extracted_text|menu_show_extracted_text|gallery_menu.xml|partial|untested|untested|
|Menu.gallery_menu.menu_copy|menu_copy|gallery_menu.xml|partial|untested|untested|
|Menu.gallery_menu.menu_send|menu_send|gallery_menu.xml|partial|untested|untested|
|Menu.gallery_menu.menu_delete|menu_delete|gallery_menu.xml|partial|untested|untested|
|Menu.browse_search_bar_menu.refresh|refresh|browse_search_bar_menu.xml|partial|untested|untested|
|Menu.browse_search_bar_menu.menu_view_mode|menu_view_mode|browse_search_bar_menu.xml|partial|untested|untested|
|Menu.browse_search_bar_menu.menu_switch_to_list_view|menu_switch_to_list_view|browse_search_bar_menu.xml|partial|untested|untested|
|Menu.browse_search_bar_menu.menu_switch_to_grid_view|menu_switch_to_grid_view|browse_search_bar_menu.xml|partial|untested|untested|
|Menu.browse_search_bar_menu.menu_sort_order|menu_sort_order|browse_search_bar_menu.xml|partial|untested|untested|
|Menu.browse_search_bar_menu.menu_split_pane_toggle_off|menu_split_pane_toggle_off|browse_search_bar_menu.xml|not started|untested|untested|
|Menu.browse_search_bar_menu.menu_split_pane_toggle_on|menu_split_pane_toggle_on|browse_search_bar_menu.xml|not started|untested|untested|
|Menu.list_actions_menu_unchecked.list_actions_menu_hide|list_actions_menu_hide|list_actions_menu_unchecked.xml|partial|untested|untested|
|Menu.browse_classic_menu.refresh|refresh|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.search|search|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.menu_view_mode|menu_view_mode|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.menu_switch_to_list_view|menu_switch_to_list_view|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.menu_switch_to_grid_view|menu_switch_to_grid_view|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.menu_split_pane_toggle_off|menu_split_pane_toggle_off|browse_classic_menu.xml|not started|untested|untested|
|Menu.browse_classic_menu.menu_split_pane_toggle_on|menu_split_pane_toggle_on|browse_classic_menu.xml|not started|untested|untested|
|Menu.browse_classic_menu.menu_rename_label|menu_rename_label|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.menu_delete_label|menu_delete_label|browse_classic_menu.xml|partial|untested|untested|
|Menu.browse_classic_menu.menu_empty_trash|menu_empty_trash|browse_classic_menu.xml|partial|untested|untested|
|Menu.editor_menu_expressive.menu_pin|menu_pin|editor_menu_expressive.xml|partial|untested|untested|
|Menu.editor_menu_expressive.menu_reminder|menu_reminder|editor_menu_expressive.xml|partial|untested|untested|
|Menu.editor_menu_expressive.menu_collaborator|menu_collaborator|editor_menu_expressive.xml|partial|untested|untested|
|Menu.editor_menu_expressive.menu_archive|menu_archive|editor_menu_expressive.xml|partial|untested|untested|
|Menu.editor_menu_expressive.menu_unarchive|menu_unarchive|editor_menu_expressive.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_undo|drawing_editor_undo|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_redo|drawing_editor_redo|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_create|drawing_editor_create|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_show_grid|drawing_editor_show_grid|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_extract_text|drawing_editor_extract_text|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_copy|drawing_editor_copy|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_send|drawing_editor_send|drawing_editor_menu.xml|partial|untested|untested|
|Menu.drawing_editor_menu.drawing_editor_delete|drawing_editor_delete|drawing_editor_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_pin|menu_pin|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_unpin|menu_unpin|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_add_reminder|menu_add_reminder|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_color_picker|menu_color_picker|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_change_labels|menu_change_labels|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_archive|menu_archive|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_unarchive|menu_unarchive|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_restore|menu_restore|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_delete|menu_delete|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_delete_forever|menu_delete_forever|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_remove_annotation|menu_remove_annotation|selection_context_menu.xml|not started|untested|untested|
|Menu.selection_context_menu.menu_clone|menu_clone|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_multi_instance|menu_multi_instance|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_send|menu_send|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_copy_to_doc|menu_copy_to_doc|selection_context_menu.xml|partial|untested|untested|
|Menu.selection_context_menu.menu_copy_to_markdown|menu_copy_to_markdown|selection_context_menu.xml|partial|untested|untested|
|Menu.weblink_annotation_popup_menu.menu_remove|menu_remove|weblink_annotation_popup_menu.xml|partial|untested|untested|
|Menu.weblink_annotation_popup_menu.menu_copy_url|menu_copy_url|weblink_annotation_popup_menu.xml|partial|untested|untested|
|Menu.list_actions_menu_has_checked.list_actions_menu_hide|list_actions_menu_hide|list_actions_menu_has_checked.xml|partial|untested|untested|
|Menu.list_actions_menu_has_checked.list_actions_menu_uncheck|list_actions_menu_uncheck|list_actions_menu_has_checked.xml|partial|untested|untested|
|Menu.list_actions_menu_has_checked.list_actions_menu_delete|list_actions_menu_delete|list_actions_menu_has_checked.xml|partial|untested|untested|
