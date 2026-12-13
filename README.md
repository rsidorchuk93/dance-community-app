# dance-community-app

A web app for recorded dance, stretching and meditation classes with a women's community. No build step and no dependencies to install.

It runs in two ways:

- **Demo (static hosting).** On GitHub Pages there is no server, so the app is a single-device demo with sample chat. Live demo: https://rsidorchuk93.github.io/dance-community-app/
- **Real (with the server).** When the site is served by `server/server.js`, members register real accounts, the chat is shared between everyone, and the teacher has an owner panel. The app notices the server by itself. Live: https://dance-community-app.onrender.com

## What works in version 0.4

With the server:

- Registration and sign-in with email and password; 18+ and community rules confirmed at registration
- Progress, saved classes and blocked members follow the account to any device
- Shared chat by topic, refreshed every few seconds; members can delete their own messages, report a message, or block a member
- Feedback form that reaches the teacher
- Change password, sign out, delete account (removes the profile, progress and all messages)
- Owner panel at `owner.html`: complaints, feedback inbox, members (switch off, reset password), invitation codes, publishing a weekly update, attaching a video to a class

In both modes:

- 15 sample classes that run as guided sessions with a timer for each step, or as video when a class has one
- Multi-day programs, weekly update with an archive, weekly progress and a streak
- Works offline after the first visit and can be added to the phone's home screen

Not built yet: payments, email (address confirmation, password reset by email, newsletters), photos in chat, push notifications.

## Running the server

Needs Node.js 22.13 or newer. Nothing to install.

```
OWNER_KEY="a long secret phrase of your own" node server/server.js
```

Then open http://localhost:8080. Settings are environment variables:

| Variable | Meaning |
| --- | --- |
| `OWNER_KEY` | Secret that turns an account into the teacher's account. At least 16 characters. Keep it out of the repository. |
| `PORT` | Port to listen on. Default 8080. |
| `DB_PATH` | Where the database file lives. Default `server/data/app.db`. On a hosting service this must be on a disk that survives restarts. |
| `TRUST_PROXY` | Set to `1` when the server sits behind the host's proxy (almost always the case on hosting services), so limits count real visitors and not the proxy. |
| `ALLOWED_ORIGINS` | Only if the site and the server are on different addresses: comma-separated site addresses allowed to call the server. Then also set `api` in `content.js`. |

Going live, in order:

1. Put the repository on a host that runs Node.js with a persistent disk and HTTPS. Members in Russia must be able to open it, so test from there before inviting anyone.
2. Set `OWNER_KEY`, `TRUST_PROXY=1` and `DB_PATH`.
3. The teacher registers in the app like anyone else, opens `owner.html`, and enters the owner key once. From then on she is marked as the teacher in chat.
4. In the owner panel, decide whether registration needs an invitation code. Without codes, anyone with the link can register.
5. Back up the database file regularly: it holds every account and message.

## Hosting

The repository is ready for hosts that build from a `Dockerfile`. The container listens on port 8080 and keeps the database in `/data`, which must be a persistent disk. The container setup was checked by running the server with the same settings; the image build itself and both host files below have not been run on the hosts yet.

- **Amvera Cloud (Russian host, the safer choice for members in Russia).** `amvera.yml` is included. Create a project, connect this repository in the project's «Репозиторий» tab (or push the code to the project's own git address), add the variable `OWNER_KEY`, and switch on the free domain.
- **Render (in use now).** `render.yaml` is included: https://render.com/deploy?repo=https://github.com/rsidorchuk93/dance-community-app creates the service with a 1 GB disk and generates `OWNER_KEY` (read it on the service's Environment page). The disk needs a paid plan. Render sits behind Cloudflare, which providers in Russia have throttled since June 2025, so check from Russia before relying on it.
- **Any server with Docker.** `docker build -t dance-app . && docker run -d --restart always -p 80:8080 -v dance-data:/data -e OWNER_KEY="..." dance-app`, with HTTPS in front.

Things to know before real members join:

- Email addresses are not confirmed, and there is no "forgot password" email. A member who forgets her password asks the teacher, who issues a temporary one from the owner panel.
- The database holds personal data (names, email addresses, messages). Where it may be stored for members in Russia is a legal question to check before launch.
- The chat shows the latest 200 messages of a topic.
- `videos/` files are served by the server, but large video is better hosted on a video service and linked from the owner panel.

## Changing the content

All names and texts are sample content in `content.js`. With the server, weekly updates and class videos can also be added from the owner panel without touching files. To change them, open that file on GitHub, press the pencil icon, edit, and commit. The site updates in a minute or two.

- **App and teacher name:** the `app` block. Russian needs the name in several cases, so fill in each form.
- **Weekly update:** add a new entry at the top of `updates`; the first one is shown on the home screen.
- **Classes:** each entry in `classes` has a title, description and `steps` as `[text, seconds]`. Keep the seconds adding up to `mins * 60`.
- **Video:** add `video: '...'` to a class. Use `videos/name.mp4` for a file uploaded to a `videos` folder in this repository, or an https link to a video file, or a player link from Rutube, VK Video, YouTube or Vimeo. Other links are ignored.
- **Programs:** each entry in `programs` lists one class id per day.
- **Feedback (demo mode only):** put a Telegram username or an email address in `contact`. The feedback form then opens a ready-to-send message. With the server, feedback goes to the owner panel instead.
- **Telegram group:** put the group's invite link in `community.telegramGroup` to show a button on the Community tab.

## Files

- `index.html`, `styles.css`, `app.js`: the app
- `server/server.js`: the server (accounts, chat, moderation, owner data) on Node's built-in SQLite
- `owner.html`, `owner.js`: the teacher's panel
- `content.js`: all content
- `sw.js`: offline support; change the `CACHE` name when removing files
- `fonts/`: Manrope and Playfair Display, bundled under the SIL Open Font License
