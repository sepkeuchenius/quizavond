# Quizavond

Kahoot-style trivia for the Google TV. The TV shows the questions; everyone answers on their phone.

- **Server** (`server/`, `web/`): runs on the seppi cluster at **https://quizavond.sep.dev**. It serves the TV screen and
  the phone web app, relays game messages per room and proxies [Open Trivia DB](https://opentdb.com).
- **TV app** (`android/`): a thin Android TV app that opens `https://quizavond.sep.dev/tv` full screen. Remote: ▲▼◀▶ + OK.
- **Phones**: no app. Scan the QR code on the TV, or go to `quizavond.sep.dev` and type the 4-letter code.
- Questions: by default Quizavond's own Dutch question bank (`web/vragen/`, ~500 questions in 10 categories). The TV
  remembers which questions it has played and avoids repeats; a quiz goes from easy to hard. The *Vragen* setting can
  switch to English questions from Open Trivia DB. The interface is Dutch.

Each TV gets its own room code, which survives reloads and app restarts. Game state lives in the TV page,
so a server restart ends a running game; the TV reconnects on its own and players rejoin with the code.

## Deploying (same flow as sepdev)

On a push to `main` that touches `web/`, `server/`, `helm/` or the `Dockerfile`, `.github/workflows/deploy.yml`:

1. builds `ghcr.io/sepkeuchenius/quizavond:<sha>` for linux/arm64 and linux/amd64,
2. writes `applications/quizavond.yaml` in the gitops repo (from `deploy/argocd-application.yaml`), pinning that
   commit and image. Argo CD's root app picks it up and syncs the chart in `helm/` into the `sep-dev` namespace.

The chart has one pod (rooms are in memory, so `replicas: 1` and `Recreate`), a Service, an nginx Ingress with long
WebSocket timeouts, and a cert-manager `Certificate` from the `letsencrypt` ClusterIssuer. It pulls with `ghcr-pull`.

### One-time setup

1. Create the repo and push:
   ```bash
   gh repo create sepkeuchenius/quizavond --public --source . --push
   ```
   Public means Argo CD can read it without a credential. If you make it private, add a read credential in Argo CD
   like you did for moneymap.
2. Add the `GITOPS_DEPLOY_KEY` secret to the new repo: the private half of a deploy key with write access on
   `sepkeuchenius/gitops`, the same kind sepdev uses.
3. DNS: point `quizavond.sep.dev` at the ingress, the same way as `seerr.sep.dev`. Skip this if you have a wildcard.
4. Re-run the *Build and promote* workflow if the first push ran before the secret existed.

## TV app

Build: push a change under `android/` (or run *Build TV app* manually) and download the APK from the run's
artifacts, or locally:

```bash
cd android && ./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
# test build against a laptop: ./gradlew assembleRelease -PgameUrl=http://192.168.2.x:8765
```

Install on the Google TV over Wi-Fi:

1. *Settings > System > About*: press OK on *Android TV OS build* 7× to enable developer options.
2. *Settings > System > Developer options*: turn on *USB debugging* / *Wireless debugging*.
3. `adb connect <tv-ip>:5555` (newer Google TV: `adb pair` with the code shown under Wireless debugging first),
   then `adb install -r app-release.apk`.

## How to play

1. Open Quizavond on the TV. Players scan the QR code (or go to quizavond.sep.dev and enter the code) and pick a name.
2. Remote: ▲▼ pick a setting, ◀▶ change it (category, difficulty, number of questions, time). OK on *Start de quiz*.
3. Correct answers score 1000 → 500 points depending on speed; three right in a row starts a streak bonus.
4. OK skips ahead; Back twice stops the game.

## Quiz marketplace

Anyone can publish a quiz at `/maken`; TVs play them via *Vragen → Marktplaats*.

- Format and rules for people and AI agents: [`web/agents.md`](web/agents.md), served at `/agents.md` (and `/llms.txt`).
- API: `GET /api/market`, `GET /api/market/<slug>`, `POST /api/market/validate`, `POST /api/market`,
  `DELETE /api/market/<slug>` (header `X-Edit-Token`). Code: [`server/market.js`](server/market.js).
- Storage: Postgres from the CloudNativePG cluster `quizavond-db` in the Helm chart (`DATABASE_URL` from the
  `quizavond-db-app` secret). Without `DATABASE_URL` (local dev) an in-memory store is used.
- Optional: a secret `quizavond-market-admin` with key `token` lets that token delete any quiz.

## Local development

```bash
cd server && npm install
npm start            # Open Trivia DB
npm run mock         # built-in sample questions, works offline
```

TV: `http://localhost:8765/tv` (arrow keys, Enter, Escape = Back). Phones: `http://<laptop-ip>:8765/<CODE>`.
Set `PUBLIC_URL` to change the URL shown in the QR code.

## Files

- `web/tv.html`, `web/tv.js`: TV screen and all game logic · `web/music.js`: synthesised background music
- `web/vragen/<categorie>.json`: Dutch questions as `[level 1-3, question, correct, wrong…]` (3 wrong answers, or 1 for a two-way question)
- `web/index.html`, `web/phone.js`: phone web app
- `server/server.js`: static files, rooms + WebSocket relay, rate-limited Open Trivia DB proxy, `/healthz`
- `helm/`: Kubernetes chart · `deploy/argocd-application.yaml`: gitops Application template
- `android/`: TV app (WebView + Back/OK handling + offline retry)
