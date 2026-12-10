import assert from "node:assert/strict";
import test from "node:test";
import { onRequest } from "../functions/api/chat.js";
import { rankRecipes, readMessage } from "../functions/lib/recommender.js";
import catalog from "../functions/data/recipes.mjs";

const example = "Tenho banana, aveia, cacau e ovos.";

test("reports the configured provider without calling it or exposing a secret", async () => {
  const AI = { run() { assert.fail("GET should never run inference"); } };
  for (const [env, provider] of [
    [{}, null],
    [{ GOOGLE_API_KEY: "  " }, null],
    [{ AI }, "workers-ai"],
    [{ AI, GOOGLE_API_KEY: "gemini-test-key" }, "gemini"]
  ]) {
    const request = new Request("https://example.test/api/chat");
    const response = await onRequest({ request, env });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { provider });
  }
});

async function post(body, env) {
  const request = new Request("https://example.test/api/chat", {
    method: "POST", body: JSON.stringify(body)
  });
  const response = await onRequest({ request, env });
  return { status: response.status, ...(await response.json()) };
}

test("returns the real recipe and published USDA estimate", async () => {
  const result = await post({ message: example });
  assert.equal(result.status, 200);
  assert.equal(result.mode, "rules");
  const recipe = result.recipes[0];
  assert.equal(recipe.id, "189421");
  assert.equal(recipe.score, 100);
  assert.equal(recipe.sourceUrl, "https://www.tudogostoso.com.br/receita/189421-panqueca-de-banana-fit.html");
  assert.ok(recipe.ingredients.includes("2 ovos"));
  assert.equal(recipe.preparationSteps.length, 4);
  assert.match(recipe.preparationSteps[0], /^Amasse a banana/);
  assert.deepEqual(recipe.nutrition.perServing, {
    caloriesKcal: 298.7, proteinG: 16.2, carbohydratesG: 37.7, fatG: 11.3
  });
});

test("keeps dietary exclusions and time limits across a continuation", async () => {
  const one = await post({ message: example + " Sem leite e até 10 minutos." });
  const two = await post({ message: "Também tenho cebola.", state: one.state });
  assert.deepEqual(two.state.available, ["banana", "aveia", "cacau", "ovo", "cebola"]);
  assert.deepEqual(two.state.excluded, ["leite"]);
  assert.ok(two.recipes.length > 0);
  assert.ok(two.recipes.every(({ prepTimeMinutes }) => prepTimeMinutes <= 10));
  assert.ok(!two.recipes.some(({ id }) => id === "173520")); // Its cheese is dairy.
  assert.deepEqual(two.recipes.find(({ id }) => id === "183579").nutrition.perServing, {
    caloriesKcal: 135, proteinG: 7, carbohydratesG: 3.8, fatG: 10.1
  });
});

test("publishes all four USDA estimates and identifies the reference serving", () => {
  assert.equal(catalog.length, 120);
  for (const recipe of catalog) {
    assert.equal(recipe.nutrition.source, "USDA FoodData Central");
    const values = Object.values(recipe.nutrition.perServing);
    assert.equal(values.length, 4);
    assert.ok(values.every(value => Number.isFinite(value) && value >= 0), recipe.title);
  }
  const salpicao = catalog.find(({ id }) => id === "72");
  assert.equal(salpicao.servings, null);
  assert.equal(salpicao.nutrition.referencePortionGrams, 200);
  assert.equal(salpicao.nutrition.perServing.caloriesKcal, 577.7);
});

test("combines inclusive nutrition limits with ingredients, exclusions and time on every result", async () => {
  const result = await post({
    message: example + " Sem leite e até 5 minutos.",
    filters: { maxCaloriesKcal: 135, minProteinG: 7 },
    useAi: false
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.state.excluded, ["leite"]);
  assert.ok(result.state.available.includes("ovo"));
  assert.equal(result.state.maxMinutes, 5);
  assert.equal(result.recipes[0].id, "183579");
  for (const recipe of result.recipes) {
    assert.ok(recipe.matchedIngredients.length > 0 && recipe.prepTimeMinutes <= 5);
    assert.ok(recipe.nutrition.perServing.caloriesKcal <= 135 && recipe.nutrition.perServing.proteinG >= 7);
  }

  const tighterTime = await post({ message: "Até 1 minuto.", state: result.state, useAi: false });
  assert.deepEqual(tighterTime.recipes.map(({ id }) => id), ["183579"]);
  assert.match(tighterTime.reply, /tempo mais próximo/);
  assert.equal(tighterTime.state.maxCaloriesKcal, 135);
  assert.equal(tighterTime.state.minProteinG, 7);

  const noMatch = await post({ message: "Também tenho cebola.", state: result.state,
    filters: { maxCaloriesKcal: 1 }, useAi: false });
  assert.deepEqual(noMatch.recipes, []);
  assert.match(noMatch.reply, /filtros nutricionais/);
});

test("supports plain-language limits, filter-only searches and clearing an individual filter", async () => {
  const typed = await post({
    message: "Quero uma receita de até 110 calorias e no mínimo 8,3 g de proteína por porção.", useAi: false
  });
  assert.equal(typed.state.maxCaloriesKcal, 110);
  assert.equal(typed.state.minProteinG, 8.3);
  assert.deepEqual(typed.state.available, []);
  assert.equal(typed.recipes[0].id, "176329");

  const filtered = await post({ filters: { minProteinG: 8.3, maxCaloriesKcal: 110 }, useAi: false });
  assert.deepEqual(filtered.recipes, typed.recipes);
  const cleared = await post({ state: filtered.state, filters: { maxCaloriesKcal: null }, useAi: false });
  assert.equal(cleared.state.maxCaloriesKcal, null);
  assert.equal(cleared.state.minProteinG, 8.3);
  assert.ok(cleared.recipes.length && cleared.recipes.every(recipe => recipe.nutrition.perServing.proteinG >= 8.3));
  assert.equal((await post({ filters: { minProteinG: -1 } })).status, 400);
  assert.equal((await post({ filters: { maxCaloriesKcal: "110" } })).status, 400);
});

test("only sends nutrition-compatible candidates to the model", async () => {
  const body = { message: example, filters: { maxCaloriesKcal: 135, minProteinG: 7 } };
  let offered = [];
  const result = await post(body, { AI: { async run(_model, options) {
    const data = JSON.parse(options.messages[1].content);
    if (!data.candidates) return { response: {} };
    offered = data.candidates;
    return { response: { recipeId: "189421", reason: "ingredients", intro: "" } };
  } } });
  assert.ok(offered.length);
  assert.ok(offered.every(({ nutrition }) => nutrition.caloriesKcal <= 135 && nutrition.proteinG >= 7));
  assert.deepEqual(result, await post({ ...body, useAi: false }));
});

test("returns the closest time when every eligible recipe exceeds the limit", async () => {
  const result = await post({ message: example + " Sem leite e até 1 minuto.", useAi: false });
  assert.deepEqual(result.recipes.map(({ id, prepTimeMinutes }) => ({ id, prepTimeMinutes })), [
    { id: "183579", prepTimeMinutes: 5 }
  ]);
  assert.match(result.reply, /Não encontrei no catálogo uma receita compatível.*até 1 minuto/);
  assert.match(result.reply, /tempo mais próximo é Omelete fit, com 5 minutos de preparo/);
  const followUp = await post({ message: "Até 5 minutos.", state: result.state, useAi: false });
  assert.ok(followUp.recipes.length > 0);
  assert.ok(followUp.recipes.every(({ prepTimeMinutes }) => prepTimeMinutes <= 5));
  assert.doesNotMatch(followUp.reply, /Não encontrei/);
});

test("handles requests with a time limit and no ingredient list", async () => {
  const result = await post({ message: "Quero uma receita em 2 minutos.", useAi: false });
  assert.equal(result.state.maxMinutes, 2);
  assert.deepEqual(result.state.available, []);
  assert.equal(result.recipes.length, 1);
  assert.equal(result.recipes[0].prepTimeMinutes, 3);
  assert.match(result.reply, /até 2 minutos.*com 3 minutos/);
  const withinOne = await post({ message: "Quero uma receita em menos de 1 minuto.", useAi: false });
  assert.match(withinOne.reply, /menos de 1 minuto.*com 3 minutos/);
  assert.deepEqual((await post({ message: "Tenho mostarda. Sem mostarda. Até 1 minuto." })).recipes, []);
});

test("uses AI to clarify ingredients without reranking the closest time", async () => {
  let calls = 0;
  const result = await post({ message: "Tenho bananna. Quero algo em até 1 minuto." }, {
    AI: { async run() { calls++; return { response: { available: ["banana"] } }; } }
  });
  const baseline = await post({ message: "Tenho banana. Quero algo em até 1 minuto.", useAi: false });
  assert.equal(calls, 1);
  assert.deepEqual(result.state.available, ["banana"]);
  assert.deepEqual(result.recipes, baseline.recipes);
  assert.match(result.reply, /tempo mais próximo/);
});

test("matches compound foods and distinguishes absence from avoidance", () => {
  const state = readMessage("Tenho leite de coco, mas não tenho leite.");
  assert.deepEqual(state.available, ["leite de coco"]);
  assert.deepEqual(state.unavailable, ["leite"]);
  assert.deepEqual(state.excluded, []);
  const withoutDairy = readMessage("Sem leite.", state);
  const recommendations = rankRecipes(withoutDairy);
  assert.ok(recommendations.length > 0);
  assert.ok(recommendations.some(({ card }) => card.matchedIngredients.includes("leite de coco")));
  assert.ok(!recommendations.some(({ card }) => card.id === "109885")); // It also contains cream.
  assert.deepEqual(readMessage("Leite sem lactose e ovos.").available, ["leite", "ovo"]);
});

test("allows AI to choose only retrieved candidates and preserves the recipe details", async () => {
  const message = "Tenho banana, aveia e ovos. Quero algo rápido.";
  const base = await post({ message, useAi: false });
  const model = {
    async run(_name, options) {
      const data = JSON.parse(options.messages[1].content);
      if (!data.candidates) return { response: { quick: true } };
      assert.ok(data.candidates.length > 1);
      const choice = data.candidates.find((candidate) => candidate.id !== base.recipes[0].id);
      return { choices: [{ message: { content: JSON.stringify({
        recipeId: choice.id, reason: "ingredients", intro: "Eu começaria por esta opção."
      }) } }] };
    }
  };
  const result = await post({ message }, { AI: model });
  assert.equal(result.mode, "ai");
  assert.equal(result.provider, "workers-ai");
  assert.notEqual(result.recipes[0].id, base.recipes[0].id);
  assert.match(result.reply, /Eu começaria/);
  assert.equal(result.note, "Eu começaria por esta opção.");
  assert.deepEqual(result.recipes[0], base.recipes.find((recipe) => recipe.id === result.recipes[0].id));
});

test("keeps the selected AI recipe when no editorial note is needed", async () => {
  const result = await post({ message: example }, { AI: { async run(_model, options) {
    const data = JSON.parse(options.messages[1].content);
    return { response: data.candidates
      ? { recipeId: data.candidates[0].id, reason: "ingredients", intro: "" }
      : { available: ["banana", "aveia", "cacau", "ovo"] } };
  } } });
  assert.equal(result.mode, "ai");
  assert.equal(result.recipes[0].id, "189421");
  assert.equal(result.note, undefined);
  assert.ok(result.reply.length > 0);
});

test("uses the deterministic response if the AI fails or returns invalid content", async () => {
  const baseline = await post({ message: example, useAi: false });
  const unavailable = await post({ message: example }, { AI: { run: async () => { throw Error("service unavailable"); } } });
  const invalid = await post({ message: example }, { AI: { run: async () => ({
    response: { recipeId: "unlisted", reason: "ingredients", intro: "Eu começaria por esta opção." }
  }) } });
  const invalidPunctuation = await post({ message: example }, { AI: { run: async () => ({
    response: { recipeId: "189421", reason: "ingredients", intro: "Para aproveitar o que tem \u2014 eu escolheria esta opção." }
  }) } });
  assert.deepEqual(unavailable, baseline);
  assert.deepEqual(invalid, baseline);
  assert.deepEqual(invalidPunctuation, baseline);
});

test("uses the Aula 13 Gemini key on the server and falls back if Gemini is unavailable", async (t) => {
  const apiKey = "gemini-test-key";
  let available = true;
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent");
    assert.equal(options.headers["x-goog-api-key"], apiKey);
    assert.equal(options.method, "POST");
    const body = JSON.parse(options.body);
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.ok(body.systemInstruction.parts[0].text.length > 0);

    if (!available) return new Response(null, { status: 429 });
    const input = JSON.parse(body.contents[0].parts[0].text);
    assert.equal(input.message, example);
    const value = input.candidates
      ? { recipeId: "189421", reason: "ingredients", intro: "Esta opção aproveita bem o que você tem." }
      : { available: ["banana", "aveia", "cacau", "ovo"] };
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
  });

  const result = await post({ message: example }, { GOOGLE_API_KEY: apiKey });
  assert.equal(mock.mock.callCount(), 2);
  assert.equal(result.mode, "ai");
  assert.equal(result.provider, "gemini");
  assert.equal(result.recipes[0].id, "189421");
  assert.ok(!JSON.stringify(result).includes(apiKey));

  available = false;
  const fallback = await post({ message: example }, { GOOGLE_API_KEY: apiKey });
  assert.deepEqual(fallback, await post({ message: example, useAi: false }));
});

test("does not recommend a zero-match recipe and limits invalid messages", async () => {
  assert.deepEqual((await post({ message: "Tenho glitter e parafuso." })).recipes, []);
  assert.equal((await post({ message: "" })).status, 400);
  assert.equal((await post({ message: "ç".repeat(4500) })).status, 413);
});
