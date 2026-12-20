# D — writing
- [x] Minimal formatting and remembered full toolbar in reply and compose
- [x] Growing editor, visible draft state, preservation when closed, matching sender
- [x] Missing attachment warning, business external recipients, clear sender
- [x] Drag attachments over whole composer
- [x] Countdown, progress, Cancel and Send now on existing queued message

Verified the web production build and server typecheck. The undo-send integration suite passed all 10 cases, including an ownership and concurrent-release test. A Chromium smoke test served the local build and intercepted all API traffic. It covered toolbar preference across compose and reply, draft autosave and close, reply sender and editor growth, missing-attachment and external-recipient prompts, file drop and upload, countdown progress, Cancel restoring the draft and attachment, and Send now reusing the queued job ID. The compose window and Send button also stayed within a 390 × 760 viewport after entering a long message.
