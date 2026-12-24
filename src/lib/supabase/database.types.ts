
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "eater_targets": {
                  Row: {
                    "carbs_g": number | null,"eater_id": string,"effective_from": string,"fat_g": number | null,"fiber_g": number | null,"household_id": string,"kcal_max": number | null,"kcal_min": number,"kcal_target": number,"protein_g": number,"review_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_g"?: number | null,"eater_id": string,"effective_from": string,"fat_g"?: number | null,"fiber_g"?: number | null,"household_id"?: string,"kcal_max"?: number | null,"kcal_min": number,"kcal_target": number,"protein_g": number,"review_on"?: string | null
                  }
                  Update: {
                    "carbs_g"?: number | null,"eater_id"?: string,"effective_from"?: string,"fat_g"?: number | null,"fiber_g"?: number | null,"household_id"?: string,"kcal_max"?: number | null,"kcal_min"?: number,"kcal_target"?: number,"protein_g"?: number,"review_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "eater_targets_eater_id_fkey"
      columns: ["eater_id"]
isOneToOne: false
      referencedRelation: "eaters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "eater_targets_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"eaters": {
                  Row: {
                    "household_id": string,"id": string,"is_active": boolean,"name": string,"position": number,"target_mode": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id"?: string,"id"?: string,"is_active"?: boolean,"name": string,"position"?: number,"target_mode"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "household_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"position"?: number,"target_mode"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "eaters_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"household_members": {
                  Row: {
                    "created_at": string,"household_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_members_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"households": {
                  Row: {
                    "cooldown_days": number,"created_at": string,"id": string,"name": string,"photos_checked_on": string | null,"recipe_units": string,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cooldown_days"?: number,"created_at"?: string,"id"?: string,"name": string,"photos_checked_on"?: string | null,"recipe_units"?: string,"timezone"?: string
                  }
                  Update: {
                    "cooldown_days"?: number,"created_at"?: string,"id"?: string,"name"?: string,"photos_checked_on"?: string | null,"recipe_units"?: string,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"imports": {
                  Row: {
                    "created_at": string,"created_by": string | null,"draft": Json | null,"error_code": string | null,"high_protein": boolean,"household_id": string,"id": string,"input_tokens": number | null,"kind": string | null,"model": string | null,"output_tokens": number | null,"photo_ids": (string)[],"photos_deleted_at": string | null,"product_id": string | null,"prompt_version": string | null,"source_text": string | null,"source_type": string,"source_url": string | null,"started_at": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"draft"?: Json | null,"error_code"?: string | null,"high_protein"?: boolean,"household_id"?: string,"id"?: string,"input_tokens"?: number | null,"kind"?: string | null,"model"?: string | null,"output_tokens"?: number | null,"photo_ids"?: (string)[],"photos_deleted_at"?: string | null,"product_id"?: string | null,"prompt_version"?: string | null,"source_text"?: string | null,"source_type"?: string,"source_url"?: string | null,"started_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"draft"?: Json | null,"error_code"?: string | null,"high_protein"?: boolean,"household_id"?: string,"id"?: string,"input_tokens"?: number | null,"kind"?: string | null,"model"?: string | null,"output_tokens"?: number | null,"photo_ids"?: (string)[],"photos_deleted_at"?: string | null,"product_id"?: string | null,"prompt_version"?: string | null,"source_text"?: string | null,"source_type"?: string,"source_url"?: string | null,"started_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "imports_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "imports_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "imports_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"intake_items": {
                  Row: {
                    "carbs_g": number | null,"fat_g": number | null,"fiber_g": number | null,"fiber_partial": boolean,"grams": number | null,"household_id": string,"id": string,"intake_meal_id": string,"kcal": number | null,"kcal_high": number | null,"kcal_low": number | null,"kind": string,"missing_count": number,"name": string,"position": number,"product_id": string | null,"protein_g": number | null,"protein_high": number | null,"protein_low": number | null,"source": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_g"?: number | null,"fat_g"?: number | null,"fiber_g"?: number | null,"fiber_partial"?: boolean,"grams"?: number | null,"household_id"?: string,"id"?: string,"intake_meal_id": string,"kcal"?: number | null,"kcal_high"?: number | null,"kcal_low"?: number | null,"kind": string,"missing_count"?: number,"name": string,"position": number,"product_id"?: string | null,"protein_g"?: number | null,"protein_high"?: number | null,"protein_low"?: number | null,"source"?: string | null
                  }
                  Update: {
                    "carbs_g"?: number | null,"fat_g"?: number | null,"fiber_g"?: number | null,"fiber_partial"?: boolean,"grams"?: number | null,"household_id"?: string,"id"?: string,"intake_meal_id"?: string,"kcal"?: number | null,"kcal_high"?: number | null,"kcal_low"?: number | null,"kind"?: string,"missing_count"?: number,"name"?: string,"position"?: number,"product_id"?: string | null,"protein_g"?: number | null,"protein_high"?: number | null,"protein_low"?: number | null,"source"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "intake_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "intake_items_intake_meal_id_fkey"
      columns: ["intake_meal_id"]
isOneToOne: false
      referencedRelation: "intake_meals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "intake_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "intake_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"intake_meals": {
                  Row: {
                    "created_at": string,"date": string,"eater_id": string,"from_plan": boolean,"household_id": string,"id": string,"last_change": string,"note": string | null,"planned_meal_id": string | null,"recorded_by": string | null,"slot": string,"status": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"date": string,"eater_id": string,"from_plan"?: boolean,"household_id"?: string,"id"?: string,"last_change"?: string,"note"?: string | null,"planned_meal_id"?: string | null,"recorded_by"?: string | null,"slot": string,"status": string,"title"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"date"?: string,"eater_id"?: string,"from_plan"?: boolean,"household_id"?: string,"id"?: string,"last_change"?: string,"note"?: string | null,"planned_meal_id"?: string | null,"recorded_by"?: string | null,"slot"?: string,"status"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "intake_meals_eater_id_fkey"
      columns: ["eater_id"]
isOneToOne: false
      referencedRelation: "eaters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "intake_meals_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "intake_meals_planned_meal_id_fkey"
      columns: ["planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_meals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "intake_meals_planned_meal_id_fkey"
      columns: ["planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["planned_meal_id"]
    }
                  ]
                },"planned_boosters": {
                  Row: {
                    "carbs_g": number,"eater_id": string,"fat_g": number,"fiber_g": number | null,"grams": number,"household_id": string,"kcal": number,"planned_meal_id": string,"product_id": string,"protein_g": number
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_g": number,"eater_id": string,"fat_g": number,"fiber_g"?: number | null,"grams": number,"household_id"?: string,"kcal": number,"planned_meal_id": string,"product_id": string,"protein_g": number
                  }
                  Update: {
                    "carbs_g"?: number,"eater_id"?: string,"fat_g"?: number,"fiber_g"?: number | null,"grams"?: number,"household_id"?: string,"kcal"?: number,"planned_meal_id"?: string,"product_id"?: string,"protein_g"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "planned_boosters_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_boosters_planned_meal_id_eater_id_fkey"
      columns: ["planned_meal_id","eater_id"]
isOneToOne: false
      referencedRelation: "planned_meal_eaters"
      referencedColumns: ["planned_meal_id","eater_id"]
    },{
      foreignKeyName: "planned_boosters_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "planned_boosters_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"planned_components": {
                  Row: {
                    "batch_factor": number,"carbs_g": number,"cooked_g": number,"cooked_g_measured": boolean,"fat_g": number,"fiber_g": number,"fiber_partial": boolean,"household_id": string,"id": string,"kcal": number,"missing_count": number,"name": string,"planned_meal_id": string,"position": number,"protein_g": number,"recipe_component_id": string | null,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_factor"?: number,"carbs_g": number,"cooked_g": number,"cooked_g_measured"?: boolean,"fat_g": number,"fiber_g"?: number,"fiber_partial"?: boolean,"household_id"?: string,"id"?: string,"kcal": number,"missing_count"?: number,"name": string,"planned_meal_id": string,"position": number,"protein_g": number,"recipe_component_id"?: string | null,"role": string
                  }
                  Update: {
                    "batch_factor"?: number,"carbs_g"?: number,"cooked_g"?: number,"cooked_g_measured"?: boolean,"fat_g"?: number,"fiber_g"?: number,"fiber_partial"?: boolean,"household_id"?: string,"id"?: string,"kcal"?: number,"missing_count"?: number,"name"?: string,"planned_meal_id"?: string,"position"?: number,"protein_g"?: number,"recipe_component_id"?: string | null,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "planned_components_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_components_planned_meal_id_fkey"
      columns: ["planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_meals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_components_planned_meal_id_fkey"
      columns: ["planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["planned_meal_id"]
    },{
      foreignKeyName: "planned_components_recipe_component_id_fkey"
      columns: ["recipe_component_id"]
isOneToOne: false
      referencedRelation: "component_nutrition"
      referencedColumns: ["recipe_component_id"]
    },{
      foreignKeyName: "planned_components_recipe_component_id_fkey"
      columns: ["recipe_component_id"]
isOneToOne: false
      referencedRelation: "recipe_components"
      referencedColumns: ["id"]
    }
                  ]
                },"planned_meal_eaters": {
                  Row: {
                    "date": string,"eater_id": string,"estimate": Json | null,"household_id": string,"id": string,"planned_meal_id": string,"slot": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"eater_id": string,"estimate"?: Json | null,"household_id"?: string,"id"?: string,"planned_meal_id": string,"slot": string,"status"?: string
                  }
                  Update: {
                    "date"?: string,"eater_id"?: string,"estimate"?: Json | null,"household_id"?: string,"id"?: string,"planned_meal_id"?: string,"slot"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "planned_meal_eaters_eater_id_fkey"
      columns: ["eater_id"]
isOneToOne: false
      referencedRelation: "eaters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_meal_eaters_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_meal_eaters_planned_meal_id_date_slot_fkey"
      columns: ["planned_meal_id","date","slot"]
isOneToOne: false
      referencedRelation: "planned_meals"
      referencedColumns: ["id","date","slot"]
    },{
      foreignKeyName: "planned_meal_eaters_planned_meal_id_date_slot_fkey"
      columns: ["planned_meal_id","date","slot"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["planned_meal_id","date","slot"]
    }
                  ]
                },"planned_meals": {
                  Row: {
                    "cooked_at": string | null,"created_at": string,"date": string,"extra_servings": number,"household_id": string,"id": string,"is_pinned": boolean,"is_settled": boolean,"last_change": string,"leftover_of": string | null,"recipe_id": string | null,"slot": string,"status": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cooked_at"?: string | null,"created_at"?: string,"date": string,"extra_servings"?: number,"household_id"?: string,"id"?: string,"is_pinned"?: boolean,"is_settled"?: boolean,"last_change"?: string,"leftover_of"?: string | null,"recipe_id"?: string | null,"slot": string,"status"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "cooked_at"?: string | null,"created_at"?: string,"date"?: string,"extra_servings"?: number,"household_id"?: string,"id"?: string,"is_pinned"?: boolean,"is_settled"?: boolean,"last_change"?: string,"leftover_of"?: string | null,"recipe_id"?: string | null,"slot"?: string,"status"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "planned_meals_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_meals_leftover_of_fkey"
      columns: ["leftover_of"]
isOneToOne: false
      referencedRelation: "planned_meals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_meals_leftover_of_fkey"
      columns: ["leftover_of"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["planned_meal_id"]
    },{
      foreignKeyName: "planned_meals_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipe_nutrition"
      referencedColumns: ["recipe_id"]
    },{
      foreignKeyName: "planned_meals_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipes"
      referencedColumns: ["id"]
    }
                  ]
                },"portions": {
                  Row: {
                    "eater_id": string,"grams": number,"household_id": string,"is_locked": boolean,"planned_component_id": string,"planned_meal_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "eater_id": string,"grams": number,"household_id"?: string,"is_locked"?: boolean,"planned_component_id": string,"planned_meal_id": string
                  }
                  Update: {
                    "eater_id"?: string,"grams"?: number,"household_id"?: string,"is_locked"?: boolean,"planned_component_id"?: string,"planned_meal_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "portions_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "portions_planned_component_id_planned_meal_id_fkey"
      columns: ["planned_component_id","planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_components"
      referencedColumns: ["id","planned_meal_id"]
    },{
      foreignKeyName: "portions_planned_meal_id_eater_id_fkey"
      columns: ["planned_meal_id","eater_id"]
isOneToOne: false
      referencedRelation: "planned_meal_eaters"
      referencedColumns: ["planned_meal_id","eater_id"]
    }
                  ]
                },"product_aliases": {
                  Row: {
                    "alias": string,"household_id": string,"product_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alias": string,"household_id"?: string,"product_id": string
                  }
                  Update: {
                    "alias"?: string,"household_id"?: string,"product_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_aliases_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_aliases_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "product_aliases_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_measures": {
                  Row: {
                    "grams": number,"household_id": string,"product_id": string,"source": string,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "grams": number,"household_id"?: string,"product_id": string,"source": string,"unit": string
                  }
                  Update: {
                    "grams"?: number,"household_id"?: string,"product_id"?: string,"source"?: string,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_measures_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_measures_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "product_measures_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_stores": {
                  Row: {
                    "household_id": string,"last_used_at": string,"pack_g": number | null,"product_id": string,"store_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id"?: string,"last_used_at"?: string,"pack_g"?: number | null,"product_id": string,"store_id": string
                  }
                  Update: {
                    "household_id"?: string,"last_used_at"?: string,"pack_g"?: number | null,"product_id"?: string,"store_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_stores_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_stores_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "product_stores_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_stores_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "shopping_lines"
      referencedColumns: ["store_id"]
    },{
      foreignKeyName: "product_stores_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "aisle": string,"archived_at": string | null,"barcode": string | null,"booster_g": number | null,"brand": string | null,"carbs_g": number | null,"cook_yield": number | null,"created_at": string,"density_g_per_ml": number | null,"fat_g": number | null,"fiber_g": number | null,"food_group": string,"household_id": string,"id": string,"import_id": string | null,"is_staple": boolean,"is_supplement": boolean,"kcal": number | null,"label": Json | null,"location": string,"name": string,"never_buy": boolean,"nutrition_ref": string | null,"nutrition_source": string,"pack_g": number | null,"photo_id": string | null,"piece_g": number | null,"portion_g": number | null,"protein_g": number | null,"sat_fat_g": number | null,"sodium_mg": number | null,"sugars_g": number | null,"updated_at": string,"usable_fraction": number
                  }
                  ComputedFields: never
                  Insert: {
                    "aisle"?: string,"archived_at"?: string | null,"barcode"?: string | null,"booster_g"?: number | null,"brand"?: string | null,"carbs_g"?: number | null,"cook_yield"?: number | null,"created_at"?: string,"density_g_per_ml"?: number | null,"fat_g"?: number | null,"fiber_g"?: number | null,"food_group"?: string,"household_id"?: string,"id"?: string,"import_id"?: string | null,"is_staple"?: boolean,"is_supplement"?: boolean,"kcal"?: number | null,"label"?: Json | null,"location"?: string,"name": string,"never_buy"?: boolean,"nutrition_ref"?: string | null,"nutrition_source"?: string,"pack_g"?: number | null,"photo_id"?: string | null,"piece_g"?: number | null,"portion_g"?: number | null,"protein_g"?: number | null,"sat_fat_g"?: number | null,"sodium_mg"?: number | null,"sugars_g"?: number | null,"updated_at"?: string,"usable_fraction"?: number
                  }
                  Update: {
                    "aisle"?: string,"archived_at"?: string | null,"barcode"?: string | null,"booster_g"?: number | null,"brand"?: string | null,"carbs_g"?: number | null,"cook_yield"?: number | null,"created_at"?: string,"density_g_per_ml"?: number | null,"fat_g"?: number | null,"fiber_g"?: number | null,"food_group"?: string,"household_id"?: string,"id"?: string,"import_id"?: string | null,"is_staple"?: boolean,"is_supplement"?: boolean,"kcal"?: number | null,"label"?: Json | null,"location"?: string,"name"?: string,"never_buy"?: boolean,"nutrition_ref"?: string | null,"nutrition_source"?: string,"pack_g"?: number | null,"photo_id"?: string | null,"piece_g"?: number | null,"portion_g"?: number | null,"protein_g"?: number | null,"sat_fat_g"?: number | null,"sodium_mg"?: number | null,"sugars_g"?: number | null,"updated_at"?: string,"usable_fraction"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_import_id_fkey"
      columns: ["import_id"]
isOneToOne: false
      referencedRelation: "imports"
      referencedColumns: ["id"]
    }
                  ]
                },"reactions": {
                  Row: {
                    "eater_id": string,"food_group": string | null,"from_date": string,"household_id": string,"id": string,"product_id": string | null,"reaction": string,"recipe_id": string | null,"until_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "eater_id": string,"food_group"?: string | null,"from_date": string,"household_id"?: string,"id"?: string,"product_id"?: string | null,"reaction": string,"recipe_id"?: string | null,"until_date": string
                  }
                  Update: {
                    "eater_id"?: string,"food_group"?: string | null,"from_date"?: string,"household_id"?: string,"id"?: string,"product_id"?: string | null,"reaction"?: string,"recipe_id"?: string | null,"until_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reactions_eater_id_fkey"
      columns: ["eater_id"]
isOneToOne: false
      referencedRelation: "eaters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reactions_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reactions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "reactions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reactions_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipe_nutrition"
      referencedColumns: ["recipe_id"]
    },{
      foreignKeyName: "reactions_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipes"
      referencedColumns: ["id"]
    }
                  ]
                },"recipe_components": {
                  Row: {
                    "cooked_weight_g": number | null,"household_id": string,"id": string,"name": string,"position": number,"recipe_id": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cooked_weight_g"?: number | null,"household_id"?: string,"id"?: string,"name": string,"position": number,"recipe_id": string,"role": string
                  }
                  Update: {
                    "cooked_weight_g"?: number | null,"household_id"?: string,"id"?: string,"name"?: string,"position"?: number,"recipe_id"?: string,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recipe_components_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipe_components_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipe_nutrition"
      referencedColumns: ["recipe_id"]
    },{
      foreignKeyName: "recipe_components_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipes"
      referencedColumns: ["id"]
    }
                  ]
                },"recipe_ingredients": {
                  Row: {
                    "amount_open": boolean,"component_id": string,"grams": number | null,"grams_source": string,"household_id": string,"id": string,"optional": boolean,"position": number,"preparation": string | null,"product_id": string,"quantity": number | null,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_open"?: boolean,"component_id": string,"grams"?: number | null,"grams_source"?: string,"household_id"?: string,"id"?: string,"optional"?: boolean,"position": number,"preparation"?: string | null,"product_id": string,"quantity"?: number | null,"unit": string
                  }
                  Update: {
                    "amount_open"?: boolean,"component_id"?: string,"grams"?: number | null,"grams_source"?: string,"household_id"?: string,"id"?: string,"optional"?: boolean,"position"?: number,"preparation"?: string | null,"product_id"?: string,"quantity"?: number | null,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recipe_ingredients_component_id_fkey"
      columns: ["component_id"]
isOneToOne: false
      referencedRelation: "component_nutrition"
      referencedColumns: ["recipe_component_id"]
    },{
      foreignKeyName: "recipe_ingredients_component_id_fkey"
      columns: ["component_id"]
isOneToOne: false
      referencedRelation: "recipe_components"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipe_ingredients_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipe_ingredients_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "recipe_ingredients_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"recipe_ratings": {
                  Row: {
                    "eater_id": string,"household_id": string,"rating": number,"recipe_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "eater_id": string,"household_id"?: string,"rating": number,"recipe_id": string,"updated_at"?: string
                  }
                  Update: {
                    "eater_id"?: string,"household_id"?: string,"rating"?: number,"recipe_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recipe_ratings_eater_id_fkey"
      columns: ["eater_id"]
isOneToOne: false
      referencedRelation: "eaters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipe_ratings_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipe_ratings_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipe_nutrition"
      referencedColumns: ["recipe_id"]
    },{
      foreignKeyName: "recipe_ratings_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipes"
      referencedColumns: ["id"]
    }
                  ]
                },"recipes": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"household_id": string,"id": string,"import_id": string | null,"photo_id": string | null,"servings": number,"short_title": string | null,"slots": (string)[],"source_key": string | null,"source_site": string | null,"source_type": string,"source_url": string | null,"stated_nutrition": Json | null,"steps": NonNullable<Json>,"tags": (string)[],"title": string,"total_minutes": number | null,"updated_at": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"household_id"?: string,"id"?: string,"import_id"?: string | null,"photo_id"?: string | null,"servings": number,"short_title"?: string | null,"slots"?: (string)[],"source_key"?: never,"source_site"?: string | null,"source_type"?: string,"source_url"?: string | null,"stated_nutrition"?: Json | null,"steps"?: NonNullable<Json>,"tags"?: (string)[],"title": string,"total_minutes"?: number | null,"updated_at"?: string,"version"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"household_id"?: string,"id"?: string,"import_id"?: string | null,"photo_id"?: string | null,"servings"?: number,"short_title"?: string | null,"slots"?: (string)[],"source_key"?: never,"source_site"?: string | null,"source_type"?: string,"source_url"?: string | null,"stated_nutrition"?: Json | null,"steps"?: NonNullable<Json>,"tags"?: (string)[],"title"?: string,"total_minutes"?: number | null,"updated_at"?: string,"version"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recipes_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipes_import_id_fkey"
      columns: ["import_id"]
isOneToOne: false
      referencedRelation: "imports"
      referencedColumns: ["id"]
    }
                  ]
                },"reference_foods": {
                  Row: {
                    "carbs_g": number,"category": string | null,"fat_g": number,"fdc_id": number,"fiber_g": number | null,"kcal": number,"kind": string,"measures": NonNullable<Json>,"name": string,"protein_g": number,"sat_fat_g": number | null,"search": unknown,"sodium_mg": number | null,"sugars_g": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "carbs_g": number,"category"?: string | null,"fat_g": number,"fdc_id": number,"fiber_g"?: number | null,"kcal": number,"kind"?: string,"measures"?: NonNullable<Json>,"name": string,"protein_g": number,"sat_fat_g"?: number | null,"search"?: never,"sodium_mg"?: number | null,"sugars_g"?: number | null
                  }
                  Update: {
                    "carbs_g"?: number,"category"?: string | null,"fat_g"?: number,"fdc_id"?: number,"fiber_g"?: number | null,"kcal"?: number,"kind"?: string,"measures"?: NonNullable<Json>,"name"?: string,"protein_g"?: number,"sat_fat_g"?: number | null,"search"?: never,"sodium_mg"?: number | null,"sugars_g"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"shopping_items": {
                  Row: {
                    "aisle": string,"before_g": number,"bought_g": number,"checked_at": string | null,"checked_by": string | null,"frozen_g": number,"household_id": string,"id": string,"label": string,"list_id": string,"need_g": number,"note": string | null,"product_id": string | null,"source": string,"state": string,"stock_before": Json | null,"store_id": string | null,"suggested_store_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aisle"?: string,"before_g"?: number,"bought_g"?: number,"checked_at"?: string | null,"checked_by"?: string | null,"frozen_g"?: number,"household_id"?: string,"id"?: string,"label": string,"list_id": string,"need_g"?: number,"note"?: string | null,"product_id"?: string | null,"source": string,"state"?: string,"stock_before"?: Json | null,"store_id"?: string | null,"suggested_store_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "aisle"?: string,"before_g"?: number,"bought_g"?: number,"checked_at"?: string | null,"checked_by"?: string | null,"frozen_g"?: number,"household_id"?: string,"id"?: string,"label"?: string,"list_id"?: string,"need_g"?: number,"note"?: string | null,"product_id"?: string | null,"source"?: string,"state"?: string,"stock_before"?: Json | null,"store_id"?: string | null,"suggested_store_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_list_id_fkey"
      columns: ["list_id"]
isOneToOne: false
      referencedRelation: "shopping_lists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "shopping_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "shopping_lines"
      referencedColumns: ["store_id"]
    },{
      foreignKeyName: "shopping_items_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_suggested_store_id_fkey"
      columns: ["suggested_store_id"]
isOneToOne: false
      referencedRelation: "shopping_lines"
      referencedColumns: ["store_id"]
    },{
      foreignKeyName: "shopping_items_suggested_store_id_fkey"
      columns: ["suggested_store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"shopping_lists": {
                  Row: {
                    "answers": NonNullable<Json>,"closed_at": string | null,"created_at": string,"dates": (string)[],"household_id": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"closed_at"?: string | null,"created_at"?: string,"dates"?: (string)[],"household_id"?: string,"id"?: string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"closed_at"?: string | null,"created_at"?: string,"dates"?: (string)[],"household_id"?: string,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_lists_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"shopping_visits": {
                  Row: {
                    "household_id": string,"id": string,"seen_at": string,"store_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id"?: string,"id"?: string,"seen_at"?: string,"store_id": string,"user_id"?: string
                  }
                  Update: {
                    "household_id"?: string,"id"?: string,"seen_at"?: string,"store_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_visits_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_visits_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "shopping_lines"
      referencedColumns: ["store_id"]
    },{
      foreignKeyName: "shopping_visits_store_id_fkey"
      columns: ["store_id"]
isOneToOne: false
      referencedRelation: "stores"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_items": {
                  Row: {
                    "amount": number | null,"at_least_g": number | null,"counted_at": string,"household_id": string,"id": string,"is_rough": boolean,"last_seen_at": string,"level": string | null,"location": string,"needs_check": boolean,"pack_g": number | null,"product_id": string,"unit": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number | null,"at_least_g"?: number | null,"counted_at"?: string,"household_id"?: string,"id"?: string,"is_rough"?: boolean,"last_seen_at"?: string,"level"?: string | null,"location": string,"needs_check"?: boolean,"pack_g"?: number | null,"product_id": string,"unit"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number | null,"at_least_g"?: number | null,"counted_at"?: string,"household_id"?: string,"id"?: string,"is_rough"?: boolean,"last_seen_at"?: string,"level"?: string | null,"location"?: string,"needs_check"?: boolean,"pack_g"?: number | null,"product_id"?: string,"unit"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "stock_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_uses": {
                  Row: {
                    "household_id": string,"id": string,"intake_meal_id": string | null,"location": string,"lowered_g": number,"planned_meal_id": string | null,"product_id": string,"taken_g": number,"used_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id"?: string,"id"?: string,"intake_meal_id"?: string | null,"location": string,"lowered_g"?: number,"planned_meal_id"?: string | null,"product_id": string,"taken_g": number,"used_at"?: string
                  }
                  Update: {
                    "household_id"?: string,"id"?: string,"intake_meal_id"?: string | null,"location"?: string,"lowered_g"?: number,"planned_meal_id"?: string | null,"product_id"?: string,"taken_g"?: number,"used_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_uses_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_uses_intake_meal_id_fkey"
      columns: ["intake_meal_id"]
isOneToOne: false
      referencedRelation: "intake_meals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_uses_planned_meal_id_fkey"
      columns: ["planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_meals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_uses_planned_meal_id_fkey"
      columns: ["planned_meal_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["planned_meal_id"]
    },{
      foreignKeyName: "stock_uses_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "stock_uses_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"stores": {
                  Row: {
                    "household_id": string,"id": string,"name": string,"position": number
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id"?: string,"id"?: string,"name": string,"position"?: number
                  }
                  Update: {
                    "household_id"?: string,"id"?: string,"name"?: string,"position"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "stores_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"usual_meals": {
                  Row: {
                    "eater_id": string,"effective_from": string,"estimate": Json | null,"household_id": string,"is_away": boolean,"size": string | null,"slot": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "eater_id": string,"effective_from": string,"estimate"?: Json | null,"household_id"?: string,"is_away": boolean,"size"?: string | null,"slot": string,"weekday": number
                  }
                  Update: {
                    "eater_id"?: string,"effective_from"?: string,"estimate"?: Json | null,"household_id"?: string,"is_away"?: boolean,"size"?: string | null,"slot"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "usual_meals_eater_id_fkey"
      columns: ["eater_id"]
isOneToOne: false
      referencedRelation: "eaters"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usual_meals_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "component_nutrition": {
                  Row: {
                    "carbs_g": number,"cooked_g": number | null,"cooked_g_measured": boolean | null,"fat_g": number,"fiber_g": number,"fiber_partial": boolean,"household_id": string,"kcal": number,"missing_count": number,"name": string,"position": number,"protein_g": number,"raw_g": number,"recipe_component_id": string,"recipe_id": string,"role": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "recipe_components_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recipe_components_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipe_nutrition"
      referencedColumns: ["recipe_id"]
    },{
      foreignKeyName: "recipe_components_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipes"
      referencedColumns: ["id"]
    }
                  ]
                },"planned_uses": {
                  Row: {
                    "aisle": string,"date": string,"dish": string,"grams": number | null,"household_id": string,"is_open": boolean | null,"is_optional": boolean | null,"is_side": boolean | null,"is_staple": boolean,"kcal": number | null,"name": string,"planned_meal_id": string,"product_id": string,"recipe_id": string | null,"slot": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "planned_meals_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "planned_meals_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipe_nutrition"
      referencedColumns: ["recipe_id"]
    },{
      foreignKeyName: "planned_meals_recipe_id_fkey"
      columns: ["recipe_id"]
isOneToOne: false
      referencedRelation: "recipes"
      referencedColumns: ["id"]
    }
                  ]
                },"recipe_nutrition": {
                  Row: {
                    "fat_g": number | null,"fiber_g": number | null,"fiber_partial": boolean | null,"household_id": string,"kcal": number | null,"last_cooked_on": string | null,"missing_count": number | null,"protein_g": number | null,"recipe_id": string,"total_carbs_g": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "recipes_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"shopping_lines": {
                  Row: {
                    "aisle": string,"amount_open": boolean | null,"before_g": number,"bought_g": number,"checked_at": string | null,"checked_by": string | null,"closed_at": string | null,"density_g_per_ml": number | null,"frozen_g": number,"household_id": string,"id": string,"is_needed": boolean | null,"is_suggested_store": boolean | null,"label": string,"list_id": string,"location": string | null,"need_g": number,"note": string | null,"pack_g": number | null,"piece_g": number | null,"product_id": string | null,"source": string,"state": string,"store_id": string | null,"store_name": string | null,"store_position": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "shopping_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_list_id_fkey"
      columns: ["list_id"]
isOneToOne: false
      referencedRelation: "shopping_lists"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shopping_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "shopping_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_amounts": {
                  Row: {
                    "counted_at": string,"est_g": number | null,"high_g": number | null,"household_id": string,"id": string,"is_low": boolean | null,"is_rough": boolean,"is_stale": boolean | null,"last_seen_at": string,"location": string,"low_g": number | null,"needs_check": boolean,"product_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "stock_items_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "planned_uses"
      referencedColumns: ["product_id"]
    },{
      foreignKeyName: "stock_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "add_shopping_item":
{ Args: { "p_aisle"?: string,"p_id": string,"p_label": string,"p_note"?: string,"p_store_id"?: string }; Returns: string
                           },
"answer_check":
{ Args: { "p_enough": boolean,"p_id"?: string,"p_item_id": string }; Returns: Json
                           },
"cancel_for_eater":
{ Args: { "p_eater_id": string,"p_estimate"?: Json,"p_expected": Json,"p_meal_id": string }; Returns: string
                           },
"cancel_meal":
{ Args: { "p_expected": Json,"p_meal_id": string }; Returns: string
                           },
"change_meal":
{ Args: { "p_id": string,"p_mine": (string)[],"p_seen": Json,"p_steps": Json }; Returns: string
                           },
"check_item":
{ Args: { "p_at"?: string,"p_bought_g"?: number,"p_checked": boolean,"p_freeze_g"?: number,"p_item_id": string,"p_pack_g"?: number,"p_store_id"?: string }; Returns: undefined
                           },
"claim_photo_cleanup":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"close_shopping_list":
{ Args: { "p_list_id": string }; Returns: undefined
                           },
"confirm_meal":
{ Args: { "p_expected": Json,"p_meal_id": string }; Returns: string
                           },
"create_shopping_list":
{ Args: { "p_dates"?: (string)[] }; Returns: string
                           },
"day_slots":
{ Args: { "p_eater_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "date": string,"eater_id": string,"fat_g": number,"fiber_partial": boolean,"intake_meal_id": string,"is_estimate": boolean,"kcal": number,"kcal_high": number,"kcal_low": number,"missing_count": number,"planned_kcal": number,"planned_meal_id": string,"planned_protein_g": number,"protein_g": number,"protein_high": number,"protein_low": number,"slot": string,"state": string,"title": string,"total_carbs_g": number
            }[]
                           },
"day_totals":
{ Args: { "p_eater_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "assumed": number,"date": string,"eater_id": string,"estimated": number,"fat_g": number,"fiber_partial": boolean,"kcal": number,"kcal_high": number,"kcal_low": number,"known": number,"label": string,"missing_count": number,"planned_kcal": number,"planned_protein_g": number,"protein_g": number,"protein_high": number,"protein_low": number,"still_open": number,"total_carbs_g": number,"unknown": number
            }[]
                           },
"delete_eater_history":
{ Args: { "p_before": string,"p_eater": string }; Returns: number
                           },
"export_eater":
{ Args: { "p_eater": string }; Returns: Json
                           },
"find_recipe_by_url":
{ Args: { "p_url": string }; Returns: {
              "id": string,"title": string
            }[]
                           },
"freeze_item":
{ Args: { "p_freeze_g": number,"p_id"?: string,"p_item_id": string }; Returns: undefined
                           },
"home_check":
{ Args: { "p_dates": (string)[] }; Returns: {
              "aisle": string,"have_g": number,"last_seen_at": string,"name": string,"need_g": number,"product_id": string,"reserved_g": number,"short_g": number,"source": string,"state": string
            }[]
                           },
"link_me":
{ Args: { "p_eater_id": string }; Returns: string
                           },
"mark_photos_deleted":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"missing_food":
{ Args: { "p_eater_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "date": string,"eater_id": string,"grams": number,"slot": string
            }[]
                           },
"move_item":
{ Args: { "p_item_id": string,"p_store_id": string }; Returns: undefined
                           },
"order_stores":
{ Args: { "p_ids": (string)[] }; Returns: undefined
                           },
"photos_to_delete":
{ Args: { "p_cutoff"?: string }; Returns: {
              "name": string
            }[]
                           },
"protein_sources":
{ Args: { "p_eater_id"?: string,"p_from": string,"p_to": string }; Returns: {
              "eater_id": string,"kind": string,"name": string,"product_id": string,"protein_g": number
            }[]
                           },
"record_intake":
{ Args: { "p_date"?: string,"p_entries": Json,"p_expected": Json,"p_meal_id": string,"p_slot"?: string }; Returns: string
                           },
"refresh_planned_nutrition":
{ Args: { "p_recipe_ids": (string)[] }; Returns: string[]
                           },
"remove_meals":
{ Args: { "p_meals": Json }; Returns: string
                           },
"remove_shopping_item":
{ Args: { "p_item_id": string }; Returns: undefined
                           },
"reopen_shopping_list":
{ Args: { "p_list_id": string }; Returns: undefined
                           },
"replace_meal":
{ Args: { "p_expected": Json,"p_meal": Json,"p_reaction"?: Json }; Returns: string
                           },
"resize_meals":
{ Args: { "p_meals": Json }; Returns: string
                           },
"restore_stock":
{ Args: { "p_location": string,"p_product_id": string,"p_set": Json,"p_was"?: Json }; Returns: boolean
                           },
"save_import":
{ Args: { "p": Json,"p_import_id": string }; Returns: boolean
                           },
"save_plan":
{ Args: { "p_meals": Json }; Returns: string
                           },
"save_product":
{ Args: { "p": Json }; Returns: string
                           },
"save_recipe":
{ Args: { "p": Json,"p_recipe_id"?: string }; Returns: string
                           },
"set_food":
{ Args: { "p": Json,"p_product_id": string }; Returns: undefined
                           },
"set_product_nutrition":
{ Args: { "p": Json,"p_force"?: boolean,"p_product_id": string,"p_ref"?: string,"p_source": string }; Returns: boolean
                           },
"set_stock":
{ Args: { "p": Json }; Returns: undefined
                           },
"set_targets":
{ Args: { "p": Json,"p_from": string }; Returns: undefined
                           },
"set_usual_meals":
{ Args: { "p": Json,"p_eater_id": string }; Returns: undefined
                           },
"settle_past_meals":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"setup_eaters":
{ Args: { "p": Json }; Returns: string
                           },
"sync_shopping_list":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"unconfirm_meal":
{ Args: { "p_meal_id": string }; Returns: string
                           },
"undo_answer":
{ Args: { "p"?: Json,"p_id"?: string }; Returns: undefined
                           },
"undo_weight":
{ Args: { "p_planned_component_id": string,"p_was": Json }; Returns: undefined
                           },
"weigh_component":
{ Args: { "p_cooked_g": number,"p_planned_component_id": string,"p_remember"?: boolean,"p_seen_g"?: number }; Returns: undefined
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
