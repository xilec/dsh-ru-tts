# Third-party notices

`dsh-ru-tts` is distributed under GPL-3.0-only (see [LICENSE](LICENSE)). It
builds on the components below; their notices and licenses must be preserved in
source and binary distributions.

## RuVox crates (`tts-engine`, `gigaedge`, `teratts`, `tts-contract`, `tts-normalize`)

Both engines, the shared engine contract and the normalization pipeline are
consumed from [xilec/RuVox](https://github.com/xilec/RuVox), GPL-3.0-only. The
binary distribution of `dsh-ru-tts-service` therefore ships under GPL-3.0-only
and the corresponding source is this repository plus the pinned RuVox revision.

## GigaEdge model weights

The GigaEdge ONNX bundle (~220 MiB, 24 kHz, two voices) is redistributed from
the RuVox model channel under the MIT license, copyright Giga. It embeds
`ruBert` (Apache-2.0). The bundle keeps its `LICENSE` next to `manifest.json`;
redistributions must preserve that file.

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

The TeraTTSv2 bundle's Russian stress dictionaries and the dictionary-mode
accentizer are adapted from [RUAccent](https://github.com/Den4ikAI/ruaccent),
Copyright 2026 Denis Petrov, MIT licensed (see `RUACCENT_NOTICE.txt` in the
bundle). The GigaEdge bundle's dictionaries are distributed under CC-BY-SA.

## ONNX Runtime

Linked/loaded through the `ort` Rust crate and provided by the ONNX Runtime
project, MIT licensed.

## OpenSSL

The sidecar's TLS client, pulled in by the ONNX Runtime crate, links OpenSSL
statically. The sidecar archive therefore redistributes OpenSSL 1.1.1 under its
dual OpenSSL/SSLeay (BSD-style) license; the license text ships as
`OPENSSL-LICENSE.txt` next to the binary.

## DeepSeek Harness client platform

The browser bundle uses the DeepSeek Harness client module system and UI
primitives at run time; they are provided by the host installation and are not
redistributed here.
