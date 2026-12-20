# Seamless content-first redesign

Resume here. Baseline 956c1a2, web 2.11.5. The redesign uses the compact Stop receiving action with the configured expiry in the confirmation. Preserve existing mail, permissions, themes and Viewer restrictions. Release target 2.12.0 and Android 1.2.16. Review git status and the linked task files before resuming. Check items only for delivered work. Record incomplete details and checks underneath each group.

## Work packages
- [x] A. Inbox, smart views and navigation — [Inbox checklist](redesign-inbox.md)
- [x] B. Reader, inspector and notes — [Reader checklist](redesign-reader.md)
- [x] C. Android — [Android checklist](redesign-android.md)
- [x] D. Compose, reply, countdown and drafts — [Compose checklist](redesign-compose.md)
- [x] E. Search, command palette and Viewer — [Search checklist](redesign-search.md)
- [x] F. Settings, timezone, account safeguards and notifications — [Settings checklist](redesign-settings.md)
- [x] G. Shared typography, spacing, theme colours and accessibility
- [x] H. Cross-screen behaviour: history/scroll, undo, notification clearing, sync errors, keyboard navigation and empty states
- [x] I. Update help, review integration, build web/server and Android, refresh existing 4900 and 4902 instances and confirm served assets. Document verification gaps.

## Resume log
Three GPT-6.2 Sol workers handled A–E. The coordinator handled settings, commands, integration and verification. Each linked checklist carries detailed status. Use existing Docker Compose projects seamless and seamless-viewer with .env.seamless / .env.viewer and /run/host/home/owner/.config/seamless/lan.compose.yml. Use SEAMLESS_IMAGE=seamless:local for local builds.

Checkpoint 1 — Android debug build and existing unit tests passed, no device connected. Web packages A/B/D in progress. F has seven settings groups, sending and push controls moved with legacy links, time preferences, and conditional controls. G adds theme-aware workspace typography and touch targets. E palette in progress. See individual checklists.

Checkpoint 2 — production build passed. Chromium with fixture mail exercised settings search, time selection, two unread messages, focus mode and Safe delete visibility in live and Viewer. Composer and Android verification details are in their checklists. Pending archive integration review and local update.

Checkpoint 3 — 34 archive and 10 undo-send integration cases passed. Inbox suites reported 73 passed and one skipped. Narrow table layout corrected after browser review. Final local deployment pending.

## Pre-release checkpoint

Web and server production build and Docker build passed. Both existing projects report 2.11.5 and serve index-Bt3DoOjD.js with the command palette and inspector divider, live at localhost:4900 and Viewer at localhost:4902. Fixture browser checks covered recent contacts, command navigation, timezone settings, Safe delete visibility, unread-only expansion, keyboard resizing, focus mode and composer interactions. Review the linked checklists for individual results. Release pending at this checkpoint.

Remaining verification opportunities
- [ ] Android device review of gestures and notification delivery. Debug build and Android unit checks passed. APK is mobile/app/build/outputs/apk/debug/app-debug.apk.
- [ ] Check the redesign with real provider accounts and all theme combinations. Browser checks used intercepted sample mail. One targeted server test was skipped.

## Release checklist

- [x] Set web, Viewer and Compose defaults to 2.12.0 and Android to 1.2.16 (21).
- [x] Published the 2.12.0 image and Android 1.2.16 APK, pushed master and refreshed both local installations.

## 2.12.1 follow-up

- [x] Simplify the sidebar and align inbox controls and theme headers.
- [x] Refresh the open inbox on incoming mail and show the delivery address on hover.
- [x] Verify catch-all reply identities and From selection.
- [x] Add fixture screenshots and icon guidance to Getting started and expand the disposable walkthrough.
- [x] Built and pushed 2.12.1 from commit `2d472f4`. The `2.12.1` and `latest` image tags share digest `sha256:154757260a2f83c459b95e5c2a848dd60434faae381aa5346eb251ba43d670c5`. Both existing local instances on 4900 and 4902 report 2.12.1 and serve the updated screenshots.

Browser fixtures verified automatic arrivals, hover text, equal filter heights, header geometry across all six themes, and inline sender choice. Backend integration tests covered catch-all routing and sender validation. Live provider sending was not exercised.
