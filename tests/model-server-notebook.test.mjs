import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// One model-server notebook serves both hosts: colab/ and kaggle/ hold the same file, so that when one
// host fails the other runs the same models and prints the same .env lines (see the notebook's intro).
const COLAB = "colab/farshore_model_server.ipynb", KAGGLE = "kaggle/farshore_model_server.ipynb";
const notebook = JSON.parse(readFileSync(KAGGLE, "utf8"));
const cell = id => notebook.cells.find(c => c.id === id).source.join("");
const settings = cell("settings"), gpuCheck = cell("gpu-check");

const PRESETS = Object.fromEntries([...settings.matchAll(/^\s+"([^"]+)": \("([^"]+)", "([^"]+)", "([^"]+)"\),/gm)].map(m => [m[1], m.slice(2, 5)]));
const SIZES = Object.fromEntries([...gpuCheck.matchAll(/"([a-z0-9.:_-]+)": ([\d.]+)/gi)].map(m => [m[1], Number(m[2])]));
const param = name => settings.match(new RegExp(`^${name} = (.+?)  #@param`, "m"))[1];
const number = name => Number(gpuCheck.match(new RegExp(`^${name} = ([\\d.]+)`, "m"))[1]);
const T4_GB = 15360 / 1024;

/** The notebook's own placement (step 3): biggest first, each on the GPU with the most room; what is left on the freest. */
function spare(models, chat, gpus) {
  const room = m => SIZES[m] + (chat.includes(m) ? 1.0 : 0.3);
  const free = gpus.map(g => g * 0.95);
  for (const m of [...models].sort((a, b) => room(b) - room(a))) {
    const i = free.indexOf(Math.max(...free));
    if (room(m) > free[i]) return null;
    free[i] -= room(m);
  }
  return Math.max(...free);
}

test("Colab and Kaggle get the same notebook, saved without outputs", () => {
  assert.equal(readFileSync(COLAB, "utf8"), readFileSync(KAGGLE, "utf8"));
  for (const c of notebook.cells.filter(c => c.cell_type === "code")) {
    assert.deepEqual(c.outputs, [], `${c.id} has saved outputs: step 7 prints the API key`);
    assert.equal(c.execution_count, null, c.id);
  }
  assert.ok(notebook.metadata.colab && notebook.metadata.kaggle, "both hosts' GPU settings");
});

test("the default preset is Standard: the same models on either host", () => {
  assert.equal(param("PRESET"), '"Standard"');
  assert.deepEqual(PRESETS.Standard, ["qwen3.5:9b", "qwen3.5:4b", "qwen3.5:9b"]);
  assert.equal(param("EMBEDDER"), '"embeddinggemma:300m"');
  assert.equal(param("RERANKER"), '"auto"');
  assert.equal(param("ENABLE_VOICE"), "False");
  for (const [name, models] of Object.entries(PRESETS)) for (const m of models) assert.ok(m in SIZES, `${name}: no size for ${m}`);
  assert.ok("embeddinggemma:300m" in SIZES);
});

test("Standard fits one T4; the reranker has room on Kaggle's two, not on Colab's one", () => {
  const [planner, commentary] = PRESETS.Standard, chat = [planner, commentary];
  const models = [planner, commentary, "embeddinggemma:300m"];
  const needed = number("RERANK_GB") + number("RERANK_MARGIN");
  const colab = spare(models, chat, [T4_GB]), kaggle = spare(models, chat, [T4_GB, T4_GB]);
  assert.ok(colab !== null && colab >= 0, "Standard fits Colab's T4");
  assert.ok(colab < needed, `Colab's T4 keeps ${colab.toFixed(2)} GB: the reranker stays off there`);
  assert.ok(kaggle >= needed, "Kaggle's T4 x2 keeps room for the reranker");
  assert.equal(spare(PRESETS["Power (two GPUs)"], PRESETS["Power (two GPUs)"], [T4_GB]), null, "Power does not fit one T4, as its name says");
});
