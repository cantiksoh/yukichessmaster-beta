# 🚂 Railway Deployment Guide

## Quick Deploy (CLI Method)

1. **Login to Railway:**
   ```bash
   railway login
   ```
   (This opens your browser for authentication)

2. **Deploy:**
   ```bash
   cd "C:\Users\John Lloyd\Documents\Downloads\JP\CHESS-ENGINE"
   railway init
   railway up
   ```

## Alternative: Web Dashboard

1. Go to [Railway.app](https://railway.app)
2. Sign up/Login
3. Click "New Project" → "Deploy from GitHub" (or CLI)
4. Connect your repo or use CLI method above

## Features After Deployment:
- ✅ Full Socket.IO support (real-time gameplay)
- ✅ Master-level AI chess engine
- ✅ All game modes (Human vs AI, Human vs Human, AI vs AI)
- ✅ Instant hints and move suggestions
- ✅ Beautiful responsive UI

## Environment:
- **Runtime:** Node.js
- **Framework:** Express + Socket.IO
- **AI Engine:** Custom 3400 ELO chess AI
- **Database:** JSON files (for now)

## URLs:
- **Main App:** `https://your-project-name.up.railway.app`
- **WebSocket:** Automatic (same domain)

Enjoy your chess battles! ♔♛
