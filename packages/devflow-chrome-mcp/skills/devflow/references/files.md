# Docs as files on this computer

A folder of docs in DevFlow can be kept in sync with a folder on this computer, and a doc with a file. Each side can change; DevFlow
compares both with the version they last agreed on.

## Pull a folder and keep it in sync

1. Find the folder's id: `folders` in `overview({ projectId })`.
2. Make the folder on this computer if it isn't there (`mkdir -p`). An empty one is fine.
3. `file_link({ id, path })` with the whole path. The person sees it in DevFlow and allows it. At `waiting`, tell them and call
   `approval_wait`. Denied is an answer: don't copy the docs another way.
4. `file_changes({ id, apply: "all" })` writes the files, with their folders. Markdown docs become `.md`, other files stay as they are.
5. Only if the person wants it to go on by itself: `file_sources({ id, autoApply: true, autoWrite: true })`.

| Setting | What it does | Starts as |
|---|---|---|
| `autoApply` | Takes changes of the files into DevFlow | off |
| `autoWrite` | Writes changes in DevFlow to the files | off |
| `onDelete` | When a file is deleted: `ask`, `trash` its doc, or `keep` it | `ask` |
| `every` | Seconds between checks. With no DevFlow page open, once a minute at most; `0` is only when asked | 5 |

Without `id` they are the defaults for everything that is linked, so set them for the one you work on.

## Look and apply

`file_changes({ id })` lists what differs, and with `apply` does it:

- `applied`: done. `runId` takes back what went into DevFlow, with `undo`. Files that were written stay.
- `left`: still to decide. `needs: "path"` is applied only when you name it: a deleted file, which puts its doc in Trash, or a
  change that was undone before. `needs: "person"` changed on both sides, and only the person chooses, in DevFlow.
- `failed`: each with its reason. `over5MB`: too big to be kept in sync.

A doc in Trash never deletes its file. Files and folders whose name starts with a dot, and `node_modules`, are left out.
`file_link({ id, path: null })` stops it and deletes nothing.

## One file

`doc_file({ id })` gives the text of an attached JSON, SQL or CSV file. For a PDF, a picture or anything long,
`doc_file({ id, saveTo: "/whole/path/name.pdf" })` saves it, and you open it there. In a linked folder that is done at once;
elsewhere the person allows it. It never replaces a file unless you pass `overwrite: true`.
