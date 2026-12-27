# Where this comes from

«Жимолость» is an independent adaptation of [openGym](https://github.com/DuarteSantos8/openGym) by Duarte Santos for a
Telegram Mini App. It is not an official openGym release, and its author does not support it.

- openGym is the `upstream` remote. `git describe --tags --abbrev=0 --match 'v[0-9]*'` names the release this copy stands on.
- What the fork changes in openGym's files, line by line: [docs/telegram/hooks.txt](docs/telegram/hooks.txt); why:
  [docs/telegram/FORK_PATCHES.md](docs/telegram/FORK_PATCHES.md).
- Taking over a new release: `npm run fork:merge`, explained in [docs/telegram/UPDATING.md](docs/telegram/UPDATING.md).

## Licensing

The application code is AGPL-3.0-or-later, as openGym's. Keep `LICENSE` and `NOTICE.md`; what the fork adds is in
`NOTICE.fork.md`. Whoever uses the service over a network must be able to get the source of the version that is running
(section 13): Settings → About links to it, so the link has to lead to the deployed code.

The exercise pictures and clips are not AGPL. They are licensed from Gym visual for openGym: a non-commercial fork may
keep the unmodified 180 px files together with the notice, and a commercial one needs a licence of its own from
gymvisual.com. They may never be given to an AI tool.
