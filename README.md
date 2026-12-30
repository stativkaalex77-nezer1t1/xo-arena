# Pi Tic-Tac-Toe (Staging starter)

Mobile-first tic-tac-toe prototype with Pi SDK initialization, server-side Pi identity verification, and basic Socket.IO rooms.

## Local setup

1. Install Node.js 20+.
2. `npm install`
3. Copy `.env.example` to `.env`.
4. Register a **Staging (Testnet)** app in Pi Developers and set its development URL to the local server URL you actually use (typically `http://localhost:3000`).
5. For the authentication prototype, the backend verifies the Pi access token against `/me`. Keep any future Platform API keys server-side only; never commit or paste secrets into chat.
6. `npm run dev`
7. Open the app's `sandbox_url` in a desktop browser and authorize its code in Pi app → Pi Utilities → Authorize Sandbox.

## Important prototype limits

- Pi login is verified by the backend against Pi Platform API `/me`; a secure production session store/cookie still needs to be added.
- Realtime rooms are in-memory and are lost on restart. Add a database and authenticated socket sessions before public deployment.
- Notifications, payment processing/refunds, rate limiting, durable turn ownership, and abuse protection are not implemented yet.
- Pi Sandbox requires the registered local development URL and compatible CSP. Do not use a public hosting URL as `development_url`.
- Staging apps cannot be listed in the Pi Ecosystem. Create a separate Mainnet app for a future listing.
