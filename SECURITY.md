# Security

A living record of what was attacked, what broke and what is still open. Found something? [Report it privately](https://github.com/riteshroshann/nanogravity/security/advisories/new).

## What is trusted

| Comes from | Trusted? | Where it is checked |
|---|---|---|
| You, in the editor's own dialogs | Yes | |
| A repository you open: files, links, `.git/config` | No | `engine/program.ts`, `capture.ts`, `Vault.place` |
| Text from an agent, a web page or a thread | No | `contain` in `prompts.ts`, `markdown.tsx`, the page's CSP |
| An imported memory | No | `importFolder`, `EventShape`, `projectFile` |
| Files in `~/.artifacts` | Partly: checked by hash and shape | `Vault.read`, `projectFile` |
| Maths in a document | No | KaTeX with links, html and long macros off, set after DOMPurify has cleaned the page |
| A tracker or whiteboard in an imported memory | No | `Tracker.merge`, `impossible`, `importScene` |
| Agents writing to the tracker and whiteboard | Only in their project, under their own name, never past your approval | `Tracker.agent`, `allowed`, `applyItem` |
| Messages from a panel | Partly: known methods, known settings | `DIRECT`, `Settings` |
| Agents reading the memory over MCP | Only for the project they run in, and none can be named | `here` in `tools.ts`, `mcp.ts` |
| Claude settings a folder brings | Only after you say so, once per folder | `trusts` in `view.ts` |

Nothing listens on the network. The extension itself sends nothing out; Claude Code, `gh` and links you click do.

## Fixed

Each was reproduced first. The test for each is in `coordinator/test/security.test.ts`, or `review.test.ts` from 52 on, and failed before the fix unless noted.

| # | Severity | What went wrong | Root cause | Fix |
|---|---|---|---|---|
| 1 | Critical | Opening a folder ran the `git.exe` inside it | Windows looks in the working folder before `PATH` | `program()` finds tools in `PATH` only. Proven by hand in Antigravity's own runtime, as the test runner doesn't share the flaw |
| 2 | Critical | Opening or saving in a repository ran programs named in its `.git/config`, through `fsmonitor`, signature checks and missing objects | Git was asked with the repository's own settings | `readGit()` turns each off and never fetches |
| 3 | High | A thread could give every session a new folder to read, by sharing it | Shared files counted as folders the owner added | Only the owner widens access |
| 4 | High | "Put back" could write outside the project after an import | Paths were joined without a check, and the page chose the file | `Vault.place` keeps paths and links inside; the memory names the file |
| 5 | High | An import with two projects merged into each other stopped Artifacts from starting, for good | Merges were followed without end | Loops end; imports can't bring merges |
| 6 | High | An import could claim a folder on this machine | `project.json` was copied as it came | Imports bring no folders and join the open project |
| 7 | High | An agent in one project could read every other project's memory | The MCP server took any project's name or any id | It answers for the project it runs in, and in an unknown folder it answers nothing |
| 8 | Medium | A link in a repository brought in private files from elsewhere | Links were followed | The real path must be in the project |
| 9 | Medium | A plan or a shared file naming `\\host\share` made Windows sign in to that host | The path was looked at before it was judged | Network paths are refused first. Tested for shared files; by reading for plans and links |
| 10 | Medium | Remembered notes and old work could pose as the owner's messages | Only reports were contained | Everything quoted is |
| 11 | Medium | Kept content was believed without its hash, and 300 KB could unpack to 300 MB | No check on reading | Hash checked, 64 MB at most |
| 12 | Low | A panel message could set any field of a project, or name a folder above the projects | Objects were merged as they came | Schemas; ids are letters, numbers and dashes |
| 13 | Low | After a crash, reading history could stop for as long as another program held the old process number | The lock never expired | It expires after 10 minutes without a sign of life. Not tested |
| 14 | Low | `minimatch` 10.2.6, two advisories, build time only | Through `vsce` | Overridden with 11.0.8 or later |
| 15 | High | A folder picked for a project ran the hooks in its `.claude/settings.json` without a question | Claude Code shows no trust dialog when a program starts it | The editor's trust counts for the open folder; any other is asked about once. The hook was seen to run; the question itself is checked by types and by reading only |
| 16 | High | A half-written `threads.json` was taken for an empty one and written over when the project opened | Missing and damaged were treated the same | Damaged files are set aside and reported; writes reach the disk before they replace anything |
| 17 | High | A folder holding one lying `.git` file was taken for another project, and its agent read that project's memory | The file was believed | What it points to must point back. The same goes for links in place of `.git`, and network paths are never opened |
| 18 | Medium | "Put back" after an import could write to `.git/config`, which can run programs | Git's folder is inside the project | It is never written to, however it is spelled, and the question shows the whole path |
| 19 | Low | An import naming a known project in capitals moved it into the open one | Windows ignores case, the memory didn't | Ids are lower case only |
| 20 | Low | An imported note could show another project's text as its earlier version | Its parent was taken from anywhere | Only from the same document |
| 21 | Low | `HEAD` could name any file, and its text was kept as a commit | It was not checked | Only commit ids are kept |
| 22 | Low | A resolved thread could stay busy, a double click could start a suggestion twice, and two windows could open one project | State changed only after a wait | Each is settled at once |
| 23 | Low | The installer said "done" after a failed step, and a `pet.json` holding `null` stopped the extension | Results weren't checked | They are. By reading; the installer was only parsed |
| 24 | High | One short line in a file, `token: a[` and some forty more brackets, stopped the memory for good | A pattern that finds secrets took twice as long for about every bracket | The pattern reads each character one way. The first fix still hung on `[.a[.a`; the test now times every pair of such pieces |
| 25 | Low | Between checking a saved file and reading it, a link could be swapped in | The name was checked, then opened again | What was opened is what is checked. Not timed live |
| 26 | High | An import could approve, finish or remove items you already had, signed as you | Its lines were replayed like any other | An import only adds. What it signs as you says "you (imported)" |
| 27 | High | More than 500 open items in a finished cycle stopped the tracker from opening | A limit meant for callers also held for its own rule | Only callers have the limit |
| 28 | High | An agent could fill the log until it was too large to read, for good | Reading had a limit, writing had none | Writing stops well below what can be read, and agents stop at half |
| 29 | High | Taking a secret out could make a text too long to read back, and the change was lost without a word | The limit was checked before, not after | Cut after; and nothing is written that can't be read again |
| 30 | High | A damaged whiteboard looked like an empty one, and the first stroke replaced it | Damaged and missing were treated the same, as in 16 | It is set aside and you are told |
| 31 | Medium | One imported item due before it started broke every refresh | Rules between fields held only for new changes | What can't be true is skipped when the log is read |
| 32 | Medium | An old commit finished an item again after you reopened it | It was only marked as seen when it changed something | Whoever moved the item last wins |
| 33 | Medium | A comment by one agent could look like your approval to the next | Text wasn't set apart from the tracker's own lines | It is set in and contained |
| 34 | Medium | An item's title, written by an agent, became part of a prompt of yours | The title was pasted into it | Prompts name the key only; titles are one line |
| 35 | Medium | An agent could turn an item waiting for you into a note, off the board | Only its state was guarded | So is its type |
| 36 | Low | A secret typed on the whiteboard reached the disk | Only what agents read was cleaned | Text is cleaned when saved |
| 37 | Low | An agent could sign with a name that looks like yours | Spaces and invisible characters were kept | Plain letters only |
| 38 | Low | Approval asked for in the moment an agent finished something came too late | It was checked before writing | It is checked again on every replay |
| 39 | High | A line in the log could remove your items, change the project's rules or reword your comments, whoever signed it | The rules held when an agent wrote, not when the log was read back | The replay takes those from you only |
| 40 | High | An agent could change what an item says after you approved it, and the approval stayed | Only the state was guarded | Title, text and links are closed once you approve, and so is the kind of a gated item |
| 41 | High | A tag, a brief or a near miss of a secret, repeated often enough, stopped the memory for half a minute or for good | Three more patterns read the same text over and over, as in 24 | Each part has a longest length. The tests time them |
| 42 | High | Two windows saving one whiteboard at once: what you had just deleted or changed came back as it was | Excalidraw numbers restored shapes above the ones on the screen, so the older copy won | The newer shape wins. Tested by `scripts/whiteboard.ts` with two windows |
| 43 | Medium | An agent in no folder could read any project by naming it | The MCP server took a project's name | It takes none. The price is that Antigravity's own agent, which runs in no folder, gets no memory |
| 44 | Medium | A new repository inside a known folder was taken for a part of it, and its agent read the outer project's memory | The nearest known folder was enough | A repository of its own is a project of its own |
| 45 | Medium | An item could show a conversation from another project that had touched one of its files | Mentions were looked up by file only | Only this project's conversations count |
| 46 | Medium | An imported item's id could write a line of your prompt | Ids were trusted | Only ids of the right shape are quoted |
| 47 | Low | Text could turn around or hide what follows it, and a due date a thousand years away made the roadmap that wide | Invisible characters and any year were kept | Both are refused |
| 48 | Low | An agent could sign with a name that reads like yours, by its brackets and spaces | 37 allowed too much | Names are matched against yours after cleaning |
| 49 | Low | `PASSWORD_VALUE=`, basic sign-ins, and secrets in a whiteboard's links, names and library were kept | The patterns ended at the name, and only text was cleaned | All are taken out |
| 50 | Low | A whiteboard file could bring a web page, a picture to fetch, or things that are no shapes and stop it from opening | Excalidraw's file was opened as it came | Pages become boxes, pictures must travel inside the file, and the rest is dropped. Tested by `scripts/attack.ts` |
| 51 | Low | A link on an item could open a file outside the project, after you clicked it | The panel's general way to open files was used | Links on items have their own, which stays inside |
| 52 | High | An imported memory could finish your tracker items, with commits that never happened and a date in the future | Every commit in the memory counted as git's | Imported commits are shown, and only git's own move an item |
| 53 | Medium | An imported note, title or reply could pose as yours in the brief agents read | Its name and line breaks were kept | It says it was imported, its titles stay on one line, and what others wrote is quoted |
| 54 | Medium | Blank lines in a repository's git files could stall the memory and the MCP server for minutes | Two patterns read the same lines over and over | They stay on their line |
| 55 | Medium | Passwords such as `Yourdog2024!x`, ones with punctuation or a space, and Supabase, Brevo SMTP and Azure keys were kept | Placeholders were matched by how they start, and values ended at punctuation | Placeholders must match whole, and a quoted value ends at its quote |
| 56 | Medium | Most of a token could stay in the title of a command | Titles were cut before they were cleaned | Cleaned first |
| 57 | Medium | A key that its box on the whiteboard broke over two lines was kept | Each text was cleaned by itself | The broken copy is replaced along with the whole one |
| 58 | Low | A whiteboard could save and then never open | Saving counted letters, opening counted bytes | Both count bytes |
| 59 | Low | A long note or message full of brackets, blank lines or open tags took seconds to read | Patterns that start over at each one | They stop at the next one |
| 60 | Low | An imported cycle could pull your unfinished work into it | It counted as the running cycle | Nothing moves into it by itself until you change it |
| 61 | Low | An import could sign as `You.` or `you (approved)` | Only the exact name was refused | Names are cleaned as an agent's are |
| 62 | Low | Two changes at once could put an item inside itself, or drop a date without a word | Each was checked alone | Each is checked after those before it, and the replay breaks circles |
| 63 | Low | A folder that is no repository was told of the work done on the desktop around it | 44 covered only repositories | The home folder, desktop, documents and downloads pass nothing down |
| 64 | Low | A repository inside a larger Obsidian vault opened that vault, and its other projects with it | The nearest vault was taken | A repository gets its own |

Numbers 1 to 14 are from the first pass. 15 to 23 are from two reviewers who then attacked the result, and broke fixes 4, 7, 9 and 10 on the way. CodeQL then found 24 and 25, in code an earlier check had passed. 26 to 38 are from a reviewer who attacked the tracker and whiteboard before they were first pushed. The tests for them were written with the fixes, not before. 39 to 51 are from the next round: five reviewers and a script that attacks the real panels. The tests for them were run against the code before the fixes, and failed there.

52 to 64 are from one more reviewer, who also undid the earlier fixes one at a time to see that their tests notice.

42 and 50 are tested by the scripts they name, and `bun audit` watches 14.

## Checked, nothing found

- Secret removal: 4,000 random secrets in random surroundings.
- Your approval: 300 random moves by agents and commits, and no gated item was finished, cancelled or let go.
- The tracker's log: 3,000 random and broken lines, and it still opens, twice with the same result.
- The tracker, Artifacts and the whiteboard, filled with 35 hostile texts, links and files, everything clicked: no script ran, nothing was asked of the network, no link left the project. Each is tried under the CSP it ships with and again without it, so the cleaning has to hold alone (`just attack`).
- The MCP server: 400 random calls, and it neither stopped nor left the project. Four programs writing one log at once lost nothing.
- A tracker of 3,000 items opens in about 1.5 seconds and saves a change in about 50 ms.
- Paths: 4,000 random ones, none leaves the project.
- SQL: every value is bound; only fixed text is ever joined in.
- Messages from agents are sanitized, can't load anything and can't navigate the panel.
- The git history holds no secrets (gitleaks).

## Before every push

`just hooks` once, and git runs these on this machine before each push, and stops it if one fails: `just check` for format, lint, types and all tests, and `just audit` for known holes in dependencies, secrets over the whole history, an SBOM in `dist`, and a stop at any licence that isn't permissive. Two packages have terms of their own and were read by hand: `khroma` (MIT, by its licence file) and Anthropic's agent SDK. No workflow runs on GitHub, so none there can be turned against the repo; the price is that a push from a clone without the hook isn't caught.

## Still open

- **Threads act as you.** They start in Claude Code's auto mode. Its permission checks are the boundary, not this extension.
- **The memory is plain text** in your user folder. Any program running as you can read it. Use disk encryption.
- **Secret removal knows patterns.** A password in a sentence, or in a picture, is kept.
- **Approval binds agents that use the tracker's tools.** One with a shell runs as you and could write the log itself.
- **Text in the tracker is still text.** An agent reads what another wrote. It is marked as quoted, and that is a request, not a wall.
- **Pictures on the whiteboard** aren't searched for secrets.
- **An Obsidian vault** is only a folder. Projects can't see each other in Obsidian's graph, search or links, but a community plugin you turn on can read anything you can. Obsidian asks before it runs plugins a repository brings.
- **The title bar script** is loaded from `~/.antigravity-ui` into the editor's window. A program running as you could change it.
- **`install.ps1` takes the latest** version of each program and marketplace extension, and the companion from `main`.
- **Git's own settings can point at a network path**, such as an included file. Reading such a repository would make Windows sign in to that host. The editor's own git does the same in a folder you trust.
- **A project's id is all it takes** to be taken for it. It is random, and sits in its `.git/config` and in exports.
- **Making an isolated thread** runs the repository's own hooks and filters, as git normally does.
- **No size limit** on the memory as a whole.
- **After a crash**, a project can say it is open elsewhere for as long as another program holds the old process number. Restarting Windows ends it.
- **Not tested:** macOS and Linux. The tracker, whiteboard and launcher were clicked through in the live editor; the older panels weren't.
