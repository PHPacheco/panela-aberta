const form = document.querySelector("#chat-form");
const input = document.querySelector("#message-input");
const searchLabel = document.querySelector("#search-label");
const searchHelp = document.querySelector("#search-help");
const submitButton = form.querySelector("button[type='submit']");
const submitLabel = submitButton.querySelector(".submit-label");
const nutritionFilters = document.querySelector("#nutrition-filters");
const nutritionInputs = [...nutritionFilters.querySelectorAll("input")];
const newSearch = document.querySelector("#new-search");
const examples = document.querySelector("#recipe-examples");
const searchStatus = document.querySelector("#search-status");
const searchError = document.querySelector("#search-error");
const errorMessage = document.querySelector("#error-message");
const retrySearch = document.querySelector("#retry-search");
const results = document.querySelector("#results");
const resultsTitle = document.querySelector("#results-title");
const currentQuery = document.querySelector("#current-query");
const currentResults = document.querySelector("#current-results");
const history = document.querySelector("#search-history");
const pastResults = document.querySelector("#past-results");
const recipeTemplate = document.querySelector("#recipe-template");
const providerConfig = document.querySelector("#provider-config");
const providerStatus = document.querySelector("#provider-status");
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const filterNumber = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 21 });
const providerNames = new Map([["gemini", "Gemini 3.1 Flash-Lite"], ["workers-ai", "Qwen (Workers AI)"]]);

let conversationState = null;
let lastQuery = null;
let failedSearch = null;
let pending = null;

function textElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

async function loadProviderStatus() {
  try {
    const response = await fetch("/api/chat", { signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const { provider } = await response.json();
    const name = providerNames.get(provider);
    providerConfig.textContent = name ? "O provedor configurado é " + name + "." : "Busca por regras do catálogo disponível.";
  } catch {
    providerConfig.textContent = "A configuração do provedor está indisponível.";
  }
}

function renderNutrition(container, nutrition) {
  if (!nutrition?.perServing) {
    container.append(textElement("p", "Estimativa nutricional indisponível.", "nutrition-notes"));
    return;
  }

  const title = textElement("p", "Estimativa por porção", "recipe-label");
  const values = document.createElement("dl");
  values.className = "nutrition-values";
  for (const [key, label, unit] of [
    ["caloriesKcal", "Calorias", "kcal"],
    ["proteinG", "Proteínas", "g"],
    ["carbohydratesG", "Carboidratos", "g"],
    ["fatG", "Gorduras", "g"]
  ]) {
    const metric = document.createElement("div");
    const value = nutrition.perServing[key];
    const amount = Number.isFinite(value) ? number.format(value) + " " + unit : "Indisponível";
    metric.append(textElement("dt", label), textElement("dd", amount));
    values.append(metric);
  }

  container.append(title, values);
  const notes = [];
  if (nutrition.referencePortionGrams) {
    notes.push("Porção de referência de " + nutrition.referencePortionGrams + " g. A receita original não informa o rendimento.");
  }
  if (nutrition.omissions?.length) notes.push("O cálculo exclui " + nutrition.omissions.join(", ") + ".");
  if (nutrition.choices?.length) notes.push("Versão calculada com " + nutrition.choices.join(", ") + ".");
  if (notes.length) container.append(textElement("p", notes.join(" "), "nutrition-notes"));
}

function recipeFacts(recipe, hasPantry) {
  const facts = [];
  if (recipe.prepTimeMinutes) facts.push(recipe.prepTimeMinutes + " min de preparo");
  if (recipe.servings) facts.push(recipe.servings + (recipe.servings === 1 ? " porção" : " porções"));
  if (hasPantry && Number.isFinite(recipe.score)) facts.push(recipe.score + "% dos principais disponíveis");
  return facts;
}

function recipeArticle(recipe, facts, hasPantry) {
  const article = recipeTemplate.content.firstElementChild.cloneNode(true);
  article.querySelector("h3").textContent = recipe.title;
  const factList = article.querySelector(".recipe-facts");
  factList.append(...facts.map(fact => textElement("li", fact)));
  factList.hidden = facts.length === 0;

  const ingredients = article.querySelector(".ingredient-match");
  if (hasPantry) {
    ingredients.querySelector("[data-field='matched']").textContent =
      recipe.matchedIngredients?.join(", ") || "Nenhum identificado";
    ingredients.querySelector("[data-field='missing']").textContent =
      recipe.missingIngredients?.join(", ") || "Nenhum";
  } else {
    ingredients.replaceChildren(textElement("p", "Informe seus ingredientes para comparar com esta receita.", "nutrition-notes"));
  }

  renderNutrition(article.querySelector(".recipe-nutrition"), recipe.nutrition);
  const preparation = article.querySelector(".recipe-preparation");
  if (recipe.ingredients?.length || recipe.preparationSteps?.length) {
    preparation.querySelector("summary").setAttribute("aria-label", "Ingredientes e modo de preparo de " + recipe.title);
    for (const [field, items] of [["ingredients", recipe.ingredients], ["preparation", recipe.preparationSteps]]) {
      const list = preparation.querySelector("[data-field='" + field + "']");
      if (items?.length) {
        list.append(...items.map(text => textElement("li", text)));
      } else {
        const message = field === "preparation" ? "Modo de preparo indisponível." : "Quantidades indisponíveis.";
        list.replaceWith(textElement("p", message, "nutrition-notes"));
      }
    }
  } else {
    preparation.replaceWith(textElement("p", "Modo de preparo indisponível.", "nutrition-notes"));
  }
  return article;
}

function renderResults(data) {
  const content = document.createDocumentFragment();
  const [primary, ...alternatives] = data.recipes;
  const hasPantry = data.state.available.length > 0;
  const limit = data.state.maxMinutes;
  const exceedsLimit = primary && Number.isInteger(limit) && primary.prepTimeMinutes > limit;
  if (!primary || exceedsLimit) {
    const style = exceedsLimit ? "result-note result-note--time" : "result-note";
    content.append(textElement("p", data.reply, style));
  } else if (data.note) {
    content.append(textElement("p", data.note, "result-note"));
  }
  if (!primary) return content;

  content.append(recipeArticle(primary, recipeFacts(primary, hasPantry), hasPantry));
  if (alternatives.length) {
    const section = document.createElement("section");
    section.className = "alternatives";
    section.setAttribute("aria-label", "Outras receitas");
    section.append(textElement("h3", "Outras receitas"));
    for (const recipe of alternatives) {
      const facts = recipeFacts(recipe, hasPantry);
      const details = document.createElement("details");
      details.className = "alternative";
      const summary = document.createElement("summary");
      summary.className = "disclosure";
      const description = document.createElement("span");
      description.append(textElement("span", recipe.title, "alternative-title"));
      if (facts.length) description.append(textElement("span", facts.join(" · "), "alternative-facts"));
      summary.append(description);
      const article = recipeArticle(recipe, facts, hasPantry);
      article.querySelector(".recipe-header").remove();
      article.setAttribute("aria-label", recipe.title);
      details.append(summary, article);
      section.append(details);
    }
    content.append(section);
  }
  return content;
}

function rememberPreviousResults() {
  if (!lastQuery) return;
  const entry = document.createElement("details");
  entry.className = "history-entry";
  entry.append(textElement("summary", lastQuery), ...currentResults.childNodes);
  pastResults.prepend(entry);
  history.hidden = false;
}

function setSending(sending) {
  if (sending) submitButton.setAttribute("aria-disabled", "true");
  else submitButton.removeAttribute("aria-disabled");
  submitLabel.textContent = sending ? "Buscando…" : lastQuery ? "Atualizar resultados" : "Encontrar receitas";
  searchStatus.textContent = sending ? "Buscando no catálogo…" : "";
  results.setAttribute("aria-busy", String(sending));
}

function updateDraft() {
  input.setCustomValidity("");
  newSearch.hidden = !lastQuery && !failedSearch && !pending &&
    !input.value.trim() && !nutritionInputs.some(field => field.value);
}

function describeSearch(query, state) {
  const limits = [];
  if (state.maxCaloriesKcal != null) limits.push("até " + filterNumber.format(state.maxCaloriesKcal) + " kcal");
  if (state.minProteinG != null) limits.push("pelo menos " + filterNumber.format(state.minProteinG) + " g de proteína");
  const summary = limits.length ? limits.join(" e ") + " por porção" : "";
  return [query, summary].filter(Boolean).join(" · ") || "Busca sem filtros nutricionais";
}

async function runSearch(search) {
  if (pending) return;
  const { query, filters, draft } = search;
  const controller = new AbortController();
  pending = controller;
  let focusResults = false;
  failedSearch = null;
  searchError.hidden = true;
  setSending(true);
  updateDraft();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: query, state: conversationState, filters }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (pending !== controller) return;

    const content = renderResults(data);
    rememberPreviousResults();
    currentResults.replaceChildren(content);
    lastQuery = describeSearch(query, data.state);
    currentQuery.textContent = lastQuery;
    resultsTitle.textContent = data.recipes.length ? "Resultado da busca" : "Nenhuma receita encontrada";
    results.hidden = false;
    conversationState = data.state;
    const provider = providerNames.get(data.provider);
    providerStatus.textContent = "A última busca usou " + (provider ?? "as regras do catálogo") + ".";
    if (input.value.trim() === query) input.value = "";
    focusResults = !input.value.trim() && !nutritionInputs.some(field => field.value !== draft[field.name]);
    for (const field of nutritionInputs) {
      if (field.value === draft[field.name]) field.value = data.state[field.name] ?? "";
    }
    searchLabel.textContent = "Refinar busca";
    searchHelp.textContent = "Acrescente ingredientes ou indique uma restrição, preferência ou tempo de preparo.";
    input.placeholder = "Também tenho cebola. Sem leite.";
    examples.hidden = true;
  } catch {
    if (pending !== controller) return;
    failedSearch = search;
    errorMessage.textContent = controller.signal.aborted
      ? "A busca demorou demais. Tente novamente."
      : "Não foi possível buscar receitas.";
    searchError.hidden = false;
  } finally {
    clearTimeout(timeout);
    if (pending === controller) {
      pending = null;
      setSending(false);
      updateDraft();
      if (focusResults) resultsTitle.focus();
    }
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const query = input.value.trim();
  const filters = {};
  const draft = {};
  for (const field of nutritionInputs) {
    draft[field.name] = field.value;
    const value = field.value ? field.valueAsNumber : null;
    if (value !== (conversationState?.[field.name] ?? null)) filters[field.name] = value;
  }
  if (!query && !Object.keys(filters).length && !nutritionInputs.some(field => field.value)) {
    input.setCustomValidity("Informe ingredientes, uma preferência ou um filtro nutricional.");
    input.reportValidity();
    return;
  }
  runSearch({ query, filters, draft });
});

form.addEventListener("input", updateDraft);
nutritionFilters.addEventListener("invalid", () => { nutritionFilters.open = true; }, true);
input.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!pending) form.requestSubmit();
  }
});

for (const button of document.querySelectorAll("[data-prompt]")) {
  button.addEventListener("click", () => {
    input.value = button.dataset.prompt;
    updateDraft();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
}

retrySearch.addEventListener("click", () => {
  if (!failedSearch) return;
  input.focus();
  runSearch(failedSearch);
});

newSearch.addEventListener("click", () => {
  pending?.abort();
  pending = null;
  conversationState = null;
  lastQuery = null;
  failedSearch = null;
  input.value = "";
  for (const field of nutritionInputs) field.value = "";
  nutritionFilters.open = false;
  input.placeholder = "Frango, tomate e arroz";
  searchLabel.textContent = "Seus ingredientes";
  searchHelp.textContent = "Você também pode indicar o tempo disponível ou o que prefere evitar.";
  results.hidden = true;
  history.hidden = true;
  history.open = false;
  currentResults.replaceChildren();
  pastResults.replaceChildren();
  examples.hidden = false;
  searchError.hidden = true;
  providerStatus.textContent = "Ainda não houve uma busca.";
  setSending(false);
  updateDraft();
  input.focus();
});

const about = document.querySelector("#sobre");
function openAboutFromLink() {
  if (location.hash === "#sobre") about.open = true;
}
window.addEventListener("hashchange", openAboutFromLink);
document.querySelector(".site-header a[href='#sobre']").addEventListener("click", () => { about.open = true; });
openAboutFromLink();
loadProviderStatus();
