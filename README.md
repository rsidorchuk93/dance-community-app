# dance-community-app

A web app for recorded dance, stretching and meditation classes with a women's community. It is a static site: no server, no build step.

Live: https://rsidorchuk93.github.io/dance-community-app/

## What works in version 0.3

- Welcome screen with name, 18+ confirmation and community rules
- 15 sample classes that run as guided sessions with a timer for each step, or as video when a class has one
- Multi-day programs built from the classes
- Weekly update with an archive of past issues
- Progress for the current week and a streak of days in a row
- Works offline after the first visit and can be added to the phone's home screen

Chat messages, saved classes and progress are stored on the member's own device. Shared chat, accounts and payments need a server and are planned for later versions.

## Changing the content

All names and texts are sample content in `content.js`. To change them, open that file on GitHub, press the pencil icon, edit, and commit. The site updates in a minute or two.

- **App and teacher name:** the `app` block. Russian needs the name in several cases, so fill in each form.
- **Weekly update:** add a new entry at the top of `updates`; the first one is shown on the home screen.
- **Classes:** each entry in `classes` has a title, description and `steps` as `[text, seconds]`. Keep the seconds adding up to `mins * 60`.
- **Video:** add `video: '...'` to a class. Use `videos/name.mp4` for a file uploaded to a `videos` folder in this repository, or an https link to a video file, or a player link from Rutube, VK Video, YouTube or Vimeo. Other links are ignored.
- **Programs:** each entry in `programs` lists one class id per day.
- **Feedback:** put a Telegram username or an email address in `contact`. The feedback form then opens a ready-to-send message; until then it only saves on the member's device.
- **Telegram group:** put the group's invite link in `community.telegramGroup` to show a button on the Community tab.

## Files

- `index.html`, `styles.css`, `app.js`: the app
- `content.js`: all content
- `sw.js`: offline support; change the `CACHE` name when removing files
- `fonts/`: Manrope and Playfair Display, bundled under the SIL Open Font License
