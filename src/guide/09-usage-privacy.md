# 9 · Usage, privacy and safety

## What it costs
The studio runs on your Claude plan. Each job shows its **usage**: the API-equivalent dollars Claude Code reports. On a
Pro, Max or Team plan you pay your subscription, not this number; it tells you how much of your plan a job takes.

| Job | Default model | Typical time | Default cap |
|---|---|---|---|
| Learn a brand | Sonnet | 10–25 min | $6 |
| Plan a week | Sonnet | 3–8 min | $3 |
| Build an email | Opus | 8–20 min | $10 |
| New version | Opus | 5–12 min | $6 |
| Move to Approved | Sonnet | 1–2 min | $1 |

Change models, effort, caps and time limits in Settings. The **Usage** page shows the real numbers per job and week.
Board checks, product checks, the gate and previews run as plain code and cost nothing.

## Privacy
- The app listens only on your own computer and refuses requests from other websites.
- Your briefs, brands and emails stay in your studio folder. The agents read them through Claude, on your plan, under
  Anthropic's terms. Figma content goes through Figma's official connection.
- Tokens are saved only on this computer (`studio/secrets/`, readable only by your user). The agents are blocked from
  reading them; the tools use them for you and never print them.
- References stay in `studio/references/` on this computer: the pictures you save, Figma previews and Klaviyo
  templates. Klaviyo is read with a read-only key; the studio has no code that writes to it. A picture is shown to
  Claude only when you press **Read new references** or build from it.

## Safety by design
- Agents only get the tools their step needs. They can't browse the web, use `curl`, `sudo` or `git push`, or edit the
  studio's tools or constitution.
- The board tools have no write commands: the studio *can't* comment on or move a task.
- Nothing is posted, sent or published for you. Approvals are yours.

## Your responsibility
You're the creative director: you approve every email, you send every message to the client, and you export and send
every email. Follow your clients' rules and your email platform's terms.
