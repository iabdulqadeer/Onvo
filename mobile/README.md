# Mobile app (Flutter)

The customer app: sign-up and sign-in, buy, compare offers, order status,
sell, wallet, receive, send, activity and account.

```bash
flutter pub get
flutter run
flutter analyze
flutter test
```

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

Fonts (Inter, Space Grotesk, JetBrains Mono, all SIL OFL) are bundled in
`assets/google_fonts/`, and runtime fetching is switched off, so the app never
downloads fonts.

The screens show the design's sample data and placeholders (`[BRAND]`,
`[DEPOSIT ADDRESS]` and so on). The QR codes are placeholder drawings. Use a
real QR renderer once addresses come from the backend.
