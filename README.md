# ipLoopup · 1.2.4 (Firefox and Chromium)

Look up one public IPv4 or IPv6 address at a time. Point at the address in a web page and press **Ctrl+Space**. The card stays open while you move the mouse. Press **Alt+C** for the AbuseIPDB-style summary, **Alt+X** for the normalised address alone, or **Esc** to close. Both copy actions also have buttons.

## Set up on Chromium (Chrome, Edge, Brave and compatible desktop browsers)

1. Use a browser based on Chromium 127 or newer. Extract the Chromium ZIP into a dedicated folder you intend to keep.
2. Open `chrome://extensions`, `edge://extensions`, or `brave://extensions` as appropriate. Enable **Developer mode**, select **Load unpacked**, then select the extracted folder containing `manifest.json`. Follow your organisation's browser extension policy; managed browsers may prohibit unpacked extensions.
3. Pin ipLoopup if desired, open its toolbar settings, add your API key/token, save, and refresh existing web tabs.
4. Check on a private IP first: Ctrl+Space should open the local-only card and Alt+X should copy its address. Then test a public IP approved for lookup.

Unpacked installations normally remain installed across browser restarts and local settings are retained within that browser profile. Keep the same folder path; to update, replace the files in that folder and press Reload on the extension management page. If you remove the add-on or change its path/profile, storage may be lost. Firefox and Chromium do not share stored API keys. No keys are included in these archives.

The Chromium build uses a Manifest V3 service worker and an offscreen clipboard document on demand; it has no added network providers or requests. It is not listed in the Chrome Web Store. Both browser builds share the same UI, lookup and frame-routing code.

## Set up on Firefox

1. Use desktop Firefox 142 or newer. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the packaged Firefox ZIP directly. If you have the source archive instead, unpack it and select **extension/manifest.json**.
2. Click the ipLoopup icon in Firefox’s toolbar or Extensions menu to open its compact settings popup. Add an [AbuseIPDB API key](https://www.abuseipdb.com/account/api), a [Spur Context API token](https://docs.spur.us/context-api), or both. Select which services to use, then **Save**. Saving does not call either API.
3. Reload existing browser tabs. To test without using a credit, point at a private IP such as 10.1.2.3 on an ordinary web page. The card should say no request was sent. To test a provider, use an approved public IP. Uncheck a provider and save to disable it. To delete a key, clear its field and save.

The build is unsigned. A temporary load ends when Firefox restarts. For permanent installation on standard Firefox, use [Mozilla signing](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/) and follow your organisation's extension policy.

## Changes in 1.2.4

- Renamed the extension to ipLoopup. The existing Firefox add-on ID is unchanged so existing keys and settings can be retained. For Chromium, keep the same unpacked extension folder when updating.

## Changes in 1.2.3

- Automatically dismiss the IP card when its browser tab is left, closed or navigated away from. Browser tab events and document lifecycle events cancel pending frame elections; late lookup results cannot reopen a dismissed card. Navigation within a page is detected via navigation events and a local URL check while a lookup is pending or visible. An already-sent provider request may still finish and be cached.
- No new permissions or changes to the saved API settings.

## Changes in 1.2.2

- Fixed duplicate lookup cards on pages containing embedded frames (such as complex security portals). The tab coordinator probes each frame without contacting providers, then selects one candidate and authorizes only that frame to display a card. A newer hovered IP takes precedence over an older pointer location or a text selection. The no-IP instructional card is restricted to single-frame pages.
- Escape cancels a pending lookup or closes the existing card, and copy shortcuts continue to work across frames. Existing theme settings apply to the selected card; the system theme can differ between embedded documents.
- Firefox and Chromium share the same fix. The browser-specific packages retain their previous IDs/permissions (keep the same unpacked folder in Chromium).

## Changes in 1.2.1

- Category tags use a colour-coded palette, including blue for Port Scan, purple for Hacking and orange for Brute-Force. Colours adapt to light/dark mode; other categories use related colours, not an exact reproduction of the provider's palette.
- Drag the grip in the bottom-right corner to resize in either direction. The report list grows with the popup; narrow popups stack the reports below the profile. The popup remains within the viewport. Sizes are saved separately for lookups with and without report panes. Double-click the grip to reset that size. With the grip focused, arrow keys resize in 12px increments (Shift for 40px).

## Changes in 1.2.0

- AbuseIPDB's existing check request now includes `verbose=true`. The right-hand report pane appears when individual reports are returned, showing up to ten newest reports from the existing 90-day window. On narrow pages it stacks under the profile. Each entry shows the report timestamp (UTC), reporter ID/country, category names and comment where supplied. These are community-submitted reports, not independently confirmed threats. Comments are plain text and capped at 1,024 characters.
- Header tags show Whitelisted and Tor exit only when AbuseIPDB returns the respective flag. Whitelisting is not proof of safety; the API does not expose the specific whitelist subnet. The IPv6 SLAAC note is general guidance for public IPv6 addresses, not evidence that an individual address uses SLAAC.
- No additional API requests or endpoints are used; verbose responses are larger. The clipboard summary remains unchanged. Reports and tags are cached with the other lookup results.

## Changes in 1.1.1

- Hide missing and placeholder fields from the popup and copied summaries, including empty hostname lists. Genuine zero values, explicit negative findings (such as no listed tunnels), source links and provider error messages are retained.

## Changes in 1.1.0

- Compact lookup panel with a plain, neutral design. Choose System, Light or Dark in the toolbar settings.
- The extension keeps the same Firefox add-on ID. Replacing the temporary add-on in the same Firefox profile can preserve existing keys and shortcuts. Refresh existing pages after loading the new version.
- Settings no longer open in a tab when installing or clicking the extension.
- Alt+C copies one field per line, in the same order as the AbuseIPDB website summary: IP, Abuse Confidence Score, ISP, Usage Type, ASN, Hostname(s), Domain Name, Country, City and Source. The AbuseIPDB link includes the website's copy-summary query parameters.
- Country names are expanded locally from the provider's country codes. The documented AbuseIPDB check response does not include ASN or city. When available, those values come from your enabled Spur lookup and its source link is included on the Source line. The Spur section also has its own Copy button for its full VPN/proxy details. No additional API requests are made.
- An AbuseIPDB confidence score of 0% indicates a returned score of zero. Missing or failed lookups do not turn into a zero score. The summary retains the existing 90-day lookup window.

## How it works

- Mouse movement updates local pointer coordinates. Only a trusted shortcut initiates a lookup. Holding down the shortcut ignores repeated key events. Copying never makes another provider request.
- If Ctrl+Space conflicts with another shortcut or an input method, select Ctrl+Shift+Space or Alt+Q in settings. Copy shortcuts use the physical C and X keys.
- Text must be accessible to a browser content script on HTTP or HTTPS pages. Point at the address itself. For text split by formatting, select just the address and leave the pointer over the selection. Common ports, bracketed IPv6 and defanged IPv4 like 8[.]8[.]8[.]8 are supported. IPv4-mapped IPv6 is converted to IPv4. Images, canvas, browser internals, restricted pages, some embedded content and editable fields may not work.
- AbuseIPDB uses its [v2 check endpoint](https://docs.abuseipdb.com/api/v2) with a 90-day window. Spur uses the [v2 Context endpoint](https://docs.spur.us/context-api). The main card and copied summary show available information only. Provider errors remain visible in the card. A low score or missing data cannot establish safety.
- Simultaneous requests for the same provider and IP share one lookup. Successful results are reused for 15 minutes and timestamped in UTC. **Clear cache** forces a fresh lookup on the next shortcut. Responses expire for reuse after 15 minutes. Up to 200 provider records can remain in browser session memory until pruned, cleared or the session ends. Each provider has a 10-second timeout. An HTTP 429 pauses requests to that provider for a minute. Check provider limits before trying again.

## Privacy and permissions

The extension runs on ordinary websites to read the address under the pointer. It uses clipboard write access to copy only when requested. It does not read the clipboard or send page URLs, surrounding text, cookies or referrers to the IP services. A lookup sends the selected public IP to each enabled service with its own key over HTTPS. Providers can also see your network origin. Use only with approved data and providers, especially on customer cases. No proxy server or analytics are included.

Private, loopback, link-local, shared address space, documentation and other special-use ranges are filtered locally. This does not identify public addresses used internally by an organisation. Keys persist in local browser extension storage without separate encryption. Keep the profile secure. No API keys are shipped.

## Source and checks

The extension is plain JavaScript with no build dependencies. In the extracted source folder, run `node --test test/core.cjs` with Node 22 or newer. Tests use local fixtures only. For Mozilla linting, run `web-ext lint --source-dir extension` if web-ext is installed. Zip the contents of the extension directory with manifest.json at the root to rebuild the Firefox version. To generate the unpacked Chromium version, run `python3 build_chromium.py chromium-build` (the target must not already exist), then ZIP its contents. The Chromium-specific adapter and PNG icons are in `chromium-support/`. Run `node --test test/chromium.cjs` to exercise the Chromium build and simulated worker/clipboard messaging.

For a browser smoke test, hover without pressing a key, trigger a lookup on a public IP, repeat and check for the Cached label. Paste both copy formats into a scratchpad and verify the displayed address. Repeat on a private IP and check the local-only message.
