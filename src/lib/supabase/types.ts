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
          /** Migration 019: company stock (null = personal) */
          organization_id: string | null;
          min_quantity: number | null;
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
          organization_id?: string | null;
          min_quantity?: number | null;
        };
        // Column-level grants (migration 019): quantity changes only through the stock functions
        Update: {
          name?: string;
          category?: string;
          manufacturer?: string | null;
          concentration?: number | null;
          unit?: string;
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
          min_quantity?: number | null;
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
          /** Migration 019: where it was applied and whose cost it was */
          pool_id: string | null;
          organization_id: string | null;
          company_stock: boolean;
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
          organization_id: string;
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
          /** Migration 018: property (CRM) of the pool's organization */
          property_id: string | null;
          /** Migration 020: city, for the weather alerts (all or nothing) */
          latitude: number | null;
          longitude: number | null;
          location_label: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          /** Filled by the trigger with the creator's personal organization */
          organization_id?: string;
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
          property_id?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          location_label?: string | null;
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
          property_id?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          location_label?: string | null;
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
          /** Migration 021: null = personal task, shown in every pool */
          pool_id: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          pool_id?: string | null;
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
          pool_id?: string | null;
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
      // Migration 016 — equipment and hydraulics
      pool_equipment: {
        Row: {
          id: string;
          user_id: string;
          pool_id: string;
          kind: "pump" | "filter" | "valve" | "treatment" | "heater" | "other";
          name: string;
          brand: string | null;
          model: string | null;
          nominal_flow_m3h: number | null;
          power_cv: number | null;
          hour_meter_offset: number;
          filter_media: "areia" | "vidro" | "zeolita" | "cartucho" | "diatomacea" | "outro" | null;
          filter_max_flow_m3h: number | null;
          clean_pressure_kgf: number | null;
          treatment_kind: "clorador_pastilha" | "gerador_sal" | "ozonio" | "uv" | "ionizador" | "outro" | null;
          installed_at: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          pool_id: string;
          kind: "pump" | "filter" | "valve" | "treatment" | "heater" | "other";
          name: string;
          brand?: string | null;
          model?: string | null;
          nominal_flow_m3h?: number | null;
          power_cv?: number | null;
          hour_meter_offset?: number;
          filter_media?: "areia" | "vidro" | "zeolita" | "cartucho" | "diatomacea" | "outro" | null;
          filter_max_flow_m3h?: number | null;
          clean_pressure_kgf?: number | null;
          treatment_kind?: "clorador_pastilha" | "gerador_sal" | "ozonio" | "uv" | "ionizador" | "outro" | null;
          installed_at?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        // Column-level grants: pool and kind are fixed after creation
        Update: {
          name?: string;
          brand?: string | null;
          model?: string | null;
          nominal_flow_m3h?: number | null;
          power_cv?: number | null;
          hour_meter_offset?: number;
          filter_media?: "areia" | "vidro" | "zeolita" | "cartucho" | "diatomacea" | "outro" | null;
          filter_max_flow_m3h?: number | null;
          clean_pressure_kgf?: number | null;
          treatment_kind?: "clorador_pastilha" | "gerador_sal" | "ozonio" | "uv" | "ionizador" | "outro" | null;
          installed_at?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      filter_pressure_logs: {
        Row: {
          id: string;
          user_id: string;
          equipment_id: string;
          pressure_kgf: number;
          measured_at: string;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          equipment_id: string;
          pressure_kgf: number;
          measured_at?: string;
          notes?: string | null;
          created_at?: string;
        };
        // Append-only (no UPDATE grant)
        Update: Record<never, never>;
        Relationships: [];
      };
      equipment_maintenance_logs: {
        Row: {
          id: string;
          user_id: string;
          equipment_id: string;
          kind: "backwash" | "rinse" | "cartridge_clean" | "media_change" | "basket_clean" | "service" | "other";
          performed_at: string;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          equipment_id: string;
          kind: "backwash" | "rinse" | "cartridge_clean" | "media_change" | "basket_clean" | "service" | "other";
          performed_at?: string;
          notes?: string | null;
          created_at?: string;
        };
        Update: Record<never, never>;
        Relationships: [];
      };
      pump_runtime_logs: {
        Row: {
          id: string;
          user_id: string;
          equipment_id: string;
          run_date: string;
          hours: number;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          equipment_id: string;
          run_date: string;
          hours: number;
          notes?: string | null;
          created_at?: string;
        };
        Update: Record<never, never>;
        Relationships: [];
      };
      // Migration 017 — organizations, memberships, pool sharing
      organizations: {
        Row: {
          id: string;
          name: string;
          kind: "personal" | "business";
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        /** Migration 018: owners/admins rename a business organization */
        Update: { name?: string };
        Relationships: [];
      };
      memberships: {
        Row: {
          organization_id: string;
          user_id: string;
          role: "owner" | "admin" | "technician" | "client";
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "memberships_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      pool_shares: {
        Row: {
          pool_id: string;
          user_id: string;
          permission: "read" | "write";
          granted_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: { permission?: "read" | "write" };
        Relationships: [];
      };
      pool_invitations: {
        Row: {
          id: string;
          pool_id: string;
          token_hash: string;
          permission: "read" | "write";
          created_by: string | null;
          created_at: string;
          expires_at: string;
          accepted_by: string | null;
          accepted_at: string | null;
          revoked_at: string | null;
        };
        Insert: never;
        Update: { revoked_at?: string | null };
        Relationships: [];
      };
      // Migration 018 — field service (B2B)
      org_invitations: {
        Row: {
          id: string;
          organization_id: string;
          token_hash: string;
          role: "admin" | "technician";
          created_by: string | null;
          created_at: string;
          expires_at: string;
          accepted_by: string | null;
          accepted_at: string | null;
          revoked_at: string | null;
        };
        Insert: never;
        Update: { revoked_at?: string | null };
        Relationships: [];
      };
      clients: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          phone: string | null;
          email: string | null;
          document: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          archived_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          phone?: string | null;
          email?: string | null;
          document?: string | null;
          notes?: string | null;
          created_by: string;
        };
        Update: {
          name?: string;
          phone?: string | null;
          email?: string | null;
          document?: string | null;
          notes?: string | null;
          archived_at?: string | null;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          label: string;
          address: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          /** Copied from the client by a trigger */
          organization_id?: string;
          client_id: string;
          label: string;
          address?: string | null;
          notes?: string | null;
          created_by: string;
        };
        Update: { label?: string; address?: string | null; notes?: string | null };
        Relationships: [];
      };
      service_visits: {
        Row: {
          id: string;
          organization_id: string;
          pool_id: string;
          technician_id: string | null;
          scheduled_for: string;
          status: "scheduled" | "in_progress" | "done" | "cancelled";
          check_in_at: string | null;
          check_out_at: string | null;
          before_measurement_id: string | null;
          after_measurement_id: string | null;
          checklist: string[];
          notes: string | null;
          report_path: string | null;
          report_generated_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          /** Copied from the pool by a trigger */
          organization_id?: string;
          pool_id: string;
          technician_id?: string | null;
          scheduled_for: string;
          notes?: string | null;
          created_by: string;
        };
        Update: {
          technician_id?: string | null;
          scheduled_for?: string;
          status?: "scheduled" | "in_progress" | "done" | "cancelled";
          check_in_at?: string | null;
          check_out_at?: string | null;
          before_measurement_id?: string | null;
          after_measurement_id?: string | null;
          checklist?: string[];
          notes?: string | null;
          report_path?: string | null;
          report_generated_at?: string | null;
        };
        Relationships: [];
      };
      // Migration 019 — ERP
      inventory_lots: {
        Row: {
          id: string;
          product_id: string;
          lot_code: string | null;
          expires_at: string | null;
          unit: string;
          initial_quantity: number;
          quantity: number;
          unit_cost: number | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: { lot_code?: string | null; expires_at?: string | null };
        Relationships: [];
      };
      inventory_movements: {
        Row: {
          id: string;
          product_id: string;
          lot_id: string;
          kind: "in" | "out" | "adjust";
          quantity: number;
          unit: string;
          reason: string | null;
          application_id: string | null;
          idempotency_key: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: Record<never, never>;
        Relationships: [];
      };
      service_contracts: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          description: string;
          monthly_price: number;
          starts_on: string;
          ends_on: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          /** Filled by the trigger with the client's organization */
          organization_id?: string;
          client_id: string;
          description: string;
          monthly_price: number;
          starts_on: string;
          ends_on?: string | null;
          created_by: string;
        };
        Update: { description?: string; ends_on?: string | null };
        Relationships: [];
      };
      org_cost_settings: {
        Row: {
          organization_id: string;
          labor_cost_per_hour: number | null;
          visit_fixed_cost: number | null;
          updated_at: string;
        };
        Insert: {
          organization_id: string;
          labor_cost_per_hour?: number | null;
          visit_fixed_cost?: number | null;
        };
        Update: {
          labor_cost_per_hour?: number | null;
          visit_fixed_cost?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      visit_financials: {
        Row: {
          visit_id: string;
          organization_id: string;
          client_id: string | null;
          price: number | null;
          labor_cost_per_hour: number | null;
          fixed_cost: number | null;
          other_cost: number;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          visit_id: string;
          /** Filled by the trigger with the visit's organization and client */
          organization_id?: string;
          price?: number | null;
          labor_cost_per_hour?: number | null;
          fixed_cost?: number | null;
          other_cost?: number;
          notes?: string | null;
        };
        Update: {
          price?: number | null;
          labor_cost_per_hour?: number | null;
          fixed_cost?: number | null;
          other_cost?: number;
          notes?: string | null;
        };
        Relationships: [];
      };
      budgets: {
        Row: {
          id: string;
          organization_id: string;
          client_id: string;
          number: number;
          title: string;
          status: "draft" | "sent" | "approved" | "rejected" | "done";
          valid_until: string | null;
          notes: string | null;
          discount: number;
          total: number;
          sent_at: string | null;
          decided_at: string | null;
          completed_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        // Written only by save_budget / set_budget_status
        Insert: never;
        Update: Record<never, never>;
        Relationships: [];
      };
      budget_items: {
        Row: {
          id: string;
          budget_id: string;
          position: number;
          kind: "service" | "product";
          description: string;
          quantity: number;
          unit_price: number;
          line_total: number;
        };
        Insert: never;
        Update: Record<never, never>;
        Relationships: [];
      };
      audit_log: {
        Row: {
          id: string;
          organization_id: string;
          actor_id: string | null;
          table_name: string;
          row_id: string | null;
          action: "INSERT" | "UPDATE" | "DELETE";
          diff: Json;
          at: string;
        };
        Insert: never;
        Update: Record<never, never>;
        Relationships: [];
      };
    };
    Views: {
      // Migration 016 — sum of pump_runtime_logs per equipment (security_invoker)
      pump_runtime_totals: {
        Row: {
          equipment_id: string;
          logged_hours: number;
          days: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      // Migration 017
      can_read_pool: { Args: { p_pool_id: string }; Returns: boolean };
      can_write_pool: { Args: { p_pool_id: string }; Returns: boolean };
      can_manage_pool: { Args: { p_pool_id: string }; Returns: boolean };
      pool_access: { Args: { p_pool_id: string }; Returns: "manage" | "write" | "read" | null };
      my_pool_access: {
        Args: Record<string, never>;
        Returns: { pool_id: string; access: "manage" | "write" | "read" }[];
      };
      pool_members: {
        Args: { p_pool_id: string };
        Returns: { user_id: string; email: string | null; access: "manage" | "write" | "read"; via: "organization" | "share" }[];
      };
      create_pool_invitation: {
        Args: { p_pool_id: string; p_permission: "read" | "write" };
        Returns: { id: string; token: string; expires_at: string }[];
      };
      get_pool_invitation: {
        Args: { p_token: string };
        Returns: {
          pool_id: string;
          pool_name: string;
          permission: "read" | "write";
          inviter_email: string | null;
          expires_at: string;
          status: "valid" | "expired" | "used" | "revoked" | "member";
        }[];
      };
      accept_pool_invitation: { Args: { p_token: string }; Returns: string };
      pool_cya_applications: {
        Args: { p_pool_id: string; p_since: string };
        Returns: {
          quantity_used: number;
          unit: string;
          applied_at: string;
          catalog_key: string | null;
          concentration: number | null;
        }[];
      };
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
      // Migration 018
      create_business_organization: { Args: { p_name: string }; Returns: string };
      create_org_invitation: {
        Args: { p_org_id: string; p_role: "admin" | "technician" };
        Returns: { id: string; token: string; expires_at: string }[];
      };
      get_org_invitation: {
        Args: { p_token: string };
        Returns: {
          organization_id: string;
          organization_name: string;
          role: "admin" | "technician";
          inviter_email: string | null;
          expires_at: string;
          status: "valid" | "expired" | "used" | "revoked" | "member";
        }[];
      };
      accept_org_invitation: { Args: { p_token: string }; Returns: string };
      org_members: {
        Args: { p_org_id: string };
        Returns: { user_id: string; email: string | null; role: "owner" | "admin" | "technician" | "client"; created_at: string }[];
      };
      set_org_member_role: { Args: { p_org_id: string; p_user_id: string; p_role: "admin" | "technician" }; Returns: undefined };
      visit_applications: {
        Args: { p_visit_id: string };
        Returns: { product_name: string; quantity_used: number; unit: string; applied_at: string }[];
      };
      // Migration 019
      add_stock_entry: {
        Args: {
          p_product_id: string;
          p_quantity: number;
          p_unit: string;
          p_lot_code: string | null;
          p_expires_at: string | null;
          p_total_cost: number | null;
          p_idempotency_key: string | null;
        };
        Returns: string;
      };
      adjust_lot: { Args: { p_lot_id: string; p_counted: number; p_reason: string }; Returns: undefined };
      stop_stock_tracking: { Args: { p_product_id: string }; Returns: undefined };
      save_budget: {
        Args: {
          p_budget_id: string | null;
          p_client_id: string;
          p_title: string;
          p_valid_until: string | null;
          p_notes: string | null;
          p_discount: number;
          p_items: Json;
        };
        Returns: string;
      };
      set_budget_status: {
        Args: { p_budget_id: string; p_status: "draft" | "sent" | "approved" | "rejected" | "done" };
        Returns: undefined;
      };
      org_visit_costs: {
        Args: { p_org_id: string; p_from: string | null; p_to: string | null; p_visit_id?: string | null };
        Returns: {
          visit_id: string;
          pool_id: string;
          client_id: string | null;
          technician_id: string | null;
          check_in_at: string;
          check_out_at: string;
          price: number | null;
          labor_cost_per_hour: number | null;
          fixed_cost: number | null;
          other_cost: number;
          notes: string | null;
          material_cost: number;
          material_count: number;
          material_unpriced: number;
        }[];
      };
      org_loose_applications: {
        Args: { p_org_id: string; p_from: string; p_to: string };
        Returns: { client_id: string | null; material_cost: number; material_count: number; material_unpriced: number }[];
      };
      remove_org_member: { Args: { p_org_id: string; p_user_id: string }; Returns: undefined };
      // Migration 020
      product_consumption: {
        Args: { p_days?: number };
        Returns: { product_id: string; unit: string; consumed: number; use_days: number; tracked_since: string }[];
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
}
