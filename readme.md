# Aq1 Site

Plain HTML/CSS/JS served by a small [Bun](https://bun.sh) server. No framework, no build step.

```sh
bun install      # only installs @types/bun for the editor
bun run dev      # http://localhost:3000, planner at /neujahr-uf-em-stoos/dev
bun test
```

## Stoos meal planner

- Info page: `/neujahr-uf-em-stoos/` (shows the plan read-only)
- Planner: `/neujahr-uf-em-stoos/<PLAN_SECRET>` (share this link only with the participants)
- Data: SQLite in `$DATA_DIR/stoos.sqlite` (default `./data`)
- Days and meals: `src/config.ts`

No login. Each browser gets a random token in localStorage; entries can only be changed with the token
that created them. The planner shows a personal link to use the same token on another device.

| Env | Default | |
|---|---|---|
| `PLAN_SECRET` | `dev` (required in production) | secret part of the planner URL and write API |
| `ADMIN_TOKEN` | – | this token may edit/delete every entry (set it as `stoos-owner` in localStorage) |
| `DATA_DIR` | `./data` (`/data` in Docker) | where the SQLite file lives |
| `PORT` | `3000` | |

```sh
docker build -t aq1 .
docker run -p 3000:3000 -v aq1-data:/data -e PLAN_SECRET=change-me aq1
```

Map edit link (map.geo.admin.ch drawing used on the Stoos page): https://s.geo.admin.ch/4ufjhvgsipav
