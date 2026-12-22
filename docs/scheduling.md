# Running the patrol on a schedule

`patrol.js` runs one patrol and exits. Run it every few minutes with one of these. None of them calls Claude.
`patrol-loop.js` does the same from a terminal you keep open (`node patrol-loop.js --every 10 --hours 9-22`).

Replace `/path/to/gchat-reader` with your clone, and `node` with the full path from `which node` (macOS / Linux) or `where node` (Windows) if the scheduler does not find it.

## Windows: Task Scheduler

```powershell
$node = (Get-Command node).Source
$dir  = "C:\path\to\gchat-reader"
$act  = New-ScheduledTaskAction -Execute $node -Argument "patrol.js" -WorkingDirectory $dir
$trg  = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName "gchat-reader patrol" -Action $act -Trigger $trg -Settings (New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew)
```

Remove it with `Unregister-ScheduledTask -TaskName "gchat-reader patrol"`.

## macOS: launchd

Save as `~/Library/LaunchAgents/ai.aicu.gchat-reader.patrol.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>ai.aicu.gchat-reader.patrol</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>/path/to/gchat-reader/patrol.js</string>
  </array>
  <key>WorkingDirectory</key><string>/path/to/gchat-reader</string>
  <key>StartInterval</key><integer>600</integer>
  <key>EnvironmentVariables</key>
  <dict>
    <key>GCHAT_BROWSER</key><string>chrome</string>
  </dict>
  <key>StandardOutPath</key><string>/tmp/gchat-reader-patrol.log</string>
  <key>StandardErrorPath</key><string>/tmp/gchat-reader-patrol.log</string>
</dict>
</plist>
```

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ai.aicu.gchat-reader.patrol.plist   # start
launchctl bootout gui/$(id -u)/ai.aicu.gchat-reader.patrol                                   # stop
```

Use the path from `which node` in `ProgramArguments` (`/usr/local/bin/node` on Intel Macs with Homebrew).

## Linux (and macOS): cron

```sh
crontab -e
```

```
*/10 9-21 * * * cd /path/to/gchat-reader && /usr/bin/node patrol.js >> /tmp/gchat-reader-patrol.log 2>&1
```

## Stopping the daemon

The reader daemon exits by itself 2 hours after the last request. To stop it now: `node cli.js stop`.
