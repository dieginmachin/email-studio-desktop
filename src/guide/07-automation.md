# 7 · Automation

All of it is off until you switch it on (Settings → Automation), and all of it needs the computer on with the studio
running.

| Setting | What happens | Uses AI? |
|---|---|---|
| Check the boards every N minutes | Reads every brand's board and updates readiness | No, plain code |
| (same check) Look for new references | Reads every Figma and Klaviyo source in References again and lists what is new (chapter 12) | No, plain code |
| Plan a brief as soon as it becomes ready | A brief that turned ready since the last check gets added to its week's plan | Yes, one planning job per week with new briefs |
| Autopilot (Settings → How it runs) | Planned ready briefs are built right away | Yes, one build per email |
| Plan next week every Friday at 10:00 | One planning job per brand for the next week | Yes |
| Start the studio when I log in | Runs the studio in the background (no window), so automation survives a restart | No |
| Notify me | A system notification when a job finishes or fails | No |

Idle checks cost nothing. The studio only starts a Claude session when there's work, and every job has a usage cap and
a time limit (Settings → Models, effort and limits).

Approvals are never automatic. Autopilot builds; you approve.

**Start at login** uses your user's own startup mechanism (a LaunchAgent on a Mac, the Startup folder on Windows, XDG
autostart on Linux) and no administrator rights. Turn it off in the same place. If you move the studio's folder, turn
it off and on again.
