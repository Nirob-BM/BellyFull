// Display-consistency overrides for seeded dishes whose DB row disagrees
// with its photo (visual audit 2026-12-26). Admin can still edit the row;
// these only correct what visitors see until the data itself is fixed.
type DishLike = {
  name: string;
  description?: string | null;
  is_veg?: boolean | null;
  ingredients?: string[] | null;
  allergens?: string[] | null;
};
export function applyDishConsistency<T extends DishLike>(item: T): T {
  const name = item.name.toLowerCase();
  if (name.includes("pizza")) {
    // Photo shows meat toppings: not vegetarian; list pictured items.
    return { ...item, is_veg: false,
      description: "Stone-baked pizza with tomato sauce, mozzarella, seasoned meat, mushrooms, olives and herbs.",
      ingredients: ["Pizza dough", "Tomato sauce", "Mozzarella", "Seasoned meat", "Mushroom", "Olive", "Herbs"],
      allergens: ["Gluten", "Dairy"] };
  }
  if (name.includes("cappuccino")) {
    // Photo/description include a brownie: declare it + its allergens.
    const ing = new Set([...(item.ingredients ?? []), "Coffee", "Milk", "Chocolate brownie"]);
    const alg = new Set([...(item.allergens ?? []), "Dairy", "Gluten", "Egg"]);
    return { ...item, ingredients: [...ing], allergens: [...alg] };
  }
  return item;
}
export const applyDishConsistencyList = <T extends DishLike>(items: T[]): T[] => items.map(applyDishConsistency);
