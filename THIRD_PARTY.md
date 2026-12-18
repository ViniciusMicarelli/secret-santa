# Third-party material

## Illustrations for notes (apps/web, `src/features/stage/art.tsx`)

The picture gallery uses icons from [Lucide](https://lucide.dev) (package `lucide-react` 1.77.0, license **ISC**).
The package was already a dependency of the web app; nothing new was added. The icons are bundled from the local
`node_modules` into the app's own files: no CDN, no network request for pictures.

Icons used: Coffee, BookOpen, Luggage, Plane, TreePalm, Mountain, Music, Headphones, Guitar, PawPrint, Cat, Dog, Trophy,
Volleyball, Bike, Dumbbell, ChefHat, Candy, CakeSlice, IceCreamCone, Wine, Beer, Pizza, Utensils, Gamepad2,
Clapperboard, Tv, Camera, Palette, Paintbrush, Sprout, Flower, TreePine, Shirt, Glasses, Brush, Cpu, Laptop,
Smartphone, Car, House, Baby, Heart, Star, Gift, Snowflake, Tent, Ship, Sun, Moon, Rocket (and Sparkles, as the
fallback picture).

The ISC and MIT notices below apply to **every** Lucide icon the web app uses, not only the gallery above: that
includes the interface icons (Search, Meh, Check, ArrowLeft, Minimize2, Volume2 and others), some of which derive
from Feather (MIT). Headphones, Music, Tv, Smartphone and Moon in the gallery are among them. The package's
complete LICENSE file follows.

### lucide-react 1.77.0, LICENSE (complete)

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### GSAP

Animations use [GSAP](https://gsap.com) 3.15.1 (`gsap` package), under the GreenSock "Standard 'no charge'
license" (<https://gsap.com/standard-license>). It was already a dependency of the web app; nothing new was added.

## Sound (apps/web, `src/features/stage/audio.ts`)

No audio files are used. Every sound is synthesized in the browser with the Web Audio API by code in this
repository (own work): the drum roll, fanfare, "right answer" chime and "wrong answer" sound.

The background music is the carol *We Wish You a Merry Christmas* (a traditional English carol, public
domain). The melody is written out as notes in `audio.ts` and played by the synthesizer; no recording of it is
included.

## Fireworks, confetti and snow

Drawn on canvas by code in this repository (`src/features/stage/fx.ts`); no external assets.
