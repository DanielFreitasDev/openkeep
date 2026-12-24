---
name: Keep Android's editor layout changes with its remote flags
description: after a fresh install synced its flags, Keep moved Reminder from the editor header to the more menu and put Collaborator in the header
type: project
category: gotcha
date: 2026-12-22
---
A freshly installed Keep 5.26 showed pin, reminder and archive in the editor header and Collaborator in the more menu; minutes later, after a restart, the header showed pin, collaborator and archive and the more menu started with Reminder (Reminder, Find in note, Make a copy, Send, Labels, Delete, Help & feedback).

On 2026-12-24 a button that clears the title appeared overnight at its end, while one was being written. Its spoken name, "Clear title generation", comes from a feature that writes titles.

**Problem/Context:** captures taken before and after the change disagree, and either can look like the truth.

**How to apply:** re-capture a reference screen after the app has run for a while and restarted; record which layout a capture shows. OpenKeep follows the later layout (V3 report, captures `editor-more` and `editor-more-v2`).

**Evidence:** UI Automator dumps of the same note on 2026-12-21 and 2026-12-22 (`toolbar_reminder_button` vs `toolbar_collaborator_button`).
