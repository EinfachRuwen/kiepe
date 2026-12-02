# Lizenzen von Drittanbietern / Third-party licenses

Kiepe selbst steht unter der MIT-Lizenz (siehe `LICENSE`). Folgende Werke Dritter sind enthalten oder werden beim Bauen eingebunden:

## Icons

### Microsoft Fluent Emoji (Flat) – MIT
Fast alle Artikel- und Bereichs-Icons in `public/icons.svg` und `public/icons-extra.svg` stammen aus
Microsoft Fluent Emoji (https://github.com/microsoft/fluentui-emoji), bezogen über das npm-Paket
`@iconify-json/fluent-emoji-flat`. Die SVGs wurden unverändert zu Sprites zusammengefasst (IDs mit Präfix versehen).

```
MIT License

Copyright (c) Microsoft Corporation.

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
SOFTWARE
```

### Eigene Icons – MIT
Einige Icons (Sprühflasche, Tube, Wäscheklammer, Wasserflasche, Recycling, Erste-Hilfe-Tasche, Ziegel,
Milchkarton, Dose) sowie das Kiepe-Logo wurden für dieses Projekt gezeichnet (`data/custom-icons.json`,
`public/logo.svg`) und stehen unter der MIT-Lizenz von Kiepe.

### Rückfall-Quellen (derzeit nicht verwendet)
`scripts/build-icons.mjs` kann fehlende Icons aus **OpenMoji** (CC BY-SA 4.0, https://openmoji.org,
Namensnennung: „All emojis designed by OpenMoji – the open-source emoji and icon project. License: CC BY-SA 4.0“)
und **Noto Emoji** (Apache-2.0, © Google) ergänzen. Im ausgelieferten Build werden 0 Icons aus diesen Quellen
genutzt; falls du per Admin oder Skript welche hinzufügst, gelten die genannten Lizenzen.

## Schrift

### Vollkorn – SIL Open Font License 1.1
Dateien `public/fonts/vollkorn-*.woff2` (über `@fontsource-variable/vollkorn`) und `public/fonts/pdf/vollkorn-*.woff` (statische Schnitte über `@fontsource/vollkorn`, für PDFs). Die PDF-Schnitte von Schibsted Grotesk in `public/fonts/pdf/grotesk-*.woff` stammen aus `@fontsource/schibsted-grotesk` und stehen unter derselben Lizenz wie unten.

```
Copyright 2018 The Vollkorn Project Authors (https://github.com/FAlthausen/Vollkorn-Typeface)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
http://scripts.sil.org/OFL
```

### Schibsted Grotesk – SIL Open Font License 1.1
Dateien `public/fonts/schibsted-grotesk-*.woff2` (über `@fontsource-variable/schibsted-grotesk`).

```
Copyright 2023 The Schibsted-Grotesk Project Authors (https://github.com/schibsted/schibsted-grotesk) SchibstedGrotesk-Italic[wght].ttf: Copyright 2023 The Schibsted-Grotesk Project Authors (https://github.com/schibsted/schibsted-grotesk)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Bibliotheken (im Build enthalten)

| Paket | Lizenz | Quelle |
|---|---|---|
| preact | MIT | https://github.com/preactjs/preact |
| hono | MIT | https://github.com/honojs/hono |
| zod | MIT | https://github.com/colinhacks/zod |
| qrcode-generator | MIT | https://github.com/kazuhikoarase/qrcode-generator |

Entwicklungswerkzeuge (vite, vitest, typescript, wrangler, @resvg/resvg-js) werden nicht ausgeliefert.

## Produktdaten
Die optionale Strichcode-Suche fragt Produktnamen bei Open Food Facts ab (https://world.openfoodfacts.org,
Datenbank unter ODbL). Es werden keine Daten gespeichert oder mitgeliefert.

## Katalog
Der Artikelkatalog (`data/catalog.txt`) wurde für Kiepe neu geschrieben (Namen, Übersetzungen, Synonyme,
Bereiche). Es wurden keine Texte, Icons oder sonstigen Inhalte anderer Apps übernommen.

## Bibliotheken für PDFs

### pdf-lib und @pdf-lib/fontkit – MIT License
Werden nur beim Erstellen eines Rezept-PDFs im Browser nachgeladen.

```
Copyright (c) 2019 Andrew Dillon (pdf-lib)
Copyright (c) 2014 Devon Govett, 2020 Andrew Dillon (fontkit, @pdf-lib/fontkit)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
