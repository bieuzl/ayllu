<p align="center">
  <img src="docs/ayllu-mark.png" width="96" height="96" alt="Ayllu logo">
</p>

<h1 align="center">Ayllu</h1>

<p align="center"><strong>One island for each project.</strong><br>Open a local folder, choose an agent and follow the work from its terminal to a verified delivery.</p>

<p align="center"><strong>English</strong> | <a href="README.pt-BR.md">Português (BR)</a></p>

<p align="center">
  <a href="https://github.com/bieuzl/ayllu/releases/tag/v2.4.0"><img src="https://img.shields.io/badge/Release-v2.4.0-blue" alt="Release v2.4.0"></a>
  <a href="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/bieuzl/ayllu/ci.yml?branch=main&amp;label=CI" alt="CI status on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/bieuzl/ayllu?label=License" alt="MIT license"></a>
  <a href="#macos"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v2.4.0/Ayllu-2.4.0-mac-arm64.dmg?label=macOS%20arm64" alt="macOS arm64 DMG downloads"></a>
  <a href="#windows"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v2.4.0/Ayllu-Setup-2.4.0-win-x64.exe?label=Windows%20x64" alt="Windows x64 installer downloads"></a>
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
  - [Project islands and rooms](#project-islands-and-rooms)
  - [Agent terminals and team communication](#agent-terminals-and-team-communication)
  - [Usage, quotas and Prune](#usage-quotas-and-prune)
  - [Chat, Task, and Auto](#chat-task-and-auto)
  - [Project tools](#project-tools)
  - [Provider support matrix](#provider-support-matrix)
  - [MCP and Skills](#mcp-and-skills)
  - [Local storage and privacy](#local-storage-and-privacy)
  - [Keyboard shortcuts](#keyboard-shortcuts)
- [Visual tour](#visual-tour)
- [Architecture and tech stack](#architecture-and-tech-stack)
  - [Project structure](#project-structure)
- [Development and building from source](#development-and-building-from-source)
  - [Run locally](#run-locally) · [Typecheck and tests](#typecheck-and-tests) · [Package scripts](#package-scripts) · [Package installers locally](#package-installers-locally)
- [Troubleshooting and FAQ](#troubleshooting-and-faq)
- [Roadmap](#roadmap)
  - [Shipped through v2.4.0](#shipped-through-v240) · [Future proposals](#future-proposals)
- [Contributing, security, and license](#contributing-security-and-license)

## Overview and why Ayllu

When you run several agents across terminal tabs, it takes work to remember which folder each session is using, which model received a request, and whether a run is still active, waiting for approval, or finished. Adding a hosted API or a local model introduces another place to track credentials, settings, and results.

Ayllu puts each local project on an island. Click its building to see the team, grouped by role. Select an agent to work in its terminal or ask the Director to delegate. Each project keeps its own working directory, team and queue.

A project can use different engines for different agents. Ayllu runs the interface, orchestration, and persistence on your machine. An installed CLI may use its own hosted service, an API connection sends requests to its configured endpoint, and a local Ollama endpoint can handle inference on the same machine.

| When you need to… | Start here |
| --- | --- |
| Find the run that is waiting for you | Pick the building in **Panorâmica** and check the minimap and **Atividade** feed. Open the pending prompt from the review indicator if the task is waiting for review. |
| Move from a question to project work | Ask in **Conversar**, then switch the composer to **Delegar tarefa** and select automatic routing, a room, or a developer. |
| See what the agent actually ran | Open **Detalhes** from the live run bar or the matching reply in **Equipe** for the command summary, output, and outcome of the CLI run. |
| Compare how much context tools use | Open **Prune** to compare command output before and after compression. Open **Uso** to check provider quotas. |

In the panorama above, click a project name to enter its building. Select **+ Projeto** on the empty island to link another folder.

## Installation

| Platform | v2.4.0 download | Use it to |
| --- | --- | --- |
| macOS Apple Silicon (arm64) | [DMG](https://github.com/bieuzl/ayllu/releases/download/v2.4.0/Ayllu-2.4.0-mac-arm64.dmg) | Drag Ayllu into Applications from a disk image. |
| macOS Apple Silicon (arm64) | [ZIP](https://github.com/bieuzl/ayllu/releases/download/v2.4.0/Ayllu-2.4.0-mac-arm64.zip) | Extract the application bundle from an archive. |
| Windows (x64) | [NSIS installer](https://github.com/bieuzl/ayllu/releases/download/v2.4.0/Ayllu-Setup-2.4.0-win-x64.exe) | Choose an installation directory and create a desktop shortcut. |
| Windows (x64) | [Portable EXE](https://github.com/bieuzl/ayllu/releases/download/v2.4.0/Ayllu-2.4.0-win-x64-portable.exe) | Launch directly without running the installer. |
| Both platforms | [SHA256SUMS.txt](https://github.com/bieuzl/ayllu/releases/download/v2.4.0/SHA256SUMS.txt) | Compare the SHA-256 hash of your download with the published value. |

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
shasum -a 256 Ayllu-2.4.0-mac-arm64.dmg
# Or, if you downloaded the ZIP
shasum -a 256 Ayllu-2.4.0-mac-arm64.zip
```

**Windows**

```powershell
Get-FileHash -Algorithm SHA256 .\Ayllu-Setup-2.4.0-win-x64.exe
# Or, if you downloaded the portable build
Get-FileHash -Algorithm SHA256 .\Ayllu-2.4.0-win-x64-portable.exe
```

Proceed when the hashes match. If they differ, download the file again from the release page.

</details>

### Updating the desktop app

Open **Configurações → Atualizações** and click **Verificar atualizações**. If a newer version is available, choose **Baixar atualização**. Verify the download, quit Ayllu and repeat the installation for your platform. For the portable build, replace the EXE. Ayllu stores project registrations and local history separately from the installed application.

## First-run walkthrough

You can explore a local project before connecting an AI provider. Ayllu uses the original files and stores local project data in the folder’s `.ayllu` directory. The steps below use the Portuguese desktop labels.

1. **Open a folder.** Click **Escolher pasta…**, review the suggested name and click **Continuar**. Choosing a folder you already added reopens its project.
2. **Connect when ready.** Choose an installed CLI and click **Testar e conectar** or select **Continuar sem IA**. To connect a hosted API or Ollama later, go to **Configurações → Agentes → Conectar IA**.
3. **Open a terminal.** Click **Abrir projeto**. In the desktop app, select an agent on the left, then click the name or icon of a connected CLI such as **OpenAI Codex**. Use **Retomar** to select an earlier Codex or Claude Code session.
4. **Work with your team.** On the **Equipe** tab, choose **Conversar** for questions or **Delegar tarefa** to work on project files. Suggestions fill an editable draft. Open **Detalhes** from the active run or reply to inspect technical logs, and find saved reports under **Configurações → Projetos → Resultados das tarefas**.
5. **Switch projects.** Click the project name for recent folders or **+** to add another. Each project keeps its draft and terminal while the window stays open. On restart, Ayllu tries to select the most recent project.

| Connection | What to do |
| --- | --- |
| Installed CLI | Sign in or configure credentials in your system terminal first. In onboarding, choose a detected CLI and click **Testar e conectar**. In settings, choose a CLI from **CLI instalada**. Use **Buscar de novo** during onboarding or **Re-escanear** in settings after installing a CLI. |
| Hosted API | In **Chave de API**, choose a provider, check the model and base URL, and enter a key or name the environment variable available to the app process. Click **Conectar**. |
| Local Ollama | Start Ollama and make a model available, for example with `ollama pull qwen2.5-coder:7b`. In **Chave de API**, pick **Ollama Local**, set the base URL to `http://localhost:11434` for a local instance, enter the exact installed model tag, and click **Conectar**. |

<details>
<summary>Check each part of your first run</summary>

- A **Chat** reply confirms that an engine could answer. Check the engine label, since Chat can select another ready account.
- The active avatar and the message **Executando no projeto** show that a developer has taken the Task. If the Director is waiting for approval, complete the prompt review first.
- A response from the assigned developer and the final delivery event show how a Task returns to the Director. With archiving enabled, Ayllu also saves the developer output as Markdown in the project.

</details>

## Core concepts and features

### Project islands and rooms

| On the map | In the runtime |
| --- | --- |
| Islands and buildings | **Panorâmica** shows all projects. Each building displays the project name and agent count. The map expands as you add projects. |
| Rooms and avatars | Rooms group roles such as prompt engineering, core engineering, UI, and QA. Each avatar has an engine, a role, and a status. The agent list lets you search by agent, room, or account and filter by activity. |
| Minimap | Switch between **Salas** and **Cidade** to find a room or another project. Pick **Oficina**, **Jardim** or **Observatório** to change the building’s appearance. |
| Lighting | The control beside the zoom buttons cycles through **Auto**, **Manhã**, **Tarde** and **Noite**. Auto follows the local clock. Lighting only affects the map. |

Each project has its own request queue and working directory. You can leave routing on automatic, choose a room, or target a specific agent. Automatic routing uses the first matching configured rule and defaults to core engineering. An eligible developer in the target room takes priority. If no one in that room is available, the cross-room fallback setting controls whether routing can look elsewhere. **Parar** cancels the active run and clears the project's pending queue.

The project size sets the floor plan. **Estúdio** combines engineering and QA in one workroom, **Agência** gives product, engineering, and QA separate rooms, and **Sede** adds dedicated prompt, data, delivery, and infrastructure rooms. The team editor lets you assign an agent to a room, give it a role and instructions, and select its account.

Agent energy reflects the remaining share of the configured token ceiling. An agent can go into cooldown after exhausting its budget or receiving a rate-limit response, depending on its settings. During developer routing, a rate-limit failure can pass the task to another eligible developer. The handoff can include `.ayllu/estado.md` and a Git briefing.

<details>
<summary>Project context, files, and Git</summary>

- Tasks can include `AGENTS.md`, `CLAUDE.md`, and text from project files, according to the context settings and size limits.
- CLI agents run in the project working directory. For Gemini, OpenAI-compatible endpoints, and Ollama, the Task pipeline can also save explicitly labeled file blocks within the project when API writes are allowed in **Segurança**.
- The workspace exposes project files, Markdown notes, and saved deliveries. Git can show the current branch, changed files, and recent commits. Checkpoint creation is configurable for Git projects.

</details>

### Agent terminals and team communication

In the desktop app, select an agent to return to an open session. For a new session, click the provider name, its icon or **Iniciar terminal**. The **Terminal** option opens your system shell in the project folder. Check the folder above the prompt before running commands.

The Director can delegate in the background through `ayllu-equipe`. Agents can also send messages and consult specialists while working in the project, even without a delivery card. Open **Comunicação da equipe** beside **Entregas** to read a question and its replies together. Search by text, filter by participant or choose **Sem resposta** to see who still owes a reply.

### Usage, quotas and Prune

- **Uso** shows session usage and any remaining quotas and reset times reported by connected providers.
- The **Prune** switch applies to all projects, including new ones. Click the name to compare output sizes in bytes, or open an agent’s details to see savings attributed to that agent. Token savings are estimates based on the reduction in tool output. Check your provider for actual billing.
- In **Configurações → Prune**, start with **Econômico** and try **Testar compactação**. The sample stays out of your totals. **Forte** and **Super forte** can hide log details that help diagnose errors.
- The full engine needs Python 3.10+. The optional local proxy handles compatible OpenAI and Anthropic API requests. CLI automation uses separate hooks. **Aplicar em todos** writes hooks to current project folders. Repeat for new folders and start a new CLI session.

### Chat, Task, and Auto

| Mode | What happens |
| --- | --- |
| **Chat** | The Director or a fallback agent answers directly in the conversation. Chat prefers a ready CLI, then another ready engine. It uses a short conversational prompt and skips the task pipeline. Codex uses read-only mode for Chat. |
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
| **Entregas → Nova ficha** | Enter the request, acceptance criteria, agent and verification command. Start now or schedule a time. If Ayllu is closed when the card is due, it starts on next launch. |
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

### MCP and Skills

Use **Configurações → Provedores & CLIs → Servidores MCP** to configure Model Context Protocol servers. The catalog has Context7, GitHub, Playwright, Filesystem, Supabase, and Postgres templates. The catalog entries use stdio. Custom entries accept a stdio command and arguments, or an HTTP URL. Set a global or project scope, enter any required token or path, and enable the entry.

| Catalog template | What to supply |
| --- | --- |
| Context7, Playwright | The preset supplies the command and arguments. Both require `npx` on the app's PATH. |
| GitHub | A GitHub token in `GITHUB_PERSONAL_ACCESS_TOKEN`. |
| Filesystem | The directory the server should have access to. |
| Supabase | An access token in `SUPABASE_ACCESS_TOKEN`. |
| Postgres | The PostgreSQL connection URL. |

All catalog presets use `npx`. For a custom stdio entry, supply the executable, arguments, and any environment values the server needs. For a custom HTTP entry, supply the server URL. Use **Testar** on the saved entry to check it from the app.

Ayllu exports active entries in scope to `.ayllu/mcps.json` in each project and passes them to task CLI processes through `AYLLU_MCPS_JSON`. Task prompts can include the names and descriptions of available servers. The connection test checks executable availability for stdio or HTTP reachability for a URL. Tool discovery and invocation depend on the compatible client and its configuration.

**Skills** are reusable text instructions injected into task prompts. Use **Configurações → Skills** to manage built-in or custom instructions, enable a Skill globally, or assign it to individual agents. A task can combine global Skills, agent-specific Skills, and room guidance. Examples include planning before editing, checking the root cause of a bug, and keeping diffs focused.

Use **Atalhos de Prompt** inside **Skills** to save reusable requests for the project composer. These shortcuts fill the request text and can preselect a room. Review the request and send it from **Equipe**.

**Provedores & Git**, under Provedores & CLIs, handles service connections separately from AI engines and MCP. It supports GitHub and GitLab through their CLI or a token, Bitbucket through an access token or email and API token, Azure DevOps through an organization and PAT, and Linear through an API key.

### Local storage and privacy

| Location | Contents |
| --- | --- |
| `~/Library/Application Support/Ayllu/` on macOS | Default desktop data directory. |
| `%APPDATA%\Ayllu\` on Windows | Default desktop data directory for both builds. |
| `ayllu.db` inside the data directory | SQLite settings, projects, teams, integrations, chat messages, and task runs. Write-ahead logging (WAL) can create `ayllu.db-wal` and `ayllu.db-shm` alongside it. |
| `logs/ayllu.log` and `logs/electron.log` | Rotating backend and desktop logs. |
| `vault.key.enc` or `vault.key` | A master key protected by Electron `safeStorage` when available, with a local key file as fallback. |
| `.ayllu/` inside the project folder | Project state (`estado.md`), saved deliveries (`artefatos/`), Markdown notes (`notas/`), and exported MCP settings (`mcps.json`). |

Ayllu uses AES-256-GCM for secrets in local configuration storage. The local server validates the session token and origin for protected HTTP and WebSocket requests. Ayllu validates project paths for its own file operations. A CLI runs as a local process with permissions governed by that tool and the selected profile.

The desktop app can run without an Ayllu cloud account or mandatory telemetry. Hosted API requests and CLI sign-ins follow the configured provider's data practices. The release checker contacts GitHub, and configured MCP clients can call their own endpoints. Treat exported MCP settings as sensitive if they contain environment values such as tokens. In **Geral → Atalhos & Backup**, you can export a configuration backup with secrets masked or export sanitized diagnostics. The configuration backup covers settings, while chat and task history live in the SQLite database.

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
| `Mod+Alt+M` | Focus the General Director input. |
| `Mod+Alt+O` | Focus the project selector. |
| `Mod+Enter` | Submit from the first-request field in onboarding or from the Director input. |
| `Enter` / `Shift+Enter` | Send / insert a line break in the Director input. |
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

The Director's reply appears with an **OpenAI Codex** label. Below it, the next request is already in **Tarefa**, routed to **Dev Alfa** in the core engineering room. The agent list and minimap show where that work is happening while the request stays visible. Open **Detalhes** from the active run or matching reply in **Equipe** to inspect execution output from this CLI run.

### Connect an engine

![The Connect AI dialog with Ollama Local, a model tag, and a loopback URL](docs/images/ayllu-providers.png)

In **Agentes**, the **Conectar IA** dialog has **CLI instalada** and **Chave de API** tabs. The screenshot shows the Ollama preset on the second tab, with a model tag and loopback base URL. It shows which values to change when your Ollama service runs at a different address or has a different model installed.

### Browse the MCP catalog

![The MCP Servers tab showing zero active servers and available catalog entries](docs/images/ayllu-mcp.png)

**Provedores & CLIs → Servidores MCP** lists active connections separately from catalog entries. The capture shows zero active servers, ready-to-configure stdio templates, and the **MCP personalizado** button. GitHub asks for a token, while Filesystem asks for an authorized directory. Scope determines which project receives the exported configuration.

You can reproduce these views using **Diretor Geral**, **Agentes**, and **Provedores & CLIs** in any local project. The captures show the desktop interface in Portuguese and use **Atlas Studio** as the example project.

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
    Core -->|"Writes scoped configuration"| MCP["Project .ayllu/mcps.json"]
    Core -->|"Passes AYLLU_MCPS_JSON to task CLI"| CLI
    MCP -.->|"Configuration for compatible clients"| CLI
    CLI -.->|"Client-managed stdio or HTTP"| Tools["Configured MCP servers"]
```

| Layer | Technology | Role |
| --- | --- | --- |
| Desktop shell | Electron, Chromium, preload IPC | Hosts the window, opens a native folder picker, and gives the renderer its session token. |
| Interface | HTML, CSS, JavaScript, Canvas 2D | Draws the map and minimap and provides the settings, chat, and terminal panels. |
| Transport | Node.js HTTP and `ws` | Serves static assets and local routes. Exchanges project requests, snapshots, and execution events over WebSocket. |
| Orchestration | TypeScript services | Resolve request mode, queue work, select agents, run adapters, and record results. |
| Persistence | `node:sqlite`, WAL, Zod | Stores and migrates the local database, validates inputs, and persists configuration. |
| Engines and tools | HTTP adapters, child processes, MCP configuration export | Connects inference providers, manages CLI output, and supplies scoped MCP settings. |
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
| `GET /api/updates/check` | Query GitHub Releases and compare the release version. |

Protected HTTP routes use the `x-ayllu-token` session header. WebSocket connections also validate the session and origin. The renderer and server exchange messages identified by the `t` field.

| WebSocket message | Direction | Purpose |
| --- | --- | --- |
| `comando` | Renderer → server | Queues a request with its project, mode, review preference, and routing target. |
| `revisar` | Server → renderer | Presents the pending prompt for review. |
| `aprovar`, `descartar`, `parar` | Renderer → server | Resolves a pending review or stops project execution. |
| `execucaoIa` | Server → renderer | Reports the engine, execution ID, stage, output, and final state. CLI output events include `stdout` and `stderr`. |
| `passagem`, `log`, `snap` | Server → renderer | Reports a handoff, appends activity, or updates the map and agent state. |
| `executarTerminal`, `terminalSaida` | Renderer → server, server → renderer | Runs a command in the embedded project terminal and returns output or exit status. |

These interfaces serve the local renderer. See the [HTTP routes](src/routes/index.ts), [WebSocket handlers](src/ws/handlers.ts), and [orchestrator](src/services/orchestrator.ts).

</details>

### Project structure

```text
ayllu/
├── electron/          Desktop entry point and TypeScript preload
├── public/            HTML, CSS, map renderer, interface and onboarding
├── src/
│   ├── config/        Settings, storage, profiles, skills and project presets
│   ├── db/            SQLite migrations, queries and configuration writes
│   ├── logging/       Rotating logs and fatal error handling
│   ├── routes/        Local HTTP endpoints
│   ├── security/      Session authentication, path guards and secret vault
│   ├── server/        Wires configuration and services into the server runtime
│   ├── services/      Project queues, orchestration, adapters and integrations
│   └── ws/            WebSocket connections and message handlers
├── tests/             Node.js tests and SQLite migration fixture
├── docs/              GitHub Pages site, logo and screenshots
├── build/             Packaging icons
├── .github/workflows/ CI, desktop release and Pages workflows
├── server.js          HTTP and WebSocket server entry point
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

The suite has 65+ tests covering authentication, path and command validation, the vault, SQLite migrations and upserts, AI adapters, onboarding, logging, project services, and process tracking. CI runs the type check and tests on macOS, Windows, and Linux.

CI installs dependencies from the lockfile with `npm ci`. Its Linux job also audits production dependencies. The migration tests use a versioned SQLite fixture in `tests/fixtures/`. [CI workflow](.github/workflows/ci.yml)

### Package scripts

| Package script | What it does |
| --- | --- |
| `npm start` | Compile TypeScript and start the standalone server. |
| `npm run electron:dev` | Compile and run Electron. |
| `npm run typecheck` | Check backend and preload types without emitting files. |
| `npm run build:ts` | Compile backend and preload code into `build-ts/`. |
| `npm test` | Compile and run `tests/*.test.js` with Node's test runner. |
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
| Extra PATH | Adds directories to executable discovery. Separate entries with `:` on macOS or `;` on Windows. |
| `config.json` and SQLite | The JSON file can seed a new database or supply legacy configuration. Use the built-in settings and backup controls to change an initialized database. |

`AYLLU_PACKAGED` and `AYLLU_ELECTRON_IMPORT` are internal startup flags. `AYLLU_MCPS_JSON` is passed to child CLIs for task runs with active MCP entries. See [storage setup](src/config/storage.ts), the [server entry point](server.js), and the [desktop entry point](electron/main.js).

</details>

## Troubleshooting and FAQ

| Symptom or question | What to check |
| --- | --- |
| Why does Prune show no savings? | [Check the integration for your provider](#usage-quotas-and-prune). Run a command with repetitive output in a configured session. The diagnostic sample is excluded from recorded savings. |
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
| Can I use Ayllu without an internet connection? | The map, settings, and local history run locally. Inference can run offline with Ollama running locally and a model already downloaded. Hosted endpoints, provider sign-in, release checks, and remote MCP tools require network access. |

<details>
<summary>Diagnose an engine that fails or chooses another account</summary>

| What you see | Where to look |
| --- | --- |
| Chat used an unexpected engine | Check the engine label on the reply and the ready connections in **Agentes**. Chat prioritizes a ready CLI. For a Task, check the target developer and assigned account in **Equipes**. |
| CLI commands work in a shell but Ayllu reports `ENOENT` | In **Agentes**, check **Diretórios extras no PATH** or configure the absolute binary path. Rescan after saving. On macOS, a GUI launch may have a different PATH from your interactive shell. |
| A hosted API returns a credential or model error | Verify the base URL and model for that adapter and make sure the app process can access the named environment variable. Retry with a short Chat and check which engine answered. |
| An agent moves to the Dormitory | Check account and agent usage in **Agentes → Limites & Proteção**. A rate limit or exhausted budget can trigger cooldown and another developer may take the task. |
| MCP shows a successful test but tools are unavailable | Check that the entry is active and in scope. Verify the selected CLI can consume the exported configuration and authenticate with the server. **Testar** checks executable availability or HTTP reachability. |

</details>

## Roadmap

### Shipped through v2.4.0

Version 2.4.0 adds an archipelago map with customizable buildings, per-agent CLI launch from the provider name or icon, project conversations, scheduled deliveries with verification, and global Prune controls with per-agent savings estimates.

The desktop app also supports the following features.

- Desktop packages for Apple Silicon macOS and Windows x64, with published SHA-256 checksums.
- Visual project workspaces, guided onboarding, separate Chat and Task modes, Auto routing, and live CLI output.
- Multiple API and CLI connections, Ollama, scoped MCP configuration, Skills, local persistence, and sanitized diagnostics.

### Future proposals

- Real-time multiplayer so collaborators can follow the same project and its agent runs.
- macOS Developer ID signing and notarization, plus Windows code signing.
- More orchestration controls, with clearer handoff and queue history.

## Contributing, security, and license

- **Report bugs and propose changes.** Open an issue with the Ayllu version, OS and architecture, and steps to reproduce. For engine failures, include the provider type or CLI version and sanitized logs. [Issue tracker](https://github.com/bieuzl/ayllu/issues)
- **Submit a pull request.** Describe the change and the checks you ran. Run `npm run typecheck` and `npm test` and, for interface changes, exercise the affected workflow in Electron. [Contribution guide](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md)
- **Disclose security issues privately.** Use GitHub's **Report a vulnerability** flow and include the affected version, reproduction steps, and impact. [Security policy](SECURITY.md) · [GitHub Security](https://github.com/bieuzl/ayllu/security)
- **Find installation docs and licensing.** The project publishes its desktop installation guide on GitHub Pages and releases its source under the MIT License. [Documentation](https://bieuzl.github.io/ayllu/) · [MIT License](LICENSE)
