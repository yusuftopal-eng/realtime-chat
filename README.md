# Realtime Chat

[![CI](https://github.com/yusuftopal-eng/realtime-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/yusuftopal-eng/realtime-chat/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Node 22](https://img.shields.io/badge/Node-22-339933)
![License](https://img.shields.io/badge/license-MIT-green)

A real-time chat app with rooms, presence, typing indicators and persistent history — built as a TypeScript monorepo
with a **Fastify + WebSocket** server, a **React** client and a **shared, validated protocol**.

![Desktop, light mode](docs/chat-light.png)

<details><summary>Phone, dark mode</summary>

![Phone, dark mode](docs/chat-mobile-dark.png)
</details>

## Features

- **Rooms** with message history (SQLite), infinite scroll for older messages, unread badges.
- **Presence**: who is online in each room; a user with several tabs is listed once and stays until the last tab closes.
- **Typing indicators** that expire on their own, so a lost "stopped typing" event never sticks.
- **Optimistic sending**: messages appear instantly, are confirmed by the server (`ack`), and show _retry / delete_ if rejected.
- **Resilient connection**: automatic reconnect with exponential backoff and jitter, re-joins rooms, fetches everything missed while offline, re-sends unsent messages. Server-side heartbeats drop dead sockets.
- **Safety**: every client message validated with Zod; per-user rate limiting; payload size limits; signed guest sessions (HMAC, constant-time comparison); text rendered as text with only `http(s)` links turned into anchors (`rel="noopener noreferrer nofollow"`).
- Guest login with a nickname, light/dark mode, mobile layout, keyboard friendly (Enter sends, Shift+Enter new line).

## Architecture

```
shared/   protocol: Zod schemas for client → server messages, types for server → client, limits
server/   Fastify app: POST /api/session, GET /ws (WebSocket), static client in production
  hub.ts      routing, presence, typing, rate limits — no socket code, unit-tested with fake peers
  store.ts    SQLite (built-in node:sqlite, no native build), id-based cursors for paging and reconnect sync
  auth.ts     signed guest sessions
client/   React + Vite
  lib/state.ts       pure reducer for all chat state (tested without a DOM)
  lib/connection.ts  WebSocket wrapper with reconnect and keep-alive
  lib/use-chat.ts    hook that wires the two together
e2e/      Playwright: two browsers chatting against the production build
```

### Protocol

| Client → server           | Server → client                                                       |
| ------------------------- | --------------------------------------------------------------------- |
| `join`, `leave`           | `welcome` (your user), `joined` (members + latest page)               |
| `send { clientId, text }` | `ack { clientId, message }` to the sender, `message` to everyone else |
| `typing { typing }`       | `typing { user, typing }`                                             |
| `history { before }`      | `history { messages, hasMore }`                                       |
| `sync { after }`          | missed `message`s after a reconnect                                   |
| `ping`                    | `pong`, `presence`, `error { code, message, clientId? }`              |

Message ids are monotonic, so they serve as cursors for both scrolling back (`before`) and catching up (`after`).

## Getting started

Requires Node.js 22.

```bash
npm install
npm run dev        # server on :3000 (tsx watch) + Vite on :5173 with proxy
```

Production:

```bash
npm run build
SESSION_SECRET=$(openssl rand -hex 32) CLIENT_DIST=client/dist npm start   # http://localhost:3000
# or
SESSION_SECRET=$(openssl rand -hex 32) docker compose up --build
```

## Quality

```bash
npm run lint && npm run typecheck
npm test           # 23 Vitest tests: hub, store, sessions, rate limiter, WebSocket integration, reducer, components
npm run e2e        # Playwright: two users, presence, typing, unread badge, reload, mobile/dark
```

## Limitations and next steps

- Single process: presence and broadcast live in memory. Scaling out would add Redis pub/sub between instances.
- Guest sessions only; no moderation, edits or reactions yet.

---

## Türkçe özet

Odalar, çevrimiçi listesi, "yazıyor…" göstergesi ve kalıcı mesaj geçmişi olan gerçek zamanlı sohbet uygulaması.
Sunucu Fastify + WebSocket, arayüz React, ortak mesaj protokolü Zod ile doğrulanıyor. Bağlantı koparsa otomatik yeniden bağlanıp
kaçırılan mesajları getiriyor, gönderilemeyen mesajları tekrar gönderiyor. Hız sınırı, imzalı oturum ve XSS'e karşı güvenli
gösterim var. 23 birim/entegrasyon testi ve iki tarayıcıyla uçtan uca test içerir. Çalıştırmak için: `npm install && npm run dev`.

## License

MIT
