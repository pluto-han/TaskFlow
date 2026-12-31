import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import {
  AI_PROVIDER_PRESETS,
  aiApi,
  type AiConfigInput,
  type AiConfigResponse,
  type AiContextScope,
  type AiProvider,
} from "../../api/ai";
import { errorMessage } from "../../api/client";
import { useAuth } from "../../auth/AuthProvider";
import "../../styles/ws-ai.css";

const PROVIDER_ORDER: AiProvider[] = [
  "openai",
  "deepseek",
  "qwen",
  "ollama",
  "custom",
];

function isLocalOrHttpUrl(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith("http://")) return true;
  try {
    const host = new URL(trimmed).hostname;
    return (
      host === "localhost" ||
      host === "::1" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    );
  } catch {
    return false;
  }
}

export function AiSettingsTab() {
  const { authorize } = useAuth();
  const [loaded, setLoaded] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyHint, setApiKeyHint] = useState("");
  const [privateNetworkAllowed, setPrivateNetworkAllowed] = useState(false);

  const [provider, setProvider] = useState<AiProvider>("deepseek");
  const [baseUrl, setBaseUrl] = useState(AI_PROVIDER_PRESETS.deepseek.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [replacingKey, setReplacingKey] = useState(false);
  const [textModel, setTextModel] = useState(
    AI_PROVIDER_PRESETS.deepseek.textModel,
  );
  const [visionModel, setVisionModel] = useState(
    AI_PROVIDER_PRESETS.deepseek.visionModel,
  );
  const [detectDependencies, setDetectDependencies] = useState(true);
  const [suggestDatesEstimates, setSuggestDatesEstimates] = useState(true);
  const [contextScope, setContextScope] =
    useState<AiContextScope>("current_folder");

  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function hydrate(data: AiConfigResponse) {
    setConfigured(data.configured);
    setHasApiKey(data.has_api_key);
    setApiKeyHint(data.api_key_hint);
    setPrivateNetworkAllowed(data.private_network_allowed);
    if (data.configured) {
      setProvider(data.provider);
      setBaseUrl(data.base_url);
      setTextModel(data.text_model);
      setVisionModel(data.vision_model);
      setDetectDependencies(data.detect_dependencies);
      setSuggestDatesEstimates(data.suggest_dates_estimates);
      setContextScope(data.context_scope);
    }
    setApiKey("");
    setReplacingKey(false);
  }

  useEffect(() => {
    let active = true;
    aiApi
      .getConfig()
      .then((data) => {
        if (!active) return;
        hydrate(data);
        setLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setError(errorMessage(err));
        setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  function selectProvider(next: AiProvider) {
    setProvider(next);
    const preset = AI_PROVIDER_PRESETS[next];
    if (next !== "custom") {
      setBaseUrl(preset.baseUrl);
      setTextModel(preset.textModel);
      setVisionModel(preset.visionModel);
    }
    setLatencyMs(null);
    setError("");
    setNotice("");
  }

  function buildInput(): AiConfigInput {
    const input: AiConfigInput = {
      provider,
      base_url: baseUrl.trim(),
      text_model: textModel.trim(),
      vision_model: visionModel.trim(),
      detect_dependencies: detectDependencies,
      suggest_dates_estimates: suggestDatesEstimates,
      context_scope: contextScope,
    };
    if (apiKey.trim()) {
      input.api_key = apiKey.trim();
    }
    return input;
  }

  async function handleSave() {
    if (busy || testing) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await authorize((auth) =>
        aiApi.saveConfig(auth, buildInput()),
      );
      hydrate(saved);
      setNotice("AI configuration saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTest() {
    if (busy || testing) return;
    setTesting(true);
    setError("");
    setNotice("");
    try {
      const res = await authorize((auth) =>
        aiApi.testConfig(auth, buildInput()),
      );
      if (res.ok) {
        setLatencyMs(res.latency_ms);
      }
    } catch (err) {
      setLatencyMs(null);
      setError(errorMessage(err));
    } finally {
      setTesting(false);
    }
  }

  async function handleRemove() {
    if (busy || testing) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await authorize((auth) => aiApi.deleteConfig(auth));
      setConfigured(false);
      setHasApiKey(false);
      setApiKeyHint("");
      setApiKey("");
      setReplacingKey(false);
      setLatencyMs(null);
      setNotice("AI configuration removed.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const localBlocked =
    !privateNetworkAllowed &&
    (provider === "ollama" || isLocalOrHttpUrl(baseUrl));

  const statusPill =
    latencyMs !== null
      ? { label: `Connected · ${latencyMs}ms`, cls: "ok" }
      : localBlocked
        ? { label: "Local access blocked", cls: "warn" }
        : configured
          ? { label: "Connected", cls: "ok" }
          : { label: loaded ? "Not configured" : "Loading…", cls: "muted" };

  const showMaskedKey = hasApiKey && !replacingKey;

  return (
    <div className="ws-ai-stack">
      <section className="ws-ai-card" aria-labelledby="ai-provider-heading">
        <div className="ws-ai-card-head">
          <h2 id="ai-provider-heading" className="ws-ai-card-title">
            Model Provider
          </h2>
          <span className={`ws-ai-pill ${statusPill.cls}`} role="status">
            {statusPill.label}
          </span>
        </div>

        <div className="ws-ai-providers" role="radiogroup" aria-label="AI provider">
          {PROVIDER_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={provider === id}
              className={`ws-ai-prov-btn${provider === id ? " active" : ""}`}
              onClick={() => selectProvider(id)}
            >
              {AI_PROVIDER_PRESETS[id].label}
            </button>
          ))}
        </div>

        <div className="ws-ai-field">
          <div className="ws-ai-label-row">
            <label htmlFor="ai-base-url" className="ws-ai-label">
              Base URL
            </label>
          </div>
          <div className="ws-ai-input-box">
            <input
              id="ai-base-url"
              type="url"
              className="mono"
              value={baseUrl}
              placeholder="https://api.openai.com/v1"
              onChange={(e) => {
                setBaseUrl(e.target.value);
                setLatencyMs(null);
              }}
            />
          </div>
        </div>

        <div className="ws-ai-field">
          <div className="ws-ai-label-row">
            <label htmlFor="ai-api-key" className="ws-ai-label">
              {provider === "ollama" ? "API Key (optional)" : "API Key"}
            </label>
          </div>
          {showMaskedKey ? (
            <div className="ws-ai-input-box">
              <span className="mono" style={{ fontSize: "12.5px" }}>
                {apiKeyHint || "sk-••••••••"}
              </span>
              <button
                type="button"
                className="ws-ai-inline-action"
                onClick={() => setReplacingKey(true)}
              >
                Replace
              </button>
            </div>
          ) : (
            <div className="ws-ai-input-box">
              <input
                id="ai-api-key"
                type="password"
                className="mono"
                autoComplete="off"
                value={apiKey}
                placeholder={provider === "ollama" ? "Optional" : "sk-..."}
                onChange={(e) => setApiKey(e.target.value)}
              />
              {hasApiKey && (
                <button
                  type="button"
                  className="ws-ai-inline-action"
                  onClick={() => {
                    setApiKey("");
                    setReplacingKey(false);
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>

        <div className="ws-ai-grid-2">
          <div className="ws-ai-field">
            <label htmlFor="ai-text-model" className="ws-ai-label">
              Text model
            </label>
            <div className="ws-ai-input-box">
              <input
                id="ai-text-model"
                type="text"
                className="mono"
                value={textModel}
                placeholder="deepseek-chat"
                onChange={(e) => setTextModel(e.target.value)}
              />
            </div>
          </div>
          <div className="ws-ai-field">
            <label htmlFor="ai-vision-model" className="ws-ai-label">
              Vision model
            </label>
            <div className="ws-ai-input-box">
              <input
                id="ai-vision-model"
                type="text"
                className="mono"
                value={visionModel}
                placeholder="gpt-4o-mini"
                onChange={(e) => setVisionModel(e.target.value)}
              />
            </div>
          </div>
        </div>

        {localBlocked && (
          <div className="ws-ai-warn-box" role="status">
            <ShieldAlert size={15} aria-hidden="true" />
            <div>
              <div className="ws-ai-warn-title">Local network blocked</div>
              <div className="ws-ai-warn-sub">
                Enable TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true on the server.
              </div>
            </div>
          </div>
        )}

        {error && (
          <p className="ws-alert error" role="alert" style={{ margin: 0 }}>
            {error}
          </p>
        )}

        {notice && (
          <p className="ws-alert ok" role="status" style={{ margin: 0 }}>
            {notice}
          </p>
        )}

        <div className="ws-ai-footer">
          {configured && (
            <button
              type="button"
              className="ws-ai-btn danger"
              disabled={busy || testing}
              onClick={() => void handleRemove()}
            >
              Remove config
            </button>
          )}
          <div className="ws-ai-footer-right">
            <button
              type="button"
              className="ws-ai-btn"
              disabled={busy || testing || !baseUrl.trim() || !textModel.trim()}
              onClick={() => void handleTest()}
            >
              {testing ? "Testing…" : "Test connection"}
            </button>
            <button
              type="button"
              className="ws-ai-btn primary"
              disabled={busy || testing || !baseUrl.trim() || !textModel.trim()}
              onClick={() => void handleSave()}
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </section>

      <section className="ws-ai-card" aria-labelledby="ai-defaults-heading">
        <h2 id="ai-defaults-heading" className="ws-ai-card-title">
          Defaults
        </h2>

        <div className="ws-ai-pref-row">
          <span className="ws-ai-pref-label">Detect task dependencies</span>
          <button
            type="button"
            role="switch"
            aria-checked={detectDependencies}
            aria-label="Detect task dependencies"
            className={`ws-switch${detectDependencies ? " on" : ""}`}
            onClick={() => setDetectDependencies((v) => !v)}
          >
            <span className="ws-switch-knob" />
          </button>
        </div>

        <div className="ws-ai-divider" />

        <div className="ws-ai-pref-row">
          <span className="ws-ai-pref-label">Suggest dates and estimates</span>
          <button
            type="button"
            role="switch"
            aria-checked={suggestDatesEstimates}
            aria-label="Suggest dates and estimates"
            className={`ws-switch${suggestDatesEstimates ? " on" : ""}`}
            onClick={() => setSuggestDatesEstimates((v) => !v)}
          >
            <span className="ws-switch-knob" />
          </button>
        </div>

        <div className="ws-ai-divider" />

        <div className="ws-ai-pref-row">
          <label htmlFor="ai-context-scope" className="ws-ai-pref-label">
            Workspace context
          </label>
          <select
            id="ai-context-scope"
            className="ws-ai-scope-select"
            value={contextScope}
            onChange={(e) => setContextScope(e.target.value as AiContextScope)}
          >
            <option value="current_folder">Current folder</option>
            <option value="workspace">Workspace</option>
            <option value="none">None</option>
          </select>
        </div>
      </section>
    </div>
  );
}
