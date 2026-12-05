# Self-hosted fonts

Latin-subset variable fonts, loaded with `next/font/local` in `../layout.tsx`.

They live in the repo so the build never has to reach Google Fonts. With
`next/font/google`, Turbopack downloads the files during `next build`, and a
flaky download fails the whole build with a misleading
`Can't resolve '@vercel/turbopack-next/internal/font/google/font'`.

Source: Fontsource `@fontsource-variable/*` 5.3.0, the `*-latin-wght-normal.woff2`
file from each package. All four are licensed under the SIL Open Font License 1.1.

| File | Family | Weights |
|---|---|---|
| outfit-latin-wght.woff2 | Outfit | 100–900 |
| syne-latin-wght.woff2 | Syne | 400–800 |
| space-grotesk-latin-wght.woff2 | Space Grotesk | 300–700 |
| jetbrains-mono-latin-wght.woff2 | JetBrains Mono | 100–800 |

To update one, replace its file with the same-named file from a newer package.
