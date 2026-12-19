# IP Lens for Firefox · 1.0.0

Look up one public IPv4 or IPv6 address at a time. Point at the address in a web page and press **Ctrl+Space**. The card stays open while you move the mouse. Press **Alt+C** for the full summary, **Alt+X** for the normalised address alone, or **Esc** to close. Both copy actions also have buttons.

## Set up

1. Use desktop Firefox 142 or newer. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the packaged Firefox ZIP directly. If you have the source archive instead, unpack it and select **extension/manifest.json**.
2. Open the extension’s settings from the Firefox Extensions menu if the settings page did not open automatically. Add an [AbuseIPDB API key](https://www.abuseipdb.com/account/api), a [Spur Context API token](https://docs.spur.us/context-api), or both. Select which services to use, then **Save settings**. Saving does not call either API.
3. Reload existing browser tabs. To test without using a credit, point at a private IP such as 10.1.2.3 on an ordinary web page. The card should say no request was sent. To test a provider, use an approved public IP. Uncheck a provider and save to disable it. To delete a key, clear its field and save.

The build is unsigned. A temporary load ends when Firefox restarts. For permanent installation on standard Firefox, use [Mozilla signing](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/) and follow your organisation's extension policy.

## How it works

- Mouse movement updates local pointer coordinates. Only a trusted shortcut initiates a lookup. Holding down the shortcut ignores repeated key events. Copying never makes another provider request.
- If Ctrl+Space conflicts with another shortcut or an input method, select Ctrl+Shift+Space or Alt+Q in settings. Copy shortcuts use the physical C and X keys.
- Text must be accessible to a Firefox content script on HTTP or HTTPS pages. Point at the address itself. For text split by formatting, select just the address and leave the pointer over the selection. Common ports, bracketed IPv6 and defanged IPv4 like 8[.]8[.]8[.]8 are supported. IPv4-mapped IPv6 is converted to IPv4. Images, canvas, browser internals, restricted pages, some embedded content and editable fields may not work.
- AbuseIPDB uses its [v2 check endpoint](https://docs.abuseipdb.com/api/v2) with a 90-day window. Spur uses the [v2 Context endpoint](https://docs.spur.us/context-api). The card shows available fields only. A low score or missing data cannot establish safety.
- Simultaneous requests for the same provider and IP share one lookup. Successful results are reused for 15 minutes and timestamped in UTC. **Clear cache** forces a fresh lookup on the next shortcut. Responses expire for reuse after 15 minutes. Up to 200 provider records can remain in browser session memory until pruned, cleared or the session ends. Each provider has a 10-second timeout. An HTTP 429 pauses requests to that provider for a minute. Check provider limits before trying again.

## Privacy and permissions

The extension runs on ordinary websites to read the address under the pointer. It uses clipboard write access to copy only when requested. It does not read the clipboard or send page URLs, surrounding text, cookies or referrers to the IP services. A lookup sends the selected public IP to each enabled service with its own key over HTTPS. Providers can also see your network origin. Use only with approved data and providers, especially on customer cases. No proxy server or analytics are included.

Private, loopback, link-local, shared address space, documentation and other special-use ranges are filtered locally. This does not identify public addresses used internally by an organisation. Keys persist in local Firefox extension storage without separate encryption. Keep the profile secure. No API keys are shipped.

## Source and checks

The extension is plain JavaScript with no build dependencies. In the extracted source folder, run `node --test test/core.cjs` with Node 22 or newer. Tests use local fixtures only. For Mozilla linting, run `web-ext lint --source-dir extension` if web-ext is installed. Zip the contents of the extension directory with manifest.json at the root to rebuild.

For a browser smoke test, hover without pressing a key, trigger a lookup on a public IP, repeat and check for the Cached label. Paste both copy formats into a scratchpad and verify the displayed address. Repeat on a private IP and check the local-only message.
