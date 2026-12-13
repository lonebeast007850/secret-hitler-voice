# Secret Hitler · Voice Table

All-in-one **Secret Hitler (5–10 players)** tabletop web app with **built-in audio-only WebRTC voice chat** right on each player's seat — **no camera**, **no Google Meet tabs**, and **zero paid API keys**.

## Why This Replaces Secret Hitler + Google Meet
- **One link for game + voice**: Share a single room URL; friends type their name and join both the game table and the live audio call simultaneously.
- **Strictly audio-only (no camera)**: Never prompts for camera access; tiny bandwidth so 5–10 players run smoothly even on mobile 4G/5G.
- **Live speaking glow on player seats**: Each player's seat card lights up with animated equalizer bars the moment they talk — no guessing who is accusing whom.
- **Social-deduction voice rules**:
  - **Auto-Mute Executed Players** (toggleable in lobby): dead players are silenced automatically until Game Over.
  - **Strict Legislative Silence** (optional lobby toggle): mutes President & Chancellor while inspecting policy cards.
  - **Per-player volume slider & local mute** right on every friend's seat.
  - **Open Mic or Push-to-Talk (`Space`)**, **Mute (`M`)**, **Deafen (`D`)**, and live microphone switcher.
- **Full Official 5–10 Player Rules**: Exact role counts, server-filtered secret knowledge (Hitler knows Fascist only in 5–6 player games), Term Limits (including <=5 alive rule), Election Tracker & Chaos, Policy Peek, Investigate Loyalty, Special Election exact rotation, Execution, Veto Power, and optional AI bots for testing or filling a seat.

## Quick Start (Local)
```bash
npm install
npm start
```
Open `http://localhost:3000`.

## Playing Online with Friends (Free HTTPS Link)
Browsers require **HTTPS** for microphone access outside `localhost`. Two easy zero-cost ways to share with friends:

### Option A — Instant Temporary Link from Your PC (10 seconds)
Start the server (`npm start`), then in a second terminal run Cloudflare Quick Tunnel (free, no account needed):
```bash
cloudflared tunnel --url http://localhost:3000
```
Share the generated `https://*.trycloudflare.com` room invite link with your friends!

### Option B — Always-On Free Hosting on Render
1. Push this folder to a GitHub repo.
2. On [render.com](https://render.com), click **New → Blueprint** and select the repo (`render.yaml` is already configured).
3. Open your live `https://<your-app>.onrender.com` URL and share room links anytime.

### Optional TURN Server (Strict Firewalls)
Free Google & Cloudflare STUN servers work for most home/mobile networks. If a friend plays behind a strict symmetric corporate NAT, you can optionally set:
```env
TURN_URL=turn:your-turn-host:3478
TURN_USER=username
TURN_CREDENTIAL=password
```

## Keyboard Shortcuts
- `M` — Toggle Mic Mute
- `D` — Toggle Deafen
- `Space` — Hold to Talk (when Push-to-Talk mode is on)
- `R` — Reveal / Hide your Secret Role Dossier
