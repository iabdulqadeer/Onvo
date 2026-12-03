# Mobile app (Flutter)

The customer app: sign-up and sign-in, buy, compare offers, order status,
sell, wallet, receive, send, activity and account.

```bash
flutter pub get
flutter run --dart-define=API_URL=http://localhost:4000
flutter analyze
flutter test
```

The app talks to the API in `server/`. `API_URL` defaults to
`http://localhost:4000`, which works on the iOS simulator and desktop. The
Android emulator reaches your computer at `10.0.2.2`
(`--dart-define=API_URL=http://10.0.2.2:4000`); a phone on your Wi-Fi needs your
computer's LAN address. Debug builds allow plain `http` to local addresses;
release builds should point at an `https` API.

## Layout

- `lib/theme/`: colour tokens (`app_colors.dart`, same values as the web app's
  `tokens.css`), the type scale (`app_text.dart`) and the Material theme.
- `lib/widgets/`: shared building blocks: `AppButton`, `AppCard`, `OptionRow`,
  `RadioCard`, `SegmentedTabs`, `FilterChips`, `OtpBoxes`, `LabeledField`, the
  `AppScreen` and `AuthScreen` shells with header and tab bar, and `AppIcon`,
  which draws the design's own SVG stroke icons.
- `lib/screens/auth/`: the 9 sign-up and sign-in screens.
- `lib/screens/app/`: the 9 signed-in screens.
- `lib/routes.dart`: one named route per screen.
- `lib/api/`: `ApiClient` (JSON over HTTP, refreshes the access token on 401),
  `Session` (the signed-in user, shared through `SessionScope`), `Realtime`
  (WebSocket feed with reconnect), `LiveQuery` (a widget that loads data and
  reloads it when a matching live event arrives), models and formatting.
  Tokens are kept in the Keychain or Keystore (`flutter_secure_storage`).

Fonts (Inter, Space Grotesk, JetBrains Mono, all SIL OFL) are bundled in
`assets/google_fonts/`, and runtime fetching is switched off, so the app never
downloads fonts.

Order status, balances, activity and identity checks update live while a
screen is open. QR codes (2FA setup, deposit addresses) are real.

## Tests

`flutter test` renders every screen and runs the main flows against a fake API
(`test/fake_api.dart`). `test/live_api_test.dart` runs against a real server
when `LIVE_API` is set.

`test/responsive_test.dart` renders every screen at six sizes (320×568 up to a
1366×1024 tablet, portrait and landscape) at text scale 1.0 and 1.3, and fails
on any overflow or collapsed scroll area. On tablets, app screens sit in a
centred 640 px column and the sign-in flow in a 480 px column
(`ContentWidth` in `lib/widgets/app_scaffold.dart`).
