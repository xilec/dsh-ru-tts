window.__ModuleLoader__.load({
	id: "@rutts/dsh-ru-tts",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react_jsx_runtime = require("react/jsx-runtime");
		let _deepseek_ai_dsh_client_store = require("@deepseek-ai/dsh-client-store");
		let react_dom = require("react-dom");
		/** Return the forms of an entry, defaulting to none. */
		function entryForms(entry) {
			return entry.forms ?? [];
		}
		/** True for a Russian Cyrillic letter in either case. */
		function isRussianLetter(character) {
			return /^[а-яА-ЯёЁ]$/.test(character);
		}
		/**
		* The script a source token is written in, or null when it is not one valid
		* token: one word of letters and digits with at least one letter, parts joined
		* by internal ASCII hyphens, all letters from one script, at most 64 chars.
		* @param from - candidate source token.
		* @returns the script, or null when the token is invalid.
		*/
		function keyScript(from) {
			if (from === "" || [...from].length > 64) return null;
			let script = null;
			let segmentEmpty = true;
			for (const character of from) {
				if (character === "-") {
					if (segmentEmpty) return null;
					segmentEmpty = true;
					continue;
				}
				if (/^[0-9]$/.test(character)) {
					segmentEmpty = false;
					continue;
				}
				let next;
				if (/^[A-Za-z]$/.test(character)) next = "latin";
				else if (isRussianLetter(character)) next = "cyrillic";
				else return null;
				if (script !== null && script !== next) return null;
				script = next;
				segmentEmpty = false;
			}
			if (segmentEmpty) return null;
			return script;
		}
		/**
		* The spoken form of `to` with a well-formed stress mark removed.
		* @param to - spoken replacement as typed.
		* @returns the mark-free spoken form, or the reason the mark is malformed.
		*/
		function spokenForm(to) {
			const spoken = [];
			let stressed = false;
			const characters = [...to];
			for (let index = 0; index < characters.length; index += 1) {
				const character = characters[index] ?? "";
				if (character !== "+") {
					spoken.push(character);
					continue;
				}
				if (stressed) return { code: "stress-invalid" };
				const next = characters[index + 1];
				if (next === void 0 || !/[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/.test(next)) return { code: "stress-invalid" };
				stressed = true;
			}
			return { spoken: spoken.join("") };
		}
		/**
		* Validate one entry on its own: source token, spoken form and inflected forms.
		* @param entry - the entry to check.
		* @returns every issue found; the entry is valid when empty.
		*/
		function entryIssues(entry) {
			const issues = [];
			const fromScript = keyScript(entry.from);
			if (fromScript === null) issues.push({
				entry: 0,
				field: "from",
				code: "from-invalid"
			});
			const spoken = spokenForm(entry.to);
			if ("code" in spoken) issues.push({
				entry: 0,
				field: "to",
				code: spoken.code
			});
			else if (spoken.spoken === "") issues.push({
				entry: 0,
				field: "to",
				code: "to-empty"
			});
			else if ([...spoken.spoken].length > 256) issues.push({
				entry: 0,
				field: "to",
				code: "to-long"
			});
			const forms = entryForms(entry);
			if (forms.length === 0) return issues;
			if (fromScript !== "cyrillic") {
				issues.push({
					entry: 0,
					field: "forms",
					code: "forms-latin-only"
				});
				return issues;
			}
			const primary = entry.from.toLowerCase();
			const seen = /* @__PURE__ */ new Set();
			for (const [index, form] of forms.entries()) {
				if (keyScript(form) !== "cyrillic") {
					issues.push({
						entry: 0,
						field: "forms",
						form: index,
						code: "form-invalid"
					});
					continue;
				}
				const key = form.toLowerCase();
				if (key === primary || seen.has(key)) issues.push({
					entry: 0,
					field: "forms",
					form: index,
					code: "form-duplicate"
				});
				seen.add(key);
			}
			return issues;
		}
		/**
		* Validate a whole dictionary: every entry on its own, one primary per word,
		* and no inflected form competing with another entry's word or form.
		* @param entries - the dictionary in display order.
		* @returns every issue, with the entry index filled in.
		*/
		function dictionaryIssues(entries) {
			const issues = [];
			const primary = /* @__PURE__ */ new Set();
			for (const [index, entry] of entries.entries()) {
				for (const issue of entryIssues(entry)) issues.push({
					...issue,
					entry: index
				});
				const key = entry.from.toLowerCase();
				if (primary.has(key)) issues.push({
					entry: index,
					field: "from",
					code: "from-duplicate"
				});
				else primary.add(key);
			}
			const formOwner = /* @__PURE__ */ new Map();
			for (const [index, entry] of entries.entries()) {
				const own = entry.from.toLowerCase();
				for (const form of entryForms(entry)) {
					if (keyScript(form) !== "cyrillic") continue;
					const key = form.toLowerCase();
					if (key === own) continue;
					const owner = formOwner.get(key);
					if (primary.has(key) || owner !== void 0 && owner !== index) issues.push({
						entry: index,
						field: "forms",
						code: "form-collision"
					});
					if (owner === void 0) formOwner.set(key, index);
				}
			}
			return issues;
		}
		/**
		* Decode the JSON-string settings field into entries.
		*
		* A blank value is an empty dictionary. Malformed JSON and a non-array value
		* are reported as `malformed`; entries that fail validation are dropped and
		* counted in `dropped`, so a hand-edited config cannot make every synthesis
		* fail.
		* Duplicate primary words keep the last entry, matching RuVox's replacement
		* rule.
		* @param raw - the settings value.
		* @returns the entries in first-seen order, whether the text was unusable, and
		* how many array elements were dropped.
		*/
		function decodeDictionaryConfig(raw) {
			const text = raw.trim();
			if (text === "") return {
				entries: [],
				malformed: false,
				dropped: 0
			};
			let parsed;
			try {
				parsed = JSON.parse(text);
			} catch {
				return {
					entries: [],
					malformed: true,
					dropped: 0
				};
			}
			if (!Array.isArray(parsed)) return {
				entries: [],
				malformed: true,
				dropped: 0
			};
			const kept = /* @__PURE__ */ new Map();
			for (const value of parsed) {
				const entry = coerceEntry(value);
				if (entry === null || entryIssues(entry).length > 0) continue;
				kept.set(entry.from.toLowerCase(), entry);
			}
			const entries = [...kept.values()];
			const primary = new Set(entries.map((entry) => entry.from.toLowerCase()));
			const formOwner = /* @__PURE__ */ new Map();
			const accepted = [];
			for (const [index, entry] of entries.entries()) {
				const own = entry.from.toLowerCase();
				let collides = false;
				for (const form of entryForms(entry)) {
					if (keyScript(form) !== "cyrillic") continue;
					const key = form.toLowerCase();
					if (key === own) continue;
					const owner = formOwner.get(key);
					if (primary.has(key) || owner !== void 0 && owner !== index) collides = true;
				}
				if (collides) continue;
				for (const form of entryForms(entry)) {
					const key = form.toLowerCase();
					if (!formOwner.has(key)) formOwner.set(key, index);
				}
				accepted.push(entry);
			}
			return {
				entries: accepted,
				malformed: false,
				dropped: parsed.length - accepted.length
			};
		}
		/** Narrow one JSON array element onto an entry, or null when it has no shape. */
		function coerceEntry(value) {
			if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
			const record = value;
			if (typeof record.from !== "string" || typeof record.to !== "string") return null;
			const forms = record.forms;
			if (forms === void 0) return {
				from: record.from,
				to: record.to
			};
			if (!Array.isArray(forms) || forms.some((form) => typeof form !== "string")) return null;
			return {
				from: record.from,
				to: record.to,
				forms
			};
		}
		/**
		* Serialize entries into the JSON string the settings field stores.
		* @param entries - entries in display order.
		* @returns canonical JSON; empty forms are omitted.
		*/
		function serializeDictionary(entries) {
			return JSON.stringify(entries.map((entry) => {
				const forms = entryForms(entry);
				return forms.length === 0 ? {
					from: entry.from,
					to: entry.to
				} : {
					from: entry.from,
					to: entry.to,
					forms
				};
			}));
		}
		// src/settings.ts
		/**
		* Settings and wire vocabulary shared by the Host and browser halves.
		*
		* This module is pure: constants and types only, so both bundles can inline it.
		* @module dsh-ru-tts/settings
		*/
		/** Settings namespace: the profile entry id inserted by the bundle patch. */
		const RU_TTS_NAMESPACE = "ru-tts";
		/** Key of the Plugins-page configuration card: the npm package name. */
		const RU_TTS_PACKAGE_KEY = "@rutts/dsh-ru-tts";
		/** Route prefix owned by this plugin on `ctx.webServer`. */
		const RU_TTS_API_PREFIX = "/api/ru-tts";
		/** `GET`: engine identity, readiness, voices and the resolved bundle. */
		const RU_TTS_STATUS_PATH = `${RU_TTS_API_PREFIX}/status`;
		/** `POST`: forward growing Opus/WebM bytes for media-source playback. */
		const RU_TTS_STREAM_OPUS_PATH = `${RU_TTS_API_PREFIX}/stream-opus`;
		/** `POST`: synthesize one text into a complete WAV. */
		const RU_TTS_SYNTHESIZE_PATH = `${RU_TTS_API_PREFIX}/synthesize`;
		/** `GET`/`POST`/`DELETE`: bundle download status, start and cancel. */
		const RU_TTS_BUNDLE_PATH = `${RU_TTS_API_PREFIX}/bundle`;
		/** `POST`: remove every derived audio-cache file in this profile. */
		const RU_TTS_CACHE_CLEAR_PATH = `${RU_TTS_API_PREFIX}/cache/clear`;
		/** `POST`: word timings of the take that a matching request names. */
		const RU_TTS_WORD_TIMINGS_PATH = `${RU_TTS_API_PREFIX}/word-timings`;
		/** Engine a fresh install and an untouched profile use. */
		const DEFAULT_ENGINE = "gigaedge";
		/** RuVox release tag of each engine's bundle. */
		const ENGINE_RELEASES = {
			gigaedge: "gigaedge-models-v1",
			teratts: "teratts-models-v1"
		};
		/** Voice a fresh install speaks with on each engine. */
		const ENGINE_DEFAULT_VOICES = {
			gigaedge: "voice_2",
			teratts: "ru_m5"
		};
		/** Narrow a stored value onto a known engine; unknown values use the default. */
		function normalizeEngine(value) {
			return value === "teratts" ? "teratts" : DEFAULT_ENGINE;
		}
		/** Default fenced-code reading mode. */
		const DEFAULT_CODE_BLOCK_MODE = "brief";
		/** Default English prose reading mode. */
		const DEFAULT_ENGLISH_READING = "auto";
		/** Default Markdown table reading mode. */
		const DEFAULT_TABLE_MODE = "announce";
		/**
		* Character budget for one document read: a whole file is spoken, so the
		* reply budget does not apply; this bound only keeps one request finite.
		*/
		const DOCUMENT_MAX_CHARS = 2e5;
		/** Sample sentence spoken by the settings card's audition action. */
		const AUDITION_TEXT = "Привет! Это проверка локального синтеза речи.";
		// src/model-voice-map.ts
		/**
		* Per-model speech settings: which voice and reading modes each LLM model's
		* answers are spoken with.
		*
		* The DSH settings form only stores text and numbers, so the whole map rides
		* one JSON string in the plugin's settings section. This module is the single
		* parser, serializer and resolver for that string; both bundles inline it, so
		* it must stay pure (no Node or DOM APIs). The Host resolves an answer's model
		* against the parsed map on every synthesis, and the configuration card edits
		* the same map through it.
		*
		* Shape of the stored document:
		*
		* ```json
		* {
		*   "default": { "voice": "ru_m5", "codeBlockMode": "brief",
		*                "englishReading": "auto", "tableMode": "announce" },
		*   "models": { "<model id>": { "voice": "…", "codeBlockMode": "…",
		*                              "englishReading": "…", "tableMode": "…" } }
		* }
		* ```
		* @module dsh-ru-tts/model-voice-map
		*/
		/** Map key of the fallback entry every unknown model resolves to. */
		const MODEL_MAP_DEFAULT_KEY = "default";
		/** Voice a fresh install speaks with when no engine is given. */
		const DEFAULT_MODEL_VOICE = ENGINE_DEFAULT_VOICES[DEFAULT_ENGINE];
		/**
		* @param value - raw value.
		* @returns whether it is a plain JSON object.
		*/
		function isRecord(value) {
			return value !== null && typeof value === "object" && !Array.isArray(value);
		}
		/**
		* @param value - raw mode string.
		* @returns whether it names a code block narration mode.
		*/
		function isCodeBlockMode(value) {
			return value === "brief" || value === "full";
		}
		/**
		* @param value - raw mode string.
		* @returns whether it names an English reading preference.
		*/
		function isEnglishReading(value) {
			return value === "auto" || value === "native" || value === "narrated";
		}
		/**
		* @param value - raw mode string.
		* @returns whether it names a Markdown table mode.
		*/
		function isTableMode(value) {
			return value === "full" || value === "announce" || value === "skip";
		}
		/**
		* Validate a stored mode string, falling back when it is unknown.
		* @param value - raw stored value.
		* @param fallback - mode a missing or unknown value inherits.
		* @param accept - type guard for the field's accepted values.
		* @returns the mode to store.
		*/
		function storedMode(value, fallback, accept) {
			return typeof value === "string" && accept(value) ? value : fallback;
		}
		/**
		* Coerce a raw JSON entry into a complete entry.
		* @param raw - raw JSON value of the entry.
		* @param fallback - settings a missing or invalid field inherits.
		* @returns the complete entry.
		*/
		function normalizeEntry(raw, fallback) {
			const source = isRecord(raw) ? raw : {};
			return {
				voice: typeof source.voice === "string" ? source.voice.trim() : fallback.voice,
				codeBlockMode: storedMode(source.codeBlockMode, fallback.codeBlockMode, isCodeBlockMode),
				englishReading: storedMode(source.englishReading, fallback.englishReading, isEnglishReading),
				tableMode: storedMode(source.tableMode, fallback.tableMode, isTableMode)
			};
		}
		/**
		* Turn the legacy top-level settings into the map's fallback entry.
		*
		* An install that predates the map keeps its configured voice and modes; a
		* blank or unknown value falls back to the product default (`ru_m5` voice).
		* @param legacy - top-level settings the old form wrote.
		* @returns the fallback entry.
		*/
		function legacyEntry(legacy, defaultVoice = DEFAULT_MODEL_VOICE) {
			const voice = (legacy.voice ?? "").trim();
			return {
				voice: voice === "" ? defaultVoice : voice,
				codeBlockMode: legacy.codeBlockMode === "read" ? "full" : storedMode(legacy.codeBlockMode, DEFAULT_CODE_BLOCK_MODE, isCodeBlockMode),
				englishReading: storedMode(legacy.englishReading, DEFAULT_ENGLISH_READING, isEnglishReading),
				tableMode: storedMode(legacy.tableMode, DEFAULT_TABLE_MODE, isTableMode)
			};
		}
		/**
		* Parse the stored text into a document and report whether it is acceptable.
		* @param raw - stored JSON text; blank means "the operator never saved one".
		* @returns the parsed object (when valid) and the validity flag.
		*/
		function readDocument(raw) {
			const text = (raw ?? "").trim();
			if (text === "") return {
				document: void 0,
				valid: true
			};
			let parsed;
			try {
				parsed = JSON.parse(text);
			} catch {
				return {
					document: void 0,
					valid: false
				};
			}
			if (!isRecord(parsed)) return {
				document: void 0,
				valid: false
			};
			if (parsed.default !== void 0 && !isRecord(parsed.default)) return {
				document: void 0,
				valid: false
			};
			if (parsed.models !== void 0 && !isRecord(parsed.models)) return {
				document: void 0,
				valid: false
			};
			return {
				document: parsed,
				valid: true
			};
		}
		/**
		* Parse the stored JSON string into a complete, validated map.
		*
		* A blank or invalid document yields the legacy-derived fallback map instead
		* of failing: a broken hand edit must never silence the engine. Per-model
		* entries inherit every field they omit from the fallback entry, and unknown
		* mode strings fall back to the product defaults.
		* @param raw - stored JSON text from the settings section.
		* @param legacy - top-level settings the old form wrote, used when the map is empty.
		* @returns the complete map with the `default` entry present.
		*/
		function parseModelVoiceMap(raw, legacy = {}, defaultVoice = DEFAULT_MODEL_VOICE) {
			const { document } = readDocument(raw);
			const fallback = legacyEntry(legacy, defaultVoice);
			const defaultEntry = normalizeEntry(document?.default, fallback);
			const models = {};
			const storedModels = document?.models;
			if (isRecord(storedModels)) for (const [key, value] of Object.entries(storedModels)) {
				const id = key.trim();
				if (id === "" || id === "default") continue;
				if (!isRecord(value)) continue;
				models[id] = normalizeEntry(value, defaultEntry);
			}
			return {
				default: defaultEntry,
				models
			};
		}
		/**
		* @param raw - stored JSON text from the settings section.
		* @returns whether the text is unset or a document of the expected shape.
		*/
		function modelVoiceMapIsValid(raw) {
			return readDocument(raw).valid;
		}
		/**
		* Serialize a map into the compact JSON string the settings section stores.
		* @param map - map to store.
		* @returns the compact JSON text with a fixed field order.
		*/
		function serializeModelVoiceMap(map) {
			const models = {};
			for (const [id, entry] of Object.entries(map.models)) models[id] = orderedEntry(entry);
			return JSON.stringify({
				default: orderedEntry(map.default),
				models
			});
		}
		/**
		* @param entry - complete entry.
		* @returns the same values in the storage field order.
		*/
		function orderedEntry(entry) {
			return {
				voice: entry.voice,
				codeBlockMode: entry.codeBlockMode,
				englishReading: entry.englishReading,
				tableMode: entry.tableMode
			};
		}
		/**
		* Resolve one entry by model id, falling back to the `default` entry.
		* @param map - parsed model voice map.
		* @param model - LLM model id that produced the answer, when known.
		* @returns the entry to speak with.
		*/
		function modelEntryFor(map, model) {
			const id = (model ?? "").trim();
			if (id === "" || id === "default") return map.default;
			return map.models[id] ?? map.default;
		}
		/**
		* Voice of a saved map entry, for the card's audition.
		*
		* The card stages edits in a separate form model, so audition must read the
		* section the Host already accepted: a staged voice is not audible until Save.
		* @param section - accepted settings section, or undefined before the first save.
		* @param model - selected model id, or the default key.
		* @returns the saved voice, or blank when nothing has been saved yet.
		*/
		function savedVoiceFor(section, model) {
			if (section === void 0) return "";
			const defaultVoice = ENGINE_DEFAULT_VOICES[normalizeEngine(section.engine)];
			return modelEntryFor(parseModelVoiceMap(section.modelVoiceMap, section, defaultVoice), model).voice;
		}
		/**
		* Voice one engine can actually speak: the configured id when its bundle
		* offers it, else the engine's default voice, else the bundle's first voice.
		* A configured voice the bundle does not offer is never returned as effective.
		* @param offered - voice ids the selected bundle lists.
		* @param configured - voice id from the settings or a request.
		* @param engine - selected engine.
		* @returns the effective voice; the configured value stays when nothing is
		*   offered, so a caller can still surface it as unavailable.
		*/
		function effectiveVoice(offered, configured, engine) {
			if (configured !== "" && offered.includes(configured)) return configured;
			const preferred = ENGINE_DEFAULT_VOICES[engine];
			if (offered.includes(preferred)) return preferred;
			return offered[0] ?? configured;
		}
		/**
		* Add one model entry that starts as a copy of the `default` entry.
		*
		* An id that already has an entry (or is blank / the reserved `default` key)
		* leaves the map unchanged, so adding twice never overwrites the operator's
		* tuning.
		* @param map - current map.
		* @param model - model id to add.
		* @returns a new map, or the same map when the id cannot be added.
		*/
		function addModelEntry(map, model) {
			const id = model.trim();
			if (id === "" || id === "default" || map.models[id] !== void 0) return map;
			return {
				default: map.default,
				models: {
					...map.models,
					[id]: { ...map.default }
				}
			};
		}
		/**
		* Remove one model entry; the `default` entry is never removable.
		* @param map - current map.
		* @param model - model id to remove.
		* @returns a new map, or the same map when the id is absent or reserved.
		*/
		function removeModelEntry(map, model) {
			const id = model.trim();
			if (id === "" || id === "default" || map.models[id] === void 0) return map;
			const models = { ...map.models };
			delete models[id];
			return {
				default: map.default,
				models
			};
		}
		// src/word-timings.ts
		/** Narrow one entry from the wire or from a cache file. */
		function toWordTiming(value) {
			if (value === null || typeof value !== "object") return null;
			const record = value;
			const start = record.start;
			const end = record.end;
			const startChar = record.start_char ?? record.startChar;
			const endChar = record.end_char ?? record.endChar;
			if (typeof start !== "number" || !Number.isFinite(start) || start < 0) return null;
			if (typeof end !== "number" || !Number.isFinite(end) || end <= start) return null;
			if (typeof startChar !== "number" || !Number.isInteger(startChar) || startChar < 0) return null;
			if (typeof endChar !== "number" || !Number.isInteger(endChar) || endChar <= startChar) return null;
			return {
				start,
				end,
				startChar,
				endChar
			};
		}
		/**
		* Parse a cached timings payload.
		* @param value - parsed JSON of a `.words.json` file.
		* @returns the timings, or null when the payload names no words.
		*/
		function parseTakeTimings(value) {
			if (value === null || typeof value !== "object") return null;
			const record = value;
			if (typeof record.text !== "string") return null;
			const length = [...record.text].length;
			const words = [];
			let lastEnd = 0;
			let lastStart = -1;
			for (const item of Array.isArray(record.words) ? record.words : []) {
				const word = toWordTiming(item);
				if (word === null || word.endChar > length) continue;
				if (word.startChar < lastEnd || word.start < lastStart) continue;
				words.push(word);
				lastEnd = word.endChar;
				lastStart = word.start;
			}
			if (words.length === 0) return null;
			const timings = {
				text: record.text,
				words
			};
			if (record.complete === false) timings.complete = false;
			return timings;
		}
		// src/client/api.ts
		/**
		* Browser → Host route calls. The page sends text and receives WAV bytes;
		* stable failure codes arrive as JSON on non-2xx answers.
		* @module dsh-ru-tts/client/api
		*/
		/** A route failure carrying the Host's stable code. */
		var TtsClientError = class extends Error {
			code;
			constructor(code, message) {
				super(message);
				this.code = code;
				this.name = "TtsClientError";
			}
		};
		/** Decode a JSON error body, falling back to the HTTP status. */
		async function failure(response, verb) {
			try {
				const body = await response.json();
				return new TtsClientError(typeof body.error?.code === "string" ? body.error.code : "generic", typeof body.error?.message === "string" ? body.error.message : `${verb} failed with HTTP ${response.status}`);
			} catch {
				return new TtsClientError("generic", `${verb} failed with HTTP ${response.status}`);
			}
		}
		/** Read the engine status mirror without loading the model. */
		async function fetchTtsStatus() {
			const response = await fetch(RU_TTS_STATUS_PATH, {
				method: "GET",
				cache: "no-store"
			});
			if (!response.ok) throw await failure(response, "status");
			return await response.json();
		}
		/** Delete every derived cache file in the active profile. */
		async function clearAudioCache() {
			let response;
			try {
				response = await fetch(RU_TTS_CACHE_CLEAR_PATH, {
					method: "POST",
					cache: "no-store"
				});
			} catch (error) {
				throw new TtsClientError("generic", error instanceof Error ? error.message : String(error));
			}
			if (response.ok) return await response.json();
			throw await failure(response, "cache clear");
		}
		/** Synthesize one text into a WAV blob. */
		async function requestSpeech(request) {
			let response;
			try {
				response = await fetch(RU_TTS_SYNTHESIZE_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(request)
				});
			} catch (error) {
				throw new TtsClientError("generic", error instanceof Error ? error.message : String(error));
			}
			if (response.ok) return await response.blob();
			throw await failure(response, "synthesize");
		}
		/**
		* Open the encoded route. Headers arrive before the synthesis completes, so
		* the first WebM bytes can be appended while the engine keeps working.
		* @param request - text and optional voice override.
		* @param options - abort signal for a replaced or closed take.
		* @returns the response body as a byte stream.
		*/
		async function openOpusSpeech(request, options = {}) {
			let response;
			try {
				response = await fetch(RU_TTS_STREAM_OPUS_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(request),
					cache: "no-store",
					...options.signal === void 0 ? {} : { signal: options.signal }
				});
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") throw new TtsClientError("cancelled", "the stream was cancelled");
				throw new TtsClientError("generic", error instanceof Error ? error.message : String(error));
			}
			if (!response.ok) throw await failure(response, "stream-opus");
			if (response.body === null || typeof ReadableStream === "undefined") throw new TtsClientError("generic", "the stream carried no readable audio body");
			return { chunks: response.body };
		}
		/**
		* Fetch the word timings of the take a request names.
		*
		* The Host answers newline-delimited JSON: partial updates while the take is
		* still synthesizing and a final line with `complete: true`. Each parsed line
		* reaches `onTimings` as it arrives; the last arrived timings are returned.
		* @param request - the same text, voice and model sent to the encoded route.
		* @param onTimings - receives every update in order as it arrives.
		* @returns the timings, or null when the Host has none for that take.
		*/
		async function requestWordTimings(request, onTimings) {
			let response;
			try {
				response = await fetch(RU_TTS_WORD_TIMINGS_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(request),
					cache: "no-store"
				});
			} catch (error) {
				throw new TtsClientError("generic", error instanceof Error ? error.message : String(error));
			}
			if (response.status === 204) return null;
			if (!response.ok) throw await failure(response, "word timings");
			const body = response.body;
			if (body === null || body === void 0) try {
				return parseTakeTimings(await response.json());
			} catch {
				return null;
			}
			const reader = body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			let last = null;
			const accept = (line) => {
				const trimmed = line.trim();
				if (trimmed === "") return;
				let parsed;
				try {
					parsed = parseTakeTimings(JSON.parse(trimmed));
				} catch {
					return;
				}
				if (parsed === null) return;
				last = parsed;
				try {
					onTimings?.(parsed);
				} catch {}
			};
			try {
				for (;;) {
					const next = await reader.read();
					if (next.done) break;
					if (next.value === void 0) continue;
					buffer += decoder.decode(next.value, { stream: true });
					for (;;) {
						const newline = buffer.indexOf("\n");
						if (newline === -1) break;
						accept(buffer.slice(0, newline));
						buffer = buffer.slice(newline + 1);
					}
				}
				buffer += decoder.decode();
				accept(buffer);
			} catch {
				await reader.cancel().catch(() => void 0);
			} finally {
				reader.releaseLock?.();
			}
			return last;
		}
		/** A bundle route failure carrying the Host's stable code. */
		var BundleClientError = class extends Error {
			code;
			constructor(code, message) {
				super(message);
				this.code = code;
				this.name = "BundleClientError";
			}
		};
		/** Read the bundle downloader snapshot. */
		async function fetchBundleStatus() {
			const response = await fetch(RU_TTS_BUNDLE_PATH, {
				method: "GET",
				cache: "no-store"
			});
			if (!response.ok) throw new BundleClientError("generic", `bundle status failed with HTTP ${response.status}`);
			return await response.json();
		}
		/**
		* Start a bundle download with the saved settings.
		* @param component - component to install; the TeraTTSv2 bundle by default when omitted.
		* @param variant - accent variant id, for an accent task.
		*/
		async function startBundleDownload(component = "teratts", variant) {
			let response;
			try {
				response = await fetch(RU_TTS_BUNDLE_PATH, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						component,
						...variant === void 0 ? {} : { variant }
					})
				});
			} catch (error) {
				throw new BundleClientError("generic", error instanceof Error ? error.message : String(error));
			}
			if (response.ok || response.status === 202) return await response.json();
			throw await bundleFailure(response);
		}
		/** Cancel the running bundle download. */
		async function cancelBundleDownload() {
			const response = await fetch(RU_TTS_BUNDLE_PATH, { method: "DELETE" });
			if (!response.ok && response.status !== 204) throw await bundleFailure(response);
		}
		/** Turn a failed bundle response into an error carrying the Host's code. */
		async function bundleFailure(response) {
			let code = "generic";
			let message = `bundle request failed with HTTP ${response.status}`;
			try {
				const body = await response.json();
				if (typeof body.error?.code === "string") code = body.error.code;
				if (typeof body.error?.message === "string") message = body.error.message;
			} catch {}
			return new BundleClientError(code, message);
		}
		// src/client/Expander.tsx
		/**
		* Render one collapsible block.
		* @param props - title, optional hint and body.
		* @returns a native details element with the card's styling hooks.
		*/
		function Expander({ title, hint, children }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("details", {
				className: "ru-tts-expander",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("summary", {
					className: "ru-tts-expanderSummary",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronRightOutlineRegular, {
						className: "ru-tts-expanderChevron",
						size: 15
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: title })]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "ru-tts-expanderBody",
					children: [hint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-readingHint",
						children: hint
					}), children]
				})]
			});
		}
		// src/client/DictionaryEditor.tsx
		/**
		* Pronunciation-dictionary editor for the Plugins-page configuration card.
		*
		* The settings primitive renders text and number fields only, so the entry
		* list is a JSON string the card stores as one text field and this component
		* owns the structured editing. Every mutation serializes valid entries back
		* into that field, which keeps the normal settings save path untouched.
		*
		* Validation mirrors RuVox's dictionary rules (`src/dictionary.ts`), and an
		* invalid entry never reaches the field, so a save cannot store one.
		* @module dsh-ru-tts/client/DictionaryEditor
		*/
		/** Locale key explaining one validation code. */
		const ERROR_KEYS = {
			"from-invalid": "dictionaryFromInvalid",
			"to-empty": "dictionaryToEmpty",
			"to-long": "dictionaryToLong",
			"stress-invalid": "dictionaryStressInvalid",
			"forms-latin-only": "dictionaryFormsLatinOnly",
			"form-invalid": "dictionaryFormInvalid",
			"form-duplicate": "dictionaryFormDuplicate",
			"form-collision": "dictionaryFormCollision",
			"from-duplicate": "dictionaryFromDuplicate"
		};
		/** An empty draft. */
		const EMPTY_DRAFT = {
			editing: null,
			from: "",
			to: "",
			forms: ""
		};
		/** Split the comma-separated forms input into entries. */
		function splitForms(text) {
			return text.split(",").map((form) => form.trim()).filter((form) => form !== "");
		}
		/** Render one issue with the copy for its code. */
		function issueText(issue, t) {
			return t(ERROR_KEYS[issue.code]);
		}
		/**
		* Render the editable dictionary list and its add/edit form.
		* @param props - staged value, disabled flag, change sink and locale lookup.
		* @returns the section the configuration card renders.
		*/
		function DictionaryEditor({ value, disabled, onChange, t }) {
			const [draft, setDraft] = (0, react.useState)(EMPTY_DRAFT);
			const [errors, setErrors] = (0, react.useState)([]);
			const decoded = decodeDictionaryConfig(value);
			const entries = decoded.entries;
			const storedIssues = dictionaryIssues(entries);
			/** Start editing one stored entry. */
			const startEdit = (index) => {
				const entry = entries[index];
				if (entry === void 0) return;
				setErrors([]);
				setDraft({
					editing: index,
					from: entry.from,
					to: entry.to,
					forms: entryForms(entry).join(", ")
				});
			};
			/** Remove one stored entry. */
			const remove = (index) => {
				const next = entries.filter((_, current) => current !== index);
				setErrors([]);
				setDraft(EMPTY_DRAFT);
				onChange(serializeDictionary(next));
			};
			/** Validate the draft against the stored entries and stage it. */
			const submit = () => {
				const candidate = {
					from: draft.from.trim(),
					to: draft.to.trim(),
					forms: splitForms(draft.forms)
				};
				const list = draft.editing === null ? [...entries, candidate] : entries.map((entry, index) => index === draft.editing ? candidate : entry);
				const index = draft.editing ?? entries.length;
				const issues = dictionaryIssues(list).filter((issue) => issue.entry === index);
				if (issues.length > 0) {
					setErrors(issues);
					return;
				}
				setErrors([]);
				setDraft(EMPTY_DRAFT);
				onChange(serializeDictionary(list));
			};
			/** Discard the draft and its errors. */
			const cancel = () => {
				setErrors([]);
				setDraft(EMPTY_DRAFT);
			};
			/** Update the draft and clear errors from the previous submit. */
			const updateDraft = (patch) => {
				setErrors([]);
				setDraft((current) => ({
					...current,
					...patch
				}));
			};
			const draftIssue = (field) => errors.find((issue) => issue.field === field);
			const fromIssue = draftIssue("from");
			const toIssue = draftIssue("to");
			const formsIssue = draftIssue("forms");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Expander, {
				title: t("dictionarySection"),
				hint: t("dictionaryHint"),
				children: [
					decoded.malformed ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-fieldError",
						role: "status",
						children: t("dictionaryInvalidStored")
					}) : null,
					!decoded.malformed && decoded.dropped > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-fieldError",
						role: "status",
						children: t("dictionaryDropped")
					}) : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "ru-tts-dictionaryForm",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "ru-tts-readingField",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-readingLabel",
										children: t("dictionaryFrom")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: "ru-tts-dictionaryInput",
										value: draft.from,
										disabled,
										spellCheck: false,
										onChange: (event) => {
											updateDraft({ from: event.currentTarget.value });
										}
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-readingHint",
										children: t("dictionaryFromHint")
									}),
									fromIssue === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-fieldError",
										children: issueText(fromIssue, t)
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "ru-tts-readingField",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-readingLabel",
										children: t("dictionaryTo")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: "ru-tts-dictionaryInput",
										value: draft.to,
										disabled,
										spellCheck: false,
										onChange: (event) => {
											updateDraft({ to: event.currentTarget.value });
										}
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-readingHint",
										children: t("dictionaryToHint")
									}),
									toIssue === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-fieldError",
										children: issueText(toIssue, t)
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "ru-tts-readingField",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-readingLabel",
										children: t("dictionaryForms")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: "ru-tts-dictionaryInput",
										value: draft.forms,
										disabled,
										spellCheck: false,
										onChange: (event) => {
											updateDraft({ forms: event.currentTarget.value });
										}
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-readingHint",
										children: t("dictionaryFormsHint")
									}),
									formsIssue === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-fieldError",
										children: issueText(formsIssue, t)
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "ru-tts-dictionaryActions",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "ru-tts-bundleButton",
									disabled,
									onClick: submit,
									children: draft.editing === null ? t("dictionaryAdd") : t("dictionarySave")
								}), draft.editing === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "ru-tts-bundleButton",
									disabled,
									onClick: cancel,
									children: t("dictionaryCancel")
								})]
							})
						]
					}),
					entries.length === 0 ? decoded.malformed ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-bundleMeta",
						children: t("dictionaryEmpty")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "ru-tts-dictionaryTable",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "ru-tts-dictionaryTableHead",
							"aria-hidden": "true",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("dictionaryFrom") }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("dictionaryTo") }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("dictionaryForms") }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {})
							]
						}), entries.map((entry, index) => {
							const issue = storedIssues.find((stored) => stored.entry === index);
							const forms = entryForms(entry);
							return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "ru-tts-dictionaryRow",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-dictionaryFrom",
										children: entry.from
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-dictionaryTo",
										children: entry.to
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "ru-tts-dictionaryForms",
										children: forms.length === 0 ? "" : forms.join(", ")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "ru-tts-dictionaryRowActions",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "ru-tts-iconButton",
											"aria-label": `${t("dictionaryEdit")}: ${entry.from}`,
											title: t("dictionaryEdit"),
											disabled,
											onClick: () => {
												startEdit(index);
											},
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconEditOutlineRegular, { size: 14 })
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "ru-tts-iconButton ru-tts-iconButtonDanger",
											"aria-label": `${t("dictionaryDelete")}: ${entry.from}`,
											title: t("dictionaryDelete"),
											disabled,
											onClick: () => {
												remove(index);
											},
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCloseFillRegular, { size: 14 })
										})]
									}),
									issue === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: "ru-tts-fieldError",
										children: issueText(issue, t)
									})
								]
							}, `${entry.from}-${String(index)}`);
						})]
					})
				]
			});
		}
		// src/client/word-highlight.ts
		/** Registry name of the one highlight this plugin paints. */
		const HIGHLIGHT_NAME = "ru-tts-current-word";
		/** Row selector the speak overlay already depends on. */
		const ROW_SELECTOR$1 = "[data-chat-flow-kind=\"assistant-step\"]";
		/** Plugin-owned controls that never carry spoken words. */
		const SKIP_SELECTOR = ".ru-tts-root, .ru-tts-answerOverlay, button, [aria-hidden=\"true\"]";
		/** Elements that start a new text block, so adjacent blocks never fuse words. */
		const BLOCK_TAGS = /* @__PURE__ */ new Set([
			"ADDRESS",
			"ARTICLE",
			"ASIDE",
			"BLOCKQUOTE",
			"DD",
			"DIV",
			"DL",
			"DT",
			"FIELDSET",
			"FIGCAPTION",
			"FIGURE",
			"FOOTER",
			"H1",
			"H2",
			"H3",
			"H4",
			"H5",
			"H6",
			"HEADER",
			"LI",
			"MAIN",
			"NAV",
			"OL",
			"P",
			"PRE",
			"SECTION",
			"TABLE",
			"TBODY",
			"TD",
			"TFOOT",
			"TH",
			"THEAD",
			"TR",
			"UL"
		]);
		/** Fraction of the spoken tokens that must align before anything is painted. */
		const MIN_ALIGNMENT = .5;
		/**
		* Ceiling on the alignment's quadratic step; a larger row skips alignment and
		* stays unpainted while a word is selected.
		*/
		const ALIGNMENT_BUDGET = 9e6;
		/** Resolve `CSS.highlights` on a platform that has one. */
		function resolveRegistry() {
			const registry = globalThis.CSS?.highlights;
			if (registry === void 0 || registry === null || typeof registry !== "object") return null;
			const candidate = registry;
			return typeof candidate.set === "function" && typeof candidate.delete === "function" ? candidate : null;
		}
		/** Build one browser `Highlight` around a range. */
		function createBrowserHighlight(range) {
			const ctor = globalThis.Highlight;
			return ctor === void 0 ? null : new ctor(range);
		}
		/**
		* @returns whether this browser can paint without touching the answer DOM.
		*
		* The constructor must be callable: WebKitGTK gates the registry before the
		* `Highlight` constructor exists, and calling `new Highlight(...)` there would
		* throw instead of reporting the platform as unable to paint.
		*/
		function supportsHighlight() {
			return resolveRegistry() !== null && typeof globalThis.Highlight === "function";
		}
		/** @returns the number of Unicode codepoints in a string. */
		function codepointLength(text) {
			let count = 0;
			for (const _char of text) count += 1;
			return count;
		}
		/** Strip punctuation, symbols, spaces and case so Markdown artifacts do not block a match. */
		function normalizeToken(text) {
			return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
		}
		/**
		* Split text into whitespace-delimited tokens with codepoint ranges.
		* @param text - rendered or spoken text.
		* @returns the tokens in reading order.
		*/
		function tokenize(text) {
			const tokens = [];
			let current = "";
			let start = 0;
			let position = 0;
			for (const char of text) {
				if (/\s/u.test(char)) {
					if (current !== "") tokens.push({
						text: current,
						start,
						end: position
					});
					current = "";
				} else {
					if (current === "") start = position;
					current += char;
				}
				position += 1;
			}
			if (current !== "") tokens.push({
				text: current,
				start,
				end: position
			});
			return tokens;
		}
		/**
		* Rebuild the spoken tokens and keep the timed word behind each one.
		* @param timings - the take's timings.
		* @returns the visible tokens and their indices in `timings.words`.
		*/
		function spokenWordTokens(timings) {
			const chars = [...timings.text];
			const tokens = [];
			const origins = [];
			for (const [origin, word] of timings.words.entries()) {
				const start = Math.max(0, Math.min(chars.length, word.startChar));
				const end = Math.max(start, Math.min(chars.length, word.endChar));
				const text = chars.slice(start, end).join("").trim();
				if (text !== "") {
					tokens.push({
						text,
						start,
						end
					});
					origins.push(origin);
				}
			}
			return {
				tokens,
				origins
			};
		}
		/**
		* Align spoken tokens to rendered tokens with a monotonic global match.
		*
		* Speech preparation drops whole rendered regions — a table in announce mode
		* becomes one note, a code fence in brief mode does, a link loses its target —
		* so the sequences differ by long runs that only one side carries. A fixed
		* lookahead cannot cross such a run: the cursor strands before it and every
		* later word is dropped. The alignment is therefore the longest common
		* subsequence of the normalized tokens. It skips runs that only one side has,
		* in either direction, keeps the reading order, and still drops a token with
		* no counterpart instead of guessing.
		*
		* Only tokens present on both sides can join that subsequence, so both
		* sequences are filtered to the shared vocabulary first: the quadratic step
		* then scales with the text that can align, not with omitted markup.
		* @param spoken - tokens of the take's text.
		* @param rendered - tokens of the rendered answer.
		* @returns one rendered index per spoken token, null when it was dropped.
		*/
		function alignTokens(spoken, rendered) {
			const aligned = spoken.map(() => null);
			const spokenKeys = spoken.map((token) => normalizeToken(token.text));
			const renderedKeys = rendered.map((token) => normalizeToken(token.text));
			const spokenVocabulary = new Set(spokenKeys.filter((key) => key !== ""));
			const renderedVocabulary = new Set(renderedKeys.filter((key) => key !== ""));
			const ids = /* @__PURE__ */ new Map();
			const idOf = (key) => {
				const known = ids.get(key);
				if (known !== void 0) return known;
				const next = ids.size;
				ids.set(key, next);
				return next;
			};
			const spokenOrigins = [];
			const spokenIds = [];
			const renderedOrigins = [];
			const renderedIds = [];
			for (let index = 0; index < spokenKeys.length; index += 1) {
				const key = spokenKeys[index];
				if (key === "" || !renderedVocabulary.has(key)) continue;
				spokenOrigins.push(index);
				spokenIds.push(idOf(key));
			}
			for (let index = 0; index < renderedKeys.length; index += 1) {
				const key = renderedKeys[index];
				if (key === "" || !spokenVocabulary.has(key)) continue;
				renderedOrigins.push(index);
				renderedIds.push(idOf(key));
			}
			if (spokenIds.length === 0 || renderedIds.length === 0) return aligned;
			if (spokenIds.length * renderedIds.length > ALIGNMENT_BUDGET) return aligned;
			const pairs = [];
			appendCommonSubsequence(Int32Array.from(spokenIds), 0, spokenIds.length, Int32Array.from(renderedIds), 0, renderedIds.length, pairs);
			for (const [spokenIndex, renderedIndex] of pairs) {
				const origin = spokenOrigins[spokenIndex];
				aligned[origin] = renderedOrigins[renderedIndex];
			}
			return aligned;
		}
		/**
		* Append the longest common subsequence of two id sequences to `pairs`.
		*
		* Hirschberg's divide and conquer: split the left sequence in half, find the
		* split of the right one that keeps both halves optimal, then recurse. Only
		* two score rows per level stay alive, so the memory is linear in the right
		* sequence instead of a full matrix.
		*/
		function appendCommonSubsequence(left, leftStart, leftEnd, right, rightStart, rightEnd, pairs) {
			if (leftStart >= leftEnd || rightStart >= rightEnd) return;
			if (leftEnd - leftStart === 1) {
				const id = left[leftStart];
				for (let index = rightStart; index < rightEnd; index += 1) if (right[index] === id) {
					pairs.push([leftStart, index]);
					return;
				}
				return;
			}
			const middle = leftStart + leftEnd >> 1;
			const split = bestSplit(left, leftStart, middle, leftEnd, right, rightStart, rightEnd);
			appendCommonSubsequence(left, leftStart, middle, right, rightStart, split, pairs);
			appendCommonSubsequence(left, middle, leftEnd, right, split, rightEnd, pairs);
		}
		/**
		* Find the right-sequence split that keeps both halves of the left one optimal.
		* @returns the split position as an absolute index into `right`.
		*/
		function bestSplit(left, leftStart, middle, leftEnd, right, rightStart, rightEnd) {
			const width = rightEnd - rightStart;
			let previous = new Uint32Array(width + 1);
			let current = new Uint32Array(width + 1);
			for (let index = leftStart; index < middle; index += 1) {
				const id = left[index];
				for (let offset = 0; offset < width; offset += 1) current[offset + 1] = right[rightStart + offset] === id ? previous[offset] + 1 : Math.max(previous[offset + 1], current[offset]);
				const swap = previous;
				previous = current;
				current = swap;
			}
			const forward = previous;
			previous = new Uint32Array(width + 1);
			current = new Uint32Array(width + 1);
			for (let index = leftEnd - 1; index >= middle; index -= 1) {
				const id = left[index];
				for (let offset = width - 1; offset >= 0; offset -= 1) current[offset] = right[rightStart + offset] === id ? previous[offset + 1] + 1 : Math.max(previous[offset], current[offset + 1]);
				const swap = previous;
				previous = current;
				current = swap;
			}
			const backward = previous;
			let split = 0;
			let score = -1;
			for (let index = 0; index <= width; index += 1) {
				const total = forward[index] + backward[index];
				if (total > score) {
					score = total;
					split = index;
				}
			}
			return rightStart + split;
		}
		/**
		* Accept an alignment only when it covers enough of the spoken tokens.
		* @param spoken - tokens of the take's text.
		* @param aligned - output of {@link alignTokens}.
		* @returns the alignment, or null when the answer must not highlight.
		*/
		function acceptAlignment(spoken, aligned) {
			if (spoken.length === 0) return null;
			return aligned.filter((value) => value !== null).length / spoken.length >= MIN_ALIGNMENT ? [...aligned] : null;
		}
		/**
		* Resolve the word at a playback position.
		* @param words - sorted, non-overlapping timings.
		* @param position - media position in seconds.
		* @returns the word index: 0 before the first word's start, or -1 for an
		*   empty list, a negative/unknown position or a position past the last word.
		*/
		function activeWord(words, position) {
			if (words.length === 0 || !Number.isFinite(position) || position < 0) return -1;
			if (position < (words[0]?.start ?? 0)) return 0;
			let low = 0;
			let high = words.length - 1;
			while (low < high) {
				const middle = low + high + 1 >> 1;
				if ((words[middle]?.start ?? 0) <= position) low = middle;
				else high = middle - 1;
			}
			const word = words[low];
			if (word === void 0) return -1;
			if (position < word.end) return low;
			return low + 1 < words.length ? low + 1 : -1;
		}
		/** @returns the nearest block ancestor of a node, or null inside inline markup. */
		function blockOwner(node) {
			let element = node.parentElement;
			while (element !== null) {
				if (BLOCK_TAGS.has(element.tagName)) return element;
				element = element.parentElement;
			}
			return null;
		}
		/** @returns whether the element is actually rendered, not folded or hidden. */
		function hasLayout(element) {
			const candidate = element;
			if (typeof candidate.checkVisibility === "function") return candidate.checkVisibility();
			return element.getClientRects().length > 0;
		}
		/** @returns whether the element belongs to the plugin rather than the answer. */
		function isSkipped(element) {
			return element.closest(SKIP_SELECTOR) !== null;
		}
		/**
		* Build the codepoint index of one rendered answer row.
		*
		* Block boundaries become one separator, inline boundaries none, so a word
		* split by `**cur**rent` stays one token while two paragraphs never fuse.
		* @param root - the answer row (or a subtree of it).
		* @returns tokens plus the segment map used to build ranges.
		*/
		function buildRenderedIndex(root) {
			const segments = [];
			let text = "";
			let length = 0;
			let lastBlock = null;
			let started = false;
			const separator = () => {
				if (!started || text.endsWith("\n")) return;
				text += "\n";
				length += 1;
			};
			const visit = (node) => {
				if (node.nodeType === Node.TEXT_NODE) {
					const textNode = node;
					const parent = textNode.parentElement;
					if (textNode.data === "" || parent === null || isSkipped(parent) || !hasLayout(parent)) return;
					const block = blockOwner(textNode);
					if (started && block !== lastBlock) separator();
					lastBlock = block;
					started = true;
					segments.push({
						node: textNode,
						start: length,
						end: length + codepointLength(textNode.data)
					});
					text += textNode.data;
					length += codepointLength(textNode.data);
					return;
				}
				if (node.nodeType !== Node.ELEMENT_NODE) return;
				const element = node;
				if (element.tagName === "BR") {
					separator();
					return;
				}
				if (isSkipped(element)) return;
				for (const child of Array.from(element.childNodes)) visit(child);
			};
			visit(root);
			return {
				tokens: tokenize(text),
				segments,
				length
			};
		}
		/** @returns the UTF-16 offset of a codepoint offset inside one text node. */
		function codeUnitOffset(text, codepoints) {
			if (codepoints <= 0) return 0;
			let seen = 0;
			let units = 0;
			for (const char of text) {
				if (seen >= codepoints) break;
				seen += 1;
				units += char.length;
			}
			return units;
		}
		/**
		* Resolve one codepoint offset to a text node and a UTF-16 offset.
		*
		* A token boundary can be the end of one segment and the start of the next
		* (`**cur**rent`). `edge` picks which side a boundary belongs to, so the start
		* of a token lands in the node that actually holds the first character.
		* @param index - rendered index of the row.
		* @param offset - codepoint offset in the indexed text.
		* @param edge - whether this is a range start or a range end.
		* @returns the position, or null when the offset is outside the index.
		*/
		function locateOffset(index, offset, edge = "start") {
			if (offset < 0 || offset > index.length) return null;
			for (const segment of index.segments) {
				if (offset < segment.start) continue;
				if (edge === "start" ? offset >= segment.end : offset > segment.end) continue;
				return {
					node: segment.node,
					offset: codeUnitOffset(segment.node.data, offset - segment.start)
				};
			}
			return null;
		}
		/**
		* Build the DOM range that covers one token, across element splits.
		* @param index - rendered index of the row.
		* @param token - the rendered token to paint.
		* @returns the range, or null when the nodes cannot host it.
		*/
		function rangeForToken(index, token) {
			const start = locateOffset(index, token.start);
			const end = locateOffset(index, token.end, "end");
			if (start === null || end === null) return null;
			const range = document.createRange();
			try {
				range.setStart(start.node, start.offset);
				range.setEnd(end.node, end.offset);
			} catch {
				return null;
			}
			return range;
		}
		/** @returns the platform frame scheduler, or null when unavailable. */
		function defaultRequestFrame() {
			const raf = globalThis.requestAnimationFrame;
			return raf === void 0 ? null : (callback) => raf.call(globalThis, callback);
		}
		/** @returns the platform frame canceller, or null when unavailable. */
		function defaultCancelFrame() {
			const cancel = globalThis.cancelAnimationFrame;
			return cancel === void 0 ? null : (handle) => cancel.call(globalThis, handle);
		}
		/**
		* Paint the current word of one take.
		*
		* The controller never triggers a React render and never writes into the
		* answer: a frame reads the position, compares the resolved word with the
		* painted one and only then replaces the registry entry.
		*/
		var WordHighlighter = class {
			source;
			env;
			enabled = false;
			frame = null;
			index = null;
			indexRow = null;
			alignment = null;
			/** Whether the alignment must be recomputed from the current timings. */
			alignmentDirty = true;
			painted = null;
			range = null;
			/** Registry entry built around {@link range}; moved, never replaced. */
			highlight = null;
			/**
			* @param source - row, media position and timings of the active take.
			* @param env - browser surface overrides for tests.
			*/
			constructor(source, env = {}) {
				this.source = source;
				this.env = env;
			}
			/** Set the latch; turning it off stops the loop and clears the paint. */
			setEnabled(enabled) {
				if (this.enabled === enabled) {
					if (enabled) this.paint();
					return;
				}
				this.enabled = enabled;
				if (!enabled) {
					this.stop();
					this.clear();
					return;
				}
				this.alignmentDirty = true;
				this.paint();
				this.schedule();
			}
			/** Re-read the source after timings arrive or the row changed. */
			refresh() {
				if (!this.enabled) return;
				this.alignmentDirty = true;
				this.paint();
				this.schedule();
			}
			/**
			* Delete the registry entry; safe to call at any time and any number of times.
			*
			* Nothing painted means nothing to delete: the latch may sit on while the
			* answer row is not mounted, and a frame must not churn the registry then.
			* Collapsing first is load-bearing on WebKit: `delete()` alone can leave the
			* painted pixels of the old word behind (WebKit bug 305649).
			*/
			clear() {
				if (this.range === null) return;
				this.range.collapse(true);
				this.painted = null;
				this.range = null;
				this.highlight = null;
				this.registry()?.delete(HIGHLIGHT_NAME);
			}
			/** Diagnostic probe for tests: @returns whether a word is painted right now. */
			hasPaint() {
				return this.range !== null;
			}
			/** Stop the loop and delete the paint when the take closes or the plugin unloads. */
			dispose() {
				this.enabled = false;
				this.stop();
				this.clear();
				this.index = null;
				this.indexRow = null;
				this.alignment = null;
				this.alignmentDirty = true;
			}
			/**
			* Scroll once to the painted word, or to the answer row when nothing is painted.
			* An already visible word stays put (`block: 'nearest'`); activation runs
			* once, not per frame.
			*/
			scrollToCurrent() {
				const range = this.range;
				if (range !== null && typeof range.getBoundingClientRect === "function") {
					const rect = range.getBoundingClientRect();
					if (rect.width !== 0 || rect.height !== 0) {
						const viewport = typeof window === "undefined" ? 0 : window.innerHeight;
						if (rect.top < 0 || rect.bottom > viewport) range.startContainer.parentElement?.scrollIntoView?.({
							block: "nearest",
							behavior: "smooth"
						});
						return true;
					}
				}
				const target = range !== null && range.startContainer.isConnected ? range.startContainer.parentElement : this.source.row();
				if (target === null) return false;
				target.scrollIntoView?.({
					block: "center",
					behavior: "smooth"
				});
				return true;
			}
			/** @returns the text the registry currently paints, for tests and diagnostics. */
			paintedText() {
				return this.range === null ? null : this.range.toString();
			}
			registry() {
				return this.env.registry === void 0 ? resolveRegistry() : this.env.registry;
			}
			buildHighlight(range) {
				const factory = this.env.createHighlight === void 0 ? createBrowserHighlight : this.env.createHighlight;
				return factory === null ? null : factory(range);
			}
			schedule() {
				if (!this.enabled || this.frame !== null) return;
				const request = this.env.requestFrame === void 0 ? defaultRequestFrame() : this.env.requestFrame;
				if (request === null) return;
				this.frame = request(() => {
					this.frame = null;
					this.tick();
				});
			}
			stop() {
				if (this.frame === null) return;
				(this.env.cancelFrame === void 0 ? defaultCancelFrame() : this.env.cancelFrame)?.(this.frame);
				this.frame = null;
			}
			tick() {
				if (!this.enabled) {
					this.clear();
					return;
				}
				this.paint();
				this.schedule();
			}
			/** Resolve the active word and replace the registry entry when it moved. */
			paint() {
				const row = this.source.row();
				if (row === null) {
					this.clear();
					return;
				}
				if (this.index === null || this.indexRow !== row || !this.attached()) this.rebuild(row);
				if (this.alignmentDirty) {
					this.alignment = this.index === null ? null : this.computeAlignment(this.index);
					this.alignmentDirty = false;
				}
				const index = this.index;
				if (index === null || index.tokens.length === 0) {
					this.clear();
					return;
				}
				const timings = this.source.timings();
				const position = this.source.position();
				const word = timings === null ? -1 : activeWord(timings.words, position);
				const lastWord = timings === null ? void 0 : timings.words[timings.words.length - 1];
				const wordIndex = timings !== null && timings.complete === false && word < 0 && Number.isFinite(position) && position >= 0 && lastWord !== void 0 && position >= lastWord.start ? timings.words.length - 1 : word;
				const beforeFirst = timings !== null && Number.isFinite(position) && position < (timings.words[0]?.start ?? 0);
				const selected = wordIndex >= 0 && !beforeFirst;
				const rendered = (selected && this.alignment !== null ? this.alignment[wordIndex] : null) ?? (selected ? null : 0);
				if (rendered === null) {
					this.clear();
					return;
				}
				const token = index.tokens[rendered];
				if (token === void 0) {
					this.clear();
					return;
				}
				const registry = this.registry();
				if (registry === null) {
					this.clear();
					return;
				}
				const owns = registry.get === void 0 || registry.get("ru-tts-current-word") === this.highlight;
				if (this.painted === rendered && this.range !== null && this.attached() && owns) return;
				const next = rangeForToken(index, token);
				if (next === null) {
					this.clear();
					return;
				}
				if (this.range === null || this.highlight === null) {
					this.clear();
					const entry = this.buildHighlight(next);
					if (entry === null) return;
					registry.set(HIGHLIGHT_NAME, entry);
					this.range = next;
					this.highlight = entry;
					this.painted = rendered;
					return;
				}
				if (!owns) {
					this.range.collapse(true);
					registry.delete(HIGHLIGHT_NAME);
					registry.set(HIGHLIGHT_NAME, this.highlight);
				}
				this.range.setStart(next.startContainer, next.startOffset);
				this.range.setEnd(next.endContainer, next.endOffset);
				this.painted = rendered;
			}
			/** @returns whether the painted range still points into the document. */
			attached() {
				return this.range === null || this.range.startContainer.isConnected;
			}
			/** Rebuild the index for a new DOM generation and mark the alignment stale. */
			rebuild(row) {
				this.clear();
				this.index = buildRenderedIndex(row);
				this.indexRow = row;
				this.alignmentDirty = true;
			}
			/** @returns the spoken-to-rendered alignment, or null until timings arrive. */
			computeAlignment(index) {
				const timings = this.source.timings();
				if (timings === null || timings.words.length === 0) return null;
				const { tokens, origins } = spokenWordTokens(timings);
				const compact = acceptAlignment(tokens, alignTokens(tokens, index.tokens));
				if (compact === null) return null;
				const aligned = timings.words.map(() => null);
				for (let position = 0; position < compact.length; position += 1) aligned[origins[position]] = compact[position];
				return aligned;
			}
		};
		/** @returns the visible answer row that carries one message identity. */
		function visibleAnswerRow(messageId) {
			const holders = document.querySelectorAll(`[data-ru-tts-message="${CSS.escape(messageId)}"]`);
			for (const holder of holders) {
				const row = holder.closest(ROW_SELECTOR$1);
				if (row !== null && row.getClientRects().length > 0) return row;
			}
			return null;
		}
		/** Delete a paint left behind by a previous bundle instance. */
		function clearHighlightPaint() {
			resolveRegistry()?.delete(HIGHLIGHT_NAME);
		}
		// src/client/player-prefs.ts
		/**
		* Browser-local playback preferences shared by every player on the page.
		*
		* Speed, volume and the current-word highlight are matters of taste, not engine
		* settings: one external store keeps them in step and best-effort `localStorage`
		* keeps them across reloads. A blocked storage only removes persistence, not the
		* controls.
		* @module dsh-ru-tts/client/player-prefs
		*/
		/** Slowest accepted playback rate. */
		const MIN_RATE = .2;
		/** Step of the rate control and its wheel adjustment. */
		const RATE_STEP = .1;
		const RATE_KEY = "ru-tts.rate";
		const VOLUME_KEY = "ru-tts.volume";
		const HIGHLIGHT_KEY = "ru-tts.highlight";
		/**
		* Apply the shared speed and gain to one media element.
		*
		* A media element resets `playbackRate` to `defaultPlaybackRate` whenever a
		* source is assigned, so both fields are written together.
		* @param target - a media element, or a test double with the same fields.
		* @param prefs - shared playback preferences.
		*/
		function applyPlaybackPrefs(target, prefs) {
			const rate = clampRate(prefs.rate);
			target.volume = clampVolume(prefs.volume);
			target.defaultPlaybackRate = rate;
			target.playbackRate = rate;
		}
		/** @returns a rate on the 0.1 grid within the accepted range. */
		function clampRate(value) {
			if (!Number.isFinite(value)) return 1;
			return Math.round(Math.min(3, Math.max(MIN_RATE, value)) * 10) / 10;
		}
		/** @returns a gain in [0, 1]. */
		function clampVolume(value) {
			if (!Number.isFinite(value)) return 1;
			return Math.min(1, Math.max(0, value));
		}
		/** Step of the volume control and its wheel adjustment. */
		const VOLUME_STEP = .05;
		/** @param value - current setting; @param direction - wheel up (+1) or down (-1). */
		function stepRate(value, direction) {
			return clampRate(value + direction * RATE_STEP);
		}
		/** @param value - current gain; @param direction - wheel up (+1) or down (-1). */
		function stepVolume(value, direction) {
			return clampVolume(Math.round((value + direction * VOLUME_STEP) * 100) / 100);
		}
		/**
		* Wheel adjustment must be a non-passive native listener: React's delegated
		* `wheel` handler is passive, so `preventDefault()` there cannot stop the chat
		* from scrolling under the control the operator is adjusting.
		* @returns a disposer that detaches the exact same listener.
		*/
		function bindWheelAdjust(target, onStep) {
			const onWheel = (event) => {
				event.preventDefault();
				onStep(event.deltaY < 0 ? 1 : -1);
			};
			target.addEventListener("wheel", onWheel, { passive: false });
			return () => {
				target.removeEventListener("wheel", onWheel);
			};
		}
		function load(key, fallback) {
			try {
				const raw = localStorage.getItem(key);
				const value = raw === null ? NaN : Number(raw);
				return Number.isFinite(value) ? value : fallback;
			} catch {
				return fallback;
			}
		}
		function save(key, value) {
			try {
				localStorage.setItem(key, String(value));
			} catch {}
		}
		function loadFlag(key) {
			try {
				return localStorage.getItem(key) === "true";
			} catch {
				return false;
			}
		}
		let current = {
			rate: clampRate(load(RATE_KEY, 1)),
			volume: clampVolume(load(VOLUME_KEY, 1)),
			highlight: loadFlag(HIGHLIGHT_KEY)
		};
		const listeners = /* @__PURE__ */ new Set();
		/** @param value - requested rate; clamped to the accepted range. */
		function setRate(value) {
			const rate = clampRate(value);
			if (rate === current.rate) return;
			current = {
				...current,
				rate
			};
			save(RATE_KEY, rate);
			for (const listener of listeners) listener();
		}
		/** @param value - requested volume; clamped to [0, 1]. */
		function setVolume(value) {
			const volume = clampVolume(value);
			if (volume === current.volume) return;
			current = {
				...current,
				volume
			};
			save(VOLUME_KEY, volume);
			for (const listener of listeners) listener();
		}
		/** @param value - whether the current-word highlight is on for every take. */
		function setHighlightPref(value) {
			if (value === current.highlight) return;
			current = {
				...current,
				highlight: value
			};
			save(HIGHLIGHT_KEY, value);
			for (const listener of listeners) listener();
		}
		/** @returns the current snapshot (stable identity between changes). */
		function snapshot() {
			return current;
		}
		/** @returns the shared preferences without a React subscription. */
		function readPlayerPrefs() {
			return current;
		}
		function subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		}
		/** Read the shared preferences and their setters from a component. */
		function usePlayerPrefs() {
			const prefs = (0, react.useSyncExternalStore)(subscribe, snapshot, snapshot);
			const changeRate = (0, react.useCallback)((value) => {
				setRate(value);
			}, []);
			const changeVolume = (0, react.useCallback)((value) => {
				setVolume(value);
			}, []);
			return {
				rate: prefs.rate,
				volume: prefs.volume,
				highlight: prefs.highlight,
				setRate: changeRate,
				setVolume: changeVolume
			};
		}
		// src/client/playback.ts
		/**
		* One playback slot for the page. The dock, the audition and any other audio
		* surface claim it before advancing, so two takes never sound at once.
		* @module dsh-ru-tts/client/playback
		*/
		/** Pause callback of the player that currently owns the slot. */
		let active = null;
		/**
		* Take the slot, pausing whoever held it.
		* @param pause - pauses the claiming player.
		*/
		function claimPlayback(pause) {
			const previous = active;
			active = pause;
			if (previous !== null && previous !== pause) previous();
		}
		/**
		* Release the slot if this player still owns it.
		* @param pause - the same callback used to claim.
		*/
		function releasePlayback(pause) {
			if (active === pause) active = null;
		}
		// src/client/speech-player.ts
		/** Media type the Host's encoder produces. */
		const OPUS_MIME = "audio/webm; codecs=opus";
		/**
		* Clamp a seek request to audio that exists.
		* @param requested - target in seconds.
		* @param buffered - buffered end while the take is live.
		* @param duration - final duration after the stream ends, or null while live.
		* @returns a target inside the playable audio.
		*/
		function clampSeek(requested, buffered, duration) {
			const available = duration ?? buffered;
			if (!Number.isFinite(requested) || !Number.isFinite(available) || available <= 0) return 0;
			return Math.min(Math.max(0, requested), Math.max(0, available - .05));
		}
		/** Rough length used only while the track is still growing. */
		function estimateSpeechDuration(text) {
			const chars = text.trim().length;
			if (chars === 0) return 0;
			return Math.max(2, Math.round(chars / 12 * 10) / 10);
		}
		/** Build a snapshot from a media element and the player's known extents. */
		function stateOf(audio, status, buffered, liveDuration, finalDuration, error, errorCode) {
			const duration = finalDuration ?? Math.max(buffered, liveDuration);
			return {
				status,
				playing: !audio.paused && !audio.ended && status !== "error",
				ended: status === "ended",
				currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
				duration: Math.max(0, duration),
				buffered: Math.max(0, buffered),
				buffering: status === "playing" && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
				error,
				errorCode
			};
		}
		/** One MSE-backed take; the session owns at most a handful of these. */
		var SpeechPlayer = class {
			audio;
			options;
			abort = new AbortController();
			objectUrl = null;
			mediaSource = null;
			sourceBuffer = null;
			buffered = 0;
			expected = 0;
			finalDuration = null;
			status = "loading";
			rate = 1;
			error = null;
			errorCode = null;
			playIntent = true;
			started = false;
			complete = false;
			closed = false;
			/** @param options - state sink, initial preferences and test factories. */
			constructor(options) {
				this.options = options;
				this.audio = (options.createAudio ?? (() => new Audio()))();
				this.audio.volume = clampVolume(options.volume ?? 1);
				this.audio.muted = options.muted === true;
				this.setRate(options.rate ?? 1);
				const pitch = this.audio;
				pitch.preservesPitch = true;
				pitch.mozPreservesPitch = true;
				pitch.webkitPreservesPitch = true;
				this.audio.addEventListener("timeupdate", () => {
					this.refresh();
				});
				this.audio.addEventListener("progress", () => {
					this.refresh();
				});
				this.audio.addEventListener("waiting", () => {
					this.refresh();
				});
				this.audio.addEventListener("seeked", () => {
					this.refresh();
				});
				this.audio.addEventListener("playing", () => {
					if (this.status !== "error") this.status = "playing";
					this.refresh();
				});
				this.audio.addEventListener("pause", () => {
					if (this.status !== "ended" && this.status !== "error") this.status = "paused";
					this.refresh();
				});
				this.audio.addEventListener("ended", () => {
					this.status = "ended";
					this.refresh();
				});
				this.audio.addEventListener("error", () => {
					this.fail("the browser could not decode the speech stream", "engine-failed");
				});
			}
			/** @returns the current immutable view. */
			snapshot() {
				return stateOf(this.audio, this.status, this.buffered, this.expected, this.finalDuration, this.error, this.errorCode);
			}
			/** @returns whether the response ended and the element has a final duration. */
			get finished() {
				return this.complete && !this.closed;
			}
			/**
			* Synthesize one answer and append the encoded bytes as they arrive.
			* @param request - text and optional voice override.
			* @returns when the stream and playback have been set up, not when it ends.
			*/
			async start(request) {
				if (this.started) return;
				this.started = true;
				try {
					this.expected = estimateSpeechDuration(request.text);
					await this.openSourceBuffer();
					if (this.closed) return;
					const speech = await openOpusSpeech(request, { signal: this.abort.signal });
					this.fetchTimings(request);
					const reader = speech.chunks.getReader();
					for (;;) {
						const next = await reader.read();
						if (next.done) break;
						if (this.closed) return;
						if (next.value !== void 0 && next.value.length > 0) await this.append(next.value);
					}
					await this.finishStream();
				} catch (error) {
					if (this.closed || error instanceof DOMException && error.name === "AbortError") return;
					const code = error instanceof TtsClientError ? error.code : "generic";
					this.fail(error instanceof Error ? error.message : String(error), code);
				}
			}
			/**
			* Play a finished WAV when the browser cannot use a media source at all.
			* @param blob - complete audio from the one-shot route.
			*/
			async playBlob(blob) {
				if (this.started && this.status !== "error") return;
				this.started = true;
				this.status = "loading";
				this.error = null;
				this.errorCode = null;
				try {
					this.objectUrl = URL.createObjectURL(blob);
					this.audio.src = this.objectUrl;
					this.applyRate();
					await new Promise((resolve) => {
						const onMeta = () => {
							this.audio.removeEventListener("loadedmetadata", onMeta);
							resolve();
						};
						this.audio.addEventListener("loadedmetadata", onMeta);
						this.audio.load();
						setTimeout(resolve, 3e3);
					});
					this.finalDuration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
					this.buffered = this.finalDuration;
					this.expected = this.finalDuration;
					this.complete = true;
					this.playElement();
					this.refresh();
				} catch (error) {
					this.fail(error instanceof Error ? error.message : String(error), "generic");
				}
			}
			/** Pause without dropping the buffered audio. */
			pause() {
				this.playIntent = false;
				this.audio.pause();
				if (this.status === "loading") this.status = "paused";
				this.refresh();
			}
			/** Resume from the current position; a finished take restarts. */
			resume() {
				if (this.audio.ended) this.seek(0);
				this.playIntent = true;
				this.playElement();
			}
			/** Toggle play and pause. */
			toggle() {
				if (this.audio.paused) this.resume();
				else this.pause();
			}
			/** @param seconds - absolute target, clamped to received audio. */
			seek(seconds) {
				const target = clampSeek(seconds, this.bufferedNow(), this.finalDuration);
				try {
					this.audio.currentTime = target;
				} catch {}
				if (this.status === "ended" && target < (this.finalDuration ?? this.buffered)) this.status = "paused";
				this.refresh();
			}
			/** @param rate - new pitch-preserving playback rate. */
			setRate(rate) {
				this.rate = clampRate(rate);
				this.applyRate();
			}
			/** Re-apply the requested rate after the element loads a new source. */
			applyRate() {
				this.audio.defaultPlaybackRate = this.rate;
				this.audio.playbackRate = this.rate;
			}
			/** @param volume - new output gain in [0, 1]. */
			setVolume(volume) {
				this.audio.volume = clampVolume(volume);
			}
			/** @param muted - whether output is muted. */
			setMuted(muted) {
				this.audio.muted = muted;
			}
			/** @returns the media position in seconds; the highlight's only clock. */
			position() {
				return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
			}
			/** Load the take's timings without ever failing the playback it belongs to. */
			async fetchTimings(request) {
				const load = this.options.loadTimings;
				if (load === void 0) return;
				const deliver = (timings) => {
					if (this.closed) return;
					this.options.onTimings?.(timings);
				};
				let timings = null;
				let streamed = false;
				try {
					timings = await load(request, (update) => {
						streamed = true;
						deliver(update);
					});
				} catch {
					timings = null;
				}
				if (!streamed) deliver(timings);
			}
			/** Cancel the request, stop audio and release all object URLs. */
			close() {
				if (this.closed) return;
				this.closed = true;
				this.abort.abort();
				this.audio.pause();
				this.audio.removeAttribute("src");
				this.audio.load();
				if (this.objectUrl !== null) URL.revokeObjectURL(this.objectUrl);
				this.objectUrl = null;
				this.mediaSource = null;
				this.sourceBuffer = null;
			}
			/** Attach an empty media source and wait for its source buffer. */
			async openSourceBuffer() {
				if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported("audio/webm; codecs=opus")) throw new TtsClientError("unsupported", "this browser cannot play Opus in WebM through MediaSource");
				const source = (this.options.createMediaSource ?? (() => new MediaSource()))();
				this.mediaSource = source;
				this.objectUrl = URL.createObjectURL(source);
				this.audio.src = this.objectUrl;
				this.applyRate();
				if (source.readyState !== "open") await new Promise((resolve, reject) => {
					const timer = setTimeout(() => {
						cleanup();
						reject(new TtsClientError("generic", "the media source did not open in time"));
					}, 15e3);
					const cleanup = () => {
						clearTimeout(timer);
						source.removeEventListener("sourceopen", onOpen);
						source.removeEventListener("sourceclose", onClose);
					};
					const onOpen = () => {
						cleanup();
						resolve();
					};
					const onClose = () => {
						cleanup();
						reject(new TtsClientError("generic", "the media source closed before it opened"));
					};
					source.addEventListener("sourceopen", onOpen);
					source.addEventListener("sourceclose", onClose);
				});
				if (this.closed) throw new TtsClientError("cancelled", "the player was closed");
				this.sourceBuffer = source.addSourceBuffer(OPUS_MIME);
			}
			/** Append one chunk and wait for the source buffer to accept the next. */
			async append(chunk) {
				const buffer = this.sourceBuffer;
				if (buffer === null) throw new TtsClientError("generic", "the media buffer is not ready");
				await new Promise((resolve, reject) => {
					const onEnd = () => {
						buffer.removeEventListener("updateend", onEnd);
						resolve();
					};
					const onError = () => {
						buffer.removeEventListener("error", onError);
						reject(new TtsClientError("engine-failed", "the browser rejected a speech audio chunk"));
					};
					buffer.addEventListener("updateend", onEnd, { once: true });
					buffer.addEventListener("error", onError, { once: true });
					try {
						buffer.appendBuffer(chunk);
					} catch (error) {
						buffer.removeEventListener("updateend", onEnd);
						buffer.removeEventListener("error", onError);
						reject(error instanceof Error ? error : new Error(String(error)));
					}
				});
				this.buffered = this.bufferedNow();
				this.maybePlay();
				this.refresh();
			}
			/** Mark the stream complete so playback becomes fully seekable. */
			async finishStream() {
				this.complete = true;
				const source = this.mediaSource;
				if (source !== null && source.readyState === "open") {
					if (this.sourceBuffer?.updating === true) await new Promise((resolve) => {
						this.sourceBuffer?.addEventListener("updateend", () => resolve(), { once: true });
					});
					try {
						source.endOfStream();
					} catch {}
				}
				this.buffered = this.bufferedNow();
				const duration = this.audio.duration;
				this.finalDuration = Number.isFinite(duration) && duration > 0 ? duration : this.buffered;
				if (this.audio.ended) this.status = "ended";
				this.maybePlay();
				this.refresh();
			}
			/** Play only once the buffer actually holds media data. */
			maybePlay() {
				if (!this.playIntent || this.closed || this.bufferedNow() <= 0) return;
				this.playElement();
			}
			async playElement() {
				if (this.closed) return;
				try {
					await this.audio.play();
					this.status = "playing";
				} catch (error) {
					if (error instanceof DOMException && error.name === "NotAllowedError") {
						this.playIntent = false;
						this.status = "paused";
					} else if (!(error instanceof DOMException && error.name === "AbortError") && !this.closed) this.fail(error instanceof Error ? error.message : String(error));
				}
				this.refresh();
			}
			/** @returns the end of the last buffered range, or the last known extent. */
			bufferedNow() {
				const ranges = this.audio.buffered;
				if (ranges.length === 0) return this.buffered;
				return ranges.end(ranges.length - 1);
			}
			refresh() {
				if (this.closed) return;
				if (this.status !== "error" && this.status !== "loading") {
					if (this.audio.ended && this.status !== "paused") this.status = "ended";
					else if (!this.audio.paused) this.status = "playing";
					else if (this.status !== "ended") this.status = "paused";
				}
				if (this.status !== "ended") this.buffered = this.bufferedNow();
				this.options.onChange(this.snapshot());
			}
			fail(message, code = "generic") {
				if (this.closed) return;
				this.error = message;
				this.errorCode = code;
				this.status = "error";
				this.abort.abort();
				this.audio.pause();
				this.options.onChange(this.snapshot());
			}
		};
		// src/client/speech-session.ts
		/** Number of finished takes kept ready for replay. */
		const CACHE_SIZE = 6;
		/** @returns a short first-words excerpt for the dock's identity row. */
		function excerptOf(text) {
			const flat = text.replace(/\s+/g, " ").trim();
			if (flat.length <= 90) return flat;
			const cut = flat.slice(0, 89);
			const space = cut.lastIndexOf(" ");
			return `${(space > 40 ? cut.slice(0, space) : cut).trimEnd()}…`;
		}
		/** @returns true when two queues describe the same answers. */
		function sameEntries(left, right) {
			return left.length === right.length && left.every((entry, index) => entry.messageId === right[index]?.messageId && entry.text === right[index]?.text && entry.model === right[index]?.model);
		}
		/** The one session store used by the browser half. */
		var SpeechSessionStore = class {
			createPlayer;
			fallback;
			loadTimings;
			state = {
				entries: [],
				activeId: null,
				pinned: true,
				player: null,
				muted: false,
				rate: 1,
				volume: 1,
				failure: null,
				highlight: false
			};
			listeners = /* @__PURE__ */ new Set();
			players = /* @__PURE__ */ new Map();
			claims = /* @__PURE__ */ new Map();
			autoAdvanced = /* @__PURE__ */ new Set();
			fallbackUsed = /* @__PURE__ */ new Set();
			sessionId = null;
			timings = /* @__PURE__ */ new Map();
			highlighter = new WordHighlighter({
				row: () => this.activeRow(),
				position: () => this.activePlayer()?.position() ?? 0,
				timings: () => this.activeTimings()
			});
			/**
			* @param createPlayer - player factory, replaceable in tests.
			* @param fallback - one-shot WAV synthesis for browsers without media source.
			* @param loadTimings - fetches the active take's timings, replaceable in tests.
			*/
			constructor(createPlayer = (options) => new SpeechPlayer(options), fallback = requestSpeech, loadTimings = requestWordTimings) {
				this.createPlayer = createPlayer;
				this.fallback = fallback;
				this.loadTimings = loadTimings;
			}
			/** React external-store subscription. */
			subscribe = (listener) => {
				this.listeners.add(listener);
				return () => {
					this.listeners.delete(listener);
				};
			};
			/** React external-store snapshot; identity changes only with state. */
			getState = () => this.state;
			/** @param id - session whose queue the dock should show. */
			syncSession(id) {
				if (this.sessionId === id) return;
				this.sessionId = id;
				this.closeAll();
				this.state = {
					...this.state,
					entries: [],
					activeId: null,
					pinned: true,
					player: null,
					failure: null,
					highlight: false
				};
				this.emit();
			}
			/** @param entries - finalized answers in transcript order. */
			setEntries(entries) {
				const active = this.state.entries.find((entry) => entry.messageId === this.state.activeId);
				const next = active !== void 0 && !entries.some((entry) => entry.messageId === active.messageId) ? [...entries, active] : entries;
				if (sameEntries(next, this.state.entries)) return;
				this.state = {
					...this.state,
					entries: next
				};
				this.emit();
			}
			/**
			* Play one answer, synthesizing it when no take exists yet.
			* @param messageId - durable assistant message id.
			* @param text - fallback words when the answer is outside the loaded window.
			*/
			play(messageId, text, options = {}) {
				const entry = this.state.entries.find((item) => item.messageId === messageId) ?? (text === void 0 || text.trim() === "" ? void 0 : {
					messageId,
					text,
					excerpt: excerptOf(text),
					...options.model === void 0 ? {} : { model: options.model }
				});
				if (entry === void 0) {
					this.publishFailure({
						code: "empty",
						message: "The answer is no longer available to read aloud."
					});
					return;
				}
				if (!this.state.entries.some((item) => item.messageId === messageId)) this.state = {
					...this.state,
					entries: [...this.state.entries, entry]
				};
				const continuing = this.state.activeId === messageId;
				const highlight = readPlayerPrefs().highlight && supportsHighlight();
				if (!continuing) this.highlighter.setEnabled(false);
				this.state = {
					...this.state,
					activeId: messageId,
					pinned: true,
					failure: null,
					highlight
				};
				this.highlighter.setEnabled(highlight);
				this.autoAdvanced.delete(messageId);
				const existing = this.players.get(messageId);
				if (existing !== void 0 && existing.snapshot().status !== "error") {
					const claim = this.claims.get(messageId);
					if (claim !== void 0) claimPlayback(claim);
					this.applyPrefs(existing);
					if (existing.snapshot().ended) existing.seek(0);
					existing.resume();
					this.publish(existing.snapshot());
					return;
				}
				if (existing !== void 0) this.disposePlayer(messageId, existing);
				const player = this.createPlayer({
					rate: this.state.rate,
					volume: this.state.volume,
					muted: this.state.muted,
					onChange: (next) => {
						this.onPlayer(messageId, next);
					},
					...supportsHighlight() ? {
						loadTimings: this.loadTimings,
						onTimings: (timings) => {
							this.onTimings(messageId, timings);
						}
					} : {}
				});
				this.players.set(messageId, player);
				const claim = () => {
					player.pause();
				};
				this.claims.set(messageId, claim);
				claimPlayback(claim);
				this.trimPlayers();
				this.publish(player.snapshot());
				player.start({
					text: entry.text,
					...entry.model === void 0 ? {} : { model: entry.model }
				}).catch(() => void 0);
			}
			/** Pause the active take. */
			pause() {
				const player = this.activePlayer();
				if (player === void 0) return;
				player.pause();
				this.publish(player.snapshot());
			}
			/** Resume the active take, restarting it after a natural end. */
			resume() {
				const player = this.activePlayer();
				if (player === void 0) return;
				if (this.state.activeId !== null) this.autoAdvanced.delete(this.state.activeId);
				player.resume();
				this.publish(player.snapshot());
			}
			/** Toggle play and pause. */
			toggle() {
				if (this.state.player?.playing === true) this.pause();
				else this.resume();
			}
			/** @param seconds - target inside the received audio. */
			seek(seconds) {
				const player = this.activePlayer();
				if (player === void 0) return;
				player.seek(seconds);
				this.publish(player.snapshot());
			}
			/** Play the following answer, synthesizing it if needed. */
			next() {
				this.advance(1);
			}
			/** Play the preceding answer, synthesizing it if needed. */
			previous() {
				this.advance(-1);
			}
			/** @param muted - whether session audio is muted. */
			setMuted(muted) {
				this.state = {
					...this.state,
					muted
				};
				for (const player of this.players.values()) player.setMuted(muted);
				this.emit();
			}
			/** Toggle mute without changing the volume slider's value. */
			toggleMuted() {
				this.setMuted(!this.state.muted);
			}
			/** @param rate - rate applied to every cached take. */
			setRate(rate) {
				if (rate === this.state.rate) return;
				this.state = {
					...this.state,
					rate
				};
				for (const player of this.players.values()) player.setRate(rate);
				this.emit();
			}
			/** @param volume - gain applied to every cached take. */
			setVolume(volume) {
				if (volume === this.state.volume) return;
				this.state = {
					...this.state,
					volume
				};
				for (const player of this.players.values()) player.setVolume(volume);
				this.emit();
			}
			/** @returns the answer currently identified by the dock. */
			activeEntry() {
				return this.state.entries.find((entry) => entry.messageId === this.state.activeId) ?? null;
			}
			/** @returns whether the platform can paint the current word. */
			highlightSupported() {
				return supportsHighlight();
			}
			/**
			* Set the current-word latch.
			* Turning it on paints the active word immediately; turning it off clears
			* the paint and leaves the dock open.
			* Persists the browser-wide preference and applies it to the active take.
			* @param on - new preference state.
			*/
			setHighlight(on) {
				const enabled = on && supportsHighlight() && this.state.activeId !== null;
				const changed = this.state.highlight !== enabled;
				if (changed) this.state = {
					...this.state,
					highlight: enabled
				};
				this.highlighter.setEnabled(enabled);
				setHighlightPref(on);
				if (changed) this.emit();
			}
			/** @returns whether the latch is on. */
			highlightEnabled() {
				return this.state.highlight;
			}
			/** Scroll to the painted word, or to the answer row when nothing is painted. */
			scrollToCurrentWord() {
				return this.highlighter.scrollToCurrent();
			}
			/** @returns whether the active answer row is mounted. */
			answerMounted() {
				return this.activeRow() !== null;
			}
			/** @returns the visible row of the active answer. */
			activeRow() {
				return this.state.activeId === null ? null : visibleAnswerRow(this.state.activeId);
			}
			/** @returns the active take's timings once they arrived. */
			activeTimings() {
				return this.state.activeId === null ? null : this.timings.get(this.state.activeId) ?? null;
			}
			/**
			* Keep one take's timings for the dock and repaint when it is the active one.
			*
			* A player for an inactive take can finish loading its timings while another
			* answer plays; keeping them lets `previous`/`next` highlight the take without
			* a second request, and the map is cleared when that player is disposed.
			*/
			onTimings(messageId, timings) {
				if (timings === null) this.timings.delete(messageId);
				else this.timings.set(messageId, timings);
				if (this.state.activeId === messageId && this.state.highlight) this.highlighter.refresh();
			}
			/** Stop all audio, release every claim and leave the dock empty. */
			closeAll() {
				for (const messageId of [...this.players.keys()]) {
					const player = this.players.get(messageId);
					if (player !== void 0) this.disposePlayer(messageId, player);
				}
				this.autoAdvanced.clear();
				this.fallbackUsed.clear();
				this.highlighter.setEnabled(false);
				this.state = {
					...this.state,
					activeId: null,
					player: null,
					failure: null,
					highlight: false
				};
				this.emit();
			}
			advance(direction) {
				const entries = this.state.entries;
				if (entries.length === 0) return;
				const current = entries.findIndex((entry) => entry.messageId === this.state.activeId);
				const entry = entries[current < 0 ? direction > 0 ? 0 : entries.length - 1 : Math.min(entries.length - 1, Math.max(0, current + direction))];
				if (entry === void 0 || entry.messageId === this.state.activeId) return;
				this.play(entry.messageId);
			}
			applyPrefs(player) {
				player.setRate(this.state.rate);
				player.setVolume(this.state.volume);
				player.setMuted(this.state.muted);
			}
			onPlayer(messageId, next) {
				if (this.state.activeId !== messageId) return;
				if (next.status === "error" && this.state.highlight) {
					this.highlighter.setEnabled(false);
					this.state = {
						...this.state,
						highlight: false
					};
				}
				if (next.status === "error" && next.errorCode === "unsupported" && !this.fallbackUsed.has(messageId)) {
					const entry = this.activeEntry();
					if (entry !== null) {
						this.fallbackUsed.add(messageId);
						this.fallback({ text: entry.text }).then((blob) => this.players.get(messageId)?.playBlob(blob)).catch(() => {
							this.publish(next);
						});
						return;
					}
				}
				if (next.status === "ended" && !this.autoAdvanced.has(messageId)) {
					this.autoAdvanced.add(messageId);
					const index = this.state.entries.findIndex((entry) => entry.messageId === messageId);
					if (!(index >= 0 && index < this.state.entries.length - 1)) {
						const player = this.players.get(messageId);
						if (player === void 0) this.publish({
							...next,
							currentTime: 0,
							status: "paused"
						});
						else player.seek(0);
						return;
					}
					this.publish(next);
					queueMicrotask(() => {
						this.advance(1);
					});
					return;
				}
				this.publish(next);
			}
			publish(next) {
				this.state = {
					...this.state,
					player: next,
					failure: next.status === "error" ? {
						code: next.errorCode ?? "generic",
						message: next.error ?? "speech playback failed"
					} : null
				};
				this.emit();
			}
			publishFailure(failure) {
				this.state = {
					...this.state,
					failure
				};
				this.emit();
			}
			activePlayer() {
				return this.state.activeId === null ? void 0 : this.players.get(this.state.activeId);
			}
			disposePlayer(messageId, player) {
				player.close();
				const claim = this.claims.get(messageId);
				if (claim !== void 0) releasePlayback(claim);
				this.claims.delete(messageId);
				this.players.delete(messageId);
				this.timings.delete(messageId);
			}
			/** Stop the paint and its loop when the client plugin unloads. */
			disposeHighlight() {
				this.highlighter.dispose();
			}
			trimPlayers() {
				for (const messageId of [...this.players.keys()]) {
					if (this.players.size <= CACHE_SIZE) break;
					if (messageId === this.state.activeId) continue;
					const player = this.players.get(messageId);
					if (player !== void 0) this.disposePlayer(messageId, player);
				}
			}
			emit() {
				for (const listener of this.listeners) listener();
			}
		};
		/** One store for the browser half, shared by the speak entries and the dock. */
		const speechSession = new SpeechSessionStore();
		// src/client/chat-text.ts
		/**
		* Extract the speakable text of one finalized assistant message.
		* @param snapshot - current Chat snapshot of the viewed Session.
		* @param messageId - durable identity of the target assistant message.
		* @returns the message's text blocks joined in order, or undefined when the
		* message is not in the loaded window.
		*/
		function speakableTextFor(snapshot, messageId) {
			const matches = [];
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "assistant-step") continue;
				const candidate = node;
				const data = candidate.data;
				if (data.finalNode?.messageId !== messageId) continue;
				matches.push({
					anchorSeq: candidate.anchorSeq,
					visibility: candidate.visibility,
					text: replyTextOf(data)
				});
			}
			if (matches.length === 0) return void 0;
			return (matches.find((match) => match.visibility === "visible") ?? matches[0]).text;
		}
		/**
		* Every finalized assistant answer the session can read aloud, in order.
		*
		* A message can appear twice in the snapshot (folded process view plus the
		* visible reply); the visible copy wins and the message id deduplicates them.
		* @param snapshot - current Chat snapshot.
		* @param fallbackModel - Session model selection used when an answer record
		*   carries no model metadata (DSH 0.2.3 does not project it into Chat nodes).
		* @returns one queue entry per speakable assistant message.
		*/
		function speechQueue(snapshot, fallbackModel) {
			const fallback = normalizedModel(fallbackModel);
			const closingModels = closingModelMap(snapshot);
			const found = /* @__PURE__ */ new Map();
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "assistant-step") continue;
				const candidate = node;
				const data = candidate.data;
				const messageId = data.finalNode?.messageId;
				if (messageId === void 0) continue;
				const text = replyTextOf(data);
				if (text === "") continue;
				const model = assistantModelOf(data) ?? closingModels.get(messageId);
				const visible = candidate.visibility === "visible";
				const previous = found.get(messageId);
				if (previous === void 0 || visible && !previous.visible) {
					const inheritedModel = model ?? previous?.model;
					found.set(messageId, {
						anchorSeq: candidate.anchorSeq,
						visible,
						text,
						...inheritedModel === void 0 ? {} : { model: inheritedModel }
					});
				}
			}
			return [...found.entries()].sort((left, right) => left[1].anchorSeq - right[1].anchorSeq).map(([messageId, entry]) => ({
				messageId,
				text: entry.text,
				excerpt: excerptOf(entry.text),
				...(entry.model ?? fallback) === void 0 ? {} : { model: entry.model ?? fallback }
			}));
		}
		/**
		* The prose of one Assistant message: text blocks joined in order.
		* Reasoning and Tool-call blocks are never spoken.
		* @param data - one assistant-step payload from the Chat snapshot.
		* @returns the trimmed prose, or an empty string.
		*/
		function replyTextOf(data) {
			return (data.finalNode?.blocks ?? data.blocks).filter((block) => block.kind === "text").map((block) => block.text).join("\n").trim();
		}
		/**
		* Every reply-bearing Assistant row of the transcript, keyed by Chat node key.
		*
		* Unlike `speechQueue`, this keeps one entry per Chat node so a DOM row can be
		* matched to its own message, and it also includes a row that is still
		* streaming (without a durable id) so the overlay can observe it finish.
		* Reasoning-only and Tool-only steps are absent; the rendered group part
		* decides which row is shown.
		* @param snapshot - current Chat snapshot of the viewed Session.
		* @param fallbackModel - Session model selection used when a record carries none.
		* @returns node key to reply row.
		*/
		function replyRows(snapshot, fallbackModel) {
			const fallback = normalizedModel(fallbackModel);
			const closingModels = closingModelMap(snapshot);
			const rows = /* @__PURE__ */ new Map();
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "assistant-step") continue;
				const candidate = node;
				const data = candidate.data;
				const text = replyTextOf(data);
				if (text === "") continue;
				const messageId = data.finalNode?.messageId;
				const model = assistantModelOf(data) ?? (messageId === void 0 ? void 0 : closingModels.get(messageId)) ?? fallback;
				rows.set(candidate.key, {
					nodeKey: candidate.key,
					status: data.status,
					...messageId === void 0 ? {} : { messageId },
					text,
					...model === void 0 ? {} : { model }
				});
			}
			return rows;
		}
		/**
		* The LLM model that produced one assistant message, when the record carries it.
		*
		* The durable assistant record reports the provider call that produced it;
		* `requestConfig` is the fuller record and `providerMetadata` its compact
		* identity, so either answers. Browser-side resolution only needs the id: the
		* Host maps it to speech settings.
		* @param data - one assistant-step payload from the Chat snapshot.
		* @returns the model id, or undefined when the record carries none.
		*/
		function assistantModelOf(data) {
			return normalizedModel(data.finalNode?.requestConfig?.model ?? data.finalNode?.providerMetadata?.model);
		}
		/**
		* Normalize one model id from the Chat snapshot or a Session projection.
		* @param value - raw model id, possibly blank.
		* @returns the trimmed id, or undefined when it names no model.
		*/
		function normalizedModel(value) {
			if (typeof value !== "string") return void 0;
			const trimmed = value.trim();
			return trimmed === "" ? void 0 : trimmed;
		}
		/**
		* Read the model the Session currently uses for its answers.
		* @param selection - Session `modelSelection` projection value.
		* @returns the last used model, then the pending next one, or undefined.
		*/
		function selectedModelOf(selection) {
			return normalizedModel(selection?.lastUsed?.model ?? selection?.next?.model);
		}
		/**
		* Exact model of each Turn's closing answer, when the Turn's usage accounts
		* attribute the request to one route.
		* @param snapshot - current Chat snapshot.
		* @returns closing message id to model id.
		*/
		function closingModelMap(snapshot) {
			const models = /* @__PURE__ */ new Map();
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "turn-tail") continue;
				const data = node.data;
				const messageId = data.closing?.finalNode.messageId;
				if (messageId === void 0) continue;
				const routes = data.tokenUsage?.routes;
				if (routes?.length !== 1) continue;
				const model = normalizedModel(routes[0]?.model);
				if (model !== void 0) models.set(messageId, model);
			}
			return models;
		}
		/**
		* Locate the model that produced one finalized assistant message.
		*
		* The Chat projection currently omits the durable message's provider
		* metadata, so the Session's selected model is the fallback for a message
		* that is present but has no per-message model.
		* @param snapshot - current Chat snapshot of the viewed Session.
		* @param messageId - durable identity of the target assistant message.
		* @param fallbackModel - Session model selection to use when the message has
		*   no per-message model metadata.
		* @returns the model id, or undefined when the message is outside the loaded
		* window or carries none.
		*/
		function speechModelFor(snapshot, messageId, fallbackModel) {
			let hidden;
			let found = false;
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "assistant-step") continue;
				const candidate = node;
				const data = candidate.data;
				if (data.finalNode?.messageId !== messageId) continue;
				found = true;
				const model = assistantModelOf(data);
				if (model === void 0) continue;
				if (candidate.visibility === "visible") return model;
				hidden ??= model;
			}
			if (hidden !== void 0) return hidden;
			if (!found) return void 0;
			return closingModelMap(snapshot).get(messageId) ?? normalizedModel(fallbackModel);
		}
		// src/client/SpeakerIcon.tsx
		/** Small speaker glyph drawn locally so the browser half stays dependency-free. */
		function SpeakerIcon({ size = 15 }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 24 24",
				fill: "none",
				"aria-hidden": "true",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: "M4 9v6h4l5 4V5L8 9H4Z",
					fill: "currentColor"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: "M16 9c1.6 1.5 1.6 4.5 0 6M18.5 6.5c3 3 3 8 0 11",
					stroke: "currentColor",
					strokeWidth: "1.6",
					strokeLinecap: "round"
				})]
			});
		}
		// src/client/speak-control.tsx
		/**
		* Subscribe one control to the session store.
		* @param target - message identity and its speakable text.
		* @param ensureStatus - warms the engine status mirror.
		* @returns the state the button renders and its activation handler.
		*/
		function useSpeakControl(target, ensureStatus) {
			const session = (0, react.useSyncExternalStore)(speechSession.subscribe, speechSession.getState, speechSession.getState);
			const active = session.activeId === target.messageId;
			const player = active ? session.player : null;
			const loading = active && player?.status === "loading";
			const playing = active && player?.playing === true;
			const activate = () => {
				if (loading) return;
				ensureStatus();
				if (active && player !== null) {
					speechSession.toggle();
					return;
				}
				if (target.text === void 0 || target.text.trim() === "") {
					speechSession.play(target.messageId);
					return;
				}
				speechSession.play(target.messageId, target.text, target.model === void 0 ? {} : { model: target.model });
			};
			return {
				loading,
				playing,
				player,
				warm: ensureStatus,
				activate
			};
		}
		/** The flat speaker button with its tooltip and loading state. */
		function SpeakButton({ control, label, ariaLabel }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
				label,
				side: "bottom",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "ru-tts-button",
					"aria-label": ariaLabel ?? label,
					"aria-pressed": control.playing,
					disabled: control.loading,
					onClick: control.activate,
					onMouseEnter: control.warm,
					onFocus: control.warm,
					children: control.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconLoadingOutlineRegular, { size: 15 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SpeakerIcon, { size: 15 })
				})
			});
		}
		// src/client/SpeakAction.tsx
		/**
		* The speak entry on a finalized assistant message.
		*
		* The entry owns no audio: it registers the message with the session store and
		* starts the take in the dock, so the player survives this row unmounting.
		* @module dsh-ru-tts/client/SpeakAction
		*/
		/** @param code - stable failure code, or `empty` for a text-less message. */
		function errorKeyForCode(code) {
			if (code === "empty") return "emptyText";
			switch (code) {
				case "not-configured":
				case "bundle-missing": return "error.notReady";
				case "service-not-found":
				case "encoder-missing":
				case "encoder-failed": return "error.service";
				case "bad-request":
				case "text-invalid":
				case "voice-unknown": return "error.badRequest";
				case "timeout": return "error.timeout";
				case "engine-failed": return "error.engine";
				default: return "error.generic";
			}
		}
		/** @param failure - a client failure or the text-less sentinel. */
		function errorKeyFor(failure) {
			return errorKeyForCode(failure === "empty" ? "empty" : failure.code);
		}
		/** Render one message's speak control and failure notice. */
		function SpeakAction({ messageId, useChat, useProjection, ensureStatus, t }) {
			const text = useChat((snapshot) => speakableTextFor(snapshot, messageId));
			const selectedModel = useProjection("modelSelection", selectedModelOf);
			const control = useSpeakControl({
				messageId,
				text,
				model: useChat((snapshot) => speechModelFor(snapshot, messageId, selectedModel))
			}, ensureStatus);
			const player = control.player;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "ru-tts-root",
				"data-ru-tts-message": messageId,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SpeakButton, {
					control,
					label: t("speak")
				}), player !== null && player.status === "error" && player.errorCode !== null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "ru-tts-failure",
					role: "img",
					title: player.error ?? void 0,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningTriangleOutlineRegular, { size: 14 })
				}) : null]
			});
		}
		// src/client/status.ts
		/**
		* One status mirror shared by the card and every speak entry. A failed read
		* marks the engine unknown; it never claims a cold engine is unusable, and a
		* successful synthesis forces a fresh read because that is what loads it.
		* @module dsh-ru-tts/client/status
		*/
		const store = (0, _deepseek_ai_dsh_client_store.createSnapshotStore)({
			ready: false,
			available: false,
			bundleInstalled: false,
			engine: "terattsv2-distilled",
			bundlePath: "",
			voices: [],
			voice: "",
			detail: null,
			cache: {
				files: 0,
				bytes: 0
			}
		});
		let inflight = null;
		let generation = 0;
		/** The shared status snapshot. */
		function ttsStatusStore() {
			return store;
		}
		/** Ensure one read is under way; concurrent callers share the result. */
		function ensureTtsStatus() {
			if (inflight !== null) return inflight;
			const mine = ++generation;
			inflight = fetchTtsStatus().then((view) => {
				if (mine === generation) store.set(view);
			}).catch(() => {
				if (mine === generation) store.set({
					...store.getSnapshot(),
					ready: false,
					available: false,
					detail: "the engine status could not be read"
				});
			}).finally(() => {
				if (mine === generation) inflight = null;
			});
			return inflight;
		}
		/** Force a fresh read, even when another read is still in flight. */
		function refreshTtsStatus() {
			inflight = null;
			return ensureTtsStatus();
		}
		// src/client/voice-options.ts
		/**
		* Build the picker's options.
		* @param voices - voices from the status view, in bundle order.
		* @param current - voice id currently shown by the form.
		* @returns the bundle voices, with an unknown current id prepended.
		*/
		function voiceOptions(voices, current) {
			const options = [...voices];
			if (current !== "" && !options.some((voice) => voice.id === current)) options.unshift({
				id: current,
				language: ""
			});
			return options;
		}
		/**
		* Turn manifest voice ids into picker options.
		*
		* The status route reports voice languages only after the engine loads; the
		* install probe already has the ids, so the picker can fill before warm-up.
		* @param ids - voice ids from the installed bundle's manifest.
		* @returns picker options with the language implied by the id when possible.
		*/
		function voicesFromIds(ids) {
			return ids.map((id) => {
				if (id.startsWith("ru_")) return {
					id,
					language: "ru"
				};
				if (id.startsWith("eng_")) return {
					id,
					language: "en"
				};
				return {
					id,
					language: ""
				};
			});
		}
		/**
		* Present a voice id in a picker: the two GigaEdge voices carry a human label,
		* every other engine speaks its id. Both the settings card and the document
		* card build their option labels from this one function.
		* @param id - voice id from the bundle.
		* @param labels - localized female and male labels.
		* @returns the label a picker shows for this voice.
		*/
		function voiceLabel(id, labels) {
			if (id === "voice_1") return `${labels.female} (voice_1)`;
			if (id === "voice_2") return `${labels.male} (voice_2)`;
			return id;
		}
		/**
		* Label map for a picker that renders the GigaEdge voices by name.
		* @param labels - localized female and male labels.
		* @returns the two ids mapped to their labels.
		*/
		function voiceLabels(labels) {
			return {
				voice_1: voiceLabel("voice_1", labels),
				voice_2: voiceLabel("voice_2", labels)
			};
		}
		// src/client/BundleConfigCard.tsx
		/**
		* The plugin's configuration card in `plugins.bundle.config`: engine paths,
		* the model voice map, reading playback, the pronunciation dictionary, the
		* bundle download control and an audition sample. The platform's SettingsForm
		* provides the frame and the save semantics.
		* @module dsh-ru-tts/client/BundleConfigCard
		*/
		/** Narrow an unknown rejection to the client's error type. */
		function toError(error) {
			return error instanceof TtsClientError ? error : new TtsClientError("generic", String(error));
		}
		/** Narrow an unknown rejection from a bundle route. */
		function toBundleError(error) {
			return error instanceof BundleClientError ? error : new BundleClientError("generic", String(error));
		}
		/** Install modes the downloader offers next to its action. */
		const MODES = [
			"none",
			"int8",
			"fp32"
		];
		/** Locale key for each install mode. */
		const MODE_KEYS = {
			none: "modeNone",
			int8: "modeInt8",
			fp32: "modeFp32"
		};
		/** Locale key for each bundle failure code. */
		const BUNDLE_ERROR_KEYS = {
			"bundle-source-invalid": "error.bundleSource",
			"bundle-manifest-invalid": "error.bundleManifest",
			"bundle-download-failed": "error.bundleDownload",
			"bundle-integrity-failed": "error.bundleIntegrity",
			"bundle-disk-space": "error.bundleSpace",
			"bundle-busy": "error.bundleBusy",
			"bundle-component-mismatch": "error.bundleComponent",
			"bundle-variant-invalid": "error.bundleVariant",
			generic: "error.bundleDownload"
		};
		/** Locale key for one download phase; an unknown phase reads as downloading. */
		function phaseKey(phase) {
			switch (phase) {
				case "manifest": return "bundlePhase.manifest";
				case "verify": return "bundlePhase.verify";
				case "install": return "bundlePhase.install";
				default: return "bundlePhase.download";
			}
		}
		/** Compact byte count for the progress line. */
		function formatBytes(bytes) {
			if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
			if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
			return `${Math.round(bytes / 1024)} KB`;
		}
		/** Display a byte budget in MiB while the settings field keeps bytes. */
		function bytesToMibText(bytes) {
			if (bytes.trim() === "") return "";
			const value = Number(bytes);
			return Number.isFinite(value) ? String(Math.round(value / 1048576)) : bytes;
		}
		/** Convert an edited MiB value back to the byte string the Host stores. */
		function mibToBytesText(mib) {
			const value = Number(mib);
			return mib.trim() !== "" && Number.isFinite(value) && value > 0 ? String(Math.round(value * 1024 * 1024)) : mib;
		}
		/** Render the card's form and its audition block. */
		function BundleConfigCard({ view, useForm, edit, resetField, save, acceptedEngine, discard, synthesize, listModels, savedVoiceFor, clearCache, t }) {
			const state = useForm((snapshot) => snapshot);
			const engine = normalizeEngine(state.engine.text);
			const [bundle, setBundle] = (0, react.useState)(null);
			const [busy, setBusy] = (0, react.useState)(false);
			const [bundleFailure, setBundleFailure] = (0, react.useState)(null);
			const [failureComponent, setFailureComponent] = (0, react.useState)(null);
			const [mode, setMode] = (0, react.useState)("none");
			const [modeTouched, setModeTouched] = (0, react.useState)(false);
			const [pendingAccent, setPendingAccent] = (0, react.useState)(null);
			const [notice, setNotice] = (0, react.useState)(null);
			const [clearing, setClearing] = (0, react.useState)(false);
			const [cacheFailure, setCacheFailure] = (0, react.useState)(null);
			const [auditioning, setAuditioning] = (0, react.useState)(false);
			const [failure, setFailure] = (0, react.useState)(null);
			const [sampleText, setSampleText] = (0, react.useState)(AUDITION_TEXT);
			const [models, setModels] = (0, react.useState)([]);
			const [modelsError, setModelsError] = (0, react.useState)(null);
			const [modelQuery, setModelQuery] = (0, react.useState)("");
			const [modelPickerOpen, setModelPickerOpen] = (0, react.useState)(false);
			const [selectedModel, setSelectedModel] = (0, react.useState)(MODEL_MAP_DEFAULT_KEY);
			const [newModel, setNewModel] = (0, react.useState)("");
			const { rate, volume, setRate, setVolume } = usePlayerPrefs();
			const [rateDraft, setRateDraft] = (0, react.useState)(() => rate.toFixed(1));
			const offeredVoices = state.voices.length > 0 ? state.voices.map((voice) => voice.id) : voicesFromIds(bundle?.installed.voices ?? []).map((voice) => voice.id);
			const audio = (0, react.useRef)(null);
			const url = (0, react.useRef)(null);
			const rateInput = (0, react.useRef)(null);
			const listModelsRef = (0, react.useRef)(listModels);
			listModelsRef.current = listModels;
			(0, react.useEffect)(() => () => {
				audio.current?.pause();
				if (url.current !== null) URL.revokeObjectURL(url.current);
			}, []);
			(0, react.useEffect)(() => {
				let live = true;
				const read = () => {
					fetchBundleStatus().then((next) => {
						if (live) setBundle(next);
					}, () => {});
				};
				read();
				if (bundle?.state !== "running") return () => {
					live = false;
				};
				const timer = setInterval(read, 1e3);
				return () => {
					live = false;
					clearInterval(timer);
				};
			}, [bundle?.state]);
			const previousBundleState = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				const next = bundle?.state ?? null;
				const previous = previousBundleState.current;
				previousBundleState.current = next;
				if (previous === "running" && next !== "running") refreshTtsStatus();
			}, [bundle?.state]);
			(0, react.useEffect)(() => {
				let live = true;
				listModelsRef.current().then((next) => {
					if (!live) return;
					setModels(next.models);
					setModelsError(next.error);
				}, (error) => {
					if (!live) return;
					setModelsError(error instanceof Error ? error.message : String(error));
				});
				return () => {
					live = false;
				};
			}, []);
			(0, react.useEffect)(() => {
				setRateDraft(rate.toFixed(1));
			}, [rate]);
			(0, react.useEffect)(() => {
				if (audio.current !== null) applyPlaybackPrefs(audio.current, {
					rate,
					volume
				});
			}, [rate, volume]);
			(0, react.useEffect)(() => {
				const input = rateInput.current;
				if (input === null) return;
				return bindWheelAdjust(input, (direction) => {
					const next = stepRate(rate, direction);
					setRateDraft(next.toFixed(1));
					setRate(next);
				});
			}, [rate, setRate]);
			const downloadBundle = (0, react.useCallback)((component, variant) => {
				setBundleFailure(null);
				setFailureComponent(component);
				setNotice(null);
				startBundleDownload(component, variant).then((next) => {
					setBundle(next);
					if (next.state !== "running") refreshTtsStatus();
					if (next.alreadyInstalled === true) setNotice(component === "accent" ? "accentAlreadyInstalled" : "bundleAlreadyInstalled");
				}).catch((error) => {
					setBundleFailure(toBundleError(error));
				});
			}, []);
			const cancel = (0, react.useCallback)(() => {
				setPendingAccent(null);
				cancelBundleDownload().then(() => fetchBundleStatus()).then(setBundle).catch((error) => {
					setBundleFailure(toBundleError(error));
				});
			}, []);
			(0, react.useEffect)(() => {
				if (modeTouched || bundle === null) return;
				const installed = bundle.accent.variant;
				if (bundle.accent.valid && (installed === "int8" || installed === "fp32")) setMode(installed);
			}, [bundle, modeTouched]);
			(0, react.useEffect)(() => {
				if (pendingAccent === null || bundle === null || bundle.state === "running") return;
				if (bundle.installed.valid !== true) {
					if (bundle.state === "failed") setPendingAccent(null);
					return;
				}
				const next = pendingAccent;
				setPendingAccent(null);
				downloadBundle("accent", next);
			}, [
				bundle,
				pendingAccent,
				downloadBundle
			]);
			const download = (0, react.useCallback)(() => {
				if (engine !== "teratts") {
					downloadBundle(engine);
					return;
				}
				if (mode !== "none" && bundle?.installed.valid === true) {
					downloadBundle("accent", mode);
					return;
				}
				if (mode !== "none") setPendingAccent(mode);
				downloadBundle("teratts");
			}, [
				engine,
				mode,
				bundle?.installed.valid,
				downloadBundle
			]);
			const chooseEngine = (value) => {
				if (value === engine || state.invalid || state.saving || !state.writable) return;
				edit("engine", value);
				setBundle(null);
				save().then(() => {
					if (acceptedEngine() !== value) {
						edit("engine", acceptedEngine());
						setBundle(null);
						fetchBundleStatus().then(setBundle, () => {});
						return;
					}
					setMode("none");
					setModeTouched(false);
					setPendingAccent(null);
					setNotice(null);
					setBundleFailure(null);
					fetchBundleStatus().then(setBundle, () => {});
				}, () => {
					fetchBundleStatus().then(setBundle, () => {});
				});
			};
			const clear = (0, react.useCallback)(() => {
				if (clearing) return;
				setClearing(true);
				setCacheFailure(null);
				clearCache().catch((error) => {
					setCacheFailure(toError(error));
				}).finally(() => {
					setClearing(false);
				});
			}, [clearing, clearCache]);
			const mapText = state.modelVoiceMap.text;
			const modelMap = parseModelVoiceMap(mapText, {
				voice: state.voice.text,
				codeBlockMode: state.codeBlockMode.text,
				englishReading: state.englishReading.text,
				tableMode: state.tableMode.text
			}, ENGINE_DEFAULT_VOICES[engine]);
			const mapValid = modelVoiceMapIsValid(mapText);
			const selectedKey = selectedModel === "default" || modelMap.models[selectedModel] !== void 0 ? selectedModel : MODEL_MAP_DEFAULT_KEY;
			const selectedEntry = selectedKey === "default" ? modelMap.default : modelMap.models[selectedKey] ?? modelMap.default;
			const stageMap = (next) => {
				edit("modelVoiceMap", serializeModelVoiceMap(next));
			};
			const changeEntry = (patch) => {
				if (selectedKey === "default") {
					stageMap({
						default: {
							...modelMap.default,
							...patch
						},
						models: modelMap.models
					});
					return;
				}
				stageMap({
					default: modelMap.default,
					models: {
						...modelMap.models,
						[selectedKey]: {
							...modelMap.models[selectedKey] ?? modelMap.default,
							...patch
						}
					}
				});
			};
			const newModelId = newModel.trim();
			const terms = modelQuery.trim().toLocaleLowerCase().split(/\s+/).filter((term) => term !== "");
			const visibleModels = models.filter((model) => {
				const haystack = `${model.name} ${model.id} ${model.providerName} ${model.provider}`.toLocaleLowerCase();
				return terms.every((term) => haystack.includes(term));
			}).slice(0, 40);
			const canAddModel = newModelId !== "" && newModelId !== "default" && modelMap.models[newModelId] === void 0;
			const chooseModel = (model) => {
				setNewModel(model.id);
				setModelQuery(model.name === model.id ? model.id : `${model.name} — ${model.id}`);
				setModelPickerOpen(false);
			};
			const addSelectedModel = () => {
				if (!canAddModel) return;
				stageMap(addModelEntry(modelMap, newModelId));
				setNewModel("");
				setModelQuery("");
				setModelPickerOpen(false);
				setSelectedModel(newModelId);
			};
			const removeSelectedModel = () => {
				if (selectedKey === "default") return;
				stageMap(removeModelEntry(modelMap, selectedKey));
				setSelectedModel(MODEL_MAP_DEFAULT_KEY);
			};
			const commitRate = (text) => {
				setRateDraft(text);
				const parsed = Number(text);
				if (text.trim() !== "" && Number.isFinite(parsed) && parsed >= .2 && parsed <= 3) setRate(clampRate(parsed));
			};
			const auditionText = sampleText.trim() === "" ? AUDITION_TEXT : sampleText.trim();
			const audition = (0, react.useCallback)(() => {
				if (auditioning) return;
				setAuditioning(true);
				setFailure(null);
				const savedVoice = savedVoiceFor(selectedKey);
				const installed = bundle?.installed.voices ?? [];
				const audibleVoice = installed.length === 0 ? "" : effectiveVoice(installed, savedVoice, engine);
				synthesize({
					text: auditionText,
					...selectedKey === "default" ? {} : { model: selectedKey },
					...audibleVoice === "" ? {} : { voice: audibleVoice }
				}).then((blob) => {
					setAuditioning(false);
					ensureTtsStatus();
					if (url.current !== null) URL.revokeObjectURL(url.current);
					url.current = URL.createObjectURL(blob);
					audio.current = new Audio(url.current);
					applyPlaybackPrefs(audio.current, {
						rate,
						volume
					});
					return audio.current.play();
				}).catch((error) => {
					setAuditioning(false);
					setFailure(toError(error));
				});
			}, [
				auditioning,
				auditionText,
				selectedKey,
				synthesize,
				savedVoiceFor,
				bundle,
				engine,
				rate,
				volume
			]);
			if (view !== "page") return null;
			const disabled = !state.writable;
			const budgetText = bytesToMibText(state.cacheMaxBytes.text);
			const budgetField = {
				...state.cacheMaxBytes,
				text: budgetText,
				invalid: state.cacheMaxBytes.invalid || budgetText.trim() !== "" && !Number.isFinite(Number(budgetText))
			};
			const failureKey = failure === null ? null : errorKeyFor(failure);
			const running = bundle?.state === "running";
			const installed = bundle?.installed;
			const accent = bundle?.accent;
			const runningComponent = running ? bundle?.component ?? engine : void 0;
			const failureSection = bundleFailure !== null ? failureComponent : bundle?.state === "failed" ? bundle.component ?? engine : null;
			const bundleErrorKey = bundleFailure !== null ? BUNDLE_ERROR_KEYS[bundleFailure.code] ?? "error.bundleDownload" : bundle?.state === "failed" ? BUNDLE_ERROR_KEYS[bundle.error?.code ?? "generic"] ?? "error.bundleDownload" : null;
			const teraErrorKey = bundleErrorKey !== null && failureSection !== "accent" ? bundleErrorKey : null;
			const accentErrorKey = bundleErrorKey !== null && failureSection === "accent" ? bundleErrorKey : null;
			const percent = running && (bundle.bytesTotal ?? 0) > 0 ? Math.min(100, Math.round((bundle.bytesDone ?? 0) / bundle.bytesTotal * 100)) : 0;
			const voices = [...offeredVoices];
			if (selectedEntry.voice !== "" && !voices.includes(selectedEntry.voice)) voices.push(selectedEntry.voice);
			const unavailableVoices = new Set(offeredVoices.length === 0 ? [] : voices.filter((id) => !offeredVoices.includes(id)));
			const field = (id, label, hint, name, numeric = false) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.SettingsValueField, {
				id: `ru-tts-${id}`,
				label,
				hint,
				overriddenLabel: t("overridden"),
				resetLabel: t("reset"),
				invalidLabel: t("invalidNumber"),
				disabled,
				numeric,
				...state[name],
				onEdit: (text) => {
					edit(name, text);
				},
				onReset: () => {
					resetField(name);
				}
			});
			const choice = (id, label, hint, name, options, value, onEdit, defaultLabel, optionLabels, unavailable) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
				className: "ru-tts-choice",
				htmlFor: `ru-tts-${id}`,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: label }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
						id: `ru-tts-${id}`,
						value,
						disabled,
						onChange: (event) => {
							onEdit(event.currentTarget.value);
						},
						children: [defaultLabel === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
							value: "",
							children: defaultLabel
						}), options.map((option) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
							value: option,
							disabled: unavailable?.has(option) === true,
							children: optionLabels?.[option] ?? option
						}, option))]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: hint })
				]
			});
			const segmented = (id, label, hint, name, options, value, onEdit) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "ru-tts-readingField",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "ru-tts-readingLabel",
						id: `ru-tts-${id}-label`,
						children: label
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "ru-tts-mode",
						role: "radiogroup",
						"aria-labelledby": `ru-tts-${id}-label`,
						children: options.map((option) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							role: "radio",
							"aria-checked": option.value === value,
							className: option.value === value ? "ru-tts-modeButton ru-tts-modeButtonActive" : "ru-tts-modeButton",
							disabled,
							onClick: () => {
								onEdit(option.value);
							},
							children: option.label
						}, option.value))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", {
						className: "ru-tts-readingHint",
						children: hint
					})
				]
			});
			const defaultVoice = modelMap.default.voice === "" ? ENGINE_DEFAULT_VOICES[engine] : modelMap.default.voice;
			const inheritVoice = `${t("voiceDefault")} (${defaultVoice})`;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.SettingsForm, {
				labels: {
					unavailable: t("unavailable"),
					readOnly: t("readOnly"),
					saveFailed: t("saveFailed"),
					save: t("save"),
					saving: t("saving")
				},
				state,
				onSave: save,
				onDiscard: discard,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: state.ready || state.available && state.bundleInstalled ? "ru-tts-banner" : "ru-tts-banner ru-tts-banner-warn",
						role: "status",
						children: state.ready ? t("statusReady") : state.available && state.bundleInstalled ? t("statusCold") : `${t("statusNotReady")} ${state.detail ?? ""}`
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						className: "ru-tts-choice",
						htmlFor: "ru-tts-engine",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("engineLabel") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
								id: "ru-tts-engine",
								value: engine,
								disabled: disabled || state.saving,
								onChange: (event) => {
									chooseEngine(event.currentTarget.value);
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
									value: "gigaedge",
									children: t("engineGigaEdge")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
									value: "teratts",
									children: t("engineTeraTts")
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: t("engineHint") })
						]
					}),
					engine === "gigaedge" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-auditionHint",
						children: t("engineLatinNote")
					}) : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: "ru-tts-bundle",
						"aria-label": t("bundleSection"),
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
								className: "ru-tts-bundleTitle",
								children: t("bundleSection")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-bundleMeta",
								role: "status",
								children: installed?.valid === true ? t("bundlePresent") : t("bundleAbsent")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: "ru-tts-bundleMeta",
								children: [
									t("bundleTagLabel"),
									": ",
									ENGINE_RELEASES[engine]
								]
							}),
							running && runningComponent !== "accent" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: "ru-tts-bundleMeta",
									children: [
										t(phaseKey(bundle.phase)),
										bundle.fileCount !== void 0 && bundle.fileCount > 0 ? ` · ${t("bundleFiles")} ${bundle.fileIndex ?? 0}/${bundle.fileCount}` : "",
										bundle.bytesTotal !== void 0 && bundle.bytesTotal > 0 ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}` : ""
									]
								}),
								bundle.currentFile === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: "ru-tts-bundleFile",
									children: bundle.currentFile
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("progress", {
									className: "ru-tts-progress",
									max: 100,
									value: percent,
									"aria-label": t("bundleProgress")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "ru-tts-buttonLabeled",
									disabled: busy,
									onClick: cancel,
									children: t("bundleCancel")
								})
							] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								installed?.valid === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: "ru-tts-bundleMeta",
									children: [bundle?.installed.bundleVersion === void 0 ? null : ` · ${t("bundleVersionLabel")} ${bundle.installed.bundleVersion}`, bundle?.installed.voices === void 0 ? null : ` · ${t("bundleVoicesLabel")} ${bundle.installed.voices.length}`]
								}) : null,
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "ru-tts-bundleActions",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "ru-tts-buttonLabeled",
										disabled: busy || running,
										onClick: download,
										children: bundleErrorKey !== null ? t("bundleRetry") : t("bundleDownload")
									}), engine === "teratts" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "ru-tts-accentPicker",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "ru-tts-modeTitle",
											children: t("accentSection")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "ru-tts-mode",
											role: "group",
											"aria-label": t("modeLabel"),
											children: MODES.map((value) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: value === mode ? "ru-tts-modeButton ru-tts-modeButtonActive" : "ru-tts-modeButton",
												"aria-pressed": value === mode,
												disabled: busy || running,
												onClick: () => {
													setModeTouched(true);
													setMode(value);
												},
												children: t(MODE_KEYS[value])
											}, value))
										})]
									}) : null]
								}),
								notice === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: "ru-tts-bundleMeta",
									role: "status",
									children: t(notice)
								})
							] }),
							running && runningComponent === "accent" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: "ru-tts-bundleMeta",
									children: [t(phaseKey(bundle.phase)), bundle.bytesTotal !== void 0 && bundle.bytesTotal > 0 ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}` : ""]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("progress", {
									className: "ru-tts-progress",
									max: 100,
									value: percent,
									"aria-label": t("bundleProgress")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "ru-tts-buttonLabeled",
									disabled: busy,
									onClick: cancel,
									children: t("bundleCancel")
								})
							] }) : null,
							engine === "teratts" ? accent?.present === true && accent.valid ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: "ru-tts-bundleMeta",
								children: [t("accentPresent"), accent.variant === void 0 ? null : ` · ${t("accentVariantLabel")} ${accent.variant}`]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-auditionHint",
								children: t("accentPresentHint")
							})] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-bundleMeta",
								children: t("accentAbsent")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-auditionHint",
								children: t("accentAbsentHint")
							})] }) : null,
							teraErrorKey === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-fieldError",
								role: "status",
								children: t(teraErrorKey)
							}),
							accentErrorKey === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-fieldError",
								role: "status",
								children: t(accentErrorKey)
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Expander, {
						title: t("engineSettings"),
						hint: t("enginePathsHint"),
						children: [
							field("service-path", t("servicePath"), t("servicePathHint"), "servicePath"),
							field("bundle-path", t("bundlePath"), t("bundlePathHint"), "bundlePath"),
							field("onnx-runtime", t("onnxRuntimePath"), t("onnxRuntimePathHint"), "onnxRuntimePath"),
							field("max-chars", t("maxChars"), t("maxCharsHint"), "maxChars", true),
							field("timeout-ms", t("timeoutMs"), t("timeoutMsHint"), "timeoutMs", true),
							field("bundle-url", t("bundleUrl"), t("bundleUrlHint"), "bundleUrl"),
							field("accent-url", t("accentUrl"), t("accentUrlHint"), "accentUrl")
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Expander, {
						title: t("modelSection"),
						hint: t("modelHint"),
						children: [
							mapValid ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-fieldError",
								role: "status",
								children: t("modelInvalid")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "ru-tts-modelRow",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
										className: "ru-tts-choice",
										htmlFor: "ru-tts-model-entry",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("modelEntryLabel") }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
											id: "ru-tts-model-entry",
											className: "ru-tts-select",
											value: selectedKey,
											disabled,
											onChange: (event) => {
												setSelectedModel(event.currentTarget.value);
											},
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: MODEL_MAP_DEFAULT_KEY,
												children: t("modelDefaultLabel")
											}), Object.keys(modelMap.models).map((id) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: id,
												children: id
											}, id))]
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "ru-tts-readingField",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "ru-tts-readingLabel",
											children: t("modelAddLabel")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "ru-tts-modelAddRow",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "ru-tts-modelPicker",
												onBlur: (event) => {
													const next = event.relatedTarget;
													if (next instanceof Node && event.currentTarget.contains(next)) return;
													setModelPickerOpen(false);
												},
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													id: "ru-tts-model-new",
													className: "ru-tts-modelInput",
													role: "combobox",
													"aria-autocomplete": "list",
													"aria-expanded": modelPickerOpen,
													"aria-controls": "ru-tts-model-options",
													value: modelQuery,
													placeholder: t("modelAddPlaceholder"),
													disabled,
													onFocus: () => {
														setModelPickerOpen(true);
													},
													onChange: (event) => {
														setModelQuery(event.currentTarget.value);
														setNewModel(event.currentTarget.value);
														setModelPickerOpen(true);
													},
													onKeyDown: (event) => {
														if (event.key === "Escape") {
															setModelPickerOpen(false);
															return;
														}
														if (event.key === "ArrowDown") {
															event.preventDefault();
															setModelPickerOpen(true);
															return;
														}
														if (event.key !== "Enter") return;
														event.preventDefault();
														const first = visibleModels[0];
														if (modelPickerOpen && first !== void 0 && !models.some((model) => model.id === newModelId)) {
															chooseModel(first);
															return;
														}
														addSelectedModel();
													}
												}), modelPickerOpen ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "ru-tts-modelOptions",
													id: "ru-tts-model-options",
													role: "listbox",
													"aria-label": t("modelAddLabel"),
													children: [
														modelsError === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
															className: "ru-tts-modelOptionEmpty",
															role: "status",
															children: [t("modelCatalogUnavailable"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																className: "ru-tts-modelOptionError",
																children: modelsError
															})]
														}),
														visibleModels.length === 0 && modelsError === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
															className: "ru-tts-modelOptionEmpty",
															children: t("modelNoMatches")
														}) : null,
														visibleModels.map((model) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
															type: "button",
															role: "option",
															"aria-selected": model.id === newModelId,
															className: model.id === newModelId ? "ru-tts-modelOption ru-tts-modelOptionActive" : "ru-tts-modelOption",
															onMouseDown: (event) => {
																event.preventDefault();
																chooseModel(model);
															},
															children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																className: "ru-tts-modelOptionName",
																children: model.name
															}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
																className: "ru-tts-modelOptionMeta",
																children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: model.id }), ` · ${model.providerName}`]
															})]
														}, `${model.provider}:${model.id}`))
													]
												}) : null]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: "ru-tts-bundleButton",
												disabled: disabled || !canAddModel,
												onClick: addSelectedModel,
												children: t("modelAddAction")
											})]
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "ru-tts-bundleButton",
										disabled: disabled || selectedKey === "default",
										onClick: removeSelectedModel,
										children: t("modelRemove")
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-readingHint",
								children: t("modelAddHint")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "ru-tts-readingHint",
								children: t("modelEditHint")
							}),
							choice("voice", t("voice"), unavailableVoices.size === 0 ? t("voiceHint") : `${t("voiceHint")} ${t("voiceUnavailable")}`, "voice", voices, selectedEntry.voice, (voice) => {
								changeEntry({ voice: voice === "" ? defaultVoice : voice });
							}, inheritVoice, engine === "gigaedge" ? voiceLabels({
								female: t("voiceLabelFemale"),
								male: t("voiceLabelMale")
							}) : void 0, unavailableVoices),
							segmented("code-block", t("codeBlockLabel"), t("codeBlockHint"), "codeBlockMode", [{
								value: "brief",
								label: t("codeBlockBrief")
							}, {
								value: "full",
								label: t("codeBlockFull")
							}], selectedEntry.codeBlockMode, (value) => {
								changeEntry({ codeBlockMode: value });
							}),
							segmented("english-reading", t("englishLabel"), t("englishHint"), "englishReading", [
								{
									value: "auto",
									label: t("englishAuto")
								},
								{
									value: "native",
									label: t("englishNative")
								},
								{
									value: "narrated",
									label: t("englishNarrated")
								}
							], selectedEntry.englishReading, (value) => {
								changeEntry({ englishReading: value });
							}),
							segmented("table-mode", t("tableLabel"), t("tableHint"), "tableMode", [
								{
									value: "full",
									label: t("tableFull")
								},
								{
									value: "announce",
									label: t("tableAnnounce")
								},
								{
									value: "skip",
									label: t("tableSkip")
								}
							], selectedEntry.tableMode, (value) => {
								changeEntry({ tableMode: value });
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
								className: "ru-tts-reading",
								"aria-label": t("playbackSection"),
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
										className: "ru-tts-bundleTitle",
										children: t("playbackSection")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: "ru-tts-readingHint",
										children: t("playbackHint")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "ru-tts-barOptions",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
											className: "ru-tts-option",
											title: t("rate"),
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "ru-tts-readingLabel",
												children: t("rate")
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												ref: rateInput,
												id: "ru-tts-playback-rate",
												className: "ru-tts-rate",
												type: "number",
												inputMode: "decimal",
												min: MIN_RATE,
												max: 3,
												step: RATE_STEP,
												"aria-label": t("rate"),
												value: rateDraft,
												onChange: (event) => {
													commitRate(event.currentTarget.value);
												},
												onBlur: () => {
													setRateDraft(rate.toFixed(1));
												}
											})]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
											className: "ru-tts-option",
											title: t("volume"),
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "ru-tts-readingLabel",
												children: t("volume")
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
												id: "ru-tts-playback-volume",
												className: "ru-tts-volume",
												type: "range",
												min: 0,
												max: 1,
												step: .05,
												"aria-label": t("volume"),
												value: volume,
												onChange: (event) => {
													setVolume(clampVolume(Number(event.currentTarget.value)));
												}
											})]
										})]
									})
								]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(DictionaryEditor, {
						value: state.dictionary.text,
						disabled,
						onChange: (text) => {
							edit("dictionary", text);
						},
						t
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Expander, {
						title: t("cacheSection"),
						hint: t("cacheHint"),
						children: [
							field("cache-age-days", t("cacheMaxAgeDays"), t("cacheMaxAgeDaysHint"), "cacheMaxAgeDays", true),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.SettingsValueField, {
								id: "ru-tts-cache-max-bytes",
								label: t("cacheMaxBytes"),
								hint: t("cacheMaxBytesHint"),
								overriddenLabel: t("overridden"),
								resetLabel: t("reset"),
								invalidLabel: t("invalidNumber"),
								disabled,
								numeric: true,
								...budgetField,
								onEdit: (text) => {
									edit("cacheMaxBytes", mibToBytesText(text));
								},
								onReset: () => {
									resetField("cacheMaxBytes");
								}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: "ru-tts-cacheUsage",
								role: "status",
								children: [
									t("cacheUsage"),
									": ",
									state.cacheStats.files,
									" ",
									t("cacheFiles"),
									" · ",
									(state.cacheStats.bytes / 1048576).toFixed(1),
									" MiB"
								]
							}),
							cacheFailure === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: "ru-tts-fieldError",
								role: "status",
								children: [
									t("cacheClearFailed"),
									" ",
									cacheFailure.message
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "ru-tts-buttonLabeled",
								disabled: clearing,
								onClick: clear,
								children: clearing ? t("cacheClearing") : t("cacheClear")
							})
						]
					})
				]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "ru-tts-audition",
				"aria-label": t("audition"),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						className: "ru-tts-choice",
						htmlFor: "ru-tts-sample",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("auditionSampleLabel") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								id: "ru-tts-sample",
								className: "ru-tts-dictionaryInput ru-tts-auditionInput",
								value: sampleText,
								maxLength: 500,
								disabled: auditioning,
								placeholder: AUDITION_TEXT,
								onChange: (event) => {
									setSampleText(event.currentTarget.value);
								}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: t("auditionSampleHint") })
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "ru-tts-buttonLabeled",
						disabled: auditioning,
						onClick: audition,
						children: auditioning ? t("auditioning") : t("audition")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-auditionHint",
						children: t("auditionHint")
					}),
					failureKey !== null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "ru-tts-fieldError",
						role: "status",
						children: t(failureKey)
					}) : null
				]
			})] });
		}
		// src/client/locales.ts
		/** Locale namespace owned by this plugin. */
		const NS = "settings.ru-tts";
		/** English dictionary. */
		const en = {
			speak: "Read aloud",
			stop: "Stop",
			synthesizing: "Synthesizing…",
			emptyText: "This message carries no speakable text.",
			retry: "Try again",
			"error.notReady": "The local engine is not ready. Check the model bundle on the plugin card.",
			"error.badRequest": "This text could not be spoken as-is.",
			"error.timeout": "The engine did not answer in time.",
			"error.engine": "The engine failed to synthesize this text.",
			"error.service": "The speech sidecar could not be started.",
			"error.generic": "Speech synthesis failed.",
			"error.bundleSource": "That bundle source is not usable. Use an https URL (http is allowed on loopback only).",
			"error.bundleManifest": "The release manifest is not valid for this plugin version.",
			"error.bundleDownload": "The download could not finish. Check the connection and try again.",
			"error.bundleIntegrity": "A downloaded file did not match the manifest; nothing was installed.",
			"error.bundleSpace": "Not enough free disk space for the bundle.",
			"error.bundleBusy": "A download is already running.",
			"error.bundleComponent": "That bundle belongs to a different engine or component. Clear an explicit bundle path or use the release tag the field hint names.",
			"error.bundleVariant": "That accent variant is not published by the release (expected int8 or fp32).",
			statusReady: "Engine is ready.",
			statusNotReady: "Engine is not ready:",
			statusCold: "Model bundle is installed; the engine loads the model on the first synthesis.",
			servicePath: "Sidecar binary",
			servicePathHint: "Leave blank to use the packaged, workspace or DSH_RU_TTS_SERVICE build.",
			bundlePath: "Model bundle",
			bundlePathHint: "TeraTTSv2 bundle directory. Blank uses $XDG_DATA_HOME/ruvox/teratts.",
			onnxRuntimePath: "ONNX Runtime library",
			onnxRuntimePathHint: "Absolute path to the ONNX Runtime shared library (libonnxruntime.so or onnxruntime.dll). Blank inherits ORT_DYLIB_PATH.",
			voice: "Voice",
			voiceHint: "Voice id from the bundle manifest. Blank uses the first voice.",
			maxChars: "Max characters per request",
			maxCharsHint: "Longer replies are spoken from the beginning up to this budget.",
			timeoutMs: "Request timeout (ms)",
			timeoutMsHint: "Upper bound on one synthesis, including the first model load.",
			bundleUrl: "Bundle source",
			bundleUrlHint: "Release base URL that serves the model manifest.json. Leave blank to use the selected engine release (gigaedge-models-v1 or teratts-models-v1).",
			overridden: "Overridden",
			reset: "Reset to default",
			invalidNumber: "Enter a number, or leave blank to use the default.",
			readOnly: "This deployment stores settings read-only.",
			unavailable: "This plugin is not loaded, so it cannot be configured right now.",
			save: "Save",
			saving: "Saving…",
			saveFailed: "The deployment did not accept these values; they were left for you to correct.",
			audition: "Play sample",
			auditioning: "Preparing sample…",
			auditionHint: "Speaks a sample sentence with the saved engine settings and voice.",
			bundleSection: "Model bundle",
			bundleInstalled: "A verified bundle is installed.",
			bundleMissing: "No verified bundle is installed.",
			bundleDownload: "Download model bundle",
			bundleAlreadyInstalled: "The model bundle is already installed. Nothing to download.",
			accentAlreadyInstalled: "The selected accentuation configuration is already installed.",
			bundleCancel: "Cancel download",
			bundleProgress: "Download progress",
			bundleFailed: "Download failed:",
			"bundlePhase.manifest": "Reading the manifest…",
			"bundlePhase.download": "Downloading…",
			"bundlePhase.verify": "Verifying…",
			"bundlePhase.install": "Installing…",
			bundlePresent: "Bundle installed.",
			bundleAbsent: "No bundle installed.",
			bundleAbsentHint: "The engine needs its model bundle (GigaEdge about 220 MB, TeraTTSv2 about 410 MB). Download it once and the plugin installs it for this machine.",
			bundleRetry: "Retry download",
			bundleVersionLabel: "Version",
			bundleVoicesLabel: "Voices",
			bundleFiles: "Files",
			accentSection: "Neural accentuation",
			accentAbsent: "Neural accentuation is not installed.",
			accentAbsentHint: "The engine stresses text with its dictionary. Pick a neural variant next to the download action to install it.",
			accentPresent: "Neural accentuation installed.",
			accentPresentHint: "Stress and homographs are handled by the RUAccent pipeline.",
			accentVariantLabel: "Variant",
			accentUrl: "Accent source",
			accentUrlHint: "Release base URL that serves the accent manifest.json. Leave blank to use the ruaccent-nn-v1 release.",
			modeLabel: "Accentuation",
			modeNone: "Without NN",
			modeInt8: "Reduced (int8)",
			modeFp32: "Full (fp32)",
			play: "Play",
			pause: "Pause",
			progress: "Speech position",
			rate: "Speed",
			volume: "Volume",
			mute: "Mute",
			unmute: "Unmute",
			bufferingHint: "Buffering audio…",
			answer: "Answer",
			of: "of",
			previous: "Previous answer",
			next: "Next answer",
			close: "Close player",
			jumpMissing: "This answer is outside the loaded messages.",
			highlight: "Highlight current word",
			stopHighlight: "Stop highlighting",
			highlightUnavailable: "This browser cannot highlight the text; the button scrolls to the answer.",
			engineSettings: "Engine settings",
			engineLabel: "Engine",
			engineGigaEdge: "GigaEdge TTS",
			engineTeraTts: "TeraTTSv2",
			engineHint: "Selects the speech engine and its bundle. The sidecar restarts with the chosen engine.",
			engineLatinNote: "GigaEdge speaks Russian and narrates Latin text letter by letter. TeraTTSv2 also reads English natively.",
			bundleTagLabel: "Release",
			voiceLabelFemale: "Female",
			voiceLabelMale: "Male",
			voiceUnavailable: "The saved voice is not offered by this engine; it is used only after you pick it from the list.",
			readingSection: "Reading playback",
			voiceDefault: "Bundle default",
			codeBlockMode: "Code blocks",
			codeBlockModeHint: "brief announces a fence; full reads its lines.",
			englishReading: "English text",
			englishReadingHint: "auto, native or narrated.",
			tableMode: "Tables",
			tableModeHint: "full reads rows, announce skips them, skip omits them.",
			enginePathsHint: "Sidecar paths and request limits. Blank fields use the environment defaults.",
			modelSection: "Model voice map",
			modelHint: "Per-model reading settings. The default entry covers models without one; playback speed and volume stay global.",
			modelEntryLabel: "Entry",
			modelDefaultLabel: "default (fallback)",
			modelAddLabel: "Add model",
			modelAddPlaceholder: "Search models",
			modelAddAction: "Add",
			modelRemove: "Remove model",
			modelAddHint: "Search the routable models; the id is what a speak request sends.",
			modelEditHint: "The selected entry is staged and saved with the rest of the card.",
			modelInvalid: "The saved map is not valid JSON. The default entry is shown until an entry is edited and saved.",
			modelCatalogUnavailable: "Could not load the model catalog. Enter a model id manually.",
			modelNoMatches: "No models match this search.",
			playbackSection: "Reading playback",
			playbackHint: "Speed and volume for every player in this browser; never per model.",
			codeBlockLabel: "Code blocks",
			codeBlockBrief: "Briefly",
			codeBlockFull: "Read fully",
			codeBlockHint: "Briefly announces a code block; Read fully speaks its lines.",
			englishLabel: "English text",
			englishAuto: "Auto",
			englishNative: "As English",
			englishNarrated: "In Russian",
			englishHint: "Auto follows the voice; As English reads Latin prose in English; In Russian narrates it.",
			tableLabel: "Tables",
			tableFull: "Read",
			tableAnnounce: "Announce",
			tableSkip: "Skip",
			tableHint: "Read speaks the rows; Announce says a table follows and skips it; Skip stays silent.",
			dictionarySection: "Pronunciation dictionary",
			dictionaryHint: "Override how a word or acronym is spoken. Entries apply to WAV and streamed playback.",
			dictionaryEmpty: "No entries yet. Add a word and how it should be said.",
			dictionaryInvalidStored: "The saved dictionary text is not valid JSON. Adding an entry replaces it.",
			dictionaryDropped: "Some saved entries were invalid or repeated and are ignored; saving replaces them.",
			dictionaryFrom: "Word",
			dictionaryFromHint: "One Latin or Russian word: letters, digits and internal hyphens (GitHub, UTF-8, замок).",
			dictionaryFromInvalid: "Use one Latin or Russian word, up to 64 characters.",
			dictionaryFromDuplicate: "An entry for this word already exists.",
			dictionaryTo: "How to pronounce",
			dictionaryToHint: "The replacement is spoken verbatim. One + before a Russian vowel sets the stress (Москв+а).",
			dictionaryToEmpty: "Enter the spoken form.",
			dictionaryToLong: "The spoken form must be at most 256 characters.",
			dictionaryStressInvalid: "A + mark must be single and immediately before a Russian vowel.",
			dictionaryForms: "Word forms",
			dictionaryFormsHint: "Optional Russian inflections sharing the pronunciation, separated by commas.",
			dictionaryFormsLatinOnly: "Word forms are available for Russian entries only.",
			dictionaryFormInvalid: "Each form must be one Russian word of letters, digits and internal hyphens.",
			dictionaryFormDuplicate: "Each form must differ from the word and the other forms.",
			dictionaryFormCollision: "That form is already used by another entry.",
			dictionaryAdd: "Add entry",
			dictionaryEdit: "Edit",
			dictionarySave: "Save entry",
			dictionaryCancel: "Cancel",
			dictionaryDelete: "Remove",
			auditionSampleLabel: "Sample phrase",
			auditionSampleHint: "Leave empty to use the built-in Russian check phrase.",
			cacheSection: "Speech cache",
			cacheHint: "Replays of identical text are kept on disk until they expire or the budget is reached.",
			cacheMaxAgeDays: "Keep takes for (days)",
			cacheMaxAgeDaysHint: "Counted from the last play of each take.",
			cacheMaxBytes: "Cache size limit (MiB)",
			cacheMaxBytesHint: "Oldest takes are removed until usage falls to 80% of this limit.",
			cacheUsage: "Cached takes",
			cacheFiles: "files",
			cacheClear: "Clear cache",
			cacheClearing: "Clearing…",
			cacheClearFailed: "The cache could not be cleared.",
			docRead: "Read aloud",
			docStop: "Stop reading",
			docPreparing: "Preparing the document…",
			docPlaying: "Reading",
			docPaused: "Paused",
			docStopped: "Stopped",
			docEnded: "Finished",
			docSelection: "Selection",
			docVoice: "Voice",
			docUnreadable: "The document text could not be read.",
			docTruncated: "The file is longer than the read-aloud limit; the rest is not read."
		};
		/** The platform requires both baseline seats; English serves both here. */
		const zh = en;
		// src/client/CardWithLocale.tsx
		/**
		* Configuration card with a guaranteed translation function.
		*
		* The Plugins page owns its own locale wiring for the detail surface, so a
		* card slot cannot rely on the platform-provided `t` reaching our dictionary.
		* This wrapper uses the shipped English copy directly; the dock and speak
		* actions keep using the platform binding.
		* @module dsh-ru-tts/client/CardWithLocale
		*/
		/** Render the card with copy from this plugin's dictionary. */
		function CardWithLocale(props) {
			const t = ((key, params) => {
				const template = en[key] ?? String(key);
				if (params === void 0) return template;
				return template.replace(/\{(\w+)\}/g, (match, name) => {
					const value = params?.[name];
					return value === void 0 ? match : String(value);
				});
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(BundleConfigCard, {
				...props,
				t
			});
		}
		// src/client/overlay-state.ts
		/**
		* Project the current rows onto the status map the next observation compares
		* against.
		* @param rows - reply rows of the current snapshot.
		* @returns node key to lifecycle status.
		*/
		function replyStatuses(rows) {
			const statuses = /* @__PURE__ */ new Map();
			for (const [nodeKey, row] of rows) statuses.set(nodeKey, row.status);
			return statuses;
		}
		/**
		* Rows that stopped streaming in this observation and could be seen when they
		* did.
		*
		* A row flashes only when the previous observation already knew it as
		* `running`; a row first seen after it finished is history, a row revealed by
		* expanding a folded process, or a row loaded with a session, and must not
		* animate. A row without a durable message identity or without prose has
		* nothing to speak.
		* @param previous - statuses from the previous observation.
		* @param rows - reply rows of the current snapshot.
		* @param visible - whether the row is mounted inside the transcript viewport.
		* @returns node keys that should flash now.
		*/
		function finishedVisibly(previous, rows, visible) {
			const finished = [];
			for (const [nodeKey, row] of rows) {
				if (previous.get(nodeKey) !== "running") continue;
				if (row.status === "running") continue;
				if (row.messageId === void 0 || row.text === "") continue;
				if (!visible(nodeKey)) continue;
				finished.push(nodeKey);
			}
			return finished;
		}
		/** How long a settled answer keeps its button revealed without hover. */
		const OVERLAY_FLASH_MS = 2e3;
		// src/client/SpeakOverlays.tsx
		/** Assistant rows the overlay can anchor to. */
		const ROW_SELECTOR = "[data-chat-flow-kind=\"assistant-step\"]";
		/** Marks the row that hosts an overlay; scoped so the host layout is intact. */
		const ROW_CLASS = "ru-tts-answerRow";
		/** The absolutely positioned host the button is portaled into. */
		const OVERLAY_CLASS = "ru-tts-answerOverlay";
		/** The transcript viewport, when the host renders one. */
		const SCROLLER_SELECTOR = "[data-conversation-scroll]";
		/** @param row - reply row of the current snapshot. @returns the answer such a row can speak. */
		function speakableAnswer(row) {
			if (row.status === "running" || row.messageId === void 0) return void 0;
			return {
				nodeKey: row.nodeKey,
				messageId: row.messageId,
				text: row.text,
				...row.model === void 0 ? {} : { model: row.model }
			};
		}
		/** @returns whether two mounts describe the same answer content. */
		function sameAnswer(left, right) {
			return left.messageId === right.messageId && left.text === right.text && left.model === right.model;
		}
		/**
		* Whether the answer is rendered inside the transcript viewport right now.
		* @param row - the Assistant row element.
		* @returns true when the row has layout and intersects the scrollport.
		*/
		function answerIsVisible(row) {
			if (!row.isConnected || row.getClientRects().length === 0) return false;
			const bounds = row.getBoundingClientRect();
			const scroller = row.closest(SCROLLER_SELECTOR);
			if (scroller === null) return bounds.bottom > 0 && bounds.top < window.innerHeight;
			const viewport = scroller.getBoundingClientRect();
			return bounds.bottom > viewport.top && bounds.top < viewport.bottom;
		}
		/**
		* Whether a mutation can affect overlay mounts.
		*
		* Only Assistant-row additions and removals count, plus any `hidden` toggle:
		* folding and expanding a process flips the attribute on a container, which
		* reveals or hides the rows inside without touching them individually.
		* @param record - one mutation record.
		* @returns true when the manager should rescan the Chat DOM.
		*/
		function relevantMutation(record) {
			if (record.type === "attributes") return record.target instanceof Element;
			const nodes = [...record.addedNodes, ...record.removedNodes];
			for (const node of nodes) {
				if (node.nodeType !== Node.ELEMENT_NODE) continue;
				const element = node;
				if (element.matches(ROW_SELECTOR) || element.querySelector(ROW_SELECTOR) !== null) return true;
			}
			return false;
		}
		/** Remove one overlay host and the row class it relied on. */
		function detach(mount) {
			mount.overlay.remove();
			mount.row.classList.remove(ROW_CLASS);
		}
		/** The flat speak button inside one overlay host. */
		function AnswerSpeakView({ entry, flashing, ensureStatus, t }) {
			const control = useSpeakControl({
				messageId: entry.messageId,
				text: entry.text,
				model: entry.model
			}, ensureStatus);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "ru-tts-answerOverlayInner",
				"data-flash": flashing ? "true" : void 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SpeakButton, {
					control,
					label: t("speak"),
					ariaLabel: `${t("speak")}: ${excerptOf(entry.text)}`
				})
			});
		}
		const AnswerSpeak = (0, react.memo)(AnswerSpeakView);
		/**
		* Attach one speak button to each visible Assistant answer of the session.
		*
		* Rendered in the composer dock seat so it lives for the whole Session and can
		* follow row mounting, folding and scrolling without owning any audio.
		*/
		function SpeakOverlays({ sessionId, useChat, useProjection, ensureStatus, t }) {
			const chat = useChat((snapshot) => snapshot);
			const selectedModel = useProjection("modelSelection", selectedModelOf);
			const rows = (0, react.useMemo)(() => replyRows(chat, selectedModel), [chat, selectedModel]);
			const rowsRef = (0, react.useRef)(rows);
			const sessionRef = (0, react.useRef)(sessionId);
			const statusesRef = (0, react.useRef)(/* @__PURE__ */ new Map());
			const [mounts, setMounts] = (0, react.useState)(() => /* @__PURE__ */ new Map());
			const mountedRef = (0, react.useRef)(mounts);
			const timersRef = (0, react.useRef)(/* @__PURE__ */ new Map());
			const [flashing, setFlashing] = (0, react.useState)(() => /* @__PURE__ */ new Set());
			/** Changes when a visible answer appears, settles or changes its content. */
			const settledSignature = (0, react.useMemo)(() => {
				let signature = "";
				for (const row of rows.values()) {
					if (row.status === "running" || row.messageId === void 0) continue;
					signature += `${row.nodeKey}:${row.messageId}:${row.text.length}:${row.model ?? ""};`;
				}
				return signature;
			}, [rows]);
			/** Changes on every status transition, which is all the flash needs. */
			const statusSignature = (0, react.useMemo)(() => {
				let signature = "";
				for (const row of rows.values()) signature += `${row.nodeKey}:${row.status};`;
				return signature;
			}, [rows]);
			const isVisible = (0, react.useCallback)((nodeKey) => {
				const mount = mountedRef.current.get(nodeKey);
				return mount !== void 0 && answerIsVisible(mount.row);
			}, []);
			/** Reconcile the overlay hosts with the Assistant rows currently in the DOM. */
			const sync = (0, react.useCallback)(() => {
				const entries = rowsRef.current;
				const previous = mountedRef.current;
				const next = /* @__PURE__ */ new Map();
				let changed = false;
				for (const row of document.querySelectorAll(ROW_SELECTOR)) {
					const nodeKey = row.dataset.chatNodeKey;
					if (nodeKey === void 0) continue;
					if (row.dataset.chatGroupPart === "reasoning") continue;
					if (row.hasAttribute("hidden") || !row.isConnected) continue;
					if (row.getClientRects().length === 0) continue;
					const entry = entries.get(nodeKey);
					if (entry === void 0) continue;
					const answer = speakableAnswer(entry);
					if (answer === void 0) continue;
					const existing = previous.get(nodeKey);
					if (existing !== void 0 && existing.row === row) {
						if (sameAnswer(existing.entry, answer)) {
							next.set(nodeKey, existing);
							continue;
						}
						next.set(nodeKey, {
							row,
							overlay: existing.overlay,
							entry: answer
						});
						changed = true;
						continue;
					}
					if (existing !== void 0) detach(existing);
					const overlay = document.createElement("div");
					overlay.className = OVERLAY_CLASS;
					overlay.dataset.ruTtsMessage = answer.messageId;
					row.classList.add(ROW_CLASS);
					row.prepend(overlay);
					next.set(nodeKey, {
						row,
						overlay,
						entry: answer
					});
					changed = true;
				}
				for (const [nodeKey, mount] of previous) {
					if (next.has(nodeKey)) continue;
					detach(mount);
					changed = true;
				}
				mountedRef.current = next;
				if (changed) setMounts(next);
			}, []);
			/** Reveal the given answers for the flash window and schedule the fade. */
			const reveal = (0, react.useCallback)((nodeKeys) => {
				if (nodeKeys.length === 0) return;
				setFlashing((previous) => {
					const next = new Set(previous);
					for (const nodeKey of nodeKeys) next.add(nodeKey);
					return next;
				});
				for (const nodeKey of nodeKeys) {
					const existing = timersRef.current.get(nodeKey);
					if (existing !== void 0) window.clearTimeout(existing);
					const timer = window.setTimeout(() => {
						timersRef.current.delete(nodeKey);
						setFlashing((previous) => {
							if (!previous.has(nodeKey)) return previous;
							const next = new Set(previous);
							next.delete(nodeKey);
							return next;
						});
					}, OVERLAY_FLASH_MS);
					timersRef.current.set(nodeKey, timer);
				}
			}, []);
			(0, react.useLayoutEffect)(() => {
				rowsRef.current = rows;
			}, [rows]);
			(0, react.useLayoutEffect)(() => {
				if (sessionRef.current === sessionId) return;
				sessionRef.current = sessionId;
				for (const timer of timersRef.current.values()) window.clearTimeout(timer);
				timersRef.current.clear();
				for (const mount of mountedRef.current.values()) detach(mount);
				mountedRef.current = /* @__PURE__ */ new Map();
				setMounts(/* @__PURE__ */ new Map());
				statusesRef.current = replyStatuses(rowsRef.current);
				setFlashing(/* @__PURE__ */ new Set());
			}, [sessionId]);
			(0, react.useLayoutEffect)(() => {
				sync();
			}, [
				settledSignature,
				selectedModel,
				sync
			]);
			(0, react.useLayoutEffect)(() => {
				const current = rowsRef.current;
				const finished = finishedVisibly(statusesRef.current, current, isVisible);
				statusesRef.current = replyStatuses(current);
				reveal(finished);
			}, [
				statusSignature,
				isVisible,
				reveal
			]);
			(0, react.useEffect)(() => {
				let frame = null;
				const schedule = () => {
					if (frame !== null) return;
					frame = window.requestAnimationFrame(() => {
						frame = null;
						sync();
					});
				};
				const observer = new MutationObserver((records) => {
					if (!records.some(relevantMutation)) return;
					schedule();
				});
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: ["hidden"]
				});
				schedule();
				return () => {
					observer.disconnect();
					if (frame !== null) window.cancelAnimationFrame(frame);
				};
			}, [sync]);
			(0, react.useEffect)(() => () => {
				for (const timer of timersRef.current.values()) window.clearTimeout(timer);
				timersRef.current.clear();
				for (const mount of mountedRef.current.values()) detach(mount);
				mountedRef.current = /* @__PURE__ */ new Map();
			}, []);
			const portals = [];
			for (const [nodeKey, mount] of mounts) portals.push((0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(AnswerSpeak, {
				entry: mount.entry,
				flashing: flashing.has(nodeKey),
				ensureStatus,
				t
			}), mount.overlay, nodeKey));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: portals });
		}
		// src/client/PlayerBar.tsx
		/**
		* Transport row shared by the session dock: play/pause, a seekable progress
		* track with a buffered-ahead band, a played / buffered readout, pitch-safe
		* rate, volume and mute. The track spans the received audio while a take is
		* still growing and the final duration once it ends.
		* @module dsh-ru-tts/client/PlayerBar
		*/
		/** @returns seconds as `m:ss` for the readout. */
		function time(seconds) {
			const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
			return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
		}
		/** Render the dock's transport controls. */
		function PlayerBar({ state, buffered, rate, volume, muted, onToggle, onSeek, onRateChange, onVolumeChange, onMuteToggle, labels }) {
			const [rateDraft, setRateDraft] = (0, react.useState)(rate.toFixed(1));
			const rateRef = (0, react.useRef)(null);
			const volumeRef = (0, react.useRef)(null);
			const typing = (0, react.useRef)(false);
			(0, react.useEffect)(() => {
				if (!typing.current) setRateDraft(rate.toFixed(1));
			}, [rate]);
			const duration = Math.max(0, state.duration);
			const played = Math.min(duration, Math.max(0, state.currentTime));
			const received = Math.min(duration, Math.max(played, buffered ?? duration));
			const receivedRatio = duration > 0 ? received / duration : 0;
			const playedRatio = duration > 0 ? played / duration : 0;
			(0, react.useEffect)(() => {
				const onRateStep = (direction) => {
					const current = Number(rateRef.current?.value ?? rate);
					onRateChange(stepRate(Number.isFinite(current) ? current : rate, direction));
				};
				const onVolumeStep = (direction) => {
					const current = Number(volumeRef.current?.value ?? volume);
					onVolumeChange(stepVolume(Number.isFinite(current) ? current : volume, direction));
				};
				const rateInput = rateRef.current;
				const volumeInput = volumeRef.current;
				const offRate = rateInput === null ? () => void 0 : bindWheelAdjust(rateInput, onRateStep);
				const offVolume = volumeInput === null ? () => void 0 : bindWheelAdjust(volumeInput, onVolumeStep);
				return () => {
					offRate();
					offVolume();
				};
			}, [
				onRateChange,
				onVolumeChange,
				rate,
				volume
			]);
			const commitRate = () => {
				typing.current = false;
				const parsed = Number(rateDraft);
				onRateChange(rateDraft.trim() !== "" && Number.isFinite(parsed) ? parsed : rate);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "ru-tts-playerBar",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "ru-tts-barAction ru-tts-barPlay",
						"aria-label": state.playing ? labels.pause : labels.play,
						onClick: onToggle,
						children: state.playing ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPauseOutlineRegular, { size: 18 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconPlayOutlineRegular, { size: 18 })
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "ru-tts-trackWrap",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							type: "range",
							className: "ru-tts-track",
							min: 0,
							max: duration || 1,
							step: .01,
							value: played,
							"aria-label": labels.progress,
							"data-ru-tts-played": played.toFixed(3),
							"data-ru-tts-buffered": received.toFixed(3),
							onChange: (event) => {
								onSeek(Number(event.currentTarget.value));
							},
							style: {
								"--ru-tts-played": `${(playedRatio * 100).toFixed(2)}%`,
								"--ru-tts-received": `${(receivedRatio * 100).toFixed(2)}%`
							}
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "ru-tts-time",
							children: [
								time(played),
								" / ",
								time(received)
							]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
						className: "ru-tts-option",
						title: labels.rate,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							ref: rateRef,
							className: "ru-tts-rate",
							type: "number",
							inputMode: "decimal",
							min: MIN_RATE,
							max: 3,
							step: RATE_STEP,
							"aria-label": labels.rate,
							value: rateDraft,
							onFocus: () => {
								typing.current = true;
							},
							onBlur: commitRate,
							onChange: (event) => {
								const raw = event.currentTarget.value;
								setRateDraft(raw);
								const parsed = Number(raw);
								if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= .2 && parsed <= 3) onRateChange(clampRate(parsed));
							},
							onKeyDown: (event) => {
								if (event.key === "Enter") commitRate();
							}
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: muted ? "ru-tts-barAction ru-tts-muted" : "ru-tts-barAction",
						"aria-label": muted ? labels.unmute : labels.mute,
						"aria-pressed": muted,
						onClick: onMuteToggle,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSpeakerOutlineRegular, { size: 14 })
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						ref: volumeRef,
						type: "range",
						className: "ru-tts-volume",
						min: 0,
						max: 1,
						step: .01,
						value: volume,
						"aria-label": labels.volume,
						onChange: (event) => {
							onVolumeChange(Number(event.currentTarget.value));
						}
					})
				]
			});
		}
		// src/client/SpeechDock.tsx
		/**
		* The session speech dock: one full-width row above the composer.
		*
		* It is the only player surface. It stays mounted while the transcript scrolls
		* or a message row is virtualized, identifies the answer being played and moves
		* through the session's answer queue without closing on outside clicks.
		* @module dsh-ru-tts/client/SpeechDock
		*/
		/** The seat the composer chain renders its fallback and elected takeovers in. */
		const COMPOSER_SEAT = "[data-composer-seat]";
		/**
		* Place the dock in its own slot, or in the visible composer seat while a
		* composer takeover hides that slot.
		*
		* The composer chain keeps an elected takeover's fallback mounted but
		* `display: none`, so the dock slot has no layout while a question or an
		* approval replaces the composer. Playback must stay controllable, so this
		* wrapper watches its own layout and portals the same card into the seat,
		* above the takeover. When the host lays out again the card returns to its
		* slot, keeping one player surface either way.
		*
		* Both markers are DSH internals rather than a published API; the browser
		* suite is the canary that notices a rename when the DSH pin moves.
		* @param props - the dock card.
		* @returns the card in its own slot or in the composer seat.
		*/
		function DockSeat({ children }) {
			const hostRef = (0, react.useRef)(null);
			const floatingRef = (0, react.useRef)(null);
			const [seat, setSeat] = (0, react.useState)(null);
			const measure = (0, react.useCallback)(() => {
				const host = hostRef.current;
				if (host === null) return;
				const target = host.getClientRects().length === 0 ? host.closest(COMPOSER_SEAT) : null;
				setSeat((current) => current === target ? current : target);
			}, []);
			(0, react.useLayoutEffect)(() => {
				measure();
			}, [measure]);
			(0, react.useLayoutEffect)(() => {
				const floating = floatingRef.current;
				const parent = floating?.parentElement ?? null;
				if (floating !== null && parent !== null && parent.firstElementChild !== floating) parent.insertBefore(floating, parent.firstElementChild);
			});
			(0, react.useEffect)(() => {
				let frame = null;
				const schedule = () => {
					if (frame !== null) return;
					frame = window.requestAnimationFrame(() => {
						frame = null;
						measure();
					});
				};
				const observer = new MutationObserver((records) => {
					const host = hostRef.current;
					if (host === null) return;
					if (records.some((record) => record.target instanceof Element && record.target.contains(host))) schedule();
				});
				observer.observe(document.body, {
					attributes: true,
					subtree: true,
					attributeFilter: ["style", "hidden"]
				});
				window.addEventListener("resize", schedule);
				schedule();
				return () => {
					observer.disconnect();
					window.removeEventListener("resize", schedule);
					if (frame !== null) window.cancelAnimationFrame(frame);
				};
			}, [measure]);
			if (seat === null) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				ref: hostRef,
				className: "ru-tts-dockHost",
				children
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				ref: hostRef,
				className: "ru-tts-dockHost"
			}), (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				ref: floatingRef,
				className: "ru-tts-dockHost ru-tts-dockHostTakeover",
				children
			}), seat)] });
		}
		/** Render the dock while a session has a take. */
		function SpeechDock({ sessionId, useChat, useProjection, t }) {
			const session = (0, react.useSyncExternalStore)(speechSession.subscribe, speechSession.getState, speechSession.getState);
			const chat = useChat((snapshot) => snapshot);
			const selectedModel = useProjection("modelSelection", selectedModelOf);
			const { rate, volume, highlight: highlightPref, setRate, setVolume } = usePlayerPrefs();
			const [jumpHint, setJumpHint] = (0, react.useState)(null);
			(0, react.useEffect)(() => {
				speechSession.syncSession(sessionId);
			}, [sessionId]);
			(0, react.useEffect)(() => {
				speechSession.setEntries(speechQueue(chat, selectedModel));
			}, [chat, selectedModel]);
			(0, react.useEffect)(() => {
				speechSession.setRate(rate);
			}, [rate]);
			(0, react.useEffect)(() => {
				speechSession.setVolume(volume);
			}, [volume]);
			(0, react.useEffect)(() => {
				const close = () => {
					speechSession.closeAll();
				};
				window.addEventListener("pagehide", close);
				return () => {
					window.removeEventListener("pagehide", close);
				};
			}, []);
			if (session.activeId === null || session.player === null) return null;
			const index = session.entries.findIndex((entry) => entry.messageId === session.activeId);
			const entry = session.entries[index];
			if (entry === void 0) return null;
			const labels = {
				play: t("play"),
				pause: t("pause"),
				progress: t("progress"),
				rate: t("rate"),
				volume: t("volume"),
				mute: t("mute"),
				unmute: t("unmute")
			};
			/** @returns the mounted markup of the playing answer, or undefined. */
			const answerNode = () => {
				return [...document.querySelectorAll("[data-ru-tts-message]")].find((node) => node.dataset.ruTtsMessage === entry.messageId);
			};
			const jump = () => {
				const target = answerNode();
				if (target === void 0) {
					setJumpHint(t("jumpMissing"));
					return;
				}
				setJumpHint(null);
				target.scrollIntoView({
					behavior: "smooth",
					block: "center"
				});
			};
			const canHighlight = speechSession.highlightSupported();
			const highlightState = canHighlight ? highlightPref ? "on" : "off" : "unavailable";
			const highlightLabel = canHighlight ? highlightPref ? t("stopHighlight") : t("highlight") : t("highlightUnavailable");
			const toggleHighlight = () => {
				const on = !highlightPref;
				speechSession.setHighlight(on);
				if (!on) return;
				speechSession.scrollToCurrentWord();
				if (speechSession.answerMounted()) setJumpHint(null);
				else setJumpHint(t("jumpMissing"));
			};
			const card = /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "ru-tts-dock",
				"data-ru-tts-dock": "",
				"data-ru-tts-status": session.player.status,
				"data-ru-tts-current": session.player.currentTime.toFixed(3),
				"data-ru-tts-duration": session.player.duration.toFixed(3),
				"data-ru-tts-buffered": session.player.buffered.toFixed(3),
				"data-ru-tts-index": String(index + 1),
				"data-ru-tts-count": String(session.entries.length),
				"data-ru-tts-rate": rate.toFixed(1),
				"data-ru-tts-muted": String(session.muted),
				"data-ru-tts-highlight": highlightState,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "ru-tts-dockIdentity",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "ru-tts-dockOrdinal",
								children: [
									t("answer"),
									" ",
									index + 1,
									" ",
									t("of"),
									" ",
									session.entries.length
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "ru-tts-dockExcerpt",
								title: entry.text,
								children: entry.excerpt
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "ru-tts-dockActions",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: "ru-tts-dockBuffering",
										role: "status",
										"aria-live": "polite",
										children: [session.player.buffering ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
											label: t("bufferingHint"),
											side: "top",
											delayMs: 200,
											portal: true,
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "ru-tts-bufferingSpinner",
												"aria-hidden": "true"
											})
										}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "ru-tts-visuallyHidden",
											children: session.player.buffering ? t("bufferingHint") : ""
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
										label: t("previous"),
										side: "top",
										delayMs: 200,
										portal: true,
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "ru-tts-dockAction",
											"aria-label": t("previous"),
											disabled: index <= 0,
											onClick: () => {
												speechSession.previous();
											},
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronLeftOutlineRegular, { size: 14 })
										})
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
										label: t("next"),
										side: "top",
										delayMs: 200,
										portal: true,
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "ru-tts-dockAction",
											"aria-label": t("next"),
											disabled: index >= session.entries.length - 1,
											onClick: () => {
												speechSession.next();
											},
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronRightOutlineRegular, { size: 14 })
										})
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
										label: highlightLabel,
										side: "top",
										delayMs: 200,
										portal: true,
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "ru-tts-dockAction",
											"aria-label": highlightLabel,
											"aria-pressed": canHighlight ? highlightPref : void 0,
											"data-ru-tts-highlight-toggle": "",
											onClick: canHighlight ? toggleHighlight : jump,
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconRightUpOutlineRegular, { size: 14 })
										})
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "ru-tts-dockClose",
										"aria-label": t("close"),
										title: t("close"),
										onClick: () => {
											speechSession.closeAll();
										},
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCloseOutlineRegular, { size: 14 })
									})
								]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlayerBar, {
						state: {
							playing: session.player.playing,
							currentTime: session.player.currentTime,
							duration: session.player.duration
						},
						buffered: session.player.buffered,
						rate,
						volume,
						muted: session.muted,
						onToggle: () => {
							speechSession.toggle();
						},
						onSeek: (seconds) => {
							speechSession.seek(seconds);
						},
						onRateChange: setRate,
						onVolumeChange: setVolume,
						onMuteToggle: () => {
							speechSession.toggleMuted();
						},
						labels
					}),
					session.failure === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "ru-tts-dockError",
						role: "alert",
						title: session.failure.message,
						children: t(errorKeyForCode(session.failure.code))
					}),
					jumpHint === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "ru-tts-dockHint",
						children: jumpHint
					})
				]
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(DockSeat, { children: card });
		}
		// src/client/settings-controller.ts
		const FIELDS = [
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("engine"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("servicePath"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("bundlePath"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("onnxRuntimePath"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("voice"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("modelVoiceMap"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("codeBlockMode"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("englishReading"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("tableMode"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("dictionary"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsNumberField)("cacheMaxAgeDays"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsNumberField)("cacheMaxBytes"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsNumberField)("maxChars"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsNumberField)("timeoutMs"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("bundleUrl"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("accentUrl")
		];
		/** Bridge the `ru-tts` configuration namespace onto the card. */
		var TtsSettingsController = class {
			scope;
			form;
			store;
			status = ttsStatusStore();
			unsubscribe;
			constructor(scope) {
				this.scope = scope;
				this.form = new _deepseek_ai_dsh_client_ui_primitives.SettingsFormModel(scope, FIELDS, []);
				this.store = this.form.bind(() => this.projection());
				this.unsubscribe = this.status.subscribe(() => this.store.set(this.projection()));
				refreshTtsStatus();
			}
			/** The slot's injected face. */
			inject() {
				const actions = this.form.actions();
				return {
					hooks: { form: this.store },
					edit: (field, text) => {
						actions.edit(field, text);
					},
					resetField: (field) => actions.resetField(field),
					save: () => this.form.save().then(() => refreshTtsStatus(), () => refreshTtsStatus()),
					discard: () => actions.discard(),
					acceptedEngine: () => normalizeEngine(this.scope.getSnapshot().value?.engine),
					savedVoiceFor: (model) => savedVoiceFor(this.scope.getSnapshot().value, model),
					synthesize: (request) => requestSpeech(request),
					clearCache: async () => {
						try {
							await clearAudioCache();
						} finally {
							await refreshTtsStatus();
						}
					}
				};
			}
			/** Release the form and its status subscription. */
			dispose() {
				this.unsubscribe();
				this.form.dispose();
			}
			projection() {
				const status = this.status.getSnapshot();
				return {
					...this.form.shell(),
					engine: this.form.field("engine"),
					servicePath: this.form.field("servicePath"),
					bundlePath: this.form.field("bundlePath"),
					onnxRuntimePath: this.form.field("onnxRuntimePath"),
					voice: this.form.field("voice"),
					modelVoiceMap: this.form.field("modelVoiceMap"),
					codeBlockMode: this.form.field("codeBlockMode"),
					englishReading: this.form.field("englishReading"),
					tableMode: this.form.field("tableMode"),
					dictionary: this.form.field("dictionary"),
					maxChars: this.form.field("maxChars"),
					timeoutMs: this.form.field("timeoutMs"),
					bundleUrl: this.form.field("bundleUrl"),
					accentUrl: this.form.field("accentUrl"),
					cacheMaxAgeDays: this.form.field("cacheMaxAgeDays"),
					cacheMaxBytes: this.form.field("cacheMaxBytes"),
					cacheStats: status.cache,
					available: status.available,
					bundleInstalled: status.bundleInstalled,
					ready: status.ready,
					detail: status.detail,
					voices: status.voices
				};
			}
		};
		// src/client/document-config.ts
		/** Suffix of a Markdown document, lowercased. */
		const MARKDOWN_SUFFIX = ".md";
		/** Suffix of a plain-text document, lowercased. */
		const TEXT_SUFFIX = ".txt";
		/** @returns the last path segment of a `/`- or `\`-separated path. */
		function fileNameOf(path) {
			const trimmed = path.replace(/[/\\]+$/, "");
			const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
			return cut < 0 ? trimmed : trimmed.slice(cut + 1);
		}
		/** @returns the title the player shows for one document. */
		function documentTitle(path) {
			return fileNameOf(path);
		}
		/** @returns true when the path names a document the read-aloud surfaces accept. */
		function isDocumentPath(path) {
			const name = fileNameOf(path).toLowerCase();
			return name.endsWith(MARKDOWN_SUFFIX) || name.endsWith(TEXT_SUFFIX);
		}
		/**
		* @param path - the file's path.
		* @returns the request format for the whole file: Markdown only where markup exists.
		*/
		function documentFormat(path) {
			return fileNameOf(path).toLowerCase().endsWith(MARKDOWN_SUFFIX) ? "markdown" : "text";
		}
		/** Component-encode one address segment, keeping a drive colon literal. */
		function encodeSegment(segment) {
			return encodeURIComponent(segment).replace(/%3A/gi, ":");
		}
		/**
		* Build the Sidebar resource address of one file.
		*
		* The DSH resource layer names a Session file as
		* `dsh-resource://file/session/<id>/<path>` and resolves the path against the
		* Session's workspace root, so an absolute path keeps its empty first segment.
		* This is the grammar of `sessionFileAddress` in `@deepseek-ai/dsh-util-workspace-path`;
		* the bundle purity gate forbids that value import, so the encoding lives here
		* and must follow the upstream helper when it changes.
		* @param sessionId - the Session whose workspace resolves the path.
		* @param path - absolute or workspace-relative `/`-separated path.
		* @returns the address the right Sidebar opens.
		*/
		function documentAddress(sessionId, path) {
			const encoded = path.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "").split("/").map(encodeSegment).join("/");
			return `dsh-resource://file/session/${encodeSegment(sessionId)}/${encoded}`;
		}
		/**
		* Compare the spellings two DSH surfaces use for one file: the preview header
		* carries the Host's absolute path, while a tree row may carry the path under
		* the workspace root instead.
		* @param left - one spelling.
		* @param right - the other spelling.
		* @returns whether they name the same document.
		*/
		function sameDocumentPath(left, right) {
			const normalize = (path) => path.replace(/\\/g, "/").replace(/\/+$/, "");
			const a = normalize(left);
			const b = normalize(right);
			return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
		}
		// src/client/document-placement.ts
		/**
		* The DSH DOM markers the document surfaces depend on, in one place.
		*
		* None of these are a published API: the right Sidebar and the document preview
		* own them, so a DSH upgrade that renames one breaks a lookup here instead of
		* scattering guesses through the components. The browser suite is the canary.
		* @module dsh-ru-tts/client/document-placement
		*/
		/** Element of the open right Sidebar for one Session. */
		const PANEL_SELECTOR = "[data-sidebar-right-session][data-sidebar-right-open]";
		/** Root of one document preview, carrying its state. */
		const PREVIEW_ROOT_SELECTOR = "[data-textpreview-state]";
		/** Drawn state of a preview showing a text document. */
		const TEXT_STATE = "text";
		/** Row the preview's content is drawn in. */
		const PREVIEW_CONTENT_SELECTOR = "[data-textpreview-content]";
		/**
		* Find the preview a header control sits in.
		* @param anchor - an element inside the preview.
		* @returns the preview's root element, or null outside a preview.
		*/
		function previewRootOf(anchor) {
			const root = anchor?.closest(PREVIEW_ROOT_SELECTOR);
			return root === null || root === void 0 ? null : root;
		}
		/**
		* Find the row a preview draws its document in.
		* @param root - a preview root.
		* @returns the content row of a text preview, or null in any other state.
		*/
		function previewContentOf(root) {
			if (root === null) return null;
			const element = root;
			if (element.dataset.textpreviewState !== TEXT_STATE) return null;
			const content = element.querySelector(PREVIEW_CONTENT_SELECTOR);
			return content === null ? null : content;
		}
		/**
		* Find the open right Sidebar panel of one Session.
		* @param sessionId - the Session whose column is wanted.
		* @param scope - document to search; a test passes a stand-in.
		* @returns the panel, or null while the column is closed or another panel covers it.
		*/
		function openPanelOf(sessionId, scope = document) {
			for (const panel of scope.querySelectorAll(PANEL_SELECTOR)) {
				if (panel.dataset.sidebarRightSession !== sessionId) continue;
				if (panel.getAttribute("data-sidebar-right-open") === "false") continue;
				if (panel.closest("[hidden]") !== null) continue;
				return panel;
			}
			return null;
		}
		/**
		* @param cardHeight - measured height of the player card in CSS pixels.
		* @returns the panel padding that keeps every pane's content above the card.
		*/
		function clearancePadding(cardHeight) {
			return Number.isFinite(cardHeight) && cardHeight > 0 ? `${Math.ceil(cardHeight)}px` : "";
		}
		// src/client/document-prefs.ts
		/**
		* Browser-local document voice: one preference shared by every document take.
		*
		* The voice is a matter of taste per document rather than a Session setting, so
		* it lives beside the playback preferences in `localStorage`; a blocked storage
		* only removes persistence, not the control.
		* @module dsh-ru-tts/client/document-prefs
		*/
		/** Storage key of the remembered document voice. */
		const VOICE_KEY = "ru-tts.document.voice";
		/** @returns the remembered voice id, or null for the engine's own default. */
		function readDocumentVoice() {
			try {
				const raw = localStorage.getItem(VOICE_KEY);
				return raw === null || raw.trim() === "" ? null : raw;
			} catch {
				return null;
			}
		}
		/** @param voice - voice id to remember, or null to forget it. */
		function writeDocumentVoice(voice) {
			try {
				if (voice === null) localStorage.removeItem(VOICE_KEY);
				else localStorage.setItem(VOICE_KEY, voice);
			} catch {}
		}
		// src/client/document-text.ts
		/**
		* Turn a workspace file and a text selection into the text one take speaks.
		*
		* The workspace read is the Session-authorized `workspaceFiles.read` face, so
		* the plugin owns no file-reading route and no path validation of its own. The
		* reader pages the file instead of asking for it whole, sending only an offset
		* so the page size stays the Host's choice (it refuses a read that names a
		* larger page than its own cap); the take is bounded by the document budget.
		* @module dsh-ru-tts/client/document-text
		*/
		/** A document's text that could not be read; the player shows its message. */
		var DocumentError = class extends Error {
			constructor(message) {
				super(message);
				this.name = "DocumentError";
			}
		};
		/**
		* Read a whole document through the workspace face, page by page.
		* @param files - the Session's workspace files face.
		* @param sessionId - the Session whose workspace holds the file.
		* @param path - absolute path of the file.
		* @param signal - aborts the read when the take is replaced or stopped.
		* @returns the file's text, cut at the document budget.
		*/
		async function readDocumentText(files, sessionId, path, signal) {
			const pages = [];
			let length = 0;
			let offset = 1;
			let atEnd = false;
			while (length < DOCUMENT_MAX_CHARS) {
				signal.throwIfAborted();
				const result = await files.read(sessionId, path, { offset }, signal);
				if (!result.ok) throw new DocumentError(`${result.error.code}: ${result.error.message}`);
				const page = result.value;
				if (page.lines <= 0) {
					atEnd = true;
					break;
				}
				pages.push(page.text);
				length += page.text.length + 1;
				if (page.eof) {
					atEnd = true;
					break;
				}
				offset += page.lines;
			}
			const joined = pages.join("\n");
			const text = joined.length > 2e5 ? joined.slice(0, DOCUMENT_MAX_CHARS) : joined;
			return {
				text,
				truncated: !atEnd || text.length < joined.length
			};
		}
		/**
		* Read the part of the document the user selected.
		* @param content - the preview's content row; a selection outside it is ignored.
		* @param selection - the current document selection, or null.
		* @returns the selected text, or null when the selection is empty or elsewhere.
		*/
		function selectionTextOf(content, selection) {
			if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null;
			const range = selection.getRangeAt(0);
			if (!content.contains(range.commonAncestorContainer)) return null;
			const text = range.toString().trim();
			return text === "" ? null : text;
		}
		// src/client/document-speech.ts
		/**
		* Whether a take is still producing audio.
		*
		* A stopped take keeps the card and its document as the surface it stopped on,
		* so naming a document is not the same as reading it.
		* @param state - the document take.
		* @returns whether the card is preparing, loading or playing.
		*/
		function documentTakeRunning(state) {
			if (state.preparing) return true;
			const status = state.player?.status;
			return status === "loading" || status === "playing" || status === "paused";
		}
		/**
		* Read one document through a files face, or reject when the face is absent.
		* @param files - the Session's workspace files face, or undefined on a runtime without it.
		* @returns the document's text.
		*/
		function workspaceReader(files) {
			if (files === void 0) return () => Promise.reject(new DocumentError("the workspace files face is not mounted"));
			return (sessionId, path, signal) => readDocumentText(files, sessionId, path, signal);
		}
		/** @returns the failure a thrown error carries. */
		function failureOf(error) {
			if (error instanceof DocumentError) return {
				code: "unreadable",
				message: error.message
			};
			if (error instanceof TtsClientError) return {
				code: error.code,
				message: error.message
			};
			return {
				code: "generic",
				message: error instanceof Error ? error.message : String(error)
			};
		}
		/** The one document store used by the browser half. */
		var DocumentSpeechStore = class {
			createPlayer;
			voicePreference;
			state;
			listeners = /* @__PURE__ */ new Set();
			player = null;
			claim = null;
			controller = null;
			generation = 0;
			readText;
			/**
			* @param createPlayer - player factory, replaceable in tests.
			* @param readText - whole-file reader, replaceable in tests and mounted late.
			* @param voicePreference - remembered voice access, replaceable in tests.
			*/
			constructor(createPlayer = (options) => new SpeechPlayer(options), readText = workspaceReader(void 0), voicePreference = {
				read: readDocumentVoice,
				write: writeDocumentVoice
			}) {
				this.createPlayer = createPlayer;
				this.voicePreference = voicePreference;
				this.readText = readText;
				const prefs = readPlayerPrefs();
				this.state = {
					document: null,
					text: null,
					truncated: false,
					format: "text",
					selection: false,
					preparing: false,
					player: null,
					rate: prefs.rate,
					volume: prefs.volume,
					muted: false,
					voice: voicePreference.read(),
					failure: null
				};
			}
			/**
			* Replace the whole-file reader once the Session's workspace face is mounted.
			* @param read - the reader every later take uses.
			*/
			useReader(read) {
				this.readText = read;
			}
			/** React external-store subscription. */
			subscribe = (listener) => {
				this.listeners.add(listener);
				return () => {
					this.listeners.delete(listener);
				};
			};
			/** React external-store snapshot. */
			getState = () => this.state;
			/** @returns true while one document owns the take. */
			isActive(sessionId, path) {
				const document = this.state.document;
				return document !== null && document.sessionId === sessionId && sameDocumentPath(document.path, path) && documentTakeRunning(this.state);
			}
			/**
			* Start a take for one document, replacing any other take.
			*
			* The text is a selection when the caller captured one, otherwise the whole
			* file read through the workspace face.
			* @param request - the document and its optional selection.
			*/
			async start(request) {
				const generation = ++this.generation;
				this.stopPlayer();
				this.controller?.abort();
				const controller = new AbortController();
				this.controller = controller;
				const selection = request.selection ?? null;
				this.state = {
					...this.state,
					document: {
						sessionId: request.sessionId,
						path: request.path,
						title: request.title ?? documentTitle(request.path)
					},
					text: null,
					format: selection === null ? documentFormat(request.path) : "text",
					selection: selection !== null,
					preparing: true,
					player: null,
					failure: null
				};
				this.emit();
				let read;
				try {
					read = selection === null ? await this.readText(request.sessionId, request.path, controller.signal) : {
						text: selection,
						truncated: false
					};
				} catch (error) {
					if (generation !== this.generation) return;
					this.state = {
						...this.state,
						preparing: false,
						failure: failureOf(error)
					};
					this.emit();
					return;
				}
				if (generation !== this.generation) return;
				if (read.text.trim() === "") {
					this.state = {
						...this.state,
						preparing: false,
						failure: {
							code: "empty",
							message: "the document has no speakable text"
						}
					};
					this.emit();
					return;
				}
				this.state = {
					...this.state,
					text: read.text,
					truncated: read.truncated,
					preparing: false
				};
				this.playText();
				this.emit();
			}
			/** Stop the audio, keeping the document and its text ready for replay. */
			stop() {
				this.generation += 1;
				this.controller?.abort();
				this.controller = null;
				this.stopPlayer();
				this.state = {
					...this.state,
					preparing: false,
					player: null
				};
				this.emit();
			}
			/** Stop the audio and forget the document. */
			close() {
				this.stop();
				this.state = {
					...this.state,
					document: null,
					text: null,
					truncated: false,
					selection: false,
					failure: null
				};
				this.emit();
			}
			/** Play the current document, restarting it after a stop or a failure. */
			play() {
				if (this.state.text === null) return;
				if (this.player !== null && this.state.player?.status !== "error") {
					this.claimSlot();
					this.player.resume();
					return;
				}
				this.stopPlayer();
				this.state = {
					...this.state,
					failure: null
				};
				this.playText();
				this.emit();
			}
			/** Pause the current take. */
			pause() {
				this.player?.pause();
			}
			/** Toggle play and pause. */
			toggle() {
				if (this.state.player?.playing === true) this.pause();
				else this.play();
			}
			/** @param seconds - target inside the received audio. */
			seek(seconds) {
				this.player?.seek(seconds);
			}
			/** @param rate - shared playback speed the next player starts at. */
			setRate(rate) {
				if (rate === this.state.rate) return;
				this.state = {
					...this.state,
					rate
				};
				this.player?.setRate(rate);
				this.emit();
			}
			/** @param volume - shared gain the next player starts at. */
			setVolume(volume) {
				if (volume === this.state.volume) return;
				this.state = {
					...this.state,
					volume
				};
				this.player?.setVolume(volume);
				this.emit();
			}
			/** @param muted - whether document audio is muted. */
			setMuted(muted) {
				if (muted === this.state.muted) return;
				this.state = {
					...this.state,
					muted
				};
				this.player?.setMuted(muted);
				this.emit();
			}
			/** Toggle mute without changing the volume. */
			toggleMuted() {
				this.setMuted(!this.state.muted);
			}
			/**
			* Remember a voice and restart the current text with it.
			*
			* One request synthesizes one text, so there is no cheap position to resume
			* from: the take restarts from the beginning of the same spoken text.
			* @param voice - voice id, or null for the engine's default.
			*/
			setVoice(voice) {
				if (voice === this.state.voice) return;
				const running = documentTakeRunning(this.state);
				const paused = this.state.player?.status === "paused";
				this.state = {
					...this.state,
					voice
				};
				this.voicePreference.write(voice);
				if (running && this.state.text !== null) {
					this.stopPlayer();
					this.state = {
						...this.state,
						player: null,
						failure: null
					};
					this.playText();
					if (paused) this.player?.pause();
				}
				this.emit();
			}
			/** Create one player for the current text and start it. */
			playText() {
				const text = this.state.text;
				if (text === null) return;
				const player = this.createPlayer({
					rate: this.state.rate,
					volume: this.state.volume,
					muted: this.state.muted,
					onChange: (next) => {
						this.onPlayerChange(player, next);
					}
				});
				this.player = player;
				this.claim = () => {
					player.pause();
				};
				claimPlayback(this.claim);
				const voice = this.state.voice;
				this.state = {
					...this.state,
					player: player.snapshot()
				};
				player.start({
					text,
					format: this.state.format,
					budget: "document",
					...voice === null ? {} : { voice }
				}).catch(() => void 0);
			}
			/** Claim the page's playback slot for the current player. */
			claimSlot() {
				if (this.claim !== null) claimPlayback(this.claim);
			}
			/** Close the player and release its playback slot. */
			stopPlayer() {
				if (this.player !== null) {
					this.player.close();
					this.player = null;
				}
				if (this.claim !== null) {
					releasePlayback(this.claim);
					this.claim = null;
				}
			}
			/** @param player - the player that reported. @param next - its new snapshot. */
			onPlayerChange(player, next) {
				if (this.player !== player) return;
				this.state = next.status === "error" ? {
					...this.state,
					player: next,
					failure: {
						code: next.errorCode ?? "generic",
						message: next.error ?? ""
					}
				} : {
					...this.state,
					player: next
				};
				this.emit();
			}
			emit() {
				for (const listener of this.listeners) listener();
			}
		};
		/** The one document take of the page. */
		const documentSpeech = new DocumentSpeechStore();
		// src/client/DocumentControl.tsx
		/**
		* Read-aloud entry over one document.
		*
		* The preview header's action list is the only seat that knows both the file's
		* Host path and its Session, and it is mounted per open preview. Its occupant
		* renders nothing visible: it resolves the preview's content row from its own
		* node and portals the corner control there, above the document's first line.
		* @module dsh-ru-tts/client/DocumentControl
		*/
		/**
		* Render the corner control over one document.
		* @param props - the previewed file, its Session and copy.
		* @returns the invisible sensor plus the portalled control, or the sensor alone.
		*/
		function DocumentControl({ absolutePath, sessionId, t }) {
			const state = (0, react.useSyncExternalStore)(documentSpeech.subscribe, documentSpeech.getState, documentSpeech.getState);
			const anchorRef = (0, react.useRef)(null);
			const [content, setContent] = (0, react.useState)(null);
			const selectionRef = (0, react.useRef)(null);
			(0, react.useLayoutEffect)(() => {
				const root = previewRootOf(anchorRef.current);
				if (root === null) return void 0;
				const sync = () => {
					setContent((current) => {
						const next = previewContentOf(root);
						return current === next ? current : next;
					});
				};
				sync();
				const observer = new MutationObserver(sync);
				observer.observe(root, {
					attributes: true,
					attributeFilter: ["data-textpreview-state"],
					childList: true,
					subtree: true
				});
				return () => {
					observer.disconnect();
				};
			}, []);
			const document = state.document;
			const active = document !== null && document.sessionId === sessionId && sameDocumentPath(document.path, absolutePath) && documentTakeRunning(state);
			const rememberSelection = (0, react.useCallback)(() => {
				selectionRef.current = content === null ? null : selectionTextOf(content, window.getSelection());
			}, [content]);
			const activate = (0, react.useCallback)(() => {
				if (documentSpeech.isActive(sessionId, absolutePath)) {
					documentSpeech.stop();
					return;
				}
				if (openPanelOf(sessionId) === null) return;
				const selection = selectionRef.current;
				selectionRef.current = null;
				documentSpeech.start({
					sessionId,
					path: absolutePath,
					...selection === null ? {} : { selection }
				});
			}, [absolutePath, sessionId]);
			const sensor = /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				ref: anchorRef,
				className: "ru-tts-docSensor",
				"data-ru-tts-document": absolutePath,
				"aria-hidden": "true"
			});
			if (!isDocumentPath(absolutePath) || content === null) return sensor;
			const label = t(active ? "docStop" : "docRead");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [sensor, (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "ru-tts-docControl",
				"data-ru-tts-doc-control": "",
				"data-active": String(active),
				"aria-label": label,
				"aria-pressed": active,
				title: label,
				onPointerDown: rememberSelection,
				onClick: activate,
				children: active ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconStopFillRegular, { size: 14 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSpeakerOutlineRegular, { size: 14 })
			}), content)] });
		}
		// src/client/document-status.ts
		/**
		* @param state - the document take.
		* @returns the locale key naming what the card is doing.
		*/
		function documentStatusKey(state) {
			if (state.preparing) return "docPreparing";
			const status = state.player?.status;
			if (status === void 0) return "docStopped";
			if (status === "loading") return "docPreparing";
			switch (status) {
				case "playing": return "docPlaying";
				case "paused": return "docPaused";
				case "ended": return "docEnded";
				case "error": return "docStopped";
				default: return "docStopped";
			}
		}
		// src/client/DocumentDock.tsx
		/**
		* The document player: one card at the bottom of the right Sidebar.
		*
		* The card is portalled into the open Sidebar panel rather than positioned over
		* the frame, so it spans the panel's full width, follows it in both the docked
		* and the fullscreen presentation, and shares its clipping. While it is mounted
		* the panel reserves its height, so the last line of the document stays above
		* the card instead of behind it.
		* @module dsh-ru-tts/client/DocumentDock
		*/
		/** How long the card waits for the Sidebar it was started into before stopping. */
		const PANEL_WAIT_MS = 5e3;
		/**
		* Render the document card inside the open Sidebar.
		* @param props - localized copy.
		* @returns the portalled card, or nothing while no document take exists.
		*/
		function DocumentDock({ t }) {
			const state = (0, react.useSyncExternalStore)(documentSpeech.subscribe, documentSpeech.getState, documentSpeech.getState);
			const status = (0, react.useSyncExternalStore)(ttsStatusStore().subscribe, ttsStatusStore().getSnapshot, ttsStatusStore().getSnapshot);
			const { rate, volume, setRate, setVolume } = usePlayerPrefs();
			const [panel, setPanel] = (0, react.useState)(null);
			const [card, setCard] = (0, react.useState)(null);
			const attached = (0, react.useRef)(false);
			const seen = (0, react.useRef)(false);
			const hasDocument = state.document !== null;
			(0, react.useEffect)(() => {
				if (hasDocument) ensureTtsStatus();
			}, [hasDocument]);
			const sessionId = state.document?.sessionId ?? null;
			const documentPath = state.document?.path ?? null;
			(0, react.useEffect)(() => {
				documentSpeech.setRate(rate);
			}, [rate]);
			(0, react.useEffect)(() => {
				documentSpeech.setVolume(volume);
			}, [volume]);
			(0, react.useEffect)(() => {
				const voice = state.voice;
				if (voice === null || status.voices.length === 0) return;
				if (!status.voices.some((candidate) => candidate.id === voice)) documentSpeech.setVoice(null);
			}, [status, state.voice]);
			(0, react.useEffect)(() => {
				if (sessionId === null) {
					setPanel(null);
					return;
				}
				const sync = () => {
					setPanel((current) => {
						const next = openPanelOf(sessionId);
						return current === next ? current : next;
					});
				};
				let pending = 0;
				const sensorPresent = () => {
					const identity = documentSpeech.getState().document;
					if (identity === null) return false;
					for (const sensor of document.querySelectorAll("[data-ru-tts-document]")) {
						const path = sensor.getAttribute("data-ru-tts-document");
						if (path !== null && sameDocumentPath(path, identity.path)) return true;
					}
					return false;
				};
				const check = () => {
					if (pending !== 0) return;
					pending = window.setTimeout(() => {
						pending = 0;
						if (!attached.current || documentSpeech.getState().document === null) return;
						if (sensorPresent()) seen.current = true;
						else if (seen.current) {
							seen.current = false;
							documentSpeech.stop();
						}
					}, 300);
				};
				sync();
				const observer = new MutationObserver(() => {
					sync();
					check();
				});
				observer.observe(document.body, {
					attributes: true,
					attributeFilter: ["data-sidebar-right-open", "hidden"],
					childList: true,
					subtree: true
				});
				return () => {
					observer.disconnect();
					window.clearTimeout(pending);
				};
			}, [sessionId]);
			const attachedFor = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				seen.current = false;
			}, [documentPath]);
			(0, react.useLayoutEffect)(() => {
				if (attachedFor.current !== documentPath) {
					attachedFor.current = documentPath;
					attached.current = false;
				}
				if (panel !== null) {
					attached.current = true;
					return;
				}
				if (!attached.current || state.document === null) return;
				attached.current = false;
				documentSpeech.stop();
			}, [
				panel,
				state.document,
				documentPath
			]);
			(0, react.useEffect)(() => {
				if (panel !== null || state.document === null) return void 0;
				const timer = window.setTimeout(() => {
					if (documentSpeech.getState().document !== null && !attached.current) documentSpeech.stop();
				}, PANEL_WAIT_MS);
				return () => {
					window.clearTimeout(timer);
				};
			}, [panel, state.document]);
			(0, react.useLayoutEffect)(() => {
				if (panel === null || card === null) return void 0;
				const previous = panel.style.paddingBottom;
				const apply = () => {
					const padding = clearancePadding(card.getBoundingClientRect().height);
					if (panel.style.paddingBottom !== padding) panel.style.paddingBottom = padding;
				};
				apply();
				const observer = new ResizeObserver(apply);
				observer.observe(card);
				return () => {
					observer.disconnect();
					panel.style.paddingBottom = previous;
				};
			}, [panel, card]);
			(0, react.useEffect)(() => {
				const leave = () => {
					documentSpeech.close();
				};
				window.addEventListener("pagehide", leave);
				return () => {
					window.removeEventListener("pagehide", leave);
				};
			}, []);
			const close = (0, react.useCallback)(() => {
				documentSpeech.close();
			}, []);
			const stop = (0, react.useCallback)(() => {
				documentSpeech.stop();
			}, []);
			const identity = state.document;
			if (identity === null || panel === null) return null;
			const player = state.player;
			const labels = {
				play: t("play"),
				pause: t("pause"),
				progress: t("progress"),
				rate: t("rate"),
				volume: t("volume"),
				mute: t("mute"),
				unmute: t("unmute")
			};
			const voices = voiceOptions(status.voices, state.voice ?? "");
			return (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: setCard,
				className: "ru-tts-docDock",
				"data-ru-tts-doc-dock": "",
				"data-ru-tts-status": player?.status ?? "idle",
				"data-ru-tts-current": (player?.currentTime ?? 0).toFixed(3),
				"data-ru-tts-duration": (player?.duration ?? 0).toFixed(3),
				"data-ru-tts-buffered": (player?.buffered ?? 0).toFixed(3),
				"data-ru-tts-selection": String(state.selection),
				style: { zIndex: "45" },
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "ru-tts-docIdentity",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "ru-tts-docTitle",
								title: identity.path,
								children: identity.title
							}),
							state.selection ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "ru-tts-docBadge",
								children: t("docSelection")
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "ru-tts-docState",
								role: "status",
								"aria-live": "polite",
								children: t(documentStatusKey(state))
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "ru-tts-dockAction",
								"aria-label": t("stop"),
								title: t("stop"),
								disabled: player === null,
								onClick: stop,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconStopFillRegular, { size: 14 })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "ru-tts-docVoice",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "ru-tts-visuallyHidden",
									children: t("docVoice")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
									className: "ru-tts-docVoiceSelect",
									value: state.voice ?? "",
									onChange: (event) => {
										documentSpeech.setVoice(event.currentTarget.value === "" ? null : event.currentTarget.value);
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "",
										children: t("voiceDefault")
									}), voices.map((voice) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: voice.id,
										children: voiceLabel(voice.id, {
											female: t("voiceLabelFemale"),
											male: t("voiceLabelMale")
										})
									}, voice.id))]
								})]
							}),
							state.truncated ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "ru-tts-docNote",
								children: t("docTruncated")
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "ru-tts-dockClose",
								"aria-label": t("close"),
								title: t("close"),
								onClick: close,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCloseOutlineRegular, { size: 14 })
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlayerBar, {
						state: {
							playing: player?.playing ?? false,
							currentTime: player?.currentTime ?? 0,
							duration: player?.duration ?? 0
						},
						buffered: player?.buffered ?? 0,
						rate,
						volume,
						muted: state.muted,
						onToggle: () => {
							documentSpeech.toggle();
						},
						onSeek: (seconds) => {
							documentSpeech.seek(seconds);
						},
						onRateChange: setRate,
						onVolumeChange: setVolume,
						onMuteToggle: () => {
							documentSpeech.toggleMuted();
						},
						labels
					}),
					state.failure === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "ru-tts-docError",
						role: "alert",
						title: state.failure.message,
						children: t(state.failure.code === "unreadable" ? "docUnreadable" : errorKeyForCode(state.failure.code))
					})
				]
			}), panel);
		}
		// src/client/DocumentMenuIcon.tsx
		/**
		* Render the entry's icon.
		* @returns the speaker glyph the menu sizes and colors.
		*/
		function DocumentMenuIcon() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconSpeakerOutlineRegular, { size: 14 });
		}
		// src/client/context-menu.ts
		/**
		* The read-aloud entry of the `file` context menu.
		*
		* DSH opens one `file` target family from the sidebar tree rows and from the
		* preview's path, so one contribution reaches both surfaces. The resolver stays
		* pure: it only decides which action to show, and the wiring supplies the effect
		* on the document take and the Sidebar.
		* @module dsh-ru-tts/client/context-menu
		*/
		/** Icon key the entry's glyph is registered under. */
		const DOCUMENT_MENU_ICON = "ru-tts.document";
		/**
		* Resolve the menu entry for one captured target.
		* @param target - the file the menu was opened on.
		* @param host - the take and the Sidebar navigation.
		* @param labels - localized copy.
		* @returns one action, or none for a file this plugin does not read.
		*/
		function documentMenuActions(target, host, labels) {
			if (!isDocumentPath(target.path)) return [];
			if (host.isActive(target.sessionId, target.path)) return [{
				id: "stop",
				label: labels.stop,
				icon: { key: DOCUMENT_MENU_ICON },
				run: () => {
					host.stop();
				}
			}];
			return [{
				id: "read",
				label: labels.read,
				icon: { key: DOCUMENT_MENU_ICON },
				run: () => {
					host.open(target.sessionId, target.path);
					host.start(target.sessionId, target.path);
				}
			}];
		}
		// src/client/styles.ts
		/** Plugin-owned stylesheet, injected for the lifetime of the client plugin. */
		const CSS$1 = `
.ru-tts-root { display: inline-flex; align-items: center; gap: 4px; order: 1; }
/* The host renders usage and the message clock in the row's last cell. Put
   the speak entry directly in front of it, whatever the other icons do. */
[data-clock='end']:has(.ru-tts-root) > :last-child { order: 2; }
.ru-tts-button {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 6px;
  border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.ru-tts-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ru-tts-button[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); }
.ru-tts-failure { display: inline-flex; color: var(--dsw-alias-state-error-primary); }
.ru-tts-banner {
  margin: 0 0 12px; padding: 8px 10px; font-size: 12px; line-height: 18px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
}
.ru-tts-banner-warn { color: var(--dsw-alias-state-error-primary); }
.ru-tts-bundle, .ru-tts-audition {
  display: flex; flex-direction: column; gap: 8px; margin-top: 16px;
  padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2);
}
.ru-tts-bundleTitle { margin: 0; font-size: 14px; color: var(--dsw-alias-label-primary); }
.ru-tts-cacheUsage { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-bundleMeta, .ru-tts-auditionHint {
  margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary);
}
.ru-tts-fieldError { margin: 0; font-size: 12px; color: var(--dsw-alias-state-error-primary); }
.ru-tts-progress { width: 100%; height: 8px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-bundleFile { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ru-tts-bundleActions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ru-tts-accentPicker { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ru-tts-modeTitle { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-mode { display: inline-flex; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modeButton { height: 28px; padding: 0 10px; border: 0; border-right: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; }
.ru-tts-modeButton:last-child { border-right: 0; }
.ru-tts-modeButton:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-modeButtonActive { background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); }
.ru-tts-modeButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-buttonLabeled {
  align-self: flex-start; height: 28px; padding: 0 14px; font-size: 12px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer;
}
.ru-tts-buttonLabeled:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-buttonLabeled:disabled { opacity: 0.6; cursor: default; }
@media (hover: hover) {
  [data-actions-reveal="hover"]:has(.ru-tts-button[aria-pressed="true"]) .actions { opacity: 1; }
  [data-actions-reveal="hover"]:has(.ru-tts-button[aria-pressed="true"]) .actions { opacity: 1; }
}
/* The dock's own slot host: a plain block, so losing its layout (the composer
   chain hides its fallback while a takeover is elected) is observable. While
   that slot is hidden the same card leads the composer seat, above the elected
   takeover; the seat's own gap keeps the spacing. */
.ru-tts-dockHost { display: block; }
.ru-tts-dock {
  display: flex; flex-direction: column; gap: 6px;
  /* Same content width and horizontal placement as the composer card. */
  width: calc(100% - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-side-clearance, 0px));
  max-width: var(--dsh-composer-card-max-width, 100%);
  margin: 0 auto;
  padding: 8px var(--dsh-composer-dock-inset, 0px);
  box-sizing: border-box;
  /* Read-aloud copy follows the chat's content font size, not a fixed px. */
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(20px + var(--dsh-content-font-delta, 0px));
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
}
.ru-tts-dockIdentity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ru-tts-dockOrdinal { flex: none; color: var(--dsw-alias-label-tertiary); }
.ru-tts-dockExcerpt {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ru-tts-dockActions { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.ru-tts-dockBuffering { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: none; }
.ru-tts-bufferingSpinner {
  width: 11px; height: 11px; box-sizing: border-box; border-radius: 50%;
  border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary);
  animation: ru-tts-spin 700ms linear infinite;
}
@keyframes ru-tts-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ru-tts-bufferingSpinner { animation: none; } }
.ru-tts-visuallyHidden {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
.ru-tts-dockAction, .ru-tts-barAction, .ru-tts-dockClose {
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 2px; border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.ru-tts-dockAction:hover, .ru-tts-barAction:hover, .ru-tts-dockClose:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
.ru-tts-dockAction:disabled { opacity: 0.4; cursor: default; }
.ru-tts-barPlay { width: 30px; height: 30px; }
.ru-tts-playerBar { display: flex; align-items: center; gap: 10px; }
.ru-tts-trackWrap { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.ru-tts-track {
  flex: 1; min-width: 60px; height: 6px; appearance: none; border-radius: 3px;
  background-color: var(--dsw-alias-border-l3);
  background-image: linear-gradient(
    to right,
    var(--dsw-alias-brand-primary) 0 var(--ru-tts-played, 0%),
    color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-bg-layer-2)) var(--ru-tts-played, 0%) var(--ru-tts-received, 0%),
    var(--dsw-alias-border-l2) var(--ru-tts-received, 0%) 100%
  );
}
.ru-tts-track::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-brand-primary); }
.ru-tts-time { flex: none; color: var(--dsw-alias-label-tertiary); }
.ru-tts-option { display: inline-flex; align-items: center; gap: 6px; }
.ru-tts-rate {
  width: 52px; height: 22px; padding: 0 6px; box-sizing: border-box;
  font-size: 11px; font-variant-numeric: tabular-nums;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
}
.ru-tts-volume { width: 72px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-muted { position: relative; color: var(--dsw-alias-state-error-primary); }
.ru-tts-muted::after {
  content: ''; position: absolute; width: 18px; height: 1.5px;
  background: currentColor; transform: rotate(-45deg);
}
.ru-tts-dockError, .ru-tts-dockHint { color: var(--dsw-alias-state-error-primary); }
/* The latched current-word paint. It is the only style the highlight applies:
   the range and its text nodes stay untouched. */
::highlight(ru-tts-current-word) { background-color: rgb(255 200 0 / 45%); }
/* Speak overlay at the start of a visible answer. The row gains a positioning
   context and an absolutely positioned host; the button never takes layout. */
.ru-tts-answerRow { position: relative; }
.ru-tts-answerOverlay { position: absolute; top: -2px; left: -12px; z-index: 2; display: inline-flex; }
.ru-tts-answerOverlayInner { display: inline-flex; opacity: 0; transition: opacity 160ms ease; }
.ru-tts-answerOverlayInner[data-flash="true"],
.ru-tts-answerOverlayInner:hover,
.ru-tts-answerOverlayInner:focus-within { opacity: 1; }
/* The reveal sits on top of the text, so the control carries its own opaque
   surface and a soft edge instead of reading as a glyph on the first line. */
.ru-tts-answerOverlay .ru-tts-button {
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);
}
.ru-tts-answerOverlay .ru-tts-button:hover {
  /* The hover token is translucent; keep the base surface underneath so the
     first line of the answer never shows through the revealed control. */
  background-color: var(--dsw-alias-bg-layer-2);
  background-image: linear-gradient(
    var(--dsw-alias-interactive-bg-hover),
    var(--dsw-alias-interactive-bg-hover)
  );
}

@media (hover: none) { .ru-tts-answerOverlayInner { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ru-tts-answerOverlayInner { transition: none; } }
.ru-tts-details > summary { cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.ru-tts-reading { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2); }
.ru-tts-choice { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.ru-tts-choice select { height: 32px; padding: 0 8px; box-sizing: border-box; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-choice small { color: var(--dsw-alias-label-tertiary); }
.ru-tts-expander { border-top: 1px solid var(--dsw-alias-border-l2); margin-top: 12px; padding-top: 10px; }
.ru-tts-expanderSummary { display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary); list-style: none; }
.ru-tts-expanderSummary::-webkit-details-marker { display: none; }
.ru-tts-expanderSummary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.ru-tts-expanderChevron { flex: none; color: var(--dsw-alias-label-tertiary); transition: transform 120ms ease; }
.ru-tts-expander[open] .ru-tts-expanderChevron { transform: rotate(90deg); }
.ru-tts-expanderBody { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.ru-tts-readingField { display: flex; flex-direction: column; gap: 4px; }
.ru-tts-readingLabel { font-size: 12px; color: var(--dsw-alias-label-primary); }
.ru-tts-readingHint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelRow { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.ru-tts-modelRow > .ru-tts-choice, .ru-tts-modelRow > .ru-tts-readingField { flex: 1 1 200px; min-width: 160px; }
.ru-tts-modelAddRow { display: flex; align-items: center; gap: 6px; }
.ru-tts-modelAddRow > .ru-tts-bundleButton, .ru-tts-modelRow > .ru-tts-bundleButton { height: 32px; }
.ru-tts-modelRow > .ru-tts-bundleButton { align-self: flex-end; }
.ru-tts-modelPicker { position: relative; flex: 1 1 auto; min-width: 160px; }
.ru-tts-modelInput { width: 100%; height: 32px; box-sizing: border-box; padding: 0 8px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modelOptions { position: absolute; z-index: 20; top: calc(100% + 2px); left: 0; right: 0; max-height: 240px; overflow: auto; padding: 4px; box-sizing: border-box; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-modelOption { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 6px 8px; text-align: left; border: none; border-radius: var(--dsw-radius-sm); background: transparent; cursor: pointer; }
.ru-tts-modelOption:hover, .ru-tts-modelOptionActive { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-modelOptionName { font-size: 13px; color: var(--dsw-alias-label-primary); }
.ru-tts-modelOptionMeta { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelOptionMeta code { font-family: ui-monospace, monospace; }
.ru-tts-modelOptionEmpty { margin: 0; padding: 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-modelOptionError { display: block; margin-top: 2px; color: var(--dsw-alias-state-error-primary); font-size: 11px; }
.ru-tts-select { height: 32px; padding: 0 8px; box-sizing: border-box; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-bundleButton { align-self: flex-start; height: 28px; padding: 0 12px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer; }
.ru-tts-bundleButton:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-bundleButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-barOptions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ru-tts-auditionInput { max-width: 560px; width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-dictionaryTable { display: flex; flex-direction: column; max-width: 900px; }
.ru-tts-dictionaryTableHead, .ru-tts-dictionaryRow { display: grid; grid-template-columns: minmax(80px, 1fr) minmax(100px, 1.3fr) minmax(70px, 1fr) 64px; align-items: center; }
.ru-tts-dictionaryTableHead { padding: 4px 0 6px; border-bottom: 1px solid var(--dsw-alias-border-l3); font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.ru-tts-dictionaryRow { padding: 6px 0; border-bottom: 1px solid var(--dsw-alias-border-l3); }
.ru-tts-dictionaryRow:last-child { border-bottom: none; }
.ru-tts-dictionaryTableHead > span, .ru-tts-dictionaryRow > :not(.ru-tts-fieldError) { min-width: 0; padding: 0 10px; }
.ru-tts-dictionaryTableHead > span:first-child, .ru-tts-dictionaryRow > :first-child { padding-left: 0; }
.ru-tts-dictionaryRowActions { padding-right: 0 !important; display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
.ru-tts-dictionaryTableHead > span + span, .ru-tts-dictionaryRow > :not(:first-child):not(.ru-tts-fieldError) { border-left: 1px solid var(--dsw-alias-border-l3); }
.ru-tts-dictionaryFrom { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.ru-tts-dictionaryTo { font-size: 13px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.ru-tts-dictionaryForms { font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.ru-tts-dictionaryRow .ru-tts-fieldError { grid-column: 1 / -1; }
.ru-tts-iconButton { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: none; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.ru-tts-iconButton:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.ru-tts-iconButtonDanger:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); }
.ru-tts-iconButton:disabled { opacity: 0.6; cursor: default; }
.ru-tts-dictionaryForm { display: flex; flex-direction: column; gap: 8px; max-width: 900px; }
.ru-tts-dictionaryInput { width: 100%; box-sizing: border-box; padding: 5px 7px; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); }
.ru-tts-dictionaryInput:disabled { opacity: 0.6; cursor: default; }
.ru-tts-dictionaryActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
/* The preview header sensor: no box, so the action list keeps its layout. */
.ru-tts-docSensor { display: none; }
/* The read-aloud control over the document's top-left corner. It is a direct
   child of the preview's content row, which is positioned and isolated, so the
   inset is measured from the row’s corner and the layer sits above the body. */
.ru-tts-docControl {
  position: absolute; inset-block-start: 8px; inset-inline-start: 8px; z-index: 2;
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
  box-sizing: border-box; cursor: pointer; opacity: 0; pointer-events: none;
  transition: opacity 120ms ease-out;
}
.ru-tts-docControl:hover { color: var(--dsw-alias-label-primary); }
.ru-tts-docControl:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ru-tts-docControl[data-active="true"] { color: var(--dsw-alias-brand-primary); }
[data-textpreview-content]:hover > .ru-tts-docControl,
[data-textpreview-content] > .ru-tts-docControl:focus-visible,
[data-textpreview-content] > .ru-tts-docControl[data-active="true"] { opacity: 1; pointer-events: auto; }
@media (hover: none) { .ru-tts-docControl { opacity: 1; pointer-events: auto; } }
@media (prefers-reduced-motion: reduce) { .ru-tts-docControl { transition: none; } }
/* The player card: a child of the right Sidebar’s panel, pinned to its bottom
   edge and spanning the panel’s full width. The panel paints no background of
   its own at this layer, so the card brings one. */
.ru-tts-docDock {
  position: absolute; inset-inline: 0; bottom: 0;
  display: flex; flex-direction: column; gap: 4px;
  padding: 8px 10px; box-sizing: border-box;
  font-size: 12px; line-height: 18px;
  border-top: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  pointer-events: auto;
}
.ru-tts-docIdentity { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ru-tts-docTitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.ru-tts-docBadge {
  flex: none; padding: 0 6px; border-radius: 999px;
  background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-secondary);
}
.ru-tts-docState { flex: none; color: var(--dsw-alias-label-tertiary); }
.ru-tts-docVoice { display: inline-flex; align-items: center; flex: none; min-width: 0; }
.ru-tts-docVoiceSelect {
  max-width: 120px; height: 22px; padding: 0 4px; box-sizing: border-box;
  font-size: 11px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
}
.ru-tts-docError { color: var(--dsw-alias-state-error-primary); }
.ru-tts-docNote {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
}
`;
		/** Inject the stylesheet, replacing any earlier copy from a rebuild. */
		function injectStyles() {
			const existing = document.querySelector("style[data-plugin-css=\"dsh-ru-tts/styles\"]");
			if (existing !== null) return () => {
				existing.remove();
			};
			const tag = document.createElement("style");
			tag.dataset.pluginCss = "dsh-ru-tts/styles";
			tag.textContent = CSS$1;
			document.head.appendChild(tag);
			return () => {
				tag.remove();
			};
		}
		// src/client/registration.ts
		/**
		* Register one component in a DSH slot whose declaration is not part of this
		* build; the framework's registration waits for the declaring plugin.
		* @param ctx - the client context.
		* @param name - slot name.
		* @param options - registration options including that name.
		* @param component - the component to render.
		*/
		function registerSlot(ctx, name, options, component) {
			ctx.effect(() => {
				const slots = ctx.slots;
				return slots.inject(name, () => slots.register(options, component));
			}, `dsh-ru-tts: slot ${name}`);
		}
		/**
		* Run one setup once every named service is mounted.
		* @param ctx - the client context.
		* @param names - required service names.
		* @param setup - receives a context with those services.
		*/
		function withServices(ctx, names, setup) {
			ctx.inject.call(ctx, names, setup);
		}
		// src/client/index.ts
		/** Required client services. */
		const inject = [
			"slots",
			"locale",
			"configForms",
			"remote",
			"remote.session"
		];
		/** The lazy engine-status probe injected into every speak seat. */
		const injectStatus = () => ({ ensureStatus: () => {
			ensureTtsStatus();
		} });
		/** Slots DSH declares outside this package's build typings. */
		const DOCUMENT_ACTIONS_SLOT = "sidebar.right.tab.document.actions";
		const OVERLAY_SLOT = "shell.overlay";
		const CONTEXT_MENU_ICON_SLOT = "contextMenu.icon";
		/** Register the card and the speak action. */
		function apply(ctx) {
			ctx.effect(() => injectStyles(), "dsh-ru-tts: styles");
			ctx.effect(() => {
				clearHighlightPaint();
				return () => {
					speechSession.disposeHighlight();
				};
			}, "dsh-ru-tts: highlight paint");
			ctx.effect(() => {
				try {
					return ctx.locale.register(NS, {
						en,
						zh
					});
				} catch (error) {
					if (!(error instanceof Error) || !/already has locale/.test(error.message)) throw error;
					return () => {};
				}
			}, "dsh-ru-tts: locale");
			const t = ctx.locale.bind(NS);
			const controller = new TtsSettingsController(ctx.configForms.get(RU_TTS_NAMESPACE));
			/** Read the Host's routable model catalog for the Add model picker. */
			const listModels = async () => {
				try {
					const remote = ctx.remote;
					const models = ctx.reflect.get("remote.models");
					const call = models?.catalog ?? remote.session?.modelCatalog;
					if (call === void 0) return {
						models: [],
						error: "the model catalog is unavailable on this runtime"
					};
					const catalog = await call.call(models ?? remote.session);
					if (!catalog.ok) return {
						models: [],
						error: `${catalog.error.code}: ${catalog.error.message}`
					};
					return {
						error: null,
						models: catalog.value.groups.flatMap((group) => group.models.map((model) => ({
							provider: group.id,
							providerName: group.name,
							id: model.id,
							name: model.name
						})))
					};
				} catch (error) {
					return {
						models: [],
						error: error instanceof Error ? error.message : String(error)
					};
				}
			};
			ctx.effect(() => ctx.configForms.whileServed([RU_TTS_NAMESPACE], () => {
				const off = ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
					name: "plugins.bundle.config",
					key: RU_TTS_PACKAGE_KEY,
					locale: NS,
					inject: () => ({
						...controller.inject(),
						listModels
					})
				}, CardWithLocale));
				return () => {
					off();
				};
			}), "dsh-ru-tts: configuration card");
			ctx.slots.inject("conversation.chat.assistant-actions", () => ctx.slots.register({
				name: "conversation.chat.assistant-actions",
				id: "ru-tts",
				order: 20,
				locale: NS,
				inject: injectStatus
			}, SpeakAction));
			ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
				name: "conversation.input.dock",
				id: "ru-tts-overlays",
				order: 21,
				locale: NS,
				inject: injectStatus
			}, SpeakOverlays));
			ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
				name: "conversation.input.dock",
				id: "ru-tts-player",
				order: 20,
				locale: NS
			}, SpeechDock));
			registerSlot(ctx, DOCUMENT_ACTIONS_SLOT, {
				name: DOCUMENT_ACTIONS_SLOT,
				id: "ru-tts-document",
				order: 10,
				locale: NS
			}, DocumentControl);
			registerSlot(ctx, OVERLAY_SLOT, {
				name: OVERLAY_SLOT,
				id: "ru-tts-document-dock",
				order: 20,
				locale: NS
			}, DocumentDock);
			registerSlot(ctx, CONTEXT_MENU_ICON_SLOT, {
				name: CONTEXT_MENU_ICON_SLOT,
				key: DOCUMENT_MENU_ICON
			}, DocumentMenuIcon);
			withServices(ctx, ["contextMenus", "sidebarRight"], (child) => {
				const faces = child;
				const menus = faces.contextMenus;
				const sidebar = faces.sidebarRight;
				if (menus === void 0 || sidebar === void 0) return;
				child.effect(() => menus.register({
					id: "ru-tts.document",
					target: "file",
					order: 150,
					resolve: (target, signal) => {
						if (signal.aborted) return [];
						return documentMenuActions(target, {
							isActive: (sessionId, path) => documentSpeech.isActive(sessionId, path),
							stop: () => {
								documentSpeech.stop();
							},
							open: (sessionId, path) => {
								try {
									sidebar.openResourceIn(sessionId, documentAddress(sessionId, path), { destination: "sidebar" });
								} catch {}
							},
							start: (sessionId, path) => {
								documentSpeech.start({
									sessionId,
									path,
									title: documentTitle(path)
								});
							}
						}, {
							read: t("docRead"),
							stop: t("docStop")
						});
					}
				}), "dsh-ru-tts: file context menu");
			});
			withServices(ctx, ["remote.workspaceFiles"], (child) => {
				const files = child.remote?.workspaceFiles;
				if (files === void 0) return;
				documentSpeech.useReader(workspaceReader(files));
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map