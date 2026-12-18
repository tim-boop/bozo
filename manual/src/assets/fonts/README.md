Self-hosted typefaces for the flasher page, latin subset only. Each file is a
variable font carrying the weights the page asks for, so the whole page costs
three requests and no third-party connection.

| File | Family | Axes | Used for |
| --- | --- | --- | --- |
| `fraunces-latin.woff2` | Fraunces | `opsz 9–144`, `wght 400–700` | the page title |
| `instrument-sans-latin.woff2` | Instrument Sans | `wght 400–700` | body, labels, buttons |
| `jetbrains-mono-latin.woff2` | JetBrains Mono | `wght 400–700` | wordmark, versions, data |

Taken from Google Fonts (`fonts.gstatic.com`, v40 / v4 / v24). All three are
licensed under the SIL Open Font License 1.1; the copyright notices are in the
`OFL-*.txt` files beside them. Do not edit the `.woff2` files — replace them
whole if the page ever needs another weight or script.
