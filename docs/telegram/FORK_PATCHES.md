# Что форк меняет в openGym и зачем

Код Жимолости лежит в своих папках (`frontend/src/fork/`, `api/fork/`, `integration/`). В файлах openGym стоят короткие
вставки, которые его вызывают. Точный текст каждой: [hooks.txt](hooks.txt) (пишет `npm run fork:check -- --update`,
сверяет `npm run fork:check`). Здесь сказано, зачем они. Как обновляться: [UPDATING.md](UPDATING.md).

## Вставки в файлах openGym

### Сервер

| Файл | Зачем | Кто заметит пропажу |
|---|---|---|
| `api/server.js`: `createFork`, `...fork.routes`, `fork.routeKey` | подключает всё из `api/fork/`: вход через Telegram, режим тренера, ссылки, сообщения бота, Coach | `fork-routes.test.js`, `openapi-routes.test.js` |
| `fork.refuse` перед разбором запроса | вход только через Telegram (`TELEGRAM_ONLY`), и дневник отдаётся только своему владельцу (заголовок `X-OpenGym-User`) | `server-telegram-only.test.js`, `telegram-login.test.js` |
| `isManaged` в сессии, счётчике и рассылках | подопечный без Telegram это дневник, а не учётная запись: войти за него нельзя, сервер ему не пишет | `trainer-managed.test.js` |
| `commitState`: `settleMarks`, `onStateWrite` | отметка «Записал тренер» и отчёт о тренировке в чат. Стоит там, потому что через `commitState` идёт любая запись дневника | `trainer-managed.test.js`, `telegram-login.test.js` |
| `fork.publicUser`, `fork.config`, `fork.adminUser`, `fork.removeAccount` | фото из Telegram и роль тренера, признаки для приложения, строка в админке, уборка связей при удалении профиля | `trainer*.test.js`, `shares.test.js` |
| `api/Dockerfile`, `api/package.json` | папка `fork/` в образе и отрисовка карточки тренировки (`@resvg/resvg-js`) | сборка образа |

### Приложение

| Файл | Зачем |
|---|---|
| `main.jsx` | `fork/setup.js` первым импортом: чужой дневник, открытый тренером, должен получить своё хранилище раньше любого другого кода. Там же стиль и запуск синхронизации медиа только после входа |
| `App.jsx` | `TelegramGate`: пока Telegram не подтвердил, кто это, ничего старого не показываем. `useForkShell`, `ForkLayer`: экраны тренера, приглашения, первый запуск, панель «чей это дневник» |
| `store/useStore.js` | вход через Telegram внутри хранилища (`fork/telegram-store.js`): один человек на окно, чужие записи не подмешиваются |
| `views/Settings.jsx`, `views/settings-pages.js` | свои «О приложении», «Аккаунт», «Сообщения бота», карточка тренера. Паролей, ключей входа и выхода у профиля Telegram нет |
| `components/TabBar.jsx` | своя панель в кабинете тренера и в дневнике, открытом на чтение; у тренера последняя вкладка «Кабинет» (`fork/trainer/tabs.jsx`) |
| `components/ServerSync.jsx` | «Войти заново» идёт через Telegram |
| `components/RoutineShare.jsx`, `views/Plan.jsx` | программа уходит в чат ссылкой на Mini App: ссылка openGym ведёт на страницу, куда без Telegram не войти |
| `sheets.jsx`, `views/Home.jsx`, `components/Avatar.jsx` | отметка «Записал тренер», картинка мышц на карточке, в дневнике подопечного дата и заметка вместо «Привет», фото из Telegram |
| `components/CoachConsentSheet.jsx`, `views/CoachIntake.jsx` | честная строка о бесплатной модели рядом с согласием |
| `components/CheckinReminder.jsx`, `lib/page-layout.js` | без фото прогресса: в Telegram они выключены (`MEDIA_UPLOADS: 0`) |
| `lib/audit.js` | названия событий форка в журнале админки |
| `vite.config.js` | подключает `fork/skin/plugin.js`: имя, логотип и заставка поверх файлов openGym во время сборки |

Кто заметит пропажу: `npm run fork:check` сравнивает каждую строку; поведение проверяют `src/fork/mini-app.test.jsx`,
`App.telegram.test.jsx`, `useStore.telegram.test.jsx`, `trainer/*.test.jsx`, `skin/skin.test.js`.

### Остальное

`CLAUDE.md` (раздел «This fork»), `.gitignore` (`.secrets/` и кэши), `package.json` (три команды).

## Имя и внешний вид: `frontend/src/fork/skin/`

Файлы openGym остаются с его именем, поэтому слияние их не трогает, а его тесты проходят как есть. Плагин Vite во время
сборки заменяет: имя в переводах (склоняет после предлога: «в Жимолости», `brand.js`), заголовок и заставку страницы, `manifest.json`, `sw.js`, названия скачиваемых файлов,
подпись на карточках, логотип. Каждая замена обязана найти свой текст: иначе сборка останавливается и называет файл.

В тестах форка файл «как в сборке» берётся с `?skin` на конце: `import('../../lib/fit-export.js?skin')`.

## Что спрятано в Telegram

Код openGym не удалён, экраны спрятаны на лету, если это Mini App (`fork/setup.js`, `fork/settings.jsx`):

- отметка в зале и NFC, фото прогресса, советы по установке, APK, пожертвования и форма ошибок openGym;
- вход по ключу и паролю, код для второго устройства, выход;
- в дневнике подопечного то, что тренеру не нужно: «Твой год» (стили на `[data-diary]` в `fork/fork.css`);
- на сервере при `TELEGRAM_ONLY=1`: вход через OIDC, токены API с календарём и подключением ассистентов, режим
  тренеров самого openGym. У Жимолости свой, на `/api/trainer/*`.

## Политика безопасности страницы

`CONTENT_SECURITY_POLICY` в `compose.telegram.yml` это политика openGym с тремя отличиями: скрипт Telegram, показ внутри
Telegram Web, хеш нашего скрипта на стартовой странице. `skin.test.js` сверяет её с политикой openGym и печатает
новую строку, если она должна измениться.

## Что не проверить автоматически

- Клавиатуру в листах на iPhone внутри Telegram: тесты проверяют, что размеры пересчитываются, а не сам Telegram.
  Диагностика на телефоне: семь нажатий на версию в «О приложении».
- Вход из настоящего бота, доставку сообщений, Telegram Web в браузере.

После обновления откройте приложение на телефоне один раз и проверьте поиск упражнения с клавиатурой.
