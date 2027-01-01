# symos-reports

What people report on https://symos.chakkritton.com/report (the form is in the SymOS repo, `site/src/pages/report.ts`). Bun and Elysia, one
SQLite file on the volume `symos-reports`, two containers of one image:

- `symos-reports` (8080): takes the form, shows a person their own report by its address (a random code, the only key to it), more words,
  deletion. On a network with the site's nginx alone, with no way out.
- `symos-reports-desk` (8081): the owner's side, behind Dock (More > Problem reports). Tells Dock's chat how many reports are new, at most once an
  hour, never what they say.

The desk also gives Dock the downloads by day (`src/counts.ts`, More > SymOS downloads). The site's nginx writes them to
`/opt/symos-counts` (owned by 101), a file a day, a line a download, the file's name alone: no address, no time.

No address of a visitor is stored: limits (5 an hour, 15 a day, 200 a day in all) go by a keyed hash in memory. Contacts go when a report is
closed, closed reports after 90 days, all others after a year. The daily backup bundle holds the volume.

    bun test                                                              # here
    docker exec apps-symos-reports-desk-1 bun src/main.ts list [all]      # the open reports as text, on the server
    ./build.sh symos-reports && docker compose up -d --no-deps symos-reports symos-reports-desk

`/opt/apps/env/symos-reports.env` holds `ALERT_SECRET`, the same as in `chat.env`.
