# Deadlock Mod Manager sync server

The sync server powers the squad skin sync feature of Deadlock Mod Manager. Friends join a squad, share the skins they have on, and see which friends are online or in game. Anyone can host one.

It is a single container with a single SQLite file. It stores catalog mod ids, the download file names a player picked and the paths of the VPKs they ticked inside those archives. It never receives or stores mod files.

## Requirements

- Docker with Compose.
- A domain name that points to your machine.
- A public HTTPS address. Steam sign-in sends the browser back to `PUBLIC_URL`, so the address must be reachable from your players' browsers and use `https` (plain `http` is accepted only for `localhost` and `127.0.0.1`).
- Outbound HTTPS to `steamcommunity.com`. The server asks Steam to confirm every sign-in.

## Quick start

From the repository root, with a domain that already points to the machine and ports 80 and 443 open:

```sh
cd apps/sync-server/examples
cp .env.example .env
# Edit .env: SYNC_DOMAIN, PUBLIC_URL, ACCESS_MODE, ALLOWED_STEAM_IDS, TRUSTED_PROXY
docker compose up -d --build
```

This builds the image from `apps/sync-server/Dockerfile` and starts the server behind Caddy, which obtains the HTTPS certificate itself. Check it:

```sh
curl https://sync.example.com/health
curl https://sync.example.com/info
```

To build the image on its own, run this from the repository root:

```sh
docker build -f apps/sync-server/Dockerfile -t deadlock-sync .
```

The container listens on port 3010 and keeps its data in the `/data` volume.

## Configuration

Settings are environment variables. The server refuses to start when one is invalid.

| Variable            | Default          | Meaning                                                                                                                                                                                       |
| ------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`              | `3010`           | Port the server listens on inside the container.                                                                                                                                              |
| `PUBLIC_URL`        | none, required   | Public address of the server, for example `https://sync.example.com`. An origin only: no path, query or credentials. Used as the Steam sign-in realm and in invite links.                      |
| `DB_PATH`           | `./data/sync.db` | Path of the SQLite file. The Docker image sets it to `/data/sync.db`.                                                                                                                         |
| `ACCESS_MODE`       | `closed`         | `strict`, `closed` or `open`. See [Access modes](#access-modes).                                                                                                                              |
| `ALLOWED_STEAM_IDS` | empty            | Comma-separated SteamID64 values (17 digits each). Required in practice for `strict`; gives full access in `closed`; ignored in `open`. Any value that is not 17 digits stops the server start. |
| `TRUSTED_PROXY`     | `false`          | `true` or `false`. See [HTTPS and reverse proxy](#https-and-reverse-proxy).                                                                                                                   |

## Access modes

Everyone signs in with Steam. The mode decides what a signed-in account may do.

| Mode     | Who can sign in                | Who can create squads                          | What an invite link does                                                                                        |
| -------- | ------------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `strict` | Only `ALLOWED_STEAM_IDS`       | Only `ALLOWED_STEAM_IDS`                       | Works only for listed accounts. Anyone else is refused at sign-in, invite or not.                               |
| `closed` | Any Steam account              | Only `ALLOWED_STEAM_IDS`                       | Lets an unlisted account join that squad. While it is in a squad it can use the server, but not create squads.  |
| `open`   | Any Steam account              | Any Steam account                              | Joins that squad. Nothing else is restricted.                                                                   |

Use `strict` for a private group of friends. Use `closed` when you create the squads and friends join by invite. Use `open` only if you accept strangers using your server.

Limits in code: 20 members per squad, 8 squads per account, 10 live invites and 20 friend invitations per squad, 30 picks per squad with notes of up to 140 characters, and 12 KB per shared loadout. Together they keep the squad list the app downloads under its 4 MB response limit. A loadout stored under an earlier, larger limit is served as no loadout until its owner publishes again.

When the owner of a squad leaves, the longest-standing member who may create squads becomes the owner: in `closed` mode, only an account in `ALLOWED_STEAM_IDS`. If no remaining member qualifies, the squad is deleted.

### Find a SteamID64

A SteamID64 is 17 digits starting with `7656119`. Open the profile in Steam or a browser. If the profile URL is `https://steamcommunity.com/profiles/<17 digits>`, the number is the ID. If it is a custom URL (`/id/name`), paste it into [steamid.io](https://steamid.io) and copy the `steamID64` value.

## HTTPS and reverse proxy

The server speaks plain HTTP. Put a reverse proxy in front of it to terminate HTTPS.

Caddy needs no certificate setup. `examples/Caddyfile` is this, with the domain read from `SYNC_DOMAIN`:

```caddyfile
sync.example.com {
	reverse_proxy sync:3010
}
```

For nginx, terminate TLS as usual and forward to the container with the client address appended. `deploy.example/nginx.conf` also turns the access log off for `/join/` and `/auth/` and keeps only critical entries in their error log, because nginx writes the request line, query string included, into error entries:

```nginx
location / {
    proxy_pass http://127.0.0.1:3010;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`TRUSTED_PROXY` controls how the server finds the client address for its per-address sign-in rate limits. It reads the last entry of `X-Forwarded-For`.

- Set `TRUSTED_PROXY=true` only when exactly one proxy sits in front and it appends the client address (Caddy and the nginx block above do). With more than one proxy in a chain, all clients appear to share one address.
- Keep it `false` when the server is reached directly, because clients can write that header themselves.
- With `false` behind a proxy, every player shares the proxy's address and hits the rate limits together.

## Routes

Public:

- `GET /health`: returns `{"status":"ok"}`, or `{"status":"degraded"}` with status 503 when the database stops taking writes, for example on a full or read-only disk. The write check runs at most every 30 seconds. While degraded, reads keep working.
- `GET /info`: returns `{"app":"deadlock-mod-manager-sync","protocol":1,"auth":"steam-openid"}`. The app uses it to check an address. A server without `auth` counts as Steam sign-in.
- `GET /join/<code>`: invite landing page that opens the app. It does not reveal whether an invite exists.
- `/auth/*`: Steam sign-in (`POST /auth/login/start`, `GET /auth/steam/begin`, `GET /auth/steam/callback`, `POST /auth/login/exchange`, `POST /auth/logout`).

Authenticated with `Authorization: Bearer <token>`:

- `/v1/me`: display name, mains, online and in-game status, and `discoverable`, which lets Steam friends who use the server see that you do. It is off for a new account.
- `/v1/squads`: create, list, join, invite, leave, delete, remove members, per-squad sharing, squad picks (up to 30 recommended mods per squad), and invitations the owner sends to Steam accounts.
- `/v1/invitations`: list, accept and decline the invitations sent to you. In `closed` mode an unlisted account may use these before it belongs to a squad. Every answer is the same whether or not the invited account exists, and the owner cannot tell a declined invitation from one not answered yet.
- `/v1/loadout`: read and publish your own active skins.
- `POST /v1/users/lookup`: which of up to 100 given Steam IDs use the server and are discoverable. Only accounts fully admitted by the access mode may call it, and it is rate limited per account and per client address.

The paths and the `/info` schema are shared with the app in `packages/shared` (`SYNC_ROUTES`, `syncServerInfoSchema`). Another backend, such as one run by Deadlock Mod Manager, can serve the same routes and name its sign-in method in the `auth` field of `/info`.

## Data and backups

All state is one SQLite file, `/data/sync.db`, in the `/data` volume (`deadlock-sync_sync-data` with the example compose file). SQLite runs in WAL mode, so the folder can also hold `sync.db-wal` and `sync.db-shm`.

- Stop the container, then copy the whole volume folder, or
- keep it running and use `sqlite3 /path/to/sync.db ".backup /path/to/backup.db"` from a machine or container that mounts the volume. The runtime image does not include the `sqlite3` tool.

Do not copy only `sync.db` while the server is running.

If you bind-mount a host folder instead of a named volume, make it writable by the container user (`appuser`, a non-root account).

## Updating

Pull the new source, rebuild the image and recreate the container:

```sh
git pull
cd apps/sync-server/examples
docker compose up -d --build
```

Database migrations run at startup and are never rewritten. The volume is kept. Back up first.

## Security model

- Sign-in uses Steam OpenID. The server never sees a Steam password, and it has no passwords of its own.
- Sessions use opaque random tokens, stored only as hashes. Tokens last 30 days and renew when used. An account keeps at most 10.
- Invite codes are random and stored as hashes. Failed joins and failed sign-ins are rate limited. A sign-in link with an unknown state is not counted as a failure, because any page can send a visitor's browser to it.
- Sign-in limits are per client address; an IPv6 client counts as its whole `/64`. One address can have at most 10 sign-ins in progress, one IPv6 `/48` at most 100, and the server at most 10,000. Sign-in requests must be `application/json`, so a page in the player's browser cannot spend their limits, and a callback that fails its checks ends that sign-in (after three Steam rejections, since a replayed callback is rejected too) instead of counting against the visitor.
- The example nginx config does not log `/join/` and `/auth/` requests, whose paths and query strings carry invite codes and Steam sign-in data, except in critical error entries.
- You, the operator, can see Steam IDs, display names, which squads exist and who is in them, each member's active skins (catalog mod ids, the download file names they picked and the VPK paths they ticked inside those archives), when they were last seen, and whether they are in game and in which game phase and hero.
- You never see mod files, paths on the player's disk or the player's Steam credentials.
- `discoverable` is off for a new account. Each player can switch it on or off in the app's Squads settings.
- Use `ACCESS_MODE=strict` for a private group.

## Connect the manager

The app side ships separately, behind an experimental switch.

1. In Deadlock Mod Manager, open **Squads**.
2. Paste an invite link (`https://sync.example.com/join/<code>`) or the server address (`https://sync.example.com`) and click **Continue**.
3. Sign in with Steam in the browser, then come back to the app.
4. Create a squad and send the invite link to your friends.

## Troubleshooting

- **"Not a sync server"**: the address did not answer `/info` with the sync server's reply. Check `curl https://<your address>/info`, the proxy target and the port. "Version mismatch" means the app and the server use different protocol versions: update both.
- **"This server does not accept your Steam account" or 403 in `strict` mode**: add the account's SteamID64 to `ALLOWED_STEAM_IDS` and recreate the container. In `closed` mode, an unlisted account must join a squad with an invite first.
- **Steam sign-in does not return, or shows an error**: `PUBLIC_URL` must match the address players use exactly, over `https` (or `http` on `localhost`). Redirects to another host or an `http` address fail.
- **"Steam could not confirm this sign-in"**: the server clock must be within 5 minutes of real time. Also check that the server can reach `steamcommunity.com`.
- **Too many sign-in attempts**: limits are per client address. Behind a proxy, check `TRUSTED_PROXY`.
- **Server does not start**: run `docker compose logs sync`. An invalid `PUBLIC_URL` or `ALLOWED_STEAM_IDS` is reported at startup.

## More

[`deploy.example/`](deploy.example) shows a Docker Compose file and an nginx site config for a machine that already runs nginx.
