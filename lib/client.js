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
		/** `POST`: synthesize one text into a complete WAV. */
		const RU_TTS_SYNTHESIZE_PATH = `${RU_TTS_API_PREFIX}/synthesize`;
		/** `GET`/`POST`/`DELETE`: bundle download status, start and cancel. */
		const RU_TTS_BUNDLE_PATH = `${RU_TTS_API_PREFIX}/bundle`;
		/** Sample sentence spoken by the settings card's audition action. */
		const AUDITION_TEXT = "Привет! Это проверка локального синтеза речи.";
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
		/** Read the bundle download snapshot. */
		async function fetchBundleStatus() {
			const response = await fetch(RU_TTS_BUNDLE_PATH, {
				method: "GET",
				cache: "no-store"
			});
			if (!response.ok) throw await failure(response, "bundle status");
			return await response.json();
		}
		/** Start a bundle download. */
		async function startBundleDownload() {
			const response = await fetch(RU_TTS_BUNDLE_PATH, {
				method: "POST",
				body: "{}"
			});
			if (response.status === 202) return await response.json();
			throw await failure(response, "bundle start");
		}
		/** Cancel the running bundle download. */
		async function cancelBundleDownload() {
			const response = await fetch(RU_TTS_BUNDLE_PATH, { method: "DELETE" });
			if (!response.ok && response.status !== 204) throw await failure(response, "bundle cancel");
		}
		// src/client/chat-text.ts
		/** The speakable text of one message, or undefined when it is not loaded. */
		function speakableTextFor(snapshot, messageId) {
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "assistant-step") continue;
				const data = node.data;
				const final = data.finalNode;
				if (final === void 0 || final.messageId !== messageId) continue;
				const text = (final.blocks ?? data.blocks).filter((block) => block.kind === "text").map((block) => block.text).join("\n").trim();
				if (text !== "") return text;
			}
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
		// src/client/SpeakAction.tsx
		/**
		* The one action contributed to each finalized assistant message: synthesize
		* the message through the Host route and play the returned WAV. There is no
		* dock and no visible player — only the action button and its state.
		* @module dsh-ru-tts/client/SpeakAction
		*/
		/** Map a stable failure code onto localized copy. */
		function errorKeyFor(failure) {
			if (failure === "empty") return "emptyText";
			switch (failure.code) {
				case "not-configured":
				case "bundle-missing": return "error.notReady";
				case "service-not-found": return "error.service";
				case "bad-request":
				case "text-invalid":
				case "voice-unknown": return "error.badRequest";
				case "timeout": return "error.timeout";
				case "engine-failed": return "error.engine";
				default: return "error.generic";
			}
		}
		/** Render one assistant message's speak action. */
		function SpeakAction({ messageId, useChat, ensureStatus, synthesize, t }) {
			const text = useChat((snapshot) => speakableTextFor(snapshot, messageId));
			const [phase, setPhase] = (0, react.useState)("idle");
			const [failure, setFailure] = (0, react.useState)(null);
			const audio = (0, react.useRef)(null);
			const url = (0, react.useRef)(null);
			(0, react.useEffect)(() => () => {
				audio.current?.pause();
				if (url.current !== null) URL.revokeObjectURL(url.current);
			}, []);
			const onClick = (0, react.useCallback)(() => {
				if (phase === "loading") return;
				if (audio.current !== null) {
					if (audio.current.paused) audio.current.play().then(() => setPhase("playing"), () => setPhase("idle"));
					else {
						audio.current.pause();
						setPhase("idle");
					}
					return;
				}
				if (text === void 0 || text.trim() === "") {
					setFailure("empty");
					return;
				}
				setPhase("loading");
				setFailure(null);
				synthesize({ text }).then((blob) => {
					const next = URL.createObjectURL(blob);
					url.current = next;
					const element = new Audio(next);
					audio.current = element;
					element.onended = () => setPhase("idle");
					ensureStatus();
					return element.play();
				}).then(() => {
					setPhase("playing");
				}).catch((error) => {
					setPhase("error");
					setFailure(error instanceof TtsClientError ? error : new TtsClientError("generic", String(error)));
				});
			}, [
				ensureStatus,
				phase,
				synthesize,
				text
			]);
			const label = phase === "loading" ? t("synthesizing") : phase === "playing" ? t("stop") : t("speak");
			const message = failure === null ? null : t(errorKeyFor(failure));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "ru-tts-root",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
					label,
					side: "bottom",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "ru-tts-button",
						"aria-label": label,
						"aria-pressed": phase === "playing",
						"data-action-ongoing": phase === "loading" ? "" : void 0,
						onClick,
						onMouseEnter: ensureStatus,
						onFocus: ensureStatus,
						children: phase === "loading" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconLoadingOutlineRegular, { size: 15 }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SpeakerIcon, { size: 15 })
					})
				}), message === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Tooltip, {
					label: message,
					side: "bottom",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "ru-tts-failure",
						role: "img",
						"aria-label": message,
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconWarningTriangleOutlineRegular, { size: 14 })
					})
				})]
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
			engine: "terattsv2-distilled",
			bundlePath: "",
			voices: [],
			voice: "",
			detail: null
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
		// src/client/BundleConfigCard.tsx
		/**
		* The plugin's configuration card in `plugins.bundle.config`: engine paths,
		* budgets, the bundle release URL, audition, Save/Discard, a status banner and
		* the model-bundle download control. The platform's SettingsForm provides the
		* frame and the save semantics.
		* @module dsh-ru-tts/client/BundleConfigCard
		*/
		/** Coerce an unknown rejection into the client's error type. */
		function toError(error) {
			return error instanceof TtsClientError ? error : new TtsClientError("generic", String(error));
		}
		/** Compact byte count for the progress line. */
		function formatBytes(bytes) {
			if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
			if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
			return `${Math.round(bytes / 1024)} KB`;
		}
		/** Render the card's form. */
		function BundleConfigCard({ view, useForm, edit, resetField, save, discard, synthesize, t }) {
			const state = useForm((snapshot) => snapshot);
			const [bundle, setBundle] = (0, react.useState)(null);
			const [busy, setBusy] = (0, react.useState)(false);
			const [bundleFailure, setBundleFailure] = (0, react.useState)(null);
			const [auditioning, setAuditioning] = (0, react.useState)(false);
			const [failure, setFailure] = (0, react.useState)(null);
			const audio = (0, react.useRef)(null);
			const url = (0, react.useRef)(null);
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
			const download = (0, react.useCallback)(() => {
				setBundleFailure(null);
				startBundleDownload().then(setBundle).catch((error) => {
					setBundleFailure(toError(error));
				});
			}, []);
			const cancel = (0, react.useCallback)(() => {
				cancelBundleDownload().then(() => fetchBundleStatus()).then(setBundle).catch((error) => {
					setBundleFailure(toError(error));
				});
			}, []);
			const audition = (0, react.useCallback)(() => {
				if (auditioning) return;
				setAuditioning(true);
				setFailure(null);
				const voice = state.voice.text.trim() === "" ? void 0 : state.voice.text;
				synthesize({
					text: AUDITION_TEXT,
					voice
				}).then((blob) => {
					setAuditioning(false);
					ensureTtsStatus();
					if (url.current !== null) URL.revokeObjectURL(url.current);
					url.current = URL.createObjectURL(blob);
					audio.current = new Audio(url.current);
					return audio.current.play();
				}).catch((error) => {
					setAuditioning(false);
					setFailure(toError(error));
				});
			}, [
				auditioning,
				state.voice.text,
				synthesize
			]);
			if (view !== "page") return null;
			const disabled = !state.writable;
			const failureKey = failure === null ? null : errorKeyFor(failure);
			const running = bundle?.state === "running";
			const percent = running && (bundle.bytesTotal ?? 0) > 0 ? Math.min(100, Math.round((bundle.bytesDone ?? 0) / bundle.bytesTotal * 100)) : 0;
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
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.SettingsForm, {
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
						className: state.ready ? "ru-tts-banner" : "ru-tts-banner ru-tts-banner-warn",
						role: "status",
						children: state.ready ? t("statusReady") : `${t("statusNotReady")} ${state.detail ?? ""}`
					}),
					field("service-path", t("servicePath"), t("servicePathHint"), "servicePath"),
					field("bundle-path", t("bundlePath"), t("bundlePathHint"), "bundlePath"),
					field("onnx-runtime", t("onnxRuntimePath"), t("onnxRuntimePathHint"), "onnxRuntimePath"),
					field("voice", t("voice"), t("voiceHint"), "voice"),
					field("max-chars", t("maxChars"), t("maxCharsHint"), "maxChars", true),
					field("timeout-ms", t("timeoutMs"), t("timeoutMsHint"), "timeoutMs", true),
					field("bundle-url", t("bundleUrl"), t("bundleUrlHint"), "bundleUrl"),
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
								children: bundle?.installed.valid ? t("bundleInstalled") : t("bundleMissing")
							}),
							running ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
									className: "ru-tts-bundleMeta",
									children: [
										t("bundlePhase"),
										" ",
										bundle.phase ?? "download",
										bundle.fileName !== void 0 ? ` · ${bundle.fileName}` : "",
										bundle.bytesTotal !== void 0 && bundle.bytesTotal > 0 ? ` · ${formatBytes(bundle.bytesDone ?? 0)} / ${formatBytes(bundle.bytesTotal)}` : ""
									]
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
							] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "ru-tts-buttonLabeled",
								disabled: busy,
								onClick: download,
								children: t("bundleDownload")
							}),
							bundle?.state === "failed" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: "ru-tts-fieldError",
								role: "status",
								children: [
									t("bundleFailed"),
									" ",
									bundle.detail ?? bundle.code
								]
							}) : null,
							bundleFailure !== null ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
								className: "ru-tts-fieldError",
								role: "status",
								children: [
									t("bundleFailed"),
									" ",
									bundleFailure.message
								]
							}) : null
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: "ru-tts-audition",
						"aria-label": t("audition"),
						children: [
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
					})
				]
			});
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
			statusReady: "Engine is ready.",
			statusNotReady: "Engine is not ready:",
			servicePath: "Sidecar binary",
			servicePathHint: "Leave blank to use the workspace build or DSH_RU_TTS_SERVICE.",
			bundlePath: "Model bundle",
			bundlePathHint: "TeraTTSv2 bundle directory. Blank uses $XDG_DATA_HOME/ruvox/teratts.",
			onnxRuntimePath: "ONNX Runtime library",
			onnxRuntimePathHint: "Absolute path to libonnxruntime.so. Blank inherits ORT_DYLIB_PATH.",
			voice: "Voice",
			voiceHint: "Voice id from the bundle manifest. Blank uses the first voice.",
			maxChars: "Max characters per request",
			maxCharsHint: "Longer replies are spoken from the beginning up to this budget.",
			timeoutMs: "Request timeout (ms)",
			timeoutMsHint: "Upper bound on one synthesis, including the first model load.",
			bundleUrl: "Bundle release URL",
			bundleUrlHint: "Release base used to download manifest.json and its assets.",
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
			auditionHint: "Speaks a sample sentence with the values currently on this card, saved or not.",
			bundleSection: "Model bundle download",
			bundleInstalled: "A verified bundle is installed.",
			bundleMissing: "No verified bundle is installed.",
			bundleDownload: "Download bundle",
			bundleCancel: "Cancel download",
			bundleProgress: "Download progress",
			bundleFailed: "Download failed:",
			bundlePhase: "Phase:"
		};
		// src/client/settings-controller.ts
		const FIELDS = [
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("servicePath"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("bundlePath"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("onnxRuntimePath"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("voice"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsNumberField)("maxChars"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsNumberField)("timeoutMs"),
			(0, _deepseek_ai_dsh_client_ui_primitives.settingsTextField)("bundleUrl")
		];
		/** Bridge the `ru-tts` configuration namespace onto the card. */
		var TtsSettingsController = class {
			form;
			store;
			status = ttsStatusStore();
			unsubscribe;
			constructor(scope) {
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
					save: () => {
						this.form.save().then(() => refreshTtsStatus(), () => refreshTtsStatus());
					},
					discard: () => actions.discard(),
					synthesize: (request) => requestSpeech(request)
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
					servicePath: this.form.field("servicePath"),
					bundlePath: this.form.field("bundlePath"),
					onnxRuntimePath: this.form.field("onnxRuntimePath"),
					voice: this.form.field("voice"),
					maxChars: this.form.field("maxChars"),
					timeoutMs: this.form.field("timeoutMs"),
					bundleUrl: this.form.field("bundleUrl"),
					ready: status.ready,
					detail: status.detail
				};
			}
		};
		// src/client/styles.ts
		/** Plugin-owned stylesheet, injected for the lifetime of the client plugin. */
		const CSS = `
.ru-tts-root { display: inline-flex; align-items: center; gap: 4px; }
.ru-tts-button {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 6px;
  border: none; border-radius: var(--dsw-radius-sm);
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.ru-tts-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.ru-tts-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ru-tts-button[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); }
.ru-tts-failure { display: inline-flex; color: var(--dsw-alias-label-error); }
.ru-tts-banner {
  margin: 0 0 12px; padding: 8px 10px; font-size: 12px; line-height: 18px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-secondary);
}
.ru-tts-banner-warn { color: var(--dsw-alias-label-error); }
.ru-tts-bundle, .ru-tts-audition {
  display: flex; flex-direction: column; gap: 8px; margin-top: 16px;
  padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2);
}
.ru-tts-bundleTitle { margin: 0; font-size: 14px; color: var(--dsw-alias-label-primary); }
.ru-tts-bundleMeta, .ru-tts-auditionHint {
  margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary);
}
.ru-tts-fieldError { margin: 0; font-size: 12px; color: var(--dsw-alias-label-error); }
.ru-tts-progress { width: 100%; height: 10px; accent-color: var(--dsw-alias-brand-primary); }
.ru-tts-buttonLabeled {
  align-self: flex-start; height: 28px; padding: 0 14px; font-size: 12px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer;
}
.ru-tts-buttonLabeled:hover:not(:disabled) { background: var(--dsw-alias-button-tool-bar-hover); }
.ru-tts-buttonLabeled:disabled { opacity: 0.6; cursor: default; }
@media (hover: hover) {
  [data-actions-reveal="hover"]:has(.ru-tts-button[aria-pressed="true"]) .actions { opacity: 1; }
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
			tag.textContent = CSS;
			document.head.appendChild(tag);
			return () => {
				tag.remove();
			};
		}
		// src/client/index.ts
		/** Required client services. */
		const inject = [
			"slots",
			"locale",
			"configForms"
		];
		/** Register the card and the speak action. */
		function apply(ctx) {
			ctx.effect(() => injectStyles(), "dsh-ru-tts: styles");
			ctx.effect(() => ctx.locale.register(NS, "en", en), "dsh-ru-tts: locale");
			ctx.locale.bind(NS);
			const controller = new TtsSettingsController(ctx.configForms.get(RU_TTS_NAMESPACE));
			ctx.effect(() => () => {
				controller.dispose();
			}, "dsh-ru-tts: settings form");
			ctx.effect(() => ctx.configForms.whileServed([RU_TTS_NAMESPACE], () => {
				const off = ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
					name: "plugins.bundle.config",
					key: RU_TTS_PACKAGE_KEY,
					locale: NS,
					inject: () => controller.inject()
				}, BundleConfigCard));
				return () => {
					off();
				};
			}), "dsh-ru-tts: configuration card");
			ctx.slots.inject("conversation.chat.assistant-actions", () => ctx.slots.register({
				name: "conversation.chat.assistant-actions",
				id: "ru-tts",
				order: 20,
				locale: NS,
				inject: () => ({
					ensureStatus: () => {
						ensureTtsStatus();
					},
					synthesize: requestSpeech
				})
			}, SpeakAction));
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map