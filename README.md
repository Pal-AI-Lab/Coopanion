<!-- Owner: app/main.cjs, packages/cortico-world-coopanion/src/world.ts, console/index.ts. -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
    <img src="assets/banner.svg" alt="Coopanion" width="806">
  </picture>
</p>

<p align="center">
  English ｜
  <a href="README_zh.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/Pal-AI-Lab/Coopanion/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/Pal-AI-Lab/Coopanion?color=00a870"></a>
  <a href="https://github.com/Pal-AI-Lab/Coopanion/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Pal-AI-Lab/Coopanion/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Windows 10 / 11" src="https://img.shields.io/badge/Windows-10%20%2F%2011-1f6feb">
  <img alt="macOS 13+" src="https://img.shields.io/badge/macOS-13%2B-1f6feb">
  <img alt="Linux x64" src="https://img.shields.io/badge/Linux-x64-1f6feb">
  <a href="LICENSE"><img alt="AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-8b8b8f"></a>
</p>

<p align="center">
  <a href="https://coo.palailab.org">Website</a> ｜
  <a href="#install">Install</a> ｜
  <a href="#getting-started">Getting Started</a> ｜
  <a href="#everyday-use">Everyday Use</a> ｜
  <a href="#cost-and-privacy">Cost and Privacy</a> ｜
  <a href="#faq">FAQ</a> ｜
  <a href="#community">Community</a> ｜
  <a href="https://github.com/Pal-AI-Lab/Coopanion/releases">Changelog</a> ｜
  <a href="docs/DEVELOPMENT.md">Development</a>
</p>

Coopanion is a desktop pet named Coo that lives on the bottom edge of your screen. It wanders along the edge, chats with you in speech bubbles and listens while you hold the talk key. If you let it, it can also look at your screen, click and type to use the computer for you. It runs on Windows, macOS and Linux.

The interface comes in 11 languages: 简体中文, 繁體中文, English, 日本語, 한국어, Français, Deutsch, Español (Latinoamérica), Português (Brasil), Italiano and Русский. On first start it follows the system language, falling back to English, and you can change it later under **Language** on the Habits page. Coo talks to you in the same language. Translations other than Simplified Chinese and English are machine-made; PRs that fix them are welcome.

<p align="center"><img src="image/README/start-en.png" alt="Coopanion settings: model providers and the Coo preview" width="960"></p>

## Features

- Works with OpenAI, Anthropic, Gemini, xAI, OpenRouter, DeepSeek, Kimi, Qwen, MiniMax, Zhipu GLM, Doubao, Baidu Qianfan and StepFun: pick one and paste an API key. You can also sign in with a ChatGPT account and use its ChatGPT plan.
- Hold the talk key and speak, or type. Coo answers in a bubble. Speech is recognized on your machine by default, or by a transcription service you set up.
- Coo remembers you. What it knows about you is written to `PARTNER.md`, and longer memories are organized by topic and date. When Git is available, every change Coo makes to its text keeps a history; Windows ships with Git, macOS and Linux use the one installed on the system.
- With your permission, Coo can look at the screen, click, type and switch windows. This is off by default and you decide when it asks first. It pauses as soon as you touch the mouse or keyboard, and talking with the talk key interrupts it.
- An icon over Coo's head shows when it is thinking, reading files, searching, writing or using the computer.
- Pick Coo, **DeepSeek Chan**, an animated whale girl with eight vendor color schemes and three outfits, or **Gemini Chan**, an animated cat girl with five color schemes. Other figure packs are imported on the Dress up page; see the [figure pack compatibility promise](packages/cortico-world-coopanion/README.md#形象包兼容承诺).
- Coo comes in several colors, including Nai Coo and five Cultist Simulator principles, and can wear a hat, animal ears or a halo, headphones, an earring or a bow, glasses and neckwear. The size of the pet, its bubbles and the text can each be adjusted.
- Ask Coo to remind you at a time of day or in a few minutes, and it sets an alarm.
- Install Worlds such as a QQ bot, a drawing room and small games from **World extensions → Extension market**.
- Export Coo and its bubbles as an OBS Browser source with a transparent background, to put it on a stream.

What changed in each version is in [Releases](https://github.com/Pal-AI-Lab/Coopanion/releases).

## Install

You need:

- Windows 10 or 11 (x64), Windows 11 (Arm64), macOS 13 or later (Apple silicon or Intel), or a 64-bit Linux desktop (X11; in a Wayland session it runs through XWayland, with the limits under [Linux](#linux); speech recognition needs glibc 2.32 or later, which means Ubuntu 22.04, Debian 12 or newer);
- an API key from one model service, billed by usage (see [Cost and privacy](#cost-and-privacy)), or a ChatGPT account with a plan.

Every release page has a `SHA256SUMS.txt` for checking the downloads.

### Windows

- **Installer**: download `Coopanion-Setup-<version>.exe` from the [latest release](https://github.com/Pal-AI-Lab/Coopanion/releases/latest) and run it. On a PC with an Arm processor, download `Coopanion-Setup-<version>-arm64.exe`. The installer is not code-signed, so Windows may say "Windows protected your PC": click **More info** → **Run anyway**. It installs to `%LOCALAPPDATA%\Programs\Coopanion` by default, and the program and its data both live in that folder. Don't install it into Program Files or another folder that needs administrator rights: Coopanion can't write its data there and quits with an error. Launch it from the desktop shortcut. If the installer could not create the shortcut, open `Coopanion.exe` in the install folder.
- **One command**: in PowerShell, run

  ```powershell
  irm https://raw.githubusercontent.com/Pal-AI-Lab/Coopanion/main/installer/install.ps1 | iex
  ```

  The script downloads the installer for your processor. If antivirus software blocks the graphical installer, the script keeps the downloaded installer and prints its path. Run the downloaded installer with `/S` for a silent install, or add Coopanion to your antivirus's allowed list and try again. A fresh silent install defaults to `%USERPROFILE%\Coopanion`.
- **Portable**: download `Coopanion-<version>-win-x64-portable.zip` (`…-win-arm64-portable.zip` for an Arm processor) from the [latest release](https://github.com/Pal-AI-Lab/Coopanion/releases/latest), unpack it anywhere and run `Coopanion.exe`. Its data is kept in the folder's `data`. Copy the whole folder and you have a second Coo with its own memory and settings; up to 5 can run at once, installed and portable together. The portable version does not update itself: unpack the new version into a new folder and copy the old `data` over.

### macOS

1. From the [latest release](https://github.com/Pal-AI-Lab/Coopanion/releases/latest), download `Coopanion-<version>-mac-arm64.dmg` (Apple silicon) or `…-mac-x64.dmg` (Intel), open it and drag Coopanion into Applications.
2. The app is neither signed with an Apple developer ID nor notarized, so macOS blocks the first launch. Open it once and click **Done** on the warning, then go to System Settings → Privacy & Security, click **Open Anyway** and enter your password.
3. Coopanion's icon is in the menu bar. It shows up in the Dock only while the settings window is open.

While the App Store is in front, Coo drops behind other windows so it doesn't cover the Touch ID prompt for purchases.

> [!NOTE]
> macOS asks for Microphone (voice input), Input Monitoring (talk key), Screen & System Audio Recording and Accessibility (computer use) the first time each one is needed, and switching apps during computer use also asks to control "System Events". Restart Coopanion after changing Screen Recording, Input Monitoring or Accessibility. macOS does not carry these permissions over to an updated version: if a switch is on but Coopanion says the permission is missing, remove Coopanion from that list with −, add `/Applications/Coopanion.app` back and restart.

### Linux

1. From the [latest release](https://github.com/Pal-AI-Lab/Coopanion/releases/latest), download `Coopanion-<version>-linux-x64.deb` (Debian / Ubuntu) or `Coopanion-<version>-linux-x64.AppImage` (other distributions).
2. deb: `sudo apt install ./Coopanion-<version>-linux-x64.deb`. AppImage: install your distribution's FUSE 2 compatibility library, run `chmod +x Coopanion-*.AppImage`, then start it.

> [!NOTE]
> The pet is a transparent always-on-top window, so the desktop needs compositing (on by default in GNOME and KDE). The tray icon needs status icon support (GNOME needs the AppIndicator extension); without a tray you can still right-click Coo to open the settings. Computer use needs `xdotool` and `zenity`, which the deb pulls in; under Wayland, screenshots also need one of `grim`, `spectacle`, `scrot` or ImageMagick.
>
> In a Wayland session Coopanion runs through XWayland, which sees the cursor only over X11 windows. While the cursor is over the desktop or a native Wayland window, Coo's eyes do not follow it, and the hover buttons show only once the cursor moves onto Coo.

## Getting started

1. **Start**: Coo drops to the bottom of the screen and an icon appears in the tray (the menu bar on Mac, the status bar on Linux). No window opens.
2. **Follow the guide**: in its bubbles, Coo asks for the interface language, what it should call you, where you heard about it (you can skip this), what Coo is like, how often it walks around, which touches it should answer and which model service to use. If a local speech model is missing, the guide offers to download FunASR (about 230 MiB), or Whisper (about 360 MiB) for French, German, Spanish, Portuguese, Italian or Russian. It tries ModelScope first and then Hugging Face. You can skip the download and still choose which buttons appear when you hover over Coo. The dots at the top left of the bubble are the steps: click one you have reached to go to it, or the arrows either side to go back or forward, with your earlier answers in place. The × ends the guide, and **Guide** on the Start page runs it again. To change Coo's personality or the way it talks afterwards, just tell it; it writes the persona into its prompt itself.
3. **Say hello**: tap **Left Alt** (**Left Option** on Mac), then press and hold it, say "hello", and let go to send. Allow microphone access when asked.

<details>
<summary><b>Connect a model: API key or ChatGPT sign-in</b></summary>

Choose a service in Coo's bubble or on the Start page, create an API key on its platform (DeepSeek also needs a topped-up balance) and paste it in.

| Service | Get a key | Default model |
| --- | --- | --- |
| OpenAI | [platform.openai.com](https://platform.openai.com/settings/organization/api-keys) | `gpt-6-luna` |
| Anthropic | [platform.claude.com](https://platform.claude.com/settings/keys) | `claude-haiku-5-5` |
| Gemini (Google AI Studio) | [aistudio.google.com](https://aistudio.google.com/apikey) | `gemini-4-hydrogen` |
| xAI | [console.x.ai](https://console.x.ai/team/default/api-keys) | `grok-4.3` |
| OpenRouter | [openrouter.ai](https://openrouter.ai/settings/keys) | `deepseek/deepseek-v4.1-flash` |
| DeepSeek | [platform.deepseek.com](https://platform.deepseek.com/api_keys) | `deepseek-flash` |
| Kimi (Moonshot) | international [platform.kimi.ai](https://platform.kimi.ai/console/api-keys), mainland China [platform.kimi.com](https://platform.kimi.com/console/api-keys) | `kimi-k3` |
| Qwen (Alibaba Cloud Model Studio) | international [modelstudio.console.alibabacloud.com](https://modelstudio.console.alibabacloud.com/ap-southeast-1/model/settings/api-key), mainland China [bailian.console.aliyun.com](https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key) | `qwen3.8-flash` |
| MiniMax | international [platform.minimax.io](https://platform.minimax.io/user-center/basic-information/interface-key), mainland China [platform.minimax.cn](https://platform.minimax.cn/user-center/basic-information/interface-key) | `MiniMax-M3` |
| Zhipu GLM | international (Z.ai) [z.ai](https://z.ai/manage-apikey/apikey-list), mainland China [bigmodel.cn](https://bigmodel.cn/usercenter/proj-mgmt/apikeys) | `glm-5.3-flash` (if it fails to connect on the mainland China platform, `glm-5.3` works, but it can't see images, so no computer use) |
| Doubao (Volcengine Ark) | [ark.volcengine.com](https://ark.volcengine.com/region:cn-beijing/apikey) | `doubao-seed-2-1-lite-260915` (enable it in the Ark console first) |
| Baidu Qianfan | [console.bce.baidu.com](https://console.bce.baidu.com/iam/#/iam/apikey/list) | `glm-5.3-flash` |
| StepFun | [platform.stepfun.com](https://platform.stepfun.com/interface-key) | `step-3.7-flash` |
| StepFun Step Plan | [platform.stepfun.com](https://platform.stepfun.com/interface-key) | `step-5-preview` (billed to the Step Plan subscription) |

These are the defaults from the app's [vendor table](packages/cortico-provider-coo/src/vendors.ts). To use another model, change the Model field on the Start page; for computer use the model has to accept images. Kimi, Qwen, MiniMax and Zhipu GLM each have a mainland China and an international platform with separate accounts and keys. A new connection uses the mainland platform when the interface language is Simplified Chinese and the international one otherwise; switch on the Start page. Doubao, Baidu Qianfan, StepFun and StepFun Step Plan only take mainland China accounts. We have only tested DeepSeek, Anthropic and StepFun Step Plan with real keys, so please open an issue if another one fails.

**ChatGPT** needs no key: choose it, press **Continue with ChatGPT** and sign in in the browser that opens. The Start page then shows the account and can sign it out. Coo then uses that account's ChatGPT plan. When the plan's usage limit is reached, Coo goes quiet and tries again every 5 minutes.

</details>

## Everyday use

### Talking and playing

- **Talk**: tap **Left Alt** (**Left Option** on Mac), then hold it and speak; let go to send. The talk key, microphone, speech threshold and listening mode (**While the talk key is held**, **The talk key switches it on and off**, **All the time**) are on the Voice input page. With the system default microphone selected, Coo switches along when you change the system's default input device. If the chosen microphone is unplugged or can't be found, Coo listens through the system default input and switches back when it returns. Voice input uses echo cancellation and noise suppression but not automatic gain control, so Coo leaves the system's microphone volume alone; if your voice comes through too quiet, raise the input volume in the system settings.
- **Type** on the Chat page or click the bubble button beside Coo to open the typing box. Enable **Habits → Typing key** to open the box from any window (double-press Left Ctrl by default). A message can contain up to 500 characters and four pasted images in the box, or 4,000 characters and eight images on the Chat page. Over-limit text stays in the draft. Choose **Continue on the Chat page** to move the text and images there if the draft fits its limit.
- **Chat page**: messages five minutes or more apart have the time between them, and resting the pointer on a message shows its full time beside it. After you scroll up to earlier messages, **Back to bottom** appears above the input; click it to return to the latest message. When Coo has spoken in the meantime, the button says how many new messages there are and goes to the first of them.
- **Changing keys**: the talk key and the typing key can each be another key, a key combination or a mouse side button, pressed one to three times. When both use the same key, a quick double tap opens the typing box; holding the last press for more than 300 ms starts listening instead and does not open the box. What you say during those 300 ms is kept; with **Open the microphone only while held** on, the microphone opens only at that point, so wait for the listening bubble before speaking. The click-through pause key holds Right Ctrl by default. Set to the talk key's key (say, a tap of Left Alt and then a hold to talk, and a hold of Left Alt to pause), tapping first only listens and a plain hold only pauses click-through. **Habits** says so when the pause key is pressed exactly as the talk key.
- **Bubbles**: move the pointer into an open speech bubble to keep it open until the pointer leaves; the opening guide keeps its own timing. Click what Coo is saying to skip the rest of that line. Click a question that is still typing to show the whole question and its options. Coo plays a chime when it asks you to confirm something, such as using your computer; clear **Alerts** under **Habits → Sounds** to silence it. Activity bubbles, input bubbles, bubble and text size, and how fast the text appears are under **Habits → Bubbles**, where **Play sample** plays one exchange with the current settings. So is how long speech and input bubbles stay: **Auto**, or **Fixed** at 1–60 seconds, counted from when a speech bubble has typed out or an input bubble was sent or recognized; a question or guide card waiting behind a speech bubble ends a fixed hold at the Auto time.
- **Alarms**: the alarms Coo has set are listed under **Alarms** on the Desktop pet page, where you can delete them; Coo is told when you do. Daily alarms keep ringing at the same local time across daylight-saving changes. Alarms missed while the app was closed go off the next time it starts.
- **Holidays**: on Christmas Day and on January 1, 2027, Coo learns it is a holiday when it first appears on your desktop that day, or at midnight if it is already there. When it learns of the New Year, Coo can light fireworks behind itself that spell out 2027, once.
- **Touch**: click to poke Coo, rub back and forth over its head to pat it, or drag to pick it up. Let go mid-swing to throw it; drop it on another display and it stays there. **Habits → Response mode** decides which touches Coo answers right away.

Speech is recognized locally by default: FunASR for Chinese, English, Japanese and Korean, Whisper for French, German, Spanish, Portuguese, Italian and Russian, and on Windows you can also use the system recognizer. You can switch to an **OpenAI-compatible** transcription service on the Voice input page instead; each sentence you say is then sent to that service as audio.

When the current model takes audio (for example, a Gemini or Doubao connection with multimodal input enabled), each batch of speech goes to the model with its recording along with the recognized text. On the Voice input page you can turn off **Send the recording**, or turn off **Send the transcript** to send the recording without waiting for recognition. The recognition service can be stopped on its own and stays stopped after a restart; while it runs, the recognized text then shows in the bubble beside Coo and on the Chat page. A batch longer than **Recording limit** (5 minutes by default), or sent to a model that does not take audio, falls back to text when recognition is available.

### Pet menus and click-through

Rest the pointer on Coo to see your hover buttons; a click on Coo puts them away until the pointer leaves Coo and comes back. Choose up to six in the guide or under **Habits → Behavior**. The choices are typing, voice input, walking, dark mode, sounds, hide, click-through, size, transparency, dress up, computer use and My Worlds. Right-click Coo for the same actions plus settings, pause / resume and quit.

Hover over **Dress up** to see your favourite looks, then scroll or click to switch. Hover over **Size** or **Transparency** to open its slider. Drag the slider or scroll over its button to adjust it. Click the button to pin the slider while you move across the other buttons. Click it again or click elsewhere to close it. When you resize Coo or switch looks, the button stays under the pointer until you move away. Speech and questions wait while you use these controls. Confirmations appear immediately, and the thinking bubble appears once the controls close.

**Habits → Display** also lets you set the figure’s transparency from 0 to 95%. Bubbles and controls keep their usual opacity. On Windows, enable **Full screen → Fade** there to use a separate value (40% by default) while the foreground window fills Coo’s display.

The **Computer use** button shows whether Coo can use your computer. In **Habits**, adding this button or turning on computer use for the first time asks you to confirm the risks. After you confirm, the button switches computer use on or off directly. Until then, clicking it while computer use is off opens the setting.

The tray menu (the menu bar icon on Mac) lets you show or hide Coo, toggle click-through, restart or quit. Closing the settings window leaves Coo running. **Start at login** is under **Habits → General**.

With click-through on, clicks reach the window beneath Coo while it walks and talks. The **Click-through** hover button and the tray menu toggle the same setting for the current run. To click Coo temporarily, enable **Habits → Behavior → Click-through pause key** and hold the configured key on its own (Right Ctrl by default). Coo keeps taking clicks while a menu, look wheel, pinned slider, typing box, question or confirmation is open, or until you finish a drag.

### Appearance and sound

Change the figure, colors and accessories on the **Dress up** page, including the accessories' main and accent colors. Coo's body can have a color of its own, the last dot of every color row opens a picker for any color (HEX, RGB, HSV or HSL), and a slider sizes what Coo wears on its head. Changes show in the preview only, where you can undo them, until you click **Wear this look**. The round buttons beside the figure show the choices for one part at a time on the right. Drag the figure off its stage and it walks about the whole preview; to go on dressing it, carry it back over the stage, hold it there a moment and let go, or click **Back to the stage**. A new figure takes over once it has loaded and drawn, and the one on the desktop stays until then. Installed figures are under **Change figure**, where each one's details list everything it tells the AI. Figure packs can be imported from a zip or a folder, or dragged onto the page, and imported packs are uninstalled there too. Import, replacement and uninstall confirmations, progress and errors use the settings window’s shared dialogs. **Size**, under the preview, is saved with the look and sets how large Coo is on the desktop; each figure keeps its own size and gets it back when you switch to it again. The preview on **Start** keeps one size whatever this setting; a figure too large for a preview is shown smaller.

Picking a figure loads it in the preview only. **Wear this look** and the favourites change the desktop first and the preview after it, so you can click **Wear this look** without waiting for the preview. If a figure fails to load, or has not loaded after 20 seconds, a note appears over the head and the figure before it stays; click the note to close it.

The star button at the stage's bottom left adds the look in the preview to the row of favourites under it: click one to put it on, drag it to reorder, or click the pen beside its name to rename it. Click the star again to remove the look from the favourites. A look that is not a favourite yet leads the row in a dashed frame, so you can click it to get it back after trying a favourite. A favourite keeps the size it was saved at and puts it back on with the look; its picture is drawn at that size. After you put a favourite on and change it, its size included, a save button appears beside the star that writes the change back.

You can also just ask Coo to change its look. By default it changes its figure, colors, walking and snoring on its own, and asks you first before changing sizes, sounds, dark mode or names; **Habits → Self-adjustment** loosens or tightens this. Asked what it looks like right now, Coo can take a picture of its body as it is on the desktop at that moment, without bubbles or the desktop behind it; while the pet is hidden there is none to take.

<p align="center"><img src="image/README/dress-en.png" alt="Dress up: Coo palettes, hats and accessories" width="960"></p>

Under **Habits → Sounds** you can choose which sounds play, set the volume for all of the pet's sounds, and let the sound pan left or right with Coo's position on the screen. **Speech → Read bubbles aloud** makes Coo babble short syllables as the text appears, instead of the usual talking sound; pitch and speed are adjustable. These settings only cover the pet's own sounds. Sounds from other Worlds are set on their own pages.

<p align="center"><img src="image/README/habits-en.png" alt="Habits: pet sound volume, stereo positioning and speech settings" width="960"></p>

To show Coo in OBS, turn on **Habits → Other → Export OBS overlay**, add the URL it shows as an OBS Browser source and set the width and height to your screen resolution. The source contains only Coo and its bubbles, on a transparent background.

### Computer use

Computer use is off by default. Turn on **Let Coo use this computer** under **Habits → Computer use** and confirm the risk notice. If you only want Coo to see the screen and keep its hands off the mouse and keyboard, turn off **Allow the mouse and keyboard**.

There are four settings for when Coo asks you first:

| When to ask you | When Coo asks |
| --- | --- |
| Every turn | Before the first screenshot or mouse/keyboard action in each turn |
| Before acting | Screenshots without asking; before the first mouse or keyboard action in each turn |
| Once (default) | Screenshots without asking; once before acting, then not again for the consent period (30 minutes by default) |
| Never | Never |

- Coo asks in a bubble, or in a system dialog while the pet is hidden.
- Before typing into a terminal or pressing Win+R, Coo asks separately, and that consent also lasts for the consent period. To skip this question, turn it off in advanced mode under **Desktop pet → Config**.
- Only what you say, type or choose on the desktop pet's side can make Coo act. When another World asks it to use the computer, Coo checks with you in a bubble first.
- Coo can hold keys down for up to 30 seconds, without pausing for your mouse or keyboard meanwhile, and keep a mouse button down across several steps. Whatever it still holds down is released when its turn ends.
- As soon as you move the mouse or use the keyboard, Coo pauses and waits until you have been idle for two seconds (by default); if you keep going for 15 seconds, it gives up on that step. It also holds off while you are typing to it.
- Anything you say with the talk key interrupts Coo once it is delivered: the reply being written and the steps not yet started are dropped, while a click, drag or key sequence already under way finishes first and a held key is released at once. When it listens **All the time**, what Coo hears does not interrupt it. Pressing the talk key stops **Read bubbles aloud** at once, and lines that appear before you let go stay silent.
- Do logins, passwords and payments yourself. One wake allows 40 model requests by default; when Coo hits that limit it stops, and you can tell it to keep going. The limit is **Most requests** under **Each wake-up** in advanced mode.

### Connecting a phone or another computer

This is off by default. Turn on **Let phones and other computers connect** under **Habits → Other devices**, click **Create pairing code**, then scan the code in the app on that device (CooLink on a phone, for example), or enter the address and the code there. A code is valid for ten minutes and for one device, and five wrong tries end it too. Each device pairs once and connects by itself after that.

A paired device can read the chat and change all of Coo's settings, so add only devices of your own, and remove the ones you no longer use in the same place. The connection is not encrypted: use it on your home network, and connect through an encrypted tool such as Tailscale elsewhere.

### Settings window

Open the settings window from the tray icon or from Coo's right-click menu.

| Page | What's there |
| --- | --- |
| Start | Model connection, showing or hiding the pet, interface colors, the first-run guide |
| Habits | Language and names, automatic updates, usage statistics, walking and touch responses, which settings Coo may change itself, shortcuts, display (including motion), sound, other devices, computer use, OBS overlay |
| Dress up | Figure, colors and accessories; import or uninstall figure packs |
| Voice input | Recognition engine or transcription service, model download, talk key, microphone, listening mode, speech threshold |
| System prompt | Persona and prompt templates; Ctrl+S saves, and **Apply now** puts the new prompt into the current conversation |
| Usage & cost | Calls, tokens and spending over time, with breakdowns by purpose, model, model provider and World |
| Chat | Conversation history, typing, images |
| Model providers | Connected providers, their models and prices, more provider types |
| World extensions | Installed Worlds, groups and order, the extension market |

In **Usage & cost → By World**, a shared request’s tokens and cost are split among its sources. Each participating World counts one call. Usage without a World source appears under **Unattributed**. The usage time series can be split by World at any granularity; call counts cannot, because one call can count for several Worlds.

**Motion** under Habits → Display sets how much the settings window and the pet animate, both at once: High keeps everything; Medium drops bounces and decorative flourishes, and lists that reorder fade instead of sliding; Low keeps only colour changes and the signs that something is under way (spinners, progress bars, thinking dots), and everything else lands at once. It follows the system's reduce-motion setting by default: Low when the system asks for less motion, High otherwise. Coo's own walking is not affected.

Pause / resume and the switch to **Advanced mode** are at the bottom of the sidebar. Advanced mode adds the Persona, Memory, **Console** and **Diagnostics** pages. Model providers is where you change models, adjust reasoning effort, add other compatible services, enter prices for services without built-in ones and install provider extensions.

Settings show operation errors beside the initiating control. If that control is no longer visible, the error uses a bottom notification. Read failures stay in the affected content region; refresh failures preserve loaded data and edits until a successful retry. Diagnostics report connection, event and log failures separately. Saving an avatar or name, pausing Coo and cancelling an alarm use the updated state as confirmation.

### World extensions

**World extensions → Extension market** opens on **Discover**: featured Worlds at the top and stories and events under **Happening now** (each opens as an article you can install from; read on from the list at the end, and Back steps back one article at a time), themed collections, Coo Certified, the top chart and new this week. Up to ten featured stories rotate at the top, in a new random order each time you open Discover. A story doesn't have to be about an extension: one from the editors or another writer shows their name and avatar instead and has no install button. Links in an article open in your system browser. When no featured story is running, or the market can't be reached, the top shows a built-in introduction to the market and how to submit a story, so even offline the page isn't empty. Pictures fill in with their main colours while they load. **Categories** shows each category as a coloured block with its own shapes and opens its list; **Charts** stacks four charts you scroll sideways: Popular, Rising and New by recent downloads, and Top rated by votes; a chart's title opens the whole list under **All** in the same order. Under **All** you can search for Worlds, filter by category in the row above the search field, or by supported platform (Windows, macOS, Linux) and tag in the sidebar, and install one with **Add to My Worlds** on its card, or open its details first. Details open as a page, as articles do: the icon, name, install button and version history at the top (without the 0.0.0-stage placeholder npm publishes for staged publishing), then a row of tags, the links, key facts such as author and size, screenshots, the description and comments, and last the technical details, one tab at a time. The info button beside a World page's title opens the same page there, in place of its panels. Packages in the [official index](https://github.com/Pal-AI-Lab/cortico-extensions) also show tags, votes and comments; commenting needs a GitHub sign-in. Comments come five to a page, turned with Previous and Next under them; pages already read come back without loading again, and until the last page is reached only the current page number shows. If the comments fail to load (offline, say), **Retry** reads them again. A comment with many replies shows the first two, with the rest a click away. Caution tags can be excluded; packages with an excluded tag stay out of the results, and the exclusion is remembered next time. Adding a package with red risk tags (unsafe, reads private data, injection risk) from the market, whether from a card, its details, an article or an earlier release, first shows a warning that lists those tags and the official note, and installs only once you confirm; the manual install (by package name or from a folder) asks the same way. The cart at the right end of the market's tabs counts the Worlds downloaded and waiting to be installed; point at it (or click to keep it open) to see them, and remove one with its trash button. My Worlds shows no cart. Switch to My Worlds or another page and back, and the market returns to the section and scroll position you left; every sidebar entry likewise returns to the sub-tab its page was left on.

A newly installed World can be activated right away. An updated World, a World installed again after you deleted it, and a new model provider need a process restart: an updated World has a restart button beside its name, and one installed again waits under **Applies on restart** with **Restart process**. In **My Worlds** you can:

- group Worlds and drag them into order, and the sidebar follows the same order; the layout is kept in `home/companion/world-layout.json` in the data folder, and the ⋯ menu beside **New group** exports it to a file (installed extensions only) and imports one, say on another computer;
- click a World's name or avatar to see its details and open its configuration;
- hide a World from the sidebar, keep it running but hide its tools and messages from Coo, or stop, restart or delete it.

A World that another device brings in names that device in **My Worlds** and in the market; update or uninstall it on that device. While the device is not connected, you can remove the World from the list.

On a World's settings page, click the circled **i** beside its title to open the extension details.

A running World can't be deleted; stop it first. A deleted World leaves the list at once, with no restart.

<p align="center"><img src="image/README/worlds-en.png" alt="World extensions: installed Worlds, status and grouping controls" width="960"></p>

Provider extensions are under **Model providers → More provider types**, and their details open as a page as World's do; one that a connection still uses can't be deleted until you delete that connection. Installed extensions live in the data folder and survive a reinstall of the app. Coo Pet Provider is built in: its version follows Coopanion's, and it can't be deleted, updated on its own or switched to another version.

If you quit the app while an extension is being installed or uninstalled, it waits for that install or uninstall to finish before quitting.

### Connecting to a Core on another machine

Coo can run on a machine that is always on (a Linux server without a screen, for example) while the pet, the settings window and computer use stay on the computer in front of you. Install [Cortico](https://github.com/Pal-AI-Lab/Cortico) 0.3.0 or later on that machine, turn on connections and get a pairing code on its "Other devices" page, then start Coopanion on this computer with:

```powershell
& "$env:LOCALAPPDATA\Programs\Coopanion\Coopanion.exe" --core=192.168.1.5:17790 --pair=123456
```

Once paired, `--core=` alone is enough, so it can be a shortcut. Started this way:

- the conversation, Memory, model and keys are on that machine; what this computer keeps is under `remote` in the data directory, apart from your usual Coo, and the two can run at the same time;
- a World you add from the market goes on this computer when it supports Cortico Link, and Coo runs it here; anything else goes on the Core's machine;
- when the network drops or the Core restarts the pet stays on the desktop, and what was said meanwhile is delivered once it is back;
- it does not update itself and cannot start at login.

The connection between the two machines is not encrypted by default, and the credential from pairing gives full control of that Coo. Use it on a network you trust; across the internet, use something like Tailscale, or an HTTPS reverse proxy in front of the Core with the address written as `https://…`.

### Updates

The Windows installer build and the AppImage download new versions in the background, and Coo asks whether to restart and update when one is ready. Choose **Later** and it installs when you quit. To stop automatic updates, turn off **Habits → General → Automatic updates**: Coopanion then stops checking and downloading, and an update that was already downloaded is not installed.

On Windows, the installer verifies the new files before replacing the current version. If installation is interrupted, run the full installer again in the same folder to recover. Installation errors are recorded in `data\logs\installer.log`. If an update fails during quit after you choose **Later**, Coopanion shows the failed version and the log location the next time it starts.

The Mac version, the deb and the Windows portable version do not update themselves. When a new version is out, a download link appears in the settings window's title bar; download it and install it yourself.

## Cost and privacy

- **Cost**: Coopanion is free. The model service you choose bills you for usage, which you can see on the Usage & cost page. DeepSeek, OpenAI, Anthropic, Gemini's paid tier and xAI have built-in prices, and amounts can be shown in another currency at the current exchange rate (or a built-in rate when it can't be fetched). When you sign in with ChatGPT, usage counts toward the plan and no cost is shown.
- **Model requests** send your messages, attached images, interactions with Coo and screenshots taken during computer use to the model service you configure. With multimodal input enabled, Coo Pet Provider includes supported attachments in each request while they remain in context. This can resend earlier screenshots and recordings. If the service rejects the attachments, the provider retries once without them. While an app on another device, such as your phone, is connected to the same Coo, the model is also told whether this computer is locked and how long the keyboard and mouse have been still, so Coo can tell where to reach you; without one, neither is read or sent.
- **Local data** includes API keys, ChatGPT sign-in data, memory, chat history, settings and logs. Speech recognition runs locally by default. If you select a transcription service, it receives the audio for each sentence. With **Voice input → Send the recording** on, recordings sent to an audio-capable model are also saved in the local data folder.
- **Anonymous usage statistics**: sent to `survey.palailab.org`. They contain the app version, an outline of the system and hardware, which model service and model you use, which extensions are installed, how often and how long you use the app, settings, where in the program a crash happened, and a randomly generated install ID; no conversations, screenshots, keys, error messages or files. Every field is listed in [docs/TELEMETRY.md](docs/TELEMETRY.md). Turn them off under **Habits → General → Usage statistics**.
- **Other network access**: checking GitHub for new versions (the Windows installer build and the AppImage check at start and every 6 hours while automatic updates are on; the other builds check when the settings window opens); npm and the official extension index on GitHub for the extension market, and GitHub for votes and comments; ModelScope, falling back to Hugging Face, when downloading the speech model.

## Data and uninstalling

| System | Data folder | Uninstall |
| --- | --- | --- |
| Windows | `data` in the install folder; for the portable version, `data` in its folder | Settings → Apps; for the portable version, turn off **Start at login** under **Habits → General**, then delete the folder |
| macOS | `~/Library/Application Support/Coopanion` | Drag Coopanion from Applications to the Trash |
| Linux | `~/.config/Coopanion` | deb: `sudo apt remove coopanion`; AppImage: delete the file |

Uninstalling the installed version keeps your data. The portable version keeps `data` inside its own folder, so back it up before deleting the folder. To remove everything, delete the data folder by hand; on Windows, delete the whole install folder and also `%LOCALAPPDATA%\Coopanion`, which records where the data is. Inside it, `home` holds memory, conversation history, settings and API keys, `home/models` the speech model, `extensions` the extensions and `logs` the logs.

On Windows, after reinstalling into a new folder, the first start asks whether to keep using your earlier data or start a new Coo.

## FAQ

<details>
<summary><b>The pet is gone</b></summary>

Right-click the tray icon and choose **Show pet**; if the tray icon is hidden, click `^` at the bottom right of the taskbar first. Opening the program again works too. On Mac, click the menu bar icon and choose **Show pet**.

</details>

<details>
<summary><b>Clicks go straight through Coo</b></summary>

If the tray menu shows **Stop clicks passing through Coo**, select it to restore clicks. If this happens only while a Windows app is full screen on Coo’s display, turn off **Let clicks pass through Coo** under **Habits → Display → Full screen**. With the default click-through pause key enabled, hold Right Ctrl to click Coo temporarily.

</details>

<details>
<summary><b>Coo does not answer</b></summary>

Check **Start → Connected model** and the run status at the bottom of the sidebar. If it says **Paused**, click resume. If it says **Not connected**, make sure the API key was pasted in full and the account has credit, then click **Save and start**; for an existing connection, **Test** checks it again. Keys for Kimi, Qwen, MiniMax and Zhipu GLM only work on the platform (mainland China or international) where they were created, and Doubao needs the default model enabled in the Ark console.

After 5 failed model requests in a row, Coo tells you what went wrong in a bubble. For a rejected key or an unknown model name it offers a button that opens the settings; for rate limits and server errors it asks you to wait a while.

</details>

<details>
<summary><b>Coo cannot hear me</b></summary>

- The mic button next to Coo should not be crossed out.
- Tap Left Alt first, then press and hold it (two presses too far apart don't count).
- The Voice input page should show the recognizer as ready (click **Download** if the model is missing; with **Send the transcript** off and only the recording going, a stopped recognizer is fine), and its level meter should move while you speak.
- Windows: in Settings → Privacy & security → Microphone, allow desktop apps to use the microphone.
- Mac: in System Settings → Privacy & Security, turn on Microphone and Input Monitoring for Coopanion, then restart it.

</details>

<details>
<summary><b>I need a proxy</b></summary>

Coopanion uses the system proxy (HTTP or HTTPS; SOCKS proxies are not used) as it is set at the moment of each request, so turning a proxy app on or off needs no restart, and a PAC script picks the proxy per site. If `HTTP_PROXY` / `HTTPS_PROXY` are set in the environment Coopanion starts from, those take precedence. Local traffic inside the app skips the proxy.

</details>

<details>
<summary><b>On Linux, Coo leaves square trails behind it</b></summary>

With Intel graphics (Mesa's iris driver), fast clear leaves old frames in transparent windows. Start Coopanion with `INTEL_DEBUG=nofc` set to turn it off, for example `INTEL_DEBUG=nofc coopanion` for the deb; rendering on a discrete GPU also fixes it.

</details>

<details>
<summary><b>The whole screen under the pet turns black</b></summary>

On some Windows machines, transparent windows are drawn black while hardware acceleration is on. Try adding ` --disable-gpu-compositing` to the end of the shortcut's Target field.

</details>

<details>
<summary><b>What is it thinking?</b></summary>

The Chat page has the full record. If something goes wrong, switch to advanced mode, click **Export diagnostics** on the Diagnostics page and attach the file to an [issue](https://github.com/Pal-AI-Lab/Coopanion/issues).

</details>

## Community

- QQ Group 5 (702451490)
- QQ Group 6 (498403015)
- Groups 1 (1080755910), 2 (1129285246), 3 (1132082279) and 4 (1080323271) are full.
- [Discord](https://discord.gg/DR37WB5zJf)

## Contributing

- Report bugs and ideas in [Issues](https://github.com/Pal-AI-Lab/Coopanion/issues), with your OS version, Coopanion version and steps to reproduce.
- To build from source or change the code, see the [development guide](docs/DEVELOPMENT.md).

## Acknowledgements

Thanks to everyone who has written code for Coopanion:

<a href="https://github.com/Pal-AI-Lab/Coopanion/graphs/contributors"><img src="https://contrib.rocks/image?repo=Pal-AI-Lab/Coopanion" alt="Coopanion contributors"></a>

And thanks to everyone who reports bugs and suggests ideas in Issues, the QQ groups and Discord.

Coopanion is assembled from [Cortico](https://github.com/Pal-AI-Lab/Cortico): Cortico Core + Cormini Persona + the [desktop pet World](packages/cortico-world-coopanion), computer use included.

## Star history

<a href="https://star-history.com/#Pal-AI-Lab/Coopanion&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pal-AI-Lab/Coopanion&type=Date&theme=dark">
    <img src="https://api.star-history.com/svg?repos=Pal-AI-Lab/Coopanion&type=Date" alt="Coopanion star history" width="720">
  </picture>
</a>

## License

[AGPL-3.0-or-later](LICENSE), with an additional permission under section 7 to link the Steamworks API libraries that the Steam version loads. The Steam release is a separately licensed distribution: the copyright holders license it under its own terms, not the AGPL, relying on the [Contributor License Agreement](CLA.md). The source in this repository and the GitHub releases stay AGPL. Releases up to and including 0.1.10 are MIT. The Cortico framework is MIT and ships as a submodule. Before opening a PR, read [CONTRIBUTING.md](CONTRIBUTING.md); your first contribution needs a signed [Contributor License Agreement](CLA.md).

The DeepSeek Chan and Gemini Chan artwork (the textures under `packages/cortico-world-coopanion/web/whale/` and `web/kitten/`) is not covered by the AGPL; its origin and the vendor logos are described in the [desktop pet World's third-party notices](packages/cortico-world-coopanion/THIRD_PARTY_NOTICES.md). Third-party components shipped or downloaded at runtime: Electron (MIT), Cortico (MIT), sherpa-onnx (Apache-2.0), FunASR's SenseVoiceSmall model ([FunASR model license](https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE), downloaded when needed), OpenAI's Whisper small model (MIT, downloaded when needed), koffi (MIT), jpeg-js (BSD-3-Clause), pnpm (MIT), and on Windows MinGit from Git for Windows (GPL-2.0); model service logos come from [lobe-icons](https://github.com/lobehub/lobe-icons) (MIT; each logo belongs to its company and only identifies the service).
