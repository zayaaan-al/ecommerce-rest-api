# E-commerce REST API

A TypeScript, Express, and MongoDB REST API implementing user authentication, role-based authorization, arbitrary-depth category trees, product catalog filtering, and stock-safe order creation.

## Requirements

Node.js 20 or newer and MongoDB 7 or newer are recommended. Order creation uses MongoDB sessions and transactions, so MongoDB must run as a replica set in local or deployed environments.

## Setup

```bash
cp .env.example .env
npm install
npm run seed
npm run dev
```

The API runs at `http://localhost:4000` by default. Health status is available at `/health`. Build and run production code with `npm run build && npm start`.

## Authentication

Register with `POST /api/v1/auth/register` or sign in with `POST /api/v1/auth/login`. Send the returned token as `Authorization: Bearer <token>`. Registration always creates a customer. Run `npm run seed` to create the administrator configured by `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Main endpoint groups

| Group | Endpoints |
|---|---|
| Authentication | `POST /auth/register`, `POST /auth/login` |
| Profile | `GET /users/me`, `PATCH /users/me` |
| Admin users | `GET /admin/users`, `PATCH /admin/users/:id/status` |
| Categories | `GET /categories`, `GET /categories/tree`, admin `POST/PATCH/DELETE` |
| Products | public `GET /products`, `GET /products/:id`, admin create/update/delete/list |
| Orders | customer `POST/GET /orders`, `GET /orders/:id`, admin status updates |

Product listing supports `search`, `category`, `minPrice`, `maxPrice`, `sort`, `page`, and `limit`. A category filter includes the selected category and every descendant. Order item prices and totals are always calculated from the current database values on the server; each order stores a price snapshot.

## Quality checks

```bash
npm run typecheck
npm test
npm run build
```

The API uses centralized validation and errors, secure password hashing, Helmet, CORS, request logging, authentication rate limiting, unique/indexed identifiers, role checks, category cycle prevention, and conditional stock decrements inside a transaction.
