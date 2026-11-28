export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export interface Database {
  public: {
    Tables: {
      products: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          category: string;
          manufacturer: string | null;
          concentration: number | null;
          unit: string;
          quantity: number | null;
          expiration_date: string | null;
          notes: string | null;
          is_active: boolean;
          created_at: string;
          dosage_reference_amount: number | null;
          dosage_reference_liters: number | null;
          dosage_effect_value: number | null;
          dosage_effect_type: string | null;
          price: number | null;
          price_unit: string | null;
          package_quantity: number | null;
          catalog_key: string | null;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          category: string;
          manufacturer?: string | null;
          concentration?: number | null;
          unit: string;
          quantity?: number | null;
          expiration_date?: string | null;
          notes?: string | null;
          is_active?: boolean;
          created_at?: string;
          dosage_reference_amount?: number | null;
          dosage_reference_liters?: number | null;
          dosage_effect_value?: number | null;
          dosage_effect_type?: string | null;
          price?: number | null;
          price_unit?: string | null;
          package_quantity?: number | null;
          catalog_key?: string | null;
        };
        Update: {
          name?: string;
          category?: string;
          manufacturer?: string | null;
          concentration?: number | null;
          unit?: string;
          quantity?: number | null;
          expiration_date?: string | null;
          notes?: string | null;
          is_active?: boolean;
          dosage_reference_amount?: number | null;
          dosage_reference_liters?: number | null;
          dosage_effect_value?: number | null;
          dosage_effect_type?: string | null;
          price?: number | null;
          price_unit?: string | null;
          package_quantity?: number | null;
          catalog_key?: string | null;
          deleted_at?: string | null;
        };
        Relationships: [];
      };
      product_dosage_rules: {
        Row: {
          id: string;
          user_id: string;
          product_id: string;
          name: string;
          usage_type: string;
          amount: number;
          unit: string;
          reference_volume_liters: number;
          dose_table: { reading: number; amount: number }[] | null;
          condition_label: string | null;
          notes: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          product_id: string;
          name: string;
          usage_type: string;
          amount: number;
          unit: string;
          reference_volume_liters: number;
          dose_table?: { reading: number; amount: number }[] | null;
          condition_label?: string | null;
          notes?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          name?: string;
          usage_type?: string;
          amount?: number;
          unit?: string;
          reference_volume_liters?: number;
          dose_table?: { reading: number; amount: number }[] | null;
          condition_label?: string | null;
          notes?: string | null;
          is_active?: boolean;
        };
        Relationships: [];
      };
      product_applications: {
        Row: {
          id: string;
          user_id: string;
          product_id: string | null;
          product_name: string;
          measurement_id: string | null;
          quantity_used: number;
          unit: string;
          cost: number | null;
          applied_at: string;
          notes: string | null;
          created_at: string;
          idempotency_key: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          product_id?: string | null;
          product_name: string;
          measurement_id?: string | null;
          quantity_used: number;
          unit: string;
          cost?: number | null;
          applied_at?: string;
          notes?: string | null;
          created_at?: string;
          idempotency_key?: string | null;
        };
        Update: Record<never, never>;
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at?: string;
        };
        Update: {
          endpoint?: string;
          p256dh?: string;
          auth?: string;
        };
        Relationships: [];
      };
      pools: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          volume: number;
          type: "vinil" | "fibra" | "alvenaria" | "azulejo" | "pastilha" | "pintura" | "outro";
          shape: "rectangular" | "square" | "round" | "oval" | "free";
          length_m: number | null;
          width_m: number | null;
          diameter_m: number | null;
          depth_min_m: number | null;
          depth_max_m: number | null;
          volume_adjustment_l: number;
          surface_area_m2: number | null;
          installed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          volume: number;
          type: "vinil" | "fibra" | "alvenaria" | "azulejo" | "pastilha" | "pintura" | "outro";
          shape?: "rectangular" | "square" | "round" | "oval" | "free";
          length_m?: number | null;
          width_m?: number | null;
          diameter_m?: number | null;
          depth_min_m?: number | null;
          depth_max_m?: number | null;
          volume_adjustment_l?: number;
          surface_area_m2?: number | null;
          installed_at?: string | null;
          created_at?: string;
        };
        Update: {
          name?: string;
          volume?: number;
          type?: "vinil" | "fibra" | "alvenaria" | "azulejo" | "pastilha" | "pintura" | "outro";
          shape?: "rectangular" | "square" | "round" | "oval" | "free";
          length_m?: number | null;
          width_m?: number | null;
          diameter_m?: number | null;
          depth_min_m?: number | null;
          depth_max_m?: number | null;
          volume_adjustment_l?: number;
          surface_area_m2?: number | null;
          installed_at?: string | null;
        };
        Relationships: [];
      };
      measurements: {
        Row: {
          id: string;
          pool_id: string;
          ph: number;
          chlorine: number;
          alkalinity: number;
          hardness: number | null;
          total_chlorine: number | null;
          cya: number | null;
          temperature: number | null;
          notes: string | null;
          image_url: string | null;
          measured_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          pool_id: string;
          ph: number;
          chlorine: number;
          alkalinity: number;
          hardness?: number | null;
          total_chlorine?: number | null;
          cya?: number | null;
          temperature?: number | null;
          notes?: string | null;
          image_url?: string | null;
          measured_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          ph?: number;
          chlorine?: number;
          alkalinity?: number;
          hardness?: number | null;
          total_chlorine?: number | null;
          cya?: number | null;
          temperature?: number | null;
          notes?: string | null;
          image_url?: string | null;
          measured_at?: string;
          deleted_at?: string | null;
        };
        Relationships: [];
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          category: "piscina" | "casa" | "jardim";
          frequency: "diaria" | "semanal" | "quinzenal" | "mensal" | "unica";
          next_due: string;
          status: "pendente" | "concluida" | "atrasada";
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          category: "piscina" | "casa" | "jardim";
          frequency: "diaria" | "semanal" | "quinzenal" | "mensal" | "unica";
          next_due: string;
          status?: "pendente" | "concluida" | "atrasada";
          created_at?: string;
        };
        Update: {
          title?: string;
          category?: "piscina" | "casa" | "jardim";
          frequency?: "diaria" | "semanal" | "quinzenal" | "mensal" | "unica";
          next_due?: string;
          status?: "pendente" | "concluida" | "atrasada";
        };
        Relationships: [];
      };
      treatment_plans: {
        Row: {
          id: string;
          user_id: string;
          pool_id: string;
          measurement_id: string | null;
          status: "active" | "completed" | "cancelled";
          engine_version: string;
          ranges_version: string;
          created_at: string;
          finished_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          pool_id: string;
          measurement_id?: string | null;
          status?: "active";
          engine_version: string;
          ranges_version: string;
          created_at?: string;
        };
        // Column-level grants (migration 014): only execution state is writable
        Update: {
          status?: "active" | "completed" | "cancelled";
          finished_at?: string | null;
        };
        Relationships: [];
      };
      treatment_steps: {
        Row: {
          id: string;
          plan_id: string;
          position: number;
          effect: string | null;
          action: "add" | "reduce";
          product_name: string;
          product_id: string | null;
          amount: number;
          unit: string;
          blocked_reason: string | null;
          note: string | null;
          wait_minutes: number;
          requires_retest: boolean;
          recommendation: Json;
          status: "pending" | "done" | "skipped";
          finished_at: string | null;
          applied_amount: number | null;
          applied_unit: string | null;
          application_id: string | null;
        };
        Insert: {
          id?: string;
          plan_id: string;
          position: number;
          effect?: string | null;
          action: "add" | "reduce";
          product_name: string;
          product_id?: string | null;
          amount?: number;
          unit?: string;
          blocked_reason?: string | null;
          note?: string | null;
          wait_minutes?: number;
          requires_retest?: boolean;
          recommendation: Json;
        };
        Update: {
          status?: "pending" | "done" | "skipped";
          finished_at?: string | null;
          applied_amount?: number | null;
          applied_unit?: string | null;
          application_id?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      apply_product_usage: {
        Args: {
          p_product_id: string;
          p_quantity_used: number;
          p_unit: string;
          p_cost: number | null;
          p_measurement_id: string | null;
          p_notes: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
}
