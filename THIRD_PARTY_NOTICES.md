# Third-party notices

`dsh-ru-tts` is distributed under GPL-3.0-only (see [LICENSE](LICENSE)). It
builds on the components below; their notices and licenses must be preserved in
source and binary distributions.

## RuVox crates (`teratts`, `tts-contract`, `tts-normalize`)

The TeraTTSv2 engine, the text contract and the normalization pipeline are
consumed from [xilec/RuVox](https://github.com/xilec/RuVox), GPL-3.0-only. The
binary distribution of `dsh-ru-tts-service` therefore ships under GPL-3.0-only
and the corresponding source is this repository plus the pinned RuVox revision.

## TeraTTSv2 model weights

The TeraTTSv2 ONNX bundle (~390 MiB) is redistributed from the RuVox model
channel under the **TeraTTSv2 Model License** (Open RAIL-M with an additional
commercial attribution condition) and the accompanying **BigScience Open RAIL-M
License**. Use-based restrictions from both licenses apply.

Public products and services that use the model must credit TeraTTSv2:

> Text-to-speech powered by [TeraTTSv2 by TeraSpace](https://huggingface.co/TeraSpace/TeraTTSv2).

Any redistributed bundle keeps `LICENSE`, `LICENSE-OPENRAIL` and
`RUACCENT_NOTICE.txt` next to `manifest.json`.

## RUAccent

The bundled Russian stress dictionaries and the dictionary-mode accentizer are
adapted from [RUAccent](https://github.com/Den4ikAI/ruaccent), Copyright 2026
Denis Petrov, MIT licensed (see `RUACCENT_NOTICE.txt` in the model bundle).

## ONNX Runtime

Linked/loaded through the `ort` Rust crate and provided by the ONNX Runtime
project, MIT licensed.

## DeepSeek Harness client platform

The browser bundle uses the DeepSeek Harness client module system and UI
primitives at run time; they are provided by the host installation and are not
redistributed here.
