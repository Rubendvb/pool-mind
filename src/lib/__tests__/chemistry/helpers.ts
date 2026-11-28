import type { Measurement, Product } from "@/types";

export function m(overrides: Partial<Measurement> = {}): Measurement {
  return {
    id: "t",
    pool_id: "p",
    measured_at: new Date().toISOString(),
    ph: 7.4,
    chlorine: 1.5,
    alkalinity: 100,
    hardness: 250,
    ...overrides,
  };
}

export function product(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod",
    user_id: "u",
    name: "Produto",
    category: "chlorine",
    manufacturer: null,
    concentration: null,
    unit: "g",
    quantity: null,
    expiration_date: null,
    notes: null,
    is_active: true,
    created_at: new Date().toISOString(),
    dosage_reference_amount: null,
    dosage_reference_liters: null,
    dosage_effect_value: null,
    dosage_effect_type: null,
    price: null,
    price_unit: null,
    package_quantity: null,
    catalog_key: null,
    ...overrides,
  };
}
