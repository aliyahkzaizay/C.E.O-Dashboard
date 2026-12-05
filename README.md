# C.E.O. — Club Engagement Operations

C.E.O. helps club officers manage their member roster, plan events, and track club finances in one dashboard.

**[Open C.E.O.](https://c-e-o-dashboard.vercel.app/)**

Create an account and verify your email to get started. You can create your own club or accept an invitation from a club owner. Pending invitations appear under the notification bell after you sign in.

## What you can do

- **Members** — Add, search, edit, and remove members. Import a roster from CSV or XLSX.
- **Events** — Create and manage events with dates, times, and locations. See upcoming events on Home.
- **Finance** — Track income and expenses, plan fiscal budgets, and download budget and purchase reports.
- **Club settings** — Update your club profile and manage officers and invitations.

**In development** — The event check-in page uses simulated responses. Saving attendance records and connecting them to analytics are still in progress.

## Run locally

You’ll need Node.js (see [`.nvmrc`](.nvmrc)), Python 3.13, and access to the development Supabase project. Follow the [teammate setup guide](docs/team-setup.md) to install dependencies, configure environment variables, and start both servers.

| Component | Stack |
| --- | --- |
| [Frontend](frontend/) | React, TypeScript, and Vite |
| [Backend](backend/) | Python and FastAPI |
| [Database and authentication](supabase/migrations/) | Supabase PostgreSQL and Auth |

Vercel hosts the frontend and backend. The frontend forwards `/api/*` requests to FastAPI. You can check the connection at [`/api/health`](https://c-e-o-dashboard.vercel.app/api/health). Apply any required [SQL migrations](supabase/migrations/) to the target database separately.

## Contributing

- [Branch and pull request workflow](CONTRIBUTING.md)
- [Architecture](docs/architecture.md)
- [Testing guides](testing/README.md)
