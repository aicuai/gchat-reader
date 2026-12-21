---
name: gchat
description: Read and summarize Google Chat, and write reply drafts to local files (never writes to Chat, never sends). Uses the gchat MCP server (gchat_* tools). Use for checking unread messages, summarizing spaces or threads, and "draft a reply to this". Triggers: "check Chat", "unread", "Google Chat", "summarize the thread", "reply draft", "gchat", "Chat を確認", "未読を見て", "返信の下書き".
---

# gchat: read Google Chat and write drafts

The tool is the gchat MCP server (`mcp-server.js` of gchat-reader). It opens chat.google.com in a dedicated headless browser and reads the page.

## Hard rules

- **Never write to Chat and never send.** The tool has no such feature. Drafts are local files in the drafts folder only.
- Use `gchat_copy_draft` (puts the text on the clipboard and opens the target in the user's normal browser) only when the user explicitly says "copy it" or "send this". The user pastes and sends.
- Opening a space or thread marks it as read in Chat. If the user wants to keep something unread, ask before opening it.
- Do not write what you read (including what people outside the organization said) anywhere the user did not ask for.

## With no arguments (`/gchat`): check unread

1. `gchat_list_conversations` with `unread_only: true`. If nothing is unread, show the latest 10 and stop.
2. List unread conversations in 1-2 lines each (from whom, what about, any request or question for the user). Use only the list previews here; do not open them.
3. Ask which ones to read or reply to.

## Reading a conversation

- Space / DM: `gchat_read_space`. If messages are long, start with `max_chars: 600` and read in full only what you need.
- Topics with replies (`↳ N replies · topic=...`): read them with `gchat_read_thread`.
- A URL can be passed directly as `space` (a thread URL also gives the topic).

Summary format:

```
## <space name> (<period>)
- Decided: ...
- Requests / questions for me: ... (from whom, by when)
- Still unanswered: ...
- Links: ...
```

## Writing a draft

1. Read the whole thread with `gchat_read_thread` to get the context and the other person's tone.
2. Write the body so it can be pasted into Chat as is (`#` headings and Markdown tables break in Chat; use simple bullets and `*bold*`).
3. Match the recipient's language and politeness; explain to the user in the user's language.
4. Save with `gchat_save_draft` (always pass `topic` for a thread reply; put a summary of the original message in `in_reply_to`).
5. Show the user the text and the file path and ask for edits. After edits, call `gchat_save_draft` again (old drafts are kept).
6. When the user says "send this", call `gchat_copy_draft` and tell them: "Open <URL>, paste, check it, then send."

## When reading fails

- "Login expired" -> ask the user to run `node login.js` in the gchat-reader folder (a browser opens; sign in there).
- Reads look wrong or hang -> stop the daemon (`node cli.js stop`) and try again; it restarts on the next request. Log: `daemon.log` in the `gchat-reader` state folder (`%LOCALAPPDATA%\gchat-reader` on Windows, `~/Library/Application Support/gchat-reader` on macOS, `~/.local/share/gchat-reader` on Linux).
- "refused our key" or "is not the gchat-reader daemon" -> another program (or an old daemon) holds the port. Ask the user to run `node cli.js stop`, or to set `GCHAT_PORT` to a free port.
- "The browser is already running for ..." -> a browser started earlier by this tool is still running. Run `node cli.js stop`; if that does not help, close the process whose command line contains the profile folder name (`gchat-reader-edge` or `gchat-reader-chrome`) and has no `--type=`, then try again.
- "Neither Edge nor Chrome was found" -> ask the user to install one, or to set `GCHAT_BROWSER_PATH`.
- Zero messages or empty senders -> Google probably changed the UI. Re-check the selectors in `lib/scrape.js` (`div[jsname=Ne3sFf][data-id]`, `[jsname=bgckF]`, `[data-absolute-timestamp]`, `[data-topic-id]`).

Note: the description above keeps three Japanese trigger phrases on purpose, so that requests written in Japanese also load this skill.
