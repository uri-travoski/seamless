# Android mail redesign

- [x] Put Inbox, Search, Contacts and More in bottom navigation and provide a floating Compose action.
- [x] Keep mail folders accessible through More and use consistent names for mail actions.
- [x] Add persisted, configurable left and right inbox swipe actions.
- [x] Keep long-press selection and bulk actions accessible.
- [x] Make message content the focus of the list and reader and show metadata in a bottom sheet.
- [x] Keep compose full-screen with draft protection.
- [x] Apply slate and blue colors and make high-frequency controls easy to touch.
- [x] Preserve notification read synchronization and verify the Android build.

Verified with `ANDROID_HOME=/opt/android-sdk ./gradlew :app:assembleDebug :app:testDebugUnitTest --offline`. An Android device was unavailable for gesture and layout testing. Contacts supports browsing and starting a message using the existing directory endpoint.
