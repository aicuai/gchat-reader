# QA checklist: Windows (phase 2)

Use a Windows machine that has never run this project, and a Google Chat test space **you own**.
Record only the step and the outcome in issue #1. Never paste chat content, names or IDs.

Commands are for PowerShell. Replace `<test-space>` with `space/<ID>` of your test space.

1. Install Node.js 20 or 22 and Git. Edge is preinstalled; Chrome is optional.
2. `git clone https://github.com/aicuai/gchat-reader.git; cd gchat-reader`
3. `npm ci` (expect no errors)
4. `npm run check` (expect "files OK")
5. `npm test` (expect 0 failures; the fixture tests run with Edge or Chrome)
6. `copy config.example.json config.json`, then put `<test-space>` in `spaces` and your name in `selfNames`
7. `node login.js` (a browser window opens; sign in; it closes with "Logged in.")
8. `node cli.js list` (a list appears)
9. `node cli.js space <test-space> 3`
10. `node cli.js thread <thread URL of a topic with replies>`
11. `node cli.js status` (running), then `node cli.js stop` (stopped now)
12. `claude mcp add gchat -s user -- node "$PWD\mcp-server.js"`, then in Claude Code ask it to list recent Chat conversations
13. `node watch.js --baseline`, post a message in the test space from another device, then `node watch.js` (1 new)
14. `node patrol.js` (nothing new), then `node patrol.js --status`
15. Recovery: `node cli.js list`, then end the `node.exe` process of `daemon.js` in Task Manager, then `node patrol.js` (it recovers or reports "nothing new")
16. `node monitor-events.js` in one terminal, post in the test space, run `node watch.js` in another (a `NEW |` line appears)
17. Optional: register the Task Scheduler job from `docs/scheduling.md` and check that `data/state/watch.log` grows
18. Optional, if Edge is blocked by policy: `$env:GCHAT_BROWSER='chrome'` and repeat steps 7 to 9

Report format for the issue: `step N: OK` or `step N: <what happened>`.
