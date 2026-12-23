# Skills

The person connects skills repos on DevFlow's Skills page. You can't connect one; if none is connected, ask them to.

## Finding one

`skills({ find: "design" })` lists names and when to use each. `skills({ skill: "ui-design" })` reads its `SKILL.md` and lists its files;
add `path` for one of them. When two repos have the same name, say which: `owner/repo:name`.

## In the project you work in

| To | Call |
|---|---|
| See its copies and which are behind | `skill_project({ do: "status" })` |
| Add | `skill_project({ do: "add", skills: ["ui-design"] })` |
| Update all, or some | `skill_project({ do: "update" })` |
| Remove | `skill_project({ do: "remove", skills: ["ui-design"] })` |

It works on the git repo of the folder you were started in; pass `path` for another. It writes the copy to
`docs/ai/skills/<skill>/`, pointers to `.claude/skills/` and `.agents/skills/`, and the tables in `UPSTREAM.md`, `index.md` and `AGENTS.md`.
Nothing is committed: show the person `git status`, and commit only when they ask.

A copy with state `edited` is left alone. Don't undo the edit yourself: ask whether the change belongs in the skills repo.

For a project that isn't on this computer, `repo_write` has `skill.add`, `skill.update` and `skill.remove`, each a pull request.

## Changing a skill

Never change a copy in a project. `skill_write` changes the skill in its repo, for every project that uses it, and the person allows
it first:

- `skill.edit`: whole files, by their path in the skill's folder. Read the file first. The `name` in `SKILL.md` has to stay.
- `skill.create`: `name`, `description` and `body`. Agents decide by the description alone, so say what it does, then “Use when …” with
  the words people really use.

Projects keep the copy they have until it is updated there.
