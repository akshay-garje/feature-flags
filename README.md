# feature-flags

[![CI](https://github.com/akshay-garje/feature-flags/actions/workflows/ci.yml/badge.svg)](https://github.com/akshay-garje/feature-flags/actions/workflows/ci.yml)

**Live demo: [flags.akshaygarje.dev](https://flags.akshaygarje.dev)**. It runs on free hosting, so after a quiet spell the first visit can take up to a minute while the server wakes.

A small feature flag service: turn features on and off, roll them out to a percentage of users, target by user attributes, and have running apps pick up changes within milliseconds. NestJS + PostgreSQL on the back, React on the front, and a tiny SDK in between.

![Admin panel on the left, sample shop on the right](docs/shop.png)

The demo page is split in two. The left side is the admin panel. The right side is a sample shop that only talks to the SDK. Flip a flag and the shop changes without a reload.

![400 sample users, the ones in the rollout filled in](docs/audience.png)

## What's in the repo

| | |
|---|---|
| `api/` | NestJS service. Projects, flags, change history, and the stream SDKs connect to. |
| `sdk/` | The client library. Keeps a local copy of the flags and evaluates them. No dependencies. |
| `web/` | React admin panel plus the sample shop. |

## Running it

Needs Docker.

```bash
docker compose up --build
```

Then open http://localhost:3000. The first visit creates a sandbox project with four sample flags and remembers its keys in localStorage. Open a second tab to watch both stay in sync.

For development (Node 22.12+):

```bash
npm install
docker compose up -d db
DATABASE_URL=postgres://postgres:postgres@localhost:5434/flags npm run dev:api
npm run dev:web   # http://localhost:5173, proxies /api to :3000
```

## Using the SDK

```ts
import { FlagClient } from '@flags/sdk';

const flags = new FlagClient({
  url: 'http://localhost:3000/api',
  clientKey: 'client_...',
});
await flags.ready;

if (flags.isEnabled('new-checkout', { id: user.id, plan: user.plan })) {
  // ...
}

flags.onChange(() => rerender());
```

`isEnabled` is synchronous. The client holds the project's flags in memory and evaluates locally, so checking a flag never costs a request. In the browser it stays current over server-sent events. Where `EventSource` doesn't exist (Node), it polls with an `ETag` and gets a 304 when nothing changed.

Because evaluation is local, the SDK receives the rules. That's the right trade for a server-side SDK. If your targeting rules are sensitive, don't ship the client key to browsers; evaluate on your server and send down the results.

## How a flag is evaluated

1. Flag disabled: off.
2. Every rule must match. A rule is `attribute in [...]` or `attribute not_in [...]`.
3. The user is hashed into one of 100 buckets with `murmur3(flagKey + ":" + userId) % 100`, and gets the feature if the bucket is below the rollout percentage.

The bucket never changes for a given user and flag, so going from 25% to 50% keeps the first 25% and adds to it. The flag key is part of the hash so the same users aren't first in line for every rollout.

## API

Admin routes take `Authorization: Bearer <adminKey>`, SDK routes take the client key. The project is derived from the key, so there are no project ids in URLs.

| | |
|---|---|
| `POST /api/projects` | Create a project. Returns `adminKey` and `clientKey`. This is the only time the admin key is shown. |
| `GET /api/flags` | List flags. |
| `POST /api/flags` | Create a flag: `key`, `name`, optional `description`, `enabled`, `rollout`, `rules`. |
| `GET /api/flags/:key` | One flag. |
| `PATCH /api/flags/:key` | Update. Must include the `version` you last saw. |
| `DELETE /api/flags/:key` | Delete. |
| `GET /api/flags/:key/history` | Last 50 changes with before and after. |
| `GET /api/sdk/flags` | Flags in evaluation form. Supports `If-None-Match`. |
| `GET /api/sdk/stream` | Server-sent events. Sends everything on connect, then on each change. |
| `GET /api/health` | |

## Design notes

**Live updates go through Postgres.** Every flag write also runs `pg_notify` in the same transaction. Each API instance holds one `LISTEN` connection and pushes a fresh snapshot to the streams it has open for that project. So a change made through instance A reaches a browser connected to instance B, with no Redis or broker. Postgres delivers notifications on commit, which means listeners never see a change that was rolled back, and by the time they re-read, the new state is visible. If the listener connection drops, it reconnects and refreshes every open stream, since anything sent in the gap is lost.

**Streams send snapshots, not diffs.** A project's flag set is small, and a full snapshot makes reconnects, missed messages and duplicate deliveries all harmless: the last one wins.

**Optimistic concurrency.** `PATCH` carries the version the client loaded. If someone else saved in between, the answer is a 409 with the current flag, and the UI shows the latest instead of silently overwriting. Two people toggling the same flag is exactly the kind of thing that happens during an incident.

**History is written in the same transaction as the change**, so there is no flag change without a history row.

**Keys.** The admin key is stored as a SHA-256 hash and returned once. Plain SHA-256 is fine here because the key is 192 random bits, not a password. The client key is stored as is: it's meant to be embedded in apps.

**The demo sandbox.** Anyone can create a project, so creation is rate limited per IP, flags and open streams are capped per project, and `PROJECT_TTL_DAYS` purges projects nobody has touched. Each visitor only ever sees their own project.

## Deployment

The live demo is three free pieces:

- **Page:** static files on Cloudflare, configured in [web/wrangler.jsonc](web/wrangler.jsonc). `npm run deploy -w web` builds it against the API URL and uploads it.
- **API:** a Docker web service on Render, defined in [render.yaml](render.yaml).
- **Database:** Neon Postgres, in the same region as the API.

Two things matter on free tiers. `LISTEN` doesn't work through a connection pooler, so `DATABASE_URL` must be Neon's direct (unpooled) string. And the API only holds its `LISTEN` connection while some browser has a stream open, so the database can scale to zero between visits instead of being kept awake around the clock.

## Configuration

See [.env.example](.env.example).

| Variable | Default | |
|---|---|---|
| `DATABASE_URL` | | required |
| `PORT` | `3000` | |
| `CORS_ORIGIN` | | set when the web app is hosted on another origin |
| `TRUST_PROXY` | `false` | `true` behind a proxy, so the rate limit sees real client IPs |
| `SIGNUPS_PER_HOUR` | `20` | projects one IP may create |
| `PROJECT_TTL_DAYS` | `0` | purge projects idle this long, `0` keeps them |
| `MAX_FLAGS_PER_PROJECT` | `50` | |
| `MAX_STREAMS_PER_PROJECT` | `20` | |

## Tests

```bash
docker compose up -d db
npm test
```

`sdk/` has unit tests: the hash against published MurmurHash3 vectors, rollout share over 10,000 users, stickiness when the rollout grows, rules, and the polling client against a local server.

`api/` runs the real app against a real Postgres (its own `flags_test` database). The ones worth reading are the stream tests: a change written through one instance arriving on a stream held by another, projects not leaking into each other, and a clean shutdown with streams still open.

## Not done

- only boolean flags, no variants or JSON payloads
- rules are AND-only, with two operators
- no users or roles: whoever holds the admin key can change everything
- no environments (dev / staging / prod) within a project
- the signup rate limit is per instance, in memory
- no SDK for anything but JS/TS

## License

MIT
