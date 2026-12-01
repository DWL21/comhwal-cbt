import { useId, useSyncExternalStore } from "react";
import { Check } from "lucide-react";
import { CODEX_MODELS, getCodexModel, setCodexModel, subscribeCodexModel } from "../codexModel";

export default function ModelPicker() {
  const id = useId();
  const model = useSyncExternalStore(subscribeCodexModel, getCodexModel);

  return (
    <div className="model-picker">
      <span id={id} className="model-picker-title">Codex 모델</span>
      <div className="model-picker-options" role="radiogroup" aria-labelledby={id}>
        {CODEX_MODELS.map(({ id: value, label }) => (
          <label key={value}>
            <input type="radio" name={id} value={value} checked={model === value} onChange={() => setCodexModel(value)} />
            <span><Check size={14} strokeWidth={2.5} aria-hidden="true" />{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
