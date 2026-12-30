import type { Template } from './templates'

/** Each template filled in, for the pictures you choose one from. The top of the page is what shows: every one starts with what that kind of doc is known by. */
export const EXAMPLES: Record<Exclude<Template, 'blank'>, { title: string; body: string }> = {
  plan: {
    title: 'Online booking',
    body: `## Goal

Half of all bookings come in online by **1 June**. Today it is none.

## Scope

| In | Out |
|---|---|
| Book, move and cancel | Paying ahead |
| A reminder by email | A phone app |

## Roadmap

:::steps
### Booking page
Pick a day, a time and a party size.
### Staff view
Every booking of the day on one screen.
### Open to everyone
:::

## Risks

Two people take the last table at once.

## Open questions

- [ ] How late may someone cancel?
`,
  },
  spec: {
    title: 'Password reset',
    body: `## Problem

A third of support mail is people who are locked out. They wait a day for an answer.

## Solution

A link by email that works once, for 30 minutes.

## Behaviour

| When | Then |
|---|---|
| Email is known | Send the link |
| Email is unknown | Say the same thing |
| Link is too old | Offer a new one |

## Design

\`\`\`ts
resetPassword(token, password)
\`\`\`

## Acceptance

- [x] The link works once
- [ ] Other sessions are signed out
`,
  },
  architecture: {
    title: 'Order service',
    body: `## Overview

\`\`\`mermaid
flowchart TD
  A[Shop] --> B(Orders)
  B --> C[(Data)]
  B --> D[Stock]
\`\`\`

## Parts

| Part | Owns |
|---|---|
| Shop | The cart and checkout |
| Orders | What was bought, and its state |
| Warehouse | Stock and shipping |

## Data flow

1. The shop sends the paid order.
2. Orders saves it, then tells the warehouse.

## Constraints

> [!WARNING]
> An order is saved before anyone is told about it.
`,
  },
  decision: {
    title: 'Postgres for storage',
    body: `## Context

The data no longer fits in one file, and two servers have to write to it.

## Options

| | Cost | Runs itself |
|---|---|---|
| **Postgres** | Low | Yes, hosted |
| SQLite | None | One server only |
| DynamoDB | Grows with use | Yes |

## Decision

> [!TIP]
> Postgres. We know it, and it does everything we need for years.

## Consequences

- Backups come with the hosting
- Tests need a database
`,
  },
  research: {
    title: 'Why people leave at checkout',
    body: `## Question

Why do 6 in 10 people stop at the last step?

## Findings

1. **Shipping cost comes too late.** Nine of twelve said so.
2. **They have to make an account.** Five left there.
3. **The form is slow on a phone.** It takes 8 seconds.

> [!NOTE]
> The first is sure. The third comes from one week of data.

## Sources

- Interviews, 3 to 14 February
- Checkout numbers, January

## Recommendation

Show the shipping cost in the cart.
`,
  },
  report: {
    title: 'Week 14',
    body: `## Status

> [!TIP]
> On track. 18 of 24 tasks are done, and launch is still 22 April.

## Done

- [x] Home and pricing pages
- [x] Contact form sends mail
- [x] Pages load in under a second

## Next

| What | When |
|---|---|
| Blog | 9 April |
| Old links lead to new pages | 14 April |

## Problems

Photos of the team are a week late.
`,
  },
}
