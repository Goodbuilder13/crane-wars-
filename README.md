# 🏗️ Crane Wars

Multiplayer physics destruction game. Swing your wrecking ball into the opponent's crane!

## Features
- **Real-time multiplayer** via Socket.IO with room codes
- **Best of 3** round format
- **Physics-based** chain & wrecking ball with verlet integration
- **Abilities**: Boost dash, Shield, Jump
- **Power-ups**: Heal, 2x Damage, Speed, Big Ball, Long Chain
- **Combo system** for chained hits
- **Bot AI** if no opponent joins within 15 seconds
- **Mobile support** with on-screen controls
- **Customizable** crane colors and hats (saved locally)
- **Stats tracking** (wins, losses, damage, combos, etc.)

## Deploy on Railway

1. Push this repo to GitHub
2. Go to [railway.app](https://railway.app)
3. New Project → Deploy from GitHub Repo
4. Select this repo
5. Railway auto-detects Node.js and runs `npm start`
6. Done! Share the URL with friends

## Local Development

```bash
npm install
npm start
# Open http://localhost:3000
```

## Controls

### Player 1 (Keyboard)
- **A/D** — Move left/right
- **W/S** — Boom up/down
- **SPACE** — Release wrecking ball
- **E** — Boost dash
- **Q** — Shield
- **SHIFT** — Jump

### Player 2 (Keyboard)
- **←/→** — Move left/right
- **↑/↓** — Boom up/down
- **ENTER** — Release wrecking ball
- **.** — Boost dash
- **,** — Shield
- **/** — Jump

## Architecture

- `server.js` — Express + Socket.IO server handling rooms, matchmaking, game state relay
- `public/index.html` — Complete game client with physics, rendering, UI
- Room codes are 4 characters, auto-generated
- Host runs authoritative game physics, syncs state to guest
- Bot fills empty room slots after 15 seconds
