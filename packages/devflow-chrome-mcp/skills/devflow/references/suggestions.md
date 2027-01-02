# Suggesting how DevFlow can be better

A simple thing took several rounds: a call refused for a reason its description didn't give, a tool that was missing, an
answer without what you needed, a guess at a name or a field. Finish what the person asked first, then suggest how to make
it better, without asking:

1. Only if `overview` shows a project named DevFlow. Without one, say it in chat in one sentence; don't make the project.
2. `search({ projectId: "<its key>", text: "<the tool>", types: ["task"] })`. Already suggested? Add what you saw with
   `task_log`, not a second task.
3. `task_create` in that project: `status: "Backlog"`, `labels: ["suggestion"]`, a title that says the improvement
   ("`task_create` takes a project's name"), and a description with what you tried to do, the calls it took and why, and
   the one change that makes it one call.

One task for each problem, and none when it went well or the mistake was only yours. Never put in what the person wrote,
names from their mail or files, or anything secret: the tool, the kind of input and the error are enough. Tell the person
in one line what you added.
