# Planning a roadmap

A roadmap has three levels. **Phases** are the stages of the project (2 to 5). **Milestones** are results someone could
check. **Tasks** are pieces of work that finish.

Read the project first: `roadmap_get`, the repo's README and code, existing docs. Ask the person about what you can't
find out, above all the goal and what is out of scope. Then write it in one go with `roadmap_apply`: everything is
saved or nothing is, and one `undo` removes it.

## What good looks like

- **Phase:** a `goal` that says what is true when it is over. "People outside the team use it", not "Testing".
- **Milestone:** a `finishLine` anyone could check. "A new user signs in and sees their repos", not "Auth done".
  Order them so each leaves something that works. 3 to 8 tasks each; more means two milestones.
- **Task:** starts with a verb and names the thing: "Store the token in session storage". One sitting to a few days.
  Put what is needed to start cold in `description`, and what must be true in `acceptance`.
- **Size:** XS under an hour, S half a day, M a day or two, L most of a week, XL too big: split it. Progress is weighted
  by size.
- **`blockedBy`** only for real order: the second can't start until the first is done. Every needless one stops
  someone who could be working.
- **Dates** only when the person gave them, or something outside depends on them.
- Plan the next phase in detail and later ones in outline. Say so in their goals.

## Shape of the call

```json
{
  "projectId": "DF",
  "phases": [{
    "title": "Build", "goal": "One person can use it every day",
    "milestones": [{
      "title": "Sign-in works", "finishLine": "A new user signs in and sees their repos",
      "tasks": [
        { "ref": "flow", "title": "Add the device sign-in flow", "size": "M", "acceptance": ["Expired codes offer a new one"] },
        { "title": "Show the signed-in account", "size": "S", "blockedBy": ["flow"] }
      ]
    }]
  }]
}
```

`ref` names a task inside the call. `blockedBy` takes refs, ids or keys like `DF-12`. To extend a roadmap, pass the `id`
of an existing phase, milestone or task; whatever you leave out stays as it is.

A plan worth explaining also deserves a `plan` doc with a `<df-roadmap>` in it.
