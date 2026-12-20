<p align="center">
  <img src="./assets/ttc/logo-with-text.png" alt="Taski TeamCoder" width="360">
</p>

<p align="center">English | <a href="./README.ja.md">日本語</a></p>

<p align="center"><strong>Task</strong> + <em>tasuki</em> (襷, the sash passed in an ekiden relay): coding agents that hand work to each other when one runs out, and build together as a team.</p>

> **Unofficial fork.** Taski TeamCoder (TTC) is an unofficial fork based on the T3 Code source code
> (MIT, forked from `pingdotgg/t3code`). It is not affiliated with, endorsed by, or maintained by
> T3 Tools, Inc. "T3 Code" and related marks belong to T3 Tools, Inc.; see
> [TRADEMARK.md](./TRADEMARK.md).
>
> **非公式の派生版です。** T3 Code のソースコード（MIT）をもとにした派生プロジェクトで、T3 Tools, Inc. とは関係ありません。

> **A personal project.** TTC is made first of all for the author's own use. It is shared as is: there is no support, no release schedule, and no promise that it fits your setup. Issues and pull requests are welcome, but they may go unanswered.

TTC runs the coding agents on your machine behind one interface, and lets you organize and direct many projects and agents from one place. It drives the official CLIs you are already signed in to (Claude Code, Codex, Antigravity, OpenCode, and other [ACP](./docs/user/providers-acp.md) agents). It does not resell tokens and never handles your agents' sign-in tokens.

## What TTC adds

- **Handoff between agents.** When one agent nears its usage limit, the thread continues on another agent, in an order you set per environment, project, or thread.
- **Coordination groups.** Group projects, nest one level of child projects, and create an **orchestrator project** per group. The orchestrator directs the group's projects (starting threads, sending instructions, reading results) after your OK, and is told when the work it directed finishes.
- **An organizer project** ("全体整理") that keeps one-line summaries of every project and thread and can draw a map of them. It is designed to work with Notion: through Notion's official MCP server, the organizer agent can write and update an overview map page with links back to your sessions. You sign in to Notion yourself.
- **Project and thread placement.** Move threads between projects, and projects between groups or under a parent, from the sidebar or by asking the organizer.
- **Import and export** of Claude Code, Antigravity and OpenCode conversations.
- **Remote control** from a phone or another machine over your own network, such as Tailscale.
- **No analytics.** TTC sends no telemetry. See [PRIVACY.md](./PRIVACY.md).

## Run it

TTC is run from source for now; there are no packaged releases.

You need Node.js, Git, and at least one agent CLI that is installed and signed in (for example `claude auth login` or `codex login`).

```bash
git clone https://github.com/RYMATKR/taski-teamcoder.git
cd taski-teamcoder
vp i
vp run dev
```

`vp` is [Vite+](https://viteplus.dev). The [development runbook](./docs/operations/00_development.md#first-checkout) has the details, including ports and data directories.

On Windows, `scripts/taski-service.ps1` builds the web client and runs the server as an always-on background task whose data lives in `~/.taski-teamcoder`:

```powershell
./scripts/taski-service.ps1 build
./scripts/taski-service.ps1 install
./scripts/taski-service.ps1 status
```

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

Much of the documentation is inherited from T3 Code and may still describe upstream downloads, services, and names. [All docs](./docs/README.md) has the full list.

## Using other agents' CLIs

TTC only runs each provider's official CLI. Follow each provider's own terms when you use it, and do not share or rotate subscription sign-ins to work around usage limits.

## Contributing

This is a personal project, so replies and merges may be slow or not happen. Small, focused fixes are the most likely to be merged; open an issue first for larger changes. [CONTRIBUTING.md](./CONTRIBUTING.md) has the checks to run, and the [architecture overview](./docs/internals/01_architecture.md) explains how the code is organized.

## License

The source code in this repository is licensed under the [MIT License](./LICENSE), with the copyright notice of the original authors kept as required.

## Trademarks

The MIT license applies **only to the source code**. It does not grant any rights to T3 Tools, Inc.'s trademarks or branding, including the **T3 Code** name, wordmark, logos, and application icons. TTC uses its own name and logo and is not an official version of T3 Code. See [TRADEMARK.md](./TRADEMARK.md).

The **Taski TeamCoder** and **TTC** names and the logo files in [`assets/ttc/`](./assets/ttc/) are also **not** covered by the MIT License. You may fork and redistribute the source code, but a fork or derivative must use its own name and logo and must not suggest that it is TTC. The TTC logo was generated with an AI image tool (Gemini), so no exclusive rights in it are claimed beyond what applicable law allows.
