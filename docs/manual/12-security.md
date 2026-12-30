# Security

## Two-factor sign-in

Set up one authenticator for your Seamless login. It works on both web and Android.

1. On the web, open **Settings → Security → Set up authenticator app**. On Android, open **More → Settings → Security → Two-factor sign-in → Set up authenticator app**.
2. Scan the QR code with Google Authenticator or another compatible app. On the same phone, choose **Copy setup key**, add an account manually in the authenticator, paste the key and choose **Time based**. If your browser blocks copying, select the key and copy it manually.
3. Enter the current six-digit code in Seamless and choose **Turn on**. The code changes every 30 seconds. If you just used it, wait for the next one.
4. Save the ten single-use recovery codes somewhere safe before closing the dialog. They are shown only once.

Keep the QR code and setup key private. Each contains the same secret. Clear any saved clipboard entry after setting up the authenticator.

From then on, signing in asks for your password and then a code (or a recovery code). Turn it off, or get new recovery codes, under **Settings → Security** on the web after confirming your password.

An admin can tick **Require two-factor sign-in for every user**; anyone without it is taken to Settings > Security after signing in.

**Passkeys** arrive once the server is reached over HTTPS — browsers only offer them on secure sites.

## Sessions

**Where you're signed in** lists every browser and device with its IP and last activity. **Sign out** ends one; **Sign out everywhere else** ends all but the one you're using. Sessions end on their own after 30 days without use, and after 90 days at most.

## What the server does for you

- Ten wrong sign-ins within 15 minutes (from one address, or for one account) blocks further tries for the rest of the window.
- Behind HTTPS the session cookie is `Secure` and `__Host-` prefixed, and strict security headers (CSP, frame and referrer policy, HSTS) are sent.
- The open-tracking pixel accepts at most 30 hits a minute per message, so a forwarded email can't flood the database.
