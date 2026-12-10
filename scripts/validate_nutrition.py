"""Verify every exported estimate against the ingredient weights and USDA values."""

import argparse
from decimal import Decimal
import json
from pathlib import Path

from export_catalog import DEFAULT_CATALOG
from usda_nutrition import MAPPING, NUTRIENTS, REFERENCE_PORTIONS, SNAPSHOT, load_sr_legacy, read_json


def require(condition, message):
    if not condition:
        raise ValueError(message)


def validate(catalog, mapping, snapshot, references):
    ids = {recipe["id"] for recipe in catalog}
    require(len(ids) == len(catalog), "IDs duplicados no catálogo.")
    require(ids == mapping.keys(), "A cobertura do mapeamento difere do catálogo.")
    require(references.keys() <= ids, "Há uma porção de referência para uma receita inexistente.")
    nutrient_names = {name for name, _ in NUTRIENTS.values()}
    used_foods = set()
    checks = 0

    for recipe in catalog:
        recipe_id = recipe["id"]
        components = mapping[recipe_id]
        require(
            [item["original"] for item in components] == [item["original"] for item in recipe["ingredients"]],
            f"{recipe_id}: os ingredientes do mapeamento diferem da lista original.",
        )
        weighed_foods = [
            (str(part["fdcId"]), Decimal(str(part["grams"])))
            for component in components
            if not component.get("omitted")
            for part in component.get("parts", [component])
        ]
        require(weighed_foods and all(grams > 0 for _, grams in weighed_foods), f"{recipe_id}: pesos inválidos.")
        food_ids = {food_id for food_id, _ in weighed_foods}
        used_foods.update(food_ids)
        nutrition = recipe.get("nutrition")
        require(nutrition and nutrition["estimated"], f"{recipe_id}: estimativa indisponível.")
        require(nutrition["source"] == "USDA FoodData Central", f"{recipe_id}: fonte nutricional incorreta.")
        require(set(map(str, nutrition["foodIds"])) == food_ids, f"{recipe_id}: alimentos USDA incorretos.")
        require(set(nutrition["perServing"]) == nutrient_names, f"{recipe_id}: nutrientes incompletos.")

        servings = recipe["servings"]
        if servings is not None:
            require(servings > 0 and recipe_id not in references, f"{recipe_id}: rendimento inconsistente.")
            require("referencePortionGrams" not in nutrition, f"{recipe_id}: porção de referência inesperada.")
            recipe_fraction = Decimal(1) / servings
        else:
            grams = references.get(recipe_id)
            require(grams and grams > 0, f"{recipe_id}: receita sem rendimento ou porção de referência.")
            require(nutrition.get("referencePortionGrams") == grams, f"{recipe_id}: peso de referência incorreto.")
            recipe_fraction = Decimal(grams) / sum(weight for _, weight in weighed_foods)

        for name in nutrient_names:
            total = sum(
                grams * Decimal(str(snapshot[food_id]["per100g"][name])) / 100
                for food_id, grams in weighed_foods
            )
            exported = Decimal(str(nutrition["perServing"][name]))
            difference = abs(exported - total * recipe_fraction)
            require(exported >= 0 and difference <= Decimal("0.050000001"), f"{recipe_id}: {name} incorreto por porção.")
            checks += 1

    require(used_foods == snapshot.keys(), "A lista de alimentos da USDA difere do mapeamento.")
    return checks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--sr-legacy-zip", type=Path)
    args = parser.parse_args()
    catalog = json.loads(args.catalog.read_text(encoding="utf-8").removeprefix("export default ").strip().removesuffix(";"))
    mapping = read_json(MAPPING)
    foods = read_json(SNAPSHOT)["foods"]
    references = read_json(REFERENCE_PORTIONS)
    if args.sr_legacy_zip:
        official = load_sr_legacy(mapping, args.sr_legacy_zip)["foods"]
        require(foods == official, "O snapshot nutricional difere do arquivo oficial da USDA.")
    checks = validate(catalog, mapping, foods, references)
    print(f"{len(catalog)} receitas, {len(foods)} alimentos USDA e {checks} cálculos por porção validados.")


if __name__ == "__main__":
    main()
