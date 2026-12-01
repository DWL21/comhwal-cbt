export const CODEX_MODELS = [
  { id: "gpt-6.1-terra", label: "6.1 Terra" },
  { id: "gpt-6.2-sol", label: "6.2 Sol" },
] as const;

type CodexModel = typeof CODEX_MODELS[number]["id"];
const KEY = "cbt.codexModel";
let selection: CodexModel | undefined;

export function getCodexModel(): CodexModel {
  if (selection) return selection;
  try {
    const saved = localStorage.getItem(KEY);
    return CODEX_MODELS.find(({ id }) => id === saved)?.id ?? CODEX_MODELS[0].id;
  } catch {
    return CODEX_MODELS[0].id;
  }
}

export function setCodexModel(value: string): CodexModel {
  const model = CODEX_MODELS.find(({ id }) => id === value)?.id;
  if (!model) return getCodexModel();
  try {
    localStorage.setItem(KEY, model);
    selection = undefined;
  } catch {
    selection = model;
  }
  return model;
}
