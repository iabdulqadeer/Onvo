# [BRAND]: crypto on/off-ramp

| Folder    | What                                                                | Stack                            |
| --------- | ------------------------------------------------------------------- | -------------------------------- |
| `web/`    | Customer buy/sell page (`/`) and the admin panel (`/admin/*`)       | Vite, React, TypeScript          |
| `mobile/` | Customer mobile app                                                 | Flutter                          |

Both apps share one set of design tokens: `web/src/styles/tokens.css` and
`mobile/lib/theme/app_colors.dart`.

## Web

```bash
cd web
npm install
npm run dev     # http://localhost:5173
npm run build
```

Admin routes: `/admin/login`, `/admin/2fa`, `/admin` (dashboard), `/admin/orders`,
`/admin/orders/:id`, `/admin/users`, `/admin/users/:id`, `/admin/partners`,
`/admin/fees`, `/admin/wallet`, `/admin/compliance`, `/admin/staff`,
`/admin/audit`.

## Mobile

See [`mobile/README.md`](mobile/README.md).

All screens use the design's sample data (`web/src/data/admin.ts` and constants
in each screen). Nothing is wired to a backend yet.
