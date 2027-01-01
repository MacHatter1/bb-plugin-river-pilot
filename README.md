<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/river-pilot.png">
  <img src="docs/river-pilot.gif" width="100%" alt="River Pilot for bb. Illustrated example of choosing Kimi K3.1 Pro with high reasoning, sending “Reply with exactly OK” and receiving OK.">
</picture>

<div align="center">

**This plugin brings River’s models to [bb](https://getbb.app/).**

[![CI](https://github.com/MacHatter1/bb-plugin-river-pilot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MacHatter1/bb-plugin-river-pilot/actions/workflows/ci.yml)

Choose **Kimi K3.1 Pro** or **DeepSeek V4.1 Flash** in bb’s model picker.<br>
Use your existing [River Pilot](https://river.ai/pilot) sign-in. The app window can stay closed.

[Install](#install) · [First message](#send-your-first-message) · [How it works](#how-it-works) · [Troubleshooting](#troubleshooting) · [Updates](#update-or-remove)

</div>

## Install

### Before you start

Run bb, the local thread and River Pilot on **the same Mac**. This plugin currently looks for River Pilot in the macOS Applications folder.

- Install [bb](https://getbb.app/download) (tested on 0.52.1) with **plugin SDK 0.6.343 or newer**. If bb reports an incompatible SDK, update bb to a build that includes it.
- Move [River Pilot](https://river.ai/pilot) to **Applications**, open it and sign in. Once its background service is running, you can close the window.
- Install [Node.js 24 or newer](https://nodejs.org/en/download) for the provider and [Git](https://git-scm.com/downloads/mac) for the GitHub install. Restart bb if you just installed either.

### Install from GitHub in bb

1. On this repository’s GitHub page, click **Code → HTTPS** and copy the URL.
2. In bb, open **Settings → Plugins**. Click the **▾** beside **New plugin** and choose **Install from source**.
3. Paste the URL into **Plugin source**. Plugins run with full access to your machine, so check that you trust the source before clicking **Install plugin**.

bb downloads the plugin, installs its dependencies and builds it for you. Once it finishes, skip the alternatives below and [check the model picker](#check-the-model-picker).

<details>
<summary><strong>Prefer Terminal? Install from the same GitHub URL</strong></summary>

If the `bb` command is missing, open **Settings → General → Command line** in bb and click **Install**. Open a new Terminal window.

Type `bb plugin install` followed by a space, paste the HTTPS URL you copied from GitHub and press **Return**. Review the source and confirm. A plain repository URL tracks the default branch.

</details>

<details>
<summary><strong>Already have a local folder or ZIP?</strong></summary>

1. If needed, click **Code → Download ZIP** on GitHub and unzip it.
2. Keep the folder somewhere permanent. bb runs the plugin from this location.
3. In Terminal, type `cd` followed by a space, drag the folder in from Finder and press **Return**. Run `ls` and check that you see `package.json`, `package-lock.json` and `server.ts`.
4. With bb open, run the following commands and confirm the local path when prompted.

```sh
npm ci --ignore-scripts
bb plugin install .
```

The dot means the current folder. bb builds the plugin during installation. If you move the folder later, run `bb plugin install .` again from its new location.

</details>

### Check the model picker

In bb, open a **new thread** in a local project on this Mac. Choose **River Pilot** in the provider menu. You should see both models, with Kimi and **High** reasoning selected by default.

| Model in bb              | Reasoning        |
| ------------------------ | ---------------- |
| Kimi K3.1 Pro            | Low · High · Max |
| DeepSeek V4.1 Flash 1214 | Low · High · Max |

## Send your first message

> [!IMPORTANT]
> River’s [free offer](https://river.ai/pilot) can require sharing model traces. Review **River Pilot → Settings → Privacy** before using private code. Your River account determines availability, limits and charges.

Pick a model and a reasoning level, then send this message in the thread.

> Reply with exactly OK. Do not use tools, access files, or delegate.

An **OK** reply confirms the round trip through River. The illustration above shows this test with Kimi. Sending the prompt uses your River account and can count toward your limits.

## How it works

The plugin adds River Pilot as a provider in bb. It uses the command-line tool bundled with River Pilot, so **you don’t need to copy an API key into bb**. Keep River Pilot installed and its [background service](https://github.com/riverai-org/river-pilot/blob/main/docs/daemon-and-cli.md) running on your Mac.

| In bb                   | What River Pilot does                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| Send the first message  | Creates a River thread in the bb working directory.                                         |
| Send a follow-up        | Reuses the same River thread and applies your selected model and reasoning level.           |
| Watch a task run        | Sends back incremental replies and tool progress.                                           |
| Get an approval request | Follows bb’s permission mode. Full Access can approve requests automatically.               |
| Get a question          | Accepts your next message as the answer. Use option numbers or text, one line per question. |
| Press **Stop**          | Stops the active River request. If River is waiting for an answer, send `/stop`.            |

> [!WARNING]
> **Review your permission mode before sending a prompt.** In Full Access mode, bb can approve River requests without asking. The working directory is the starting folder. River can access files outside it. The plugin forwards approval requests that River raises and does not enforce bb’s sandbox.

The plugin supports text, text resources and links. It does not forward bb MCP servers, image or audio attachments. Use a local Mac environment without River CLI SSH targets.

## Troubleshooting

<details>
<summary><strong>Terminal says “command not found”</strong></summary>

- For `bb`, open **Settings → General → Command line** and click [Install](https://github.com/get-bb/bb/blob/main/docs/configuration.md#the-bb-command-on-path). The in-app install works without this launcher.
- For `node` or `npm`, install [Node.js](https://nodejs.org/en/download) and restart bb.
- For `git`, install [Git for macOS](https://git-scm.com/downloads/mac) or use the local ZIP method.

Open a fresh Terminal window and check the command you installed with `bb --version`, `node --version`, `npm --version` or `git --version`.

</details>

<details>
<summary><strong>River Pilot is missing from the picker</strong></summary>

Check **bb → Settings → Plugins** and make sure River Pilot is enabled. The plugin ID is `river-pilot`. The model picker uses the provider ID `acp-river-pilot`.

```sh
bb plugin source river-pilot
bb plugin logs river-pilot
bb provider models acp-river-pilot
```

The first command shows the install source. The second shows plugin logs. The last lists the models without sending a prompt.

</details>

<details>
<summary><strong>The models appear, but my first message fails</strong></summary>

During setup, **Ready** means bb found Node.js 24 or newer, River Pilot and its running local background service with no configured CLI targets. If bb says it couldn’t load the agent, click **Show details**, follow the instructions and click **Retry**.

The picker shows the two models bundled with the plugin. Neither the picker nor the readiness check verifies your River account or access to a particular model. Open River Pilot, verify your sign-in and try selecting the same model there.

Check the app path and any configured CLI targets from Terminal.

```sh
app="/Applications/River Pilot.app"
"$app/Contents/MacOS/river-pilot" \
  daemon cli target list --json
```

The expected result is `[]`. If the list contains SSH targets, the plugin stops before sending your message. If the background service is unreachable, open River Pilot once and retry.

</details>

<details>
<summary><strong>A thread won’t resume or is still waiting</strong></summary>

Reopen the same working directory. If River finished while you were disconnected, the plugin shows the missed reply before sending your next message. A late `/stop` never starts a new request. If a question closed while you were away, the plugin tells you that your answer was not sent.

If a previous request is still running, the plugin follows it first. Wait for it to finish, then resend your new message. Avoid sending messages to the same River thread from two clients at once.

The adapter saves the working directory, model, effort, IDs and transcript position in `~/.local/state/bb-river-pilot/`. River and bb each keep their own conversation history.

</details>

## Update or remove

Run `bb plugin source river-pilot` if you’re unsure which method you used.

If you installed **from GitHub**, check for updates, then review and confirm the update for River Pilot.

```sh
bb plugin outdated
bb plugin update river-pilot
```

If you installed **from a local folder or ZIP**, update the files in the original folder, then run these commands there.

```sh
npm ci --ignore-scripts
bb plugin build .
bb plugin reload river-pilot
```

| Action              | Command                         |
| ------------------- | ------------------------------- |
| Temporarily disable | `bb plugin disable river-pilot` |
| Enable again        | `bb plugin enable river-pilot`  |
| Uninstall from bb   | `bb plugin remove river-pilot`  |

Uninstalling removes bb’s managed GitHub copy. A folder you installed locally stays on disk. In either case, the adapter’s session files remain in `~/.local/state/bb-river-pilot/`.

<details>
<summary><strong>Developing and testing the plugin</strong></summary>

The [provider declaration](server.ts) registers the models through the [ACP bridge](host.ts). The [adapter](src/agent.ts) connects bb sessions to the [River CLI](src/river.ts). The [session store](src/session.ts) handles reconnection.

From a local copy, install the development dependencies, run the full checks and test the local ACP connection. These commands send no model prompts.

```sh
npm ci --include=dev --ignore-scripts
npm run check
node smoke.mjs src/main.ts
```

On pull requests and pushes to `main`, CI scans the checkout for credentials and personal paths, runs the checks above, and tests a clean macOS build with only production dependencies. The startup test opens a local session without contacting River.

To test a real Kimi reply and reopen the session, run `node smoke.mjs src/main.ts --send`. This creates a River thread in an empty temporary folder and uses your account.

</details>

## Licence

The plugin is licensed under the [MIT Licence](LICENSE).

The [River Pilot app icon and monochrome mark](https://github.com/riverai-org/river-pilot/tree/main/apps/desktop/src-tauri/icons) are copyright 2026 River AI Inc. They appear in the plugin and README artwork under the [Apache License 2.0](third-party/river-pilot/LICENSE).
