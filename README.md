# TCP / UDP Chat — Transport Layer Lab

One multi-client chat that runs over two transport protocols at the same time.
The same messages flow through a TCP socket handler and a UDP socket handler into a
single message broadcaster. A packet logger records every packet, and a React
dashboard shows the log live. Set a loss rate for UDP and watch messages get dropped
in the log, while TCP keeps delivering everything in order.

```
Client ──► TCP socket handler ──┐
       └─► UDP socket handler ──┴─► Message broadcaster ──► Packet logger
                                                        └─► Dashboard (React)
              (broadcast replies return to every connected client)
```

## Run it

You need Java 17+ and Node 18+.

### 1. Start the Java server

```powershell
cd CN
javac ChatServer.java
java ChatServer
```

It listens on:

| Port | What |
| --- | --- |
| 5001 | TCP chat socket |
| 5002 | UDP chat socket |
| 8080 | HTTP API for the dashboard |

### 2. Open the web page

**Quick start with VS Code Go Live:** open `CN/index.html` with the Live Server
extension. The built files in `assets/` load with relative paths, so the page
works as-is. By default the page talks to `http://localhost:8080`.

**Or use the Vite dev server:** copy the template and start dev mode.

```powershell
cd CN
Copy-Item index.dev.html index.html -Force
npm install
npm run dev
```

Open http://localhost:3000, enter a display name, choose TCP or UDP, and join.
Open a second browser window (or a private window) with another name to see
broadcast between clients.

### 3. Optional: terminal clients

```powershell
cd CN
javac TerminalClient.java
java TerminalClient tcp alice
java TerminalClient udp bob
```

Terminal clients share the same broadcast, so a terminal user and a browser user
see each other's messages. In UDP mode, `/loss 50` sets 50% packet loss.

## Try the comparison

1. Join as TCP and send messages. The packet log shows `DELIVERED` for every one.
2. Switch to UDP, drag **UDP packet loss** to 50%, and send again. About half show
   `LOST` in red in the log and never appear in the chat.
3. Set loss back to 0 and raise **UDP reorder chance**. UDP messages arrive late and
   out of order; the log marks them `REORDERED`. TCP is never affected.
4. Use **Send 20 at once** or **Start steady traffic** to generate load quickly.

## Publish on GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repository settings, turn on GitHub Pages and serve from the root of
   the branch — the built `index.html` and `assets/` are already at the root.
3. The page uses `window.API_URL` (empty by default → `http://localhost:8080`).
   For a remote Java server, edit `index.html` and set it, for example:
   `window.API_URL = 'https://your-server.example.com';`
4. After you change `src/main.tsx` or `src/styles.css`, rebuild and copy again:

```powershell
cd CN
npx vite build
Copy-Item dist/index.html index.html -Force
Copy-Item dist/assets assets -Recurse -Force
```

## HTTP API (port 8080)

| Endpoint | Description |
| --- | --- |
| `GET /api/status` | Mode, client counts, packet counts, configured loss (`udpLossRate`, `lossRate`, `rate`, `receivedLossRate`), observed loss, reorder rate, storm state |
| `GET /api/packets` | One record per packet: client, protocol, timestamp, size, sequence, delivered, reordered, status |
| `GET /api/messages?after=<id>` | Chat messages after the given id |
| `POST /api/messages` | Send a message: `{"username","text","protocol"}` |
| `POST /api/settings` | Set `udpLossRate` (0-100), `reorderRate`, `mode`, `storm` |
| `POST /api/burst` | Send N messages at once: `{"username","protocol","count"}` |

## Check the project

With the server running, from the CN folder:

```powershell
powershell -ExecutionPolicy Bypass -File run_checks.ps1
```

It exercises TCP delivery, UDP loss at 100%, UDP reordering, settings sync,
burst sending, multi-client broadcast, the per-packet records, and the raw TCP
socket path, and prints `PASS`/`FAIL` with evidence for each case.

## Project layout

Everything lives flatly in the `CN` folder. The only source subfolder is `src/`
for the React app.

```
CN/
  ChatServer.java       Java server: TCP + UDP listeners, broadcaster,
                        packet logger, HTTP API, loss/reorder controls
  TerminalClient.java   Command-line client (TCP or UDP)
  src/main.tsx          React chat + dashboard UI
  src/styles.css        UI styles
  index.html            Built page (loads ./assets/*) — works with Go Live / Pages
  index.dev.html        Vite dev template (copy to index.html for npm run dev)
  assets/               Built JS/CSS for the static page
  package.json          React dependencies
  vite.config.ts        Vite config (base './', port 3000)
  tsconfig.json         TypeScript config
  run_checks.ps1        End-to-end checks against a running server
  restart.ps1           Restart the Java server
  README.md             This file
```

Requirements: Java 17 or newer (developed on Java 21), Node 18 or newer.
The server uses only the JDK standard library. The React app uses React 18 and Vite 5.
