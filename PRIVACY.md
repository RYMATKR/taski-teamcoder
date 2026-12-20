# Privacy

Taski TeamCoder (TTC) is an unofficial fork of T3 Code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

- **No analytics.** TTC does not collect or send usage analytics or telemetry. Every analytics call in the code is dropped locally.
- **Your data stays on your machine.** Threads, settings, and project data are stored in the data directory of the machine that runs the TTC server.
- **Agents talk to their own services.** TTC runs official provider CLIs (such as Codex, Claude Code, Gemini/Antigravity). What those CLIs send to their providers is governed by each provider's own terms and privacy policy, not by TTC.
- **No T3 services.** T3 Connect (T3's relay and sign-in) and T3's hosted web app are disabled in Taski TeamCoder. Copied thread links point at your own server's address. Remote access works over your own network, such as Tailscale.
- **Remote access.** Anything you expose through Tailscale or another tunnel is under your own network settings.
- **Requests that still go to GitHub.** TTC fetches the list of available models from this repository's `model-manifest.json` on GitHub (about once an hour, falling back to a bundled copy), and downloads local speech models from `pingdotgg/audio.cpp` releases when you turn on voice features. These are plain file downloads; they carry no TTC data, but GitHub sees your IP address.
