<p align="center">
  <img src="docs/ayllu-mark.png" width="96" height="96" alt="Ayllu logo">
</p>

<h1 align="center">Ayllu</h1>

[Ayllu 3.0.0 release notes and validation report (PT-BR)](docs/versao-unica.md)

[Accounts, `@handle` profiles, team spaces and invitations (PT-BR)](docs/contas-e-equipes.md)

<p align="center"><strong>A place for every project.</strong><br>Open a local folder, choose an agent and follow the work from its terminal to a verified delivery.</p>

<p align="center"><strong>English</strong> | <a href="README.pt-BR.md">Português (BR)</a></p>

<p align="center">
  <a href="https://github.com/bieuzl/ayllu/releases/tag/v3.1.0"><img src="https://img.shields.io/badge/Release-v3.1.0-blue" alt="Release v3.1.0"></a>
  <a href="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/bieuzl/ayllu/ci.yml?branch=main&amp;label=CI" alt="CI status on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/bieuzl/ayllu?label=License" alt="MIT license"></a>
  <a href="#macos"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v3.1.0/Ayllu-3.1.0-mac-arm64.dmg?label=macOS%20arm64" alt="macOS arm64 DMG downloads"></a>
  <a href="#windows"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v3.1.0/Ayllu-Setup-3.1.0-win-x64.exe?label=Windows%20x64" alt="Windows x64 installer downloads"></a>
  <a href="https://github.com/bieuzl/ayllu/releases"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/total?label=Downloads" alt="Total GitHub release downloads"></a>
</p>

<p align="center">
  <a href="#installation">Download</a> · <a href="#first-run-walkthrough">First run</a> · <a href="https://bieuzl.github.io/ayllu/">Documentation</a> · <a href="https://github.com/bieuzl/ayllu/issues">Issues</a>
</p>

<p align="center">
  <img src="docs/images/archipelago.png" width="1440" alt="Ayllu panorama with project buildings on islands connected by bridges, agent counts and an island for the next project">
</p>

## Table of contents

- [Overview and why Ayllu](#overview-and-why-ayllu)
- [Installation](#installation)
  - [System requirements](#system-requirements)
  - [macOS](#macos) · [Windows](#windows) · [Verify SHA-256](#verify-sha-256) · [Updating](#updating-the-desktop-app)
- [First-run walkthrough](#first-run-walkthrough)
- [Core concepts and features](#core-concepts-and-features)
  - [Accounts, `@handle` profiles, team spaces and notifications](#accounts-handle-profiles-team-spaces-and-notifications)
  - [Project islands, Atlas, Focus Mode and rooms](#project-islands-atlas-focus-mode-and-rooms)
  - [Agent terminals, image attachments and team communication](#agent-terminals-image-attachments-and-team-communication)
  - [Director Plan and delivery cards](#director-plan-and-delivery-cards)
  - [Usage history, quotas and Prune](#usage-history-quotas-and-prune)
  - [Chat, Task, and Auto](#chat-task-and-auto)
  - [Project tools](#project-tools)
  - [Provider support matrix](#provider-support-matrix)
  - [Agent audit](#agent-audit)
  - [MCP and Skills](#mcp-and-skills)
  - [Background service and SSH monitor](#background-service-and-ssh-monitor)
  - [Local storage and privacy](#local-storage-and-privacy)
  - [Keyboard shortcuts](#keyboard-shortcuts)
- [Visual tour](#visual-tour)
- [Architecture and tech stack](#architecture-and-tech-stack)
  - [Project structure](#project-structure)
- [Development and building from source](#development-and-building-from-source)
  - [Run locally](#run-locally) · [Typecheck and tests](#typecheck-and-tests) · [Package scripts](#package-scripts) · [Package installers locally](#package-installers-locally)
- [Troubleshooting and FAQ](#troubleshooting-and-faq)
- [Roadmap](#roadmap)
  - [Shipped through v3.1.0](#shipped-through-v310) · [Future proposals](#future-proposals)
- [Contributing, security, and license](#contributing-security-and-license)

## Overview and why Ayllu

When you run several agents across terminal tabs, it takes work to remember which folder each session is using, which model received a request, and whether a run is still active, waiting for approval, or finished. Adding a hosted API or a local model introduces another place to track credentials, settings, and results.

Ayllu puts each local project on an island. Click its building to see the team, grouped by role. Select an agent to work in its terminal or ask the Director to delegate. Each project keeps its own working directory, team and queue.

A project can use different engines for different agents. Ayllu runs the interface, orchestration, and persistence on your machine. An installed CLI may use its own hosted service, an API connection sends requests to its configured endpoint, and a local Ollama endpoint can handle inference on the same machine.

| When you need to… | Start here |
| --- | --- |
| Find the run that is waiting for you | Pick the building in **Panorâmica** and check the minimap and **Atividade** feed. Open the pending prompt from the review indicator if the task is waiting for review. |
| Move from a question to project work | Ask in **Conversar**, then switch the composer to **Delegar tarefa** and select automatic routing, a room, or a developer. |
| See what the agent actually ran | Select the agent in the sidebar or on the map. A delegated task has its own tab in the terminal panel. |
| Compare how much context tools use | Open **Prune** to compare command output before and after compression. Open **Uso** to check provider quotas. |

In the panorama above, click a project name to enter its building. Select **+ Projeto** on the empty island to link another folder.

## Installation

| Platform | v3.1.0 download | Use it to |
| --- | --- | --- |
| macOS Apple Silicon (arm64) | [DMG](https://github.com/bieuzl/ayllu/releases/download/v3.1.0/Ayllu-3.1.0-mac-arm64.dmg) | Drag Ayllu into Applications from a disk image. |
| macOS Apple Silicon (arm64) | [ZIP](https://github.com/bieuzl/ayllu/releases/download/v3.1.0/Ayllu-3.1.0-mac-arm64.zip) | Extract the application bundle from an archive. |
| Windows (x64) | [NSIS installer](https://github.com/bieuzl/ayllu/releases/download/v3.1.0/Ayllu-Setup-3.1.0-win-x64.exe) | Choose an installation directory and create a desktop shortcut. |
| Windows (x64) | [Portable EXE](https://github.com/bieuzl/ayllu/releases/download/v3.1.0/Ayllu-3.1.0-win-x64-portable.exe) | Launch directly without running the installer. |
| Both platforms | [SHA256SUMS.txt](https://github.com/bieuzl/ayllu/releases/download/v3.1.0/SHA256SUMS.txt) | Compare the SHA-256 hash of your download with the published value. |

Use the desktop package for your operating system. It includes Electron and the embedded server. Download only one package for your platform and the checksum file from the same release.

### System requirements

| Item | Requirement |
| --- | --- |
| macOS | macOS 13 or later on Apple Silicon (arm64). |
| Windows | 64-bit Windows (x64). The project does not specify a minimum Windows version in its packaging configuration. |
| Disk and RAM | Allow room for the unpacked app, local history, logs, and project files. For scale, a local arm64 app bundle measured about 266 MiB. The project publishes no fixed RAM or disk minimum. Ollama model weights and inference memory are additional and vary by model. |
| AI engine | For a first run, have a hosted API key, an installed and authenticated CLI, or a reachable Ollama server with a model already downloaded. The desktop app includes its runtime. |
| Optional tools | Git for repository status and checkpoints. The package manager and upstream runtime required by a selected CLI or MCP server, if you use one. |

### macOS

1. Download the **arm64 DMG** or **ZIP** and the checksum file. [Verify the download](#verify-sha-256).
2. Open the DMG and drag **Ayllu** into **Applications**, or extract the ZIP and move **Ayllu.app** into **Applications**.
3. Open **Ayllu**. This release lacks an Apple Developer signature and notarization. If Gatekeeper blocks it, go to **System Settings → Privacy & Security → Open Anyway** and confirm the prompt.
4. If the alert says the app is damaged, follow the app-specific instructions in [Troubleshooting and FAQ](#troubleshooting-and-faq). See the [installation guide in the project docs](docs/index.html#downloads) or its [published version](https://bieuzl.github.io/ayllu/#downloads).

### Windows

1. Download the **x64 NSIS installer** or **Portable EXE** and the checksum file. [Verify the download](#verify-sha-256).
2. With **NSIS**, run the installer, choose an installation directory, and open Ayllu from the desktop shortcut. With **Portable**, keep the EXE where you want it and run it directly.
3. Windows may show a SmartScreen warning for the unsigned build. If Windows offers the option and the hash matches, choose **More info → Run anyway**.
4. Both builds write user data to the [desktop data directory](#local-storage-and-privacy), including when you run the Portable EXE from another folder.

### Verify SHA-256

<details>
<summary>Commands for Terminal and PowerShell</summary>

Open a terminal in the download folder. Use the command for the file you saved and compare the hash with the line for the same filename in `SHA256SUMS.txt`.

**macOS**

```bash
shasum -a 256 Ayllu-3.1.0-mac-arm64.dmg
# Or, if you downloaded the ZIP
shasum -a 256 Ayllu-3.1.0-mac-arm64.zip
```

**Windows**

```powershell
Get-FileHash -Algorithm SHA256 .\Ayllu-Setup-3.1.0-win-x64.exe
# Or, if you downloaded the portable build
Get-FileHash -Algorithm SHA256 .\Ayllu-3.1.0-win-x64-portable.exe
```

Proceed when the hashes match. If they differ, download the file again from the release page.

</details>

### Updating the desktop app

Ayllu checks GitHub Releases automatically when enabled and delivers new version alerts to the topbar **Notification Center** as well as **Configurações → Atualizações**. Click **Verificar atualizações** at any time; if a newer version is available, choose **Baixar atualização**, verify the download, quit Ayllu and repeat the installation for your platform. For the portable build, replace the EXE. Ayllu stores project registrations and local history separately from the installed application.

## First-run walkthrough

You can explore a local project before connecting an AI provider. Ayllu uses the original files and stores local project data in the folder’s `.ayllu` directory. The steps below use the Portuguese desktop labels.

1. **Open a folder.** Click **Escolher pasta…**, review the suggested name and click **Continuar**. Choosing a folder you already added reopens its project.
2. **Connect when ready.** Choose an installed CLI and click **Testar e conectar** or select **Continuar sem IA**. To connect a hosted API or Ollama later, go to **Configurações → Agentes → Conectar IA**.
3. **Open a terminal.** Click **Abrir projeto**. In the desktop app, select an agent on the left, then click the name or icon of a connected CLI such as **OpenAI Codex**. Use **Retomar** to select an earlier Codex or Claude Code session.
4. **Work with your team.** Ask the Director in its terminal to delegate a task. Select the specialist to follow the work, then return to the Director to continue.
5. **Switch projects.** Click the project name for recent folders or **+** to add another. Each project keeps its draft and terminal while the window stays open. On restart, Ayllu tries to select the most recent project.

| Connection | What to do |
| --- | --- |
| Installed CLI | Sign in or configure credentials in your system terminal first. In onboarding, choose a detected CLI and click **Testar e conectar**. In settings, choose a CLI from **CLI instalada**. Use **Buscar de novo** during onboarding or **Re-escanear** in settings after installing a CLI. |
| Hosted API | In **Chave de API**, choose a provider, check the model and base URL, and enter a key or name the environment variable available to the app process. Click **Conectar**. |
| Local Ollama | Start Ollama and make a model available, for example with `ollama pull qwen2.5-coder:7b`. In **Chave de API**, pick **Ollama Local**, set the base URL to `http://localhost:11434` for a local instance, enter the exact installed model tag, and click **Conectar**. |

<details>
<summary>Check each part of your first run</summary>

- Check the agent name, CLI and working directory in the terminal before submitting a request.
- The active avatar and the message **Executando no projeto** show that a developer has taken the Task. If the Director is waiting for approval, complete the prompt review first.
- A response from the assigned developer and the final delivery event show how a Task returns to the Director. With archiving enabled, Ayllu also saves the developer output as Markdown in the project.

</details>

## Core concepts and features

### Accounts, `@handle` profiles, team spaces and notifications

- **Dawn Launch Screen & Sign-in.** On first desktop launch, Ayllu opens a dawn pixel-art launch screen (respecting `prefers-reduced-motion`) to sign in with **GitHub** or **Google** using PKCE OAuth. After the first online sign-in, Ayllu encrypts the refresh token and local session cache with Electron `safeStorage`. On later launches without internet access, Ayllu restores your profile offline so **local projects** and **local-network direct team rooms** keep working uninterrupted.
- **Settings → Profile (`@handle`).** In **Configurações → Perfil**, choose a unique `@handle` (3–24 lowercase characters: `a-z`, `0-9`, `.`, `_`, `-`), set your display name, and review your connected provider status (GitHub or Google).
- **Team Spaces & `@handle` invitations.** Owners and administrators can manage shared spaces, project access overrides, and presence without uploading project folders or terminal sessions. Invite teammates directly by **`@handle`**—delivered to their Notification Center with one-click **Accept** or **Decline**—or generate a one-time `ayllu://espaco/...` link valid for seven days. See [accounts, profiles and team spaces](docs/contas-e-equipes.md) for roles, privacy limits and Supabase setup.
- **Persistent Notification Center.** The topbar bell shows the unread badge count and keeps a persistent inbox alongside ephemeral arrival toasts. It tracks pending `@handle` team invitations (with **Accept** / **Decline** actions) and available GitHub Release updates.

### Project islands, Atlas, Focus Mode and rooms

| On the map | In the runtime |
| --- | --- |
| Cities and buildings | **Panorâmica** frames one city at a time. Travel with the arrows or search across cities in **Atlas**. Each city holds six buildings, and you can start another at any time. |
| Organization | In **Atlas**, use the star to favorite a project and the row controls to move or archive it. Rename a city from the sidebar. Archiving keeps the folder and history. Restore projects under **Archived**. |
| Focus Mode | Open **Mais opções → Modo foco** on windows 860 px or wider to dedicate the screen to the terminal and agent list while keeping Panorama one click away. |
| Rooms and avatars | Rooms group roles such as prompt engineering, core engineering, UI, and QA. Each avatar has an engine, a role, and a status. The agent list lets you search by agent, room, or account and filter by activity. |
| Minimap | Switch between **Salas** and **Cidade** to find a room or another project. Change the building style in **Settings → Projects → Edit → Details**. |
| Lighting | The control beside the zoom buttons cycles through **Auto**, **Manhã**, **Tarde** and **Noite**. Auto follows the local clock. Lighting only affects the map. |

**Background execution.** Closing the window keeps agents, terminals and shared rooms running by default. Choose **Quit Ayllu** in the system menu to stop. Adjust startup and idle sleep in **General → Behavior**. See [recovery rules and optional Linux service](docs/segundo-plano.md) for details. Automations are stored in encrypted storage.

**Desktop invitations.** Open **Teams** in the top bar, **More options → Team rooms** or the people icon in Atlas. Choose **Invite people**, enter a room name and a display name, set access, then send the single-use link privately. The recipient selects **Join with a link** in Ayllu. Links last up to 24 hours. The host must keep the room open. To return after restarting, select **Remember this room on this computer** when hosting or joining. The host must also save the room to reopen it with **Resume room**. Use **Show team on map** to follow teammates in a local project. Local network mode is the default and works offline after initial sign-in. Experimental Internet mode uses public peer discovery and may fail on restrictive networks.

**Code inspection.** In [Team rooms → Inspect](docs/atlas-e-salas.md#inspeção-de-código), the owner previews and shares selected files as a read-only snapshot. Contributors can annotate lines. Viewers need explicit permission to comment. The owner can revisit open notes in Files and new delivery forms.

**Clone from an invite.** In **Teams**, choose **Contributor** and select a GitHub project. The contributor can choose a folder, clone the repository and open the local copy in Ayllu. Public repositories work without signing in. For private ones, use your own GitHub CLI session or token with read access. Room access does not change GitHub permissions. [Walkthrough and two-network test](docs/atlas-e-salas.md#clonar-pelo-convite).

**Code collaboration.** In **Team rooms → Code**, select a GitHub project or isolated task. Check which relative file names to share. Ayllu compares paths in the same repository and shows overlaps. Room reviews apply to a fixed list and commit. **Check GitHub** privately checks recent open pull requests using the configured token or GitHub CLI. It does not push changes or approve pull requests.

**Cross-device coordination.** In [Team rooms → Coordination](docs/atlas-e-salas.md#coordenação-entre-computadores), reserve files for a local agent, check direct dependencies and see who is waiting on whom. When your turn comes, confirm the start of an isolated task.

**Delegation.** In [Team rooms → Delegation](docs/atlas-e-salas.md#delegação-entre-computadores), offer a development agent or send a request to a teammate. The Director suggests an agent based on specialty and visible workload. The recipient reviews and authorizes each local run.

Viewers can follow shared activity. Contributors can also publish selected agent roles, states and optional public labels. Terminals stay local. Sharing source files for inspection requires explicit selection. See [direct rooms and optional self-hosting](collaboration/README.md). Back up your Ayllu profile before upgrading from v2.x, as v3.0.0 upgrades the local database to schema 8.

In Electron, each agent works in its terminal and can reach other agents through `ayllu-equipe`. The communication window shows the history of agent exchanges.

**Web version.** Each project has its own request queue and working directory. You can leave routing on automatic, choose a room, or target a specific agent. Automatic routing uses the first matching configured rule and defaults to core engineering. An eligible developer in the target room takes priority. If no one in that room is available, the cross-room fallback setting controls whether routing can look elsewhere. **Parar** cancels the active run and clears the project's pending queue.

In a browser, open **More options → Request queue**. Send another request during a run and select the queue count in chat. Use the arrows to reorder pending requests or the trash icon to cancel one. The active request continues. If another window changes the queue, check the updated order before trying again.

Pending web requests are encrypted in local SQLite and resume after restart. Review interrupted requests manually. Direct terminal commands and scheduled delivery cards have separate controls. Queue previews show up to 180 characters and hide text that resembles credentials. Keep secrets out of requests because chat history is stored separately.

The project size sets the floor plan. **Estúdio** combines engineering and QA in one workroom, **Agência** gives product, engineering, and QA separate rooms, and **Sede** adds dedicated prompt, data, delivery, and infrastructure rooms. The team editor lets you assign an agent to a room, give it a role and instructions, and select its account.

Agent energy reflects the remaining share of the configured token ceiling. An agent can go into cooldown after exhausting its budget or receiving a rate-limit response, depending on its settings. During developer routing, a rate-limit failure can pass the task to another eligible developer. The handoff can include `.ayllu/estado.md` and a Git briefing.

<details>
<summary>Project context, files, and Git</summary>

- Tasks can include `AGENTS.md`, `CLAUDE.md`, and text from project files, according to the context settings and size limits.
- CLI agents run in the project working directory. For Gemini, OpenAI-compatible endpoints, and Ollama, the Task pipeline can also save explicitly labeled file blocks within the project when API writes are allowed in **Segurança**.
- The workspace exposes project files, Markdown notes, and saved deliveries. Git can show the current branch, changed files, and recent commits. Checkpoint creation is configurable for Git projects.

</details>

### Agent terminals, image attachments and team communication

When creating a project with a team, choose **IA do Diretor** for the Director. Unassigned specialists automatically use the only ready AI account. When several are ready, Ayllu waits up to two minutes for a choice and remembers it for that agent in this project. Cancel to stop the request. With no ready accounts, connect one in **Agentes**. An installed CLI may still require login.

In the desktop integrated terminal, **universal image attachment** works with any AI CLI (Claude Code, Codex, Gemini CLI, and others): paste a screenshot (`Cmd/Ctrl+V`), drag and drop an image file onto the terminal, or click the attach image button. Ayllu saves the image to a session-isolated temporary file and inserts its quoted path into the terminal input so the active CLI can read it directly.

In the Director’s terminal, try “Ask Eng. Frontend to review header.ts” using the actual agent name, or select the agent directly. Click the developer in the sidebar or on the map to follow the task and its output in a separate tab alongside the interactive terminal. A request aimed at a specific developer stays with that developer.

Local search ranks paths using explicit file references, request terms and common Portuguese and English equivalents. It considers up to 100,000 candidate paths and selects up to 256 for reading, with a 32 KiB file limit. Attachments default to 24 KiB total, with separate limits for root instructions. Path, text, link and Git exclusion filters reduce the risk of attaching secrets. Review CLI permissions because providers can read files directly. Delegations, deliveries and consultations respect the project's automatic memory setting.

At startup, up to three overdue scheduled deliveries run concurrently. Interrupted regular requests remain in history for manual review. Automatic Git checkpoints require a clean baseline and skip suspicious or large changes. To reproduce the local scale checks, run `npm run build:ts`, `node scripts/bench-contexto.mjs` and `node scripts/bench-agentes.mjs`. They use synthetic files and local communication between simulated agents.

In the desktop app, select an agent to return to an open session. For a new session, click the provider name, its icon or **Iniciar terminal**. The **Terminal** option opens your system shell in the project folder. Check the folder above the prompt before running commands.

The Director can delegate in the background through `ayllu-equipe`. Agents can also send messages and consult specialists while working in the project, even without a delivery card. Open **Comunicação da equipe** beside **Entregas** to read a question and its replies together. Search by text, filter by participant or choose **Sem resposta** to see who still owes a reply.

### Director Plan and delivery cards

Open **Entregas → Nova ficha → Plano do Diretor** to plan a structured delivery before invoking a model:

- **Local simulation.** Compares agent specialty, availability, assigned account, and known quota balance locally without calling an AI model. Suggestions take effect only when you apply them.
- **Isolated Git worktrees.** Runs work on a dedicated branch and worktree so you can inspect diffs, spot overlapping edits, and comment on lines before merging.
- **Auto-verify, bounded auto-fix & optional reviewer.** When security settings allow, enables automatic verification after execution, authorizes at most one bounded auto-fix attempt on a non-zero exit followed by re-verification (revalidating agent and quota), and optionally sends the diff to a reviewer. Final acceptance remains manual.
- **Crash recovery & project memory.** Interrupted delivery cards verify the diff signature on restart, protect partially staged Git indexes and merge conflicts for manual review, and never replay pre-crash approved commands. After accepting a card, **Preparar memória do projeto** drafts a memory entry from the request and criteria for review before saving.

### Usage history, quotas and Prune

The top bar displays the lowest known remaining quota or local account budget. Green means above 50%, yellow means above 20% through 50%, red means 20% or less. Unknown balances stay neutral. With automatic rest enabled, agents affected by an exhausted Codex, Antigravity or Kimi quota move to their bunks until renewal or a switch to an available AI. Manual rest is independent.

- **Uso** shows session usage and any remaining quotas and reset times reported by connected providers.
- **Usage History & Budget Projection.** From **Uso** or **Prune**, open **Histórico de consumo** to inspect aggregated counts over today, 7 days, or 30 days broken down by project, agent, or account (without storing prompt text). Budget projections estimate remaining runway from your local budget ceiling and prior active daily averages (requiring at least two previous active days and excluding today).
- The **Prune** switch applies to all projects, including new ones. Click the name to compare output sizes in bytes, or open an agent’s details to see savings attributed to that agent. Token savings are estimates based on the reduction in tool output (approximated at 4 bytes per token). Check your provider for actual billing.
- In **Configurações → Prune**, start with **Econômico** and try **Testar compactação**. The sample stays out of your totals. **Forte** and **Super forte** can hide log details that help diagnose errors.
- The full engine needs Python 3.10+. The optional local proxy handles compatible OpenAI and Anthropic API requests. CLI automation uses separate hooks. **Aplicar em todos** writes hooks to current project folders. Repeat for new folders and start a new CLI session.

### Chat, Task, and Auto

These modes are exclusive to the web version. In Electron, use the agent terminals.

| Mode | What happens |
| --- | --- |
| **Chat** | The Director or a fallback agent answers directly in the conversation. Chat uses the assigned account or asks you to choose if several are ready and none is assigned. It uses a short conversational prompt and skips the task pipeline. Codex uses read-only mode for Chat. |
| **Task** | The project queue routes the request through the team. Optional prompt review, agent handoffs, post-delivery checks, and QA depend on configuration. The run has its own status in local history. |
| **Auto** | A heuristic checks the request wording and whether you targeted an agent. Project work can enter Task mode, while questions and standalone examples generally enter Chat. Pick a mode explicitly to control routing. |

In **Equipe**, conversation mode can include up to two recent exchanges with the same folder, account and model. Starting a task or stopping the server clears that in-memory context. **Detalhes** inside **Equipe** shows command summaries and team run results from the active run bar or the matching reply. Interactive **Terminal** sessions use the CLI’s own authentication and permissions. The floating terminal in **Ferramentas** runs individual commands.

<details>
<summary>What happens from dispatch to delivery</summary>

1. Both Chat and Task go into the selected project's queue. A project processes one request at a time. You can switch buildings while a request continues in another project.
2. A Task creates a run record. If prompt review is enabled, an available prompt engineer can refine the scope before the Director presents the prompt for approval, editing, or dismissal.
3. The developer receives the approved or original prompt plus the configured project context. Ayllu can archive the response as Markdown under `.ayllu/artefatos/`.
4. A configured post-delivery command runs or asks for approval, according to the security settings. If QA is enabled and a reviewer is available, the reviewer receives an excerpt of the developer's response for inspection.
5. On completion, the Director receives the handoff and Ayllu updates the run record and `.ayllu/estado.md`. Git checkpoints require a Git repository and the checkpoint setting.

</details>

### Project tools

| Surface | What you can do |
| --- | --- |
| **Projetos** | Check the linked folder or change the name, folder, color, and post-delivery command for a building. |
| **Tarefa isolada** | From the terminal launcher or the composer, start a task on its own branch and worktree. Open **Entregas** to inspect the diff, spot overlapping edits and click a line number to leave a local comment or request a change. |
| **Entregas → Nova ficha** | Enter the request, acceptance criteria, agent and verification command. Start now or schedule a time. If Ayllu is closed when the card is due, it starts on next launch. |
| **Comparar com PRs abertos** | With a GitHub remote and the `gh` CLI, check for overlapping paths in open pull requests targeting the same branch. This is a manual, read-only query. |
| **Entregas → Executar verificação** | Review the changed files, then run the verification command. The card records its output and exit code. |
| **Git** | Inspect the branch, changes, and recent commits. If you enable automatic checkpoints, a completed Task can stage and commit changes locally. |
| **Workspace Flutuante** | Open terminal tabs for commands, create and preview Markdown notes, open existing notes, or open a browser tab. The floating terminal runs commands in the active project with the app's command checks and approval flow. |

### Provider support matrix

| Provider or preset | Type | Authentication | Endpoint or model default |
| --- | --- | --- | --- |
| Google Gemini | API | API key or `GEMINI_API_KEY` | Gemini `generateContent`, preset `gemini-2.5-flash`. |
| OpenAI | API | API key or `OPENAI_API_KEY` | OpenAI Chat Completions, preset `gpt-4o-mini`. |
| Anthropic Claude | API | API key or `ANTHROPIC_API_KEY` | Anthropic Messages, preset `claude-sonnet-4-20250514`. |
| OpenRouter / compatible endpoint | API | API key or a configured variable such as `OPENROUTER_API_KEY` | OpenAI-compatible `/chat/completions`. The preset uses OpenRouter and `openai/gpt-4o-mini`. Set the base URL and model for other compatible endpoints. |
| Ollama Local | Local | No API key field for this preset | Reachable Ollama server, default `http://localhost:11434`. The preset is `qwen2.5-coder:7b`. Use a model tag installed on that server. |

<details>
<summary>All 27 built-in CLI profiles</summary>

A CLI connection requires its executable on the app's `PATH` or a configured absolute path. Authentication is delegated to the tool. The installer column lists the package manager configured in Ayllu's catalog. Installing through the catalog requires that package manager on the host. You can also install a platform-compatible executable yourself. Profile presence describes detection and invocation support in Ayllu. Upstream availability and login requirements vary by platform.

| CLI profile | Type | Executable | Authentication | Catalog installer |
| --- | --- | --- | --- | --- |
| Antigravity | CLI | `agy` | Through the CLI | Antigravity app, enable `agy` |
| Claude Code | CLI | `claude` | Through the CLI | `npm` |
| OpenAI Codex | CLI | `codex` | Through the CLI | `npm` |
| Gemini CLI | CLI | `gemini` | Through the CLI | `npm` |
| GitHub Copilot | CLI | `copilot` | Through the CLI | `brew` |
| Kimi | CLI | `kimi` | Through the CLI | `brew` |
| Cursor CLI | CLI | `cursor-agent`, `agent` | Through the CLI | `npm` |
| [Grok CLI · Superagent](https://github.com/superagent-ai/grok-cli) | CLI | `grok` | xAI API key | `bun` or SHA-256 verified download on Apple Silicon Macs without Bun |
| Qwen Code | CLI | `qwen` | Through the CLI | `npm` |
| Mistral Vibe | CLI | `vibe` | Through the CLI | `pip` |
| Aider | CLI | `aider` | Through the CLI | `pip` |
| Cline | CLI | `cline` | Through the CLI | `npm` |
| OpenCode | CLI | `opencode` | Through the CLI | `npm` |
| Amp | CLI | `amp` | Through the CLI | `npm` |
| Factory Droid | CLI | `droid` | Through the CLI | `npm` |
| Kiro | CLI | `kiro-cli`, `kiro` | Through the CLI | `brew` |
| Hermes | CLI | `hermes` | Through the CLI | `pip` |
| MiMo Code | CLI | `mimo` | Through the CLI | `npm` |
| Goose | CLI | `goose` | Through the CLI | `brew` |
| Ollama | Local via catalog | `ollama` | Local model and running service | `brew` |
| Continue | CLI | `cn` | Through the CLI | `npm` |
| Qoder CLI | CLI | `qodercli` | Through the CLI | `npm` |
| Kilo | CLI | `kilo` | Through the CLI | `npm` |
| Trae | CLI | `trae` | Through the CLI | `pip` |
| CodeBuff | CLI | `codebuff` | Through the CLI | `npm` |
| Roo Code | CLI | `roo` | Through the CLI | `npm` |
| DeepSeek | CLI | `deepseek` | Through the CLI | `npm` |

Ayllu checks the executable and its version when testing a CLI connection. A detected executable can still require login, a provider key, or local model setup. Tools such as `git`, `gh`, and `glab` support project workflows and are excluded as AI engines. See the [profile definitions](src/config/agent-profiles.ts) for aliases and invocation options.

</details>

Detecting `ollama` in the CLI catalog is a second way to add an account. Activating that catalog entry creates an **Ollama Local** HTTP connection to the local service. Enter the base URL directly in **Conectar IA** to use a different host or port.

| Connection | What the backend checks when asked to test an account |
| --- | --- |
| Installed CLI | Resolves the executable and runs `--version`. To check that your login works, run a request through the intended CLI. |
| Hosted API | Sends a short generation request through the selected adapter. The credential, base URL, and model must work together. |
| Ollama | Queries `/api/tags` and reports the number of models the service lists. Check that the model tag selected in Ayllu appears in that list. |

For an individual CLI, **Agentes** can store an executable override, extra arguments and environment variables. Model and reasoning settings depend on what the built-in profile exposes. Codex uses read-only execution for Chat and workspace-write for Task. Antigravity runs in plan mode for Chat.

### Agent audit

Open **More options → Agent audit**, select the shield in **Activity**, or search for “Agent audit” with ⌘K or Ctrl+K. Select a run to inspect duration, token usage, MCP decisions and observed file changes. Filter by agent, status or event. When one agent hands work to another, the run shows the sending agent and the reason. Search also matches the sender, reason, tool names and file paths. Older runs without this information keep their original records.

![Test store run showing an approved call, a denied call and a modified file](docs/images/ayllu-auditoria.png)

The list shows the latest 100 runs per project starting with this version. The local SQLite audit table excludes prompts, replies, MCP arguments and file contents. Removing a project removes its audit history. Clearing the activity panel only clears the visual log.

CLI tasks compare file metadata before and after a run in a Git root or worktree. Concurrent changes can have other sources. Partial results may omit protected paths or entries beyond the limit. For API responses written to disk by Ayllu, the panel shows the files it saved. Token estimates are marked separately from reported counts and unavailable usage. The MCP timeline covers tools managed by Ayllu. Independent terminal commands are outside its scope.

### MCP and Skills

Open **Settings → Agents → Integrations → MCP servers**. Choose a template or **Custom MCP** and select a project. Global scope applies to all projects. Try the [local demo without credentials](docs/mcp.md) (guide in Portuguese).

| Catalog template | What to supply |
| --- | --- |
| Context7, Playwright | The preset supplies the command and arguments. Both require `npx` on the app's PATH. |
| GitHub | A GitHub token in `MCP_BEARER_TOKEN`. |
| Filesystem | The directory the server should have access to. |
| Supabase | An access token in `SUPABASE_ACCESS_TOKEN`. |

Local templates use `npx`, which can download and run code. Review the source and arguments before confirming **Discover tools → List tools**. Discovery starts the local process (stdio) or contacts the configured endpoint (Streamable HTTP). Use HTTPS for remote servers.

Each tool starts on **Block**. Choose **Ask** to review arguments and approve one call at a time, or **Allow** to skip Ayllu’s prompt. Enable the server, save and start a new task with the Codex or Claude Code CLI. These rules apply to tools Ayllu provides to those tasks. Chats, consultations and interactive terminals are outside this flow.

**Skills** are reusable text instructions injected into task prompts. Use **Configurações → Skills** to manage built-in or custom instructions, enable a Skill globally, or assign it to individual agents. A task can combine global Skills, agent-specific Skills, and room guidance. Examples include planning before editing, checking the root cause of a bug, and keeping diffs focused.

Use **Atalhos de Prompt** inside **Skills** to save reusable requests for the project composer. These shortcuts fill the request text and can preselect a room. In a browser, review the request and send it from **Equipe**.

**Agents → Integrations → Code providers** handles service connections separately from AI engines and MCP. It supports GitHub and GitLab through their CLI or a token, Bitbucket through an access token or email and API token, Azure DevOps through an organization and PAT, and Linear through an API key.

### Background service and SSH monitor

- **Linux systemd service.** Run the standalone backend as a non-root background service with `npm run start:service` (`node server.js --servico`), `AYLLU_DATA_DIR`, and `AYLLU_SOCKET_DIR` using the sample unit in [`deploy/ayllu.service`](deploy/ayllu.service). See [background execution and recovery rules](docs/segundo-plano.md).
- **Optional read-only SSH Unix-socket monitor.** Disabled by default. Setting `AYLLU_MONITOR_DIR` to a private directory (`chmod 700`, separate from data and admin sockets) opens a read-only Unix socket exposing only numbered-project totals (no names, paths, commands, or control actions). Forward it locally over SSH (`ssh -N -L 127.0.0.1:14761:/path/to/ayllu.sock user@host`) to check status from another device. See [Unix monitor setup](docs/versao-unica.md#monitor-opcional-em-unix).

### Local storage and privacy

| Location | Contents |
| --- | --- |
| `~/Library/Application Support/Ayllu/` on macOS | Default desktop data directory. |
| `%APPDATA%\Ayllu\` on Windows | Default desktop data directory for both builds. |
| `ayllu.db` inside the data directory | SQLite settings, projects, teams, integrations, chat messages, and task runs. Write-ahead logging (WAL) can create `ayllu.db-wal` and `ayllu.db-shm` alongside it. |
| `logs/ayllu.log` and `logs/electron.log` | Rotating backend and desktop logs. |
| `vault.key.enc` or `vault.key` | A master key protected by Electron `safeStorage` when available, with a local key file as fallback. |
| `.ayllu/` inside the project folder | Project state (`estado.md`), saved deliveries (`artefatos/`) and Markdown notes (`notas/`). |

Ayllu uses AES-256-GCM for secrets in local configuration storage. The local server validates the session token and origin for protected HTTP and WebSocket requests. Ayllu validates project paths for its own file operations. A CLI runs as a local process with permissions governed by that tool and the selected profile.

On desktop, the first sign-in authenticates with GitHub or Google via PKCE OAuth and stores an encrypted session cache via `safeStorage`, allowing offline work on local projects and local-network team rooms afterward without mandatory telemetry. Hosted API requests and CLI sign-ins follow the configured provider's data practices. The release checker contacts GitHub, and configured MCP clients can call their own endpoints. Ayllu 3.0.0 does not export `.ayllu/mcps.json`; [review older files](docs/mcp.md#migração) from earlier versions, which may contain tokens. In **Geral → Atalhos & Backup**, you can export a configuration backup with secrets masked or export sanitized diagnostics. The configuration backup covers settings, while chat and task history live in the SQLite database.

<details>
<summary>Configuration transfer and diagnostics</summary>

- **Configuration export** includes project definitions, teams, provider settings, and other preferences. It masks stored credentials. After restoring to a new profile, enter the credentials that the destination profile needs.
- **Project files** remain in the folders linked to Ayllu. The configuration export records their paths. If you move a project, update its folder in **Projetos**.
- **Diagnostics export** includes the app and runtime versions, database metadata, selected settings, and recent sanitized log entries. The backend and Electron logs each rotate at 5 MiB with up to three older files. [Logger implementation](src/logging/logger.ts)

</details>

### Keyboard shortcuts

`Mod` is **⌘** on macOS and **Ctrl** on Windows. `Alt` is **Option** on macOS.

| Shortcut | Action |
| --- | --- |
| `Mod+/` or `?` | Open or close shortcut help. |
| `Mod+Alt+P` | Toggle panorama. |
| `Mod+Alt+A` | Focus agent search. |
| `Mod+Alt+M` | Focus the current agent terminal in Electron or the Director input in a browser. |
| `Mod+Alt+O` | Focus the project selector. |
| `Mod+Enter` | In a browser, submit from the first-request field in onboarding or from the Director input. |
| `Enter` / `Shift+Enter` | In a browser, send / insert a line break in the Director input. |
| `Mod+K` | Open the command palette. |
| `Mod+F` | Search Settings. |
| `Esc` | Close a modal or return to the map. |

<details>
<summary>Shortcuts in the floating workspace</summary>

These apply when the floating workspace is open and focus is outside an editable field.

| Shortcut | Action |
| --- | --- |
| `Mod+T` | Open a terminal tab. |
| `Mod+M` | Create a Markdown tab. |
| `Mod+O` | Open the Markdown file picker. |
| `Mod+B` | Open a browser tab. |
| `Mod+W` | Close the floating workspace. |

</details>

## Visual tour

### From a Chat reply to a Task

![The Atlas Studio Director panel with a completed Chat reply and a Codex Task in progress](docs/images/ayllu-chat.png)

In the web version, the Director's reply appears with an **OpenAI Codex** label. Below it, the next request is already in **Tarefa**, routed to **Dev Alfa** in the core engineering room. The agent list and minimap show where that work is happening while the request stays visible. Open **Detalhes** from the active run or matching reply in **Equipe** to inspect execution output from this CLI run.

### Connect an engine

![The Connect AI dialog with Ollama Local, a model tag, and a loopback URL](docs/images/ayllu-providers.png)

In **Agentes**, the **Conectar IA** dialog has **CLI instalada** and **Chave de API** tabs. The screenshot shows the Ollama preset on the second tab, with a model tag and loopback base URL. It shows which values to change when your Ollama service runs at a different address or has a different model installed.

### Browse the MCP catalog

![Logística server with shipping estimates set to ask and changes blocked](docs/images/ayllu-mcp.png)

In the **Loja** project, agents need approval to check shipping estimates. The tool that changes shipping estimates stays blocked. See the [approval dialog and local example](docs/mcp.md) in Portuguese.

You can reproduce these views using **Diretor Geral**, **Agentes**, and **Provedores & CLIs** in any local project. The captures show the desktop interface in Portuguese and use **Atlas Studio** and **Loja** as example projects.

## Architecture and tech stack

Electron starts the HTTP and WebSocket server in its main process. The renderer loads the interface from that server over loopback. A TypeScript preload exposes the native folder picker and session token over IPC. In development, the standalone server serves the same renderer and supplies its token in the same-origin HTML.

```mermaid
flowchart LR
    subgraph Desktop["Electron desktop application"]
        Main["Main process<br/>Window, native folder picker, safeStorage"]
        UI["Renderer<br/>Canvas 2D map, DOM panels, onboarding"]
        Node["Embedded Node.js server<br/>HTTP routes and WebSocket handlers"]
        Core["TypeScript services<br/>Project queues, routing, execution"]
        Main -->|"Starts on a local port"| Node
        Main -->|"Session token and folder picker via preload IPC"| UI
        UI <-->|"Loopback HTTP and authenticated WebSocket"| Node
        Node <--> Core
    end
    Core <-->|"Settings, chat, task history"| DB[("SQLite in WAL mode")]
    Core <-->|"Project files, Git state, Markdown deliveries"| Workspace["Local project directory"]
    CLI -->|"Runs in the project working directory"| Workspace
    Core <-->|"HTTP requests and responses"| API["Gemini, OpenAI-compatible, Anthropic APIs"]
    Core <-->|"HTTP generation"| Ollama["Ollama service"]
    Core <-->|"Child process, stdout and stderr"| CLI["Installed AI CLI"]
    Core -->|"Project scope and tool permissions"| MCP["Temporary MCP bridge per task"]
    CLI <-->|"Codex and Claude Code tasks"| MCP
    MCP <-->|"Per-call review when required"| UI
    MCP <-->|"stdio or Streamable HTTP"| Tools["Configured MCP servers"]
```

| Layer | Technology | Role |
| --- | --- | --- |
| Desktop shell | Electron, Chromium, preload IPC | Hosts the window, opens a native folder picker, and gives the renderer its session token. |
| Interface | HTML, CSS, JavaScript, Canvas 2D | Draws the map and minimap and provides the settings, chat, and terminal panels. |
| Transport | Node.js HTTP and `ws` | Serves static assets and local routes. Exchanges project requests, snapshots, and execution events over WebSocket. |
| Orchestration | TypeScript services | Resolve request mode, queue work, select agents, run adapters, and record results. |
| Persistence | `node:sqlite`, WAL, Zod | Stores and migrates the local database, validates inputs, and persists configuration. |
| Engines and tools | HTTP adapters, child processes, MCP client and bridge | Connects inference providers, manages CLI output and checks access to each MCP tool supplied to a task. |
| Packaging and release | Electron Builder and GitHub Actions | Packages macOS arm64 and Windows x64 artifacts and publishes checksums with the release. |

<details>
<summary>Local HTTP routes and WebSocket events</summary>

| HTTP route | Purpose |
| --- | --- |
| `GET /api/health` | Local health check without a session token. |
| `GET /api/db/info` | Database path, statistics, and recent task runs. |
| `GET /api/backup/export` | Export configuration JSON with secrets masked. |
| `POST /api/backup/import` | Validate and restore configuration. |
| `GET /api/diagnostics/export` | Export sanitized logs and runtime metadata. |
| `GET /api/updates/status` | Return the cached update status and auto-check preference. |
| `GET /api/updates/check`, `POST /api/updates/check` | Query GitHub Releases and compare the available version. |
| `PATCH /api/updates/preferences` | Update automatic release-check preferences. |
| `POST /api/updates/dismiss`, `POST /api/updates/link` | Dismiss a release notification or resolve an update download link. |

Protected HTTP routes use the `x-ayllu-token` session header. WebSocket connections also validate the session and origin. The renderer and server exchange messages identified by the `t` field.

| WebSocket message | Direction | Purpose |
| --- | --- | --- |
| `comando` | Renderer → server | Queues a request with its project, mode, review preference, and routing target. |
| `revisar` | Server → renderer | Presents the pending prompt for review. |
| `aprovar`, `descartar`, `parar` | Renderer → server | Resolves a pending review or stops project execution. |
| `execucaoIa` | Server → renderer | Reports the engine, execution ID, stage, output, and final state. CLI output events include `stdout` and `stderr`. |
| `passagem`, `log`, `snap` | Server → renderer | Reports a handoff, appends activity, or updates the map and agent state. |
| `executarTerminal`, `terminalSaida` | Renderer → server, server → renderer | Runs a command in the embedded project terminal and returns output or exit status. |
| `pruneEstado` | Server → renderer | Pushes current Prune engine status, active level, and byte-savings counters. |
| `historicoUso` | Bidirectional | Queries and returns aggregated daily usage history and budget projections. |
| `auditoriaAgentes` | Bidirectional | Queries and returns per-project agent audit runs, handoffs, MCP decisions, and file changes. |
| `inspecaoLocal` | Bidirectional | Reads approved project file snapshots for local and team code inspection. |

These interfaces serve the local renderer. See the [HTTP routes](src/routes/index.ts), [WebSocket handlers](src/ws/handlers.ts), and [orchestrator](src/services/orchestrator.ts).

</details>

### Project structure

```text
ayllu/
├── electron/          Desktop entry point, account/offline cache, terminal and TypeScript preload
├── public/            HTML, CSS, map renderer, interface, notifications and onboarding
├── collaboration/     Direct rooms store, code inspection, coordination, delegation and relay server
├── deploy/            Sample Linux systemd service unit (ayllu.service)
├── supabase/          PostgreSQL migrations (spaces, @handles, notifications) and SQL tests
├── src/
│   ├── config/        Settings, storage, profiles, skills and project presets
│   ├── db/            SQLite migrations, queries and configuration writes
│   ├── logging/       Rotating logs and fatal error handling
│   ├── routes/        Local HTTP endpoints
│   ├── security/      Session authentication, path guards and secret vault
│   ├── server/        Wires configuration and services into the server runtime
│   ├── services/      Project queues, orchestration, adapters, Prune and integrations
│   └── ws/            WebSocket connections and message handlers
├── scripts/           Build, release, load test, Playwright and verification scripts
├── tests/             Node.js automated tests, Playwright UI/Electron suites and SQLite fixtures
├── docs/              GitHub Pages site, guides, validation reports and screenshots
├── build/             Packaging icons
├── .github/workflows/ CI, desktop release and Pages workflows
├── server.js          HTTP, WebSocket and Unix-socket monitor server entry point
└── package.json       Dependencies, scripts and desktop packaging targets
```

For a UI change, start with `public/index.html` and `public/app.js`. See `public/archipelago.js` for the islands and bridges, `public/world.js` for buildings, `public/cli.js` for terminals and `public/onboarding.js` for first run. For routing or execution behavior, follow the handlers in `src/ws/` into `src/services/`.

## Development and building from source

Use **Node.js 22**, the version configured in CI and release workflows, with npm and Git. The server uses the built-in `node:sqlite` module. Build desktop packages on the corresponding release host (Apple Silicon macOS or Windows x64).

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
npm install
```

### Run locally

Use the Electron entry point for native folder picking and the desktop window.

```bash
npm run electron:dev
```

For renderer and backend work in a browser, use the standalone entry point.

```bash
npm start
```

Open `http://127.0.0.1:4760` or the local address printed at startup. The standalone server uses the repository root for data when that directory is writable. Set `AYLLU_DATA_DIR` in the process environment to test with a separate profile.

### Typecheck and tests

```bash
npm run typecheck
npm test
```

The automated test suite includes **439+ tests** covering authentication, accounts and PostgreSQL spaces (`@handle` profiles, invites, notifications), path and command validation, the vault, SQLite migrations and crash recovery, AI adapters, Director Plan, Prune, usage history, MCP permissions, collaboration rooms, onboarding, logging, project services, and process tracking. End-to-end Playwright suites exercise the browser UI (`npm run test:ui`) and the Electron desktop app (`npm run test:electron`). CI runs the type check and tests on macOS, Windows, and Linux.

CI installs dependencies from the lockfile with `npm ci`. Its Linux job also audits production dependencies. The migration tests use a versioned SQLite fixture in `tests/fixtures/`. [CI workflow](.github/workflows/ci.yml)

### Package scripts

| Package script | What it does |
| --- | --- |
| `npm start` | Compile TypeScript and start the standalone server. |
| `npm run start:service` | Start the standalone server in non-root Linux systemd service mode (`--servico`). |
| `npm run electron:dev` | Compile and run Electron. |
| `npm run typecheck` | Check backend and preload types without emitting files. |
| `npm run build:ts` | Compile backend and preload code into `build-ts/`. |
| `npm test` | Compile and run the 439+ `tests/*.test.js` automated tests with Node's test runner. |
| `npm run test:ui` | Compile and run the Playwright browser UI suite. |
| `npm run test:electron` | Compile and run the Playwright Electron desktop suite. |
| `npm run test:carga` | Run the synthetic multi-project orchestrator load test. |
| `npm run test:carga:desktop` | Run desktop load tests against the Electron runtime. |
| `npm run test:mcp-local` | Run native local MCP bridge and permission checks. |
| `npm run supabase:verificar` | Verify Supabase public config, active OAuth providers and anonymous RPC denial (supports `-- --salvar`). |
| `npm run app:reinstall` | On Apple Silicon macOS, rebuild and replace `/Applications/Ayllu.app` with rollback on startup failure. |
| `npm run release:bump` | Bump `package.json` / `package-lock.json` version (`patch`, `minor`, `major`, explicit, or `current`) and print tag steps. |
| `npm run build:mac` | Package macOS arm64 DMG and ZIP files in `dist/`. |
| `npm run build:win` | Package Windows x64 NSIS and Portable EXEs in `dist/`. |

### Package installers locally

On Apple Silicon macOS, build the DMG and ZIP.

```bash
npm run build:mac
```

On x64 Windows, build the NSIS installer and Portable EXE.

```powershell
npm run build:win
```

Find the packages in `dist/`. The local commands use `--publish never`. The release workflow sets `CSC_IDENTITY_AUTO_DISCOVERY=false` for both builds, then a separate job creates `SHA256SUMS.txt` from the four packages. [Desktop release workflow](.github/workflows/release-desktop.yml)

Run `npm run app:reinstall` on an Apple Silicon Mac to install your local changes. The command quits Ayllu, runs the TypeScript check, builds the DMG and ZIP in `dist/`, and replaces and reopens `/Applications/Ayllu.app`. It checks the bundle version and waits for the new instance's backend to respond. Ayllu keeps using the profile at `~/Library/Application Support/Ayllu`. If the new installation fails to start, the command restores the previous bundle when available.

Run `npm run release:bump -- patch` to prepare the next stable release. You can also pass `minor`, `major`, an explicit version, or `current` to publish the existing version. The command updates `package.json` and `package-lock.json` when the version changes and prints the commands to commit the version, create the tag, and push only the tag to `origin`. Commit the code you want in the release before creating the tag. GitHub Actions publishes the DMG, ZIP, EXEs, and checksums from the tagged commit. Ayllu detects the latest stable release at startup when automatic checks are enabled, or when you check manually under **Settings → Updates**.

<details>
<summary>Environment variables and runtime configuration</summary>

| Variable or setting | Effect |
| --- | --- |
| `AYLLU_DATA_DIR` | Override the directory for SQLite, configuration inputs, the vault, and logs. Useful for an isolated dev profile. |
| `AYLLU_PORT` | Set the standalone server port. It otherwise uses the configured `porta` or `4760`. Electron selects its own port. |
| `AYLLU_HOST` | Override the bind address, which defaults to `127.0.0.1`. The app's host and origin checks expect local access. |
| `AYLLU_SESSION_TOKEN` | Provide a standalone session token of at least 32 characters. The server generates one by default and Electron supplies its own. |
| `AYLLU_VAULT_KEY` | Supply a 32-byte master key as 64 hexadecimal characters for a standalone runtime. Electron manages the key for its own session. |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | Preset environment-variable names. To read an environment key, the connection must reference its name in `chaveEnv` and the variable must be in the app process environment. |
| `AYLLU_SMOKE_TEST=1` | Starts the desktop app, then shuts down its backend and exits after initialization for packaging checks. |
| `AYLLU_MONITOR_DIR` | Enables the optional read-only Unix-socket monitor inside this private directory (`chmod 700`). |
| `AYLLU_SOCKET_DIR` | Private socket directory required alongside `AYLLU_DATA_DIR` when running `npm run start:service`. |
| `AYLLU_SUPABASE_URL` | HTTPS origin (no trailing slash) of the Supabase project used for accounts, `@handle` profiles and team spaces. |
| `AYLLU_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable key (`sb_publishable_…`) paired with `AYLLU_SUPABASE_URL`. |
| `AYLLU_PRUNE_BUNDLE` | Override the path to the bundled Prune engine directory (defaults to `vendor/prune/` or packaged resources). |
| `AYLLU_TEST_DESKTOP=1` | Enables Electron desktop test suites (set automatically by `npm run test:electron`). |
| `AYLLU_PLAYWRIGHT_CHANNEL` | Browser channel passed to Playwright (for example `chrome`) when running UI suites. |
| Extra PATH | Adds directories to executable discovery. Separate entries with `:` on macOS or `;` on Windows. |
| `config.json` and SQLite | The JSON file can seed a new database or supply legacy configuration. Use the built-in settings and backup controls to change an initialized database. |

`AYLLU_PACKAGED` and `AYLLU_ELECTRON_IMPORT` are internal startup flags. The MCP bridge generates temporary `AYLLU_MCP_URL` and `AYLLU_MCP_TOKEN` values for the task. Keep them out of scripts and logs. See [storage setup](src/config/storage.ts), the [server entry point](server.js), and the [desktop entry point](electron/main.js).

</details>

## Troubleshooting and FAQ

| Symptom or question | What to check |
| --- | --- |
| Why does Prune show no savings? | [Check the integration for your provider](#usage-history-quotas-and-prune). Run a command with repetitive output in a configured session. The diagnostic sample is excluded from recorded savings. |
| How do I enable the proxy? | Enable **Local API proxy** and Prune with an OpenAI or Anthropic API configured and Python 3.10+ available. Ayllu starts the local proxy automatically. Savings depend on compatible tool output. |
| How do I automate CLIs? | In **Hooks CLI**, choose a CLI and click **Apply to all**. This writes files to current project folders. Repeat for folders added later. Start a new session and approve the hook in Codex. |
| GitHub is connected but I cannot open a PR | Deliveries uses GitHub CLI. Check `gh auth status --hostname github.com` and the project's `origin` remote. The API token is verified separately. |
| How do I locate the agent who should respond? | In team communication, filter by **Awaiting reply** and click the recipient's name to center the map. |
| macOS says the developer cannot be verified | Try launching once, then use **System Settings → Privacy & Security → Open Anyway** after verifying SHA-256. |
| macOS says Ayllu is damaged | Download 2.2.1 or later and verify its SHA-256 hash. Version 2.2.0 had an incomplete signature. If the warning persists, do not open the package and report the issue. |
| Windows shows SmartScreen | Verify the EXE, then use **More info → Run anyway** if available. If device policy blocks the option, contact the device administrator. |
| Ollama is missing or cannot connect | Check that the service is running and that `http://localhost:11434/api/tags` lists the intended model. Use the service base URL in Ayllu and the exact model tag. The Ollama server connection works independently of CLI discovery. |
| A CLI appears installed but the run fails | Confirm that the CLI works from your system terminal and check its provider login or key. A version check tests detection only. If Ayllu reports `ENOENT`, rescan, configure the extra PATH or absolute executable path, and reopen Ayllu if you changed its environment. |
| A Task is waiting for review | Open the prompt review in the Director panel and approve, edit, or discard it. If you wanted a short answer, select **Chat** on the next request. |
| Port `4760` is busy | Desktop scans ports `4760` through `4820` on loopback. For a standalone instance, set `AYLLU_PORT` to a free port and open the address printed at startup. |
| Where are logs and the database? | Open the [desktop data directory](#local-storage-and-privacy) for `ayllu.db` and `logs/`. To share a report, use **Configurações → Geral → Atalhos & Backup → Exportar diagnóstico sanitizado** and review the export before attaching it. |
| Can I use Ayllu without an internet connection? | After your first online sign-in on desktop, the encrypted local session cache keeps local projects, the map, settings, history, and local-network direct team rooms working offline. Inference can run offline with Ollama running locally and a model already downloaded. Hosted endpoints, initial OAuth sign-in, cloud team-space sync, release checks, and remote MCP tools require network access. |

<details>
<summary>Diagnose an engine that fails or chooses another account</summary>

| What you see | Where to look |
| --- | --- |
| Chat used an unexpected engine | Check the engine label on the reply and the ready connections in **Agentes**. Verify the Director’s account in **Equipes**. For a Task, check the target developer and assigned account in **Equipes**. |
| CLI commands work in a shell but Ayllu reports `ENOENT` | In **Agentes**, check **Diretórios extras no PATH** or configure the absolute binary path. Rescan after saving. On macOS, a GUI launch may have a different PATH from your interactive shell. |
| A hosted API returns a credential or model error | Verify the base URL and model for that adapter and make sure the app process can access the named environment variable. Retry with a short Chat and check which engine answered. |
| An agent moves to the Dormitory | Check account and agent usage in **Agentes → Limites & Proteção**. A rate limit or exhausted budget can trigger cooldown and another developer may take the task. |
| Discovery worked but the agent cannot see MCP tools | Check the scope, enable the server and save **Ask** or **Allow** for the desired tool. Start a new task with the Codex or Claude Code CLI. If a tool changed, select **Refresh** and review its permissions. |

</details>

## Roadmap

### Shipped through v3.1.0

Version 3.1.0 adds profile details, teammate search by @handle, independent panel transparency controls, and a redesigned account menu and sign-in screen.

Version 3.0.0 delivers the full desktop and team workflow on top of the visual multi-city workspace:

- **Accounts, `@handle` profiles & team spaces**: dawn launch screen with GitHub and Google PKCE OAuth sign-in, encrypted local session cache for offline local projects and LAN direct rooms after first sign-in, **Settings → Profile**, `@handle` invitations, and one-time `ayllu://espaco/...` links.
- **Persistent Notification Center**: topbar bell with unread count, ephemeral toasts, and a saved inbox for team `@handle` invites (Accept/Decline) and GitHub Release alerts.
- **Universal image attachment in integrated terminals**: paste (`Cmd/Ctrl+V`), drag & drop, or attach button delivering session-isolated temporary image files to any AI CLI.
- **Director Plan & delivery cards**: local plan simulation, isolated Git worktrees, optional auto-verify, bounded auto-fix, optional reviewer, crash recovery, and post-acceptance memory drafting.
- **Multi-city Atlas, Focus Mode, Usage History & Budget Projection**: six-building cities, favorites and archiving, wide-window Focus Mode, 30-day usage history with budget projections, global Prune controls with per-agent estimates, scoped MCP per-tool permissions, agent audit, encrypted pending-queue resumption, Linux `systemd` background service, and read-only SSH Unix-socket monitor.
- **Cross-platform packages**: Apple Silicon macOS (DMG/ZIP) and Windows x64 (NSIS/Portable) installers with published SHA-256 checksums.

### Future proposals

- macOS Developer ID signing and notarization, plus Windows code signing.
- Operating-system protocol handler registration for `ayllu://` deep links.

## Contributing, security, and license

- **Report bugs and propose changes.** Open an issue with the Ayllu version, OS and architecture, and steps to reproduce. For engine failures, include the provider type or CLI version and sanitized logs. [Issue tracker](https://github.com/bieuzl/ayllu/issues)
- **Submit a pull request.** Describe the change and the checks you ran. Run `npm run typecheck` and `npm test` and, for interface changes, exercise the affected workflow in Electron. [Contribution guide](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md)
- **Disclose security issues privately.** Use GitHub's **Report a vulnerability** flow and include the affected version, reproduction steps, and impact. [Security policy](SECURITY.md) · [GitHub Security](https://github.com/bieuzl/ayllu/security)
- **Find installation docs and licensing.** The project publishes its desktop installation guide on GitHub Pages and releases its source under the MIT License. [Documentation](https://bieuzl.github.io/ayllu/) · [MIT License](LICENSE)
