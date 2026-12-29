export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      blog_posts: {
        Row: {
          author_id: string | null
          content: string | null
          created_at: string
          excerpt: string | null
          featured_image: string | null
          id: string
          is_published: boolean | null
          published_at: string | null
          slug: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          content?: string | null
          created_at?: string
          excerpt?: string | null
          featured_image?: string | null
          id?: string
          is_published?: boolean | null
          published_at?: string | null
          slug: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          content?: string | null
          created_at?: string
          excerpt?: string | null
          featured_image?: string | null
          id?: string
          is_published?: boolean | null
          published_at?: string | null
          slug?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          icon_url: string | null
          id: string
          is_visible: boolean
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          icon_url?: string | null
          id?: string
          is_visible?: boolean
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          icon_url?: string | null
          id?: string
          is_visible?: boolean
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      contact_submissions: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          email: string
          id: string
          is_read: boolean | null
          message: string
          name: string
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          email: string
          id?: string
          is_read?: boolean | null
          message: string
          name: string
          phone?: string | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string
          id?: string
          is_read?: boolean | null
          message?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
      coupon_validate_attempts: {
        Row: {
          attempted_at: string
          code_hash: string
          id: number
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          code_hash: string
          id?: never
        }
        Update: {
          attempted_at?: string
          code_hash?: string
          id?: never
        }
        Relationships: []
      }
      coupons: {
        Row: {
          code: string
          created_at: string
          discount_type: string
          discount_value: number
          expires_at: string | null
          id: string
          is_active: boolean
          max_discount: number | null
          min_subtotal: number
          starts_at: string | null
          usage_limit: number | null
          used_count: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          discount_type: string
          discount_value: number
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_discount?: number | null
          min_subtotal?: number
          starts_at?: string | null
          usage_limit?: number | null
          used_count?: number
        }
        Update: {
          code?: string
          created_at?: string
          discount_type?: string
          discount_value?: number
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_discount?: number | null
          min_subtotal?: number
          starts_at?: string | null
          usage_limit?: number | null
          used_count?: number
        }
        Relationships: []
      }
      events: {
        Row: {
          created_at: string
          description: string | null
          event_date: string | null
          event_time: string | null
          id: string
          image_url: string | null
          is_active: boolean | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          event_date?: string | null
          event_time?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          event_date?: string | null
          event_time?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      media_library: {
        Row: {
          created_at: string
          id: string
          name: string
          size: number | null
          type: string
          uploaded_by: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          size?: number | null
          type: string
          uploaded_by?: string | null
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          size?: number | null
          type?: string
          uploaded_by?: string | null
          url?: string
        }
        Relationships: []
      }
      menu_items: {
        Row: {
          allergens: string[] | null
          category: string
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          images: string[] | null
          ingredients: string[] | null
          is_active: boolean | null
          is_popular: boolean | null
          is_spicy: boolean | null
          is_veg: boolean | null
          name: string
          prep_time_minutes: number | null
          price: number
          sort_order: number | null
          spice_level: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allergens?: string[] | null
          category: string
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          images?: string[] | null
          ingredients?: string[] | null
          is_active?: boolean | null
          is_popular?: boolean | null
          is_spicy?: boolean | null
          is_veg?: boolean | null
          name: string
          prep_time_minutes?: number | null
          price: number
          sort_order?: number | null
          spice_level?: number
          updated_at?: string
        }
        Update: {
          allergens?: string[] | null
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          images?: string[] | null
          ingredients?: string[] | null
          is_active?: boolean | null
          is_popular?: boolean | null
          is_spicy?: boolean | null
          is_veg?: boolean | null
          name?: string
          prep_time_minutes?: number | null
          price?: number
          sort_order?: number | null
          spice_level?: number
          updated_at?: string
        }
        Relationships: []
      }
      opening_hours: {
        Row: {
          close_time: string | null
          day_name: string
          day_of_week: number
          id: string
          is_closed: boolean | null
          open_time: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          close_time?: string | null
          day_name: string
          day_of_week: number
          id?: string
          is_closed?: boolean | null
          open_time?: string | null
          updated_at?: string
        }
        Update: {
          close_time?: string | null
          day_name?: string
          day_of_week?: number
          id?: string
          is_closed?: boolean | null
          open_time?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      orders: {
        Row: {
          coupon_code: string | null
          coupon_consumed: boolean
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          delivery_address: string | null
          delivery_area: string | null
          delivery_type: string | null
          discount_amount: number
          id: string
          idempotency_key: string | null
          idempotency_payload_hash: string | null
          order_note: string | null
          order_status: string
          payment_method: string
          payment_verified: boolean
          payment_verified_at: string | null
          payment_verified_by: string | null
          product_details: NonNullable<Json>
          rejection_reason: string | null
          scheduled_for: string | null
          sender_phone: string | null
          total_amount: number
          transaction_id: string
          updated_at: string
          user_email: string | null
          user_name: string
          user_phone: string
        }
        ComputedFields: never
        Insert: {
          coupon_code?: string | null
          coupon_consumed?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          delivery_address?: string | null
          delivery_area?: string | null
          delivery_type?: string | null
          discount_amount?: number
          id?: string
          idempotency_key?: string | null
          idempotency_payload_hash?: string | null
          order_note?: string | null
          order_status?: string
          payment_method: string
          payment_verified?: boolean
          payment_verified_at?: string | null
          payment_verified_by?: string | null
          product_details: NonNullable<Json>
          rejection_reason?: string | null
          scheduled_for?: string | null
          sender_phone?: string | null
          total_amount: number
          transaction_id: string
          updated_at?: string
          user_email?: string | null
          user_name: string
          user_phone: string
        }
        Update: {
          coupon_code?: string | null
          coupon_consumed?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          delivery_address?: string | null
          delivery_area?: string | null
          delivery_type?: string | null
          discount_amount?: number
          id?: string
          idempotency_key?: string | null
          idempotency_payload_hash?: string | null
          order_note?: string | null
          order_status?: string
          payment_method?: string
          payment_verified?: boolean
          payment_verified_at?: string | null
          payment_verified_by?: string | null
          product_details?: NonNullable<Json>
          rejection_reason?: string | null
          scheduled_for?: string | null
          sender_phone?: string | null
          total_amount?: number
          transaction_id?: string
          updated_at?: string
          user_email?: string | null
          user_name?: string
          user_phone?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      reservations: {
        Row: {
          created_at: string
          date: string
          deleted_at: string | null
          deleted_by: string | null
          email: string
          guests: number
          id: string
          name: string
          phone: string
          special_requests: string | null
          status: string
          time: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          deleted_at?: string | null
          deleted_by?: string | null
          email: string
          guests: number
          id?: string
          name: string
          phone: string
          special_requests?: string | null
          status?: string
          time: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string
          guests?: number
          id?: string
          name?: string
          phone?: string
          special_requests?: string | null
          status?: string
          time?: string
          updated_at?: string
        }
        Relationships: []
      }
      reviews: {
        Row: {
          comment: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          is_approved: boolean
          menu_item_id: string
          rating: number
          user_name: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_approved?: boolean
          menu_item_id: string
          rating: number
          user_name: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          is_approved?: boolean
          menu_item_id?: string
          rating?: number
          user_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
        ]
      }
      site_settings: {
        Row: {
          id: string
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          id?: string
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          id?: string
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      track_order_attempts: {
        Row: {
          attempted_at: string
          id: number
          order_key_hash: string
          phone_hash: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          id?: never
          order_key_hash: string
          phone_hash: string
        }
        Update: {
          attempted_at?: string
          id?: never
          order_key_hash?: string
          phone_hash?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_set_deleted_at: {
        Args: { _deleted: boolean; _id: string; _table: string }
        Returns: boolean
      }
      coupon_discount: {
        Args: {
          _coupon: Omit<
            Database["public"]["Tables"]["coupons"]["Row"],
            Database["public"]["Tables"]["coupons"]["ComputedFields"]
          >
          _subtotal: number
        }
        Returns: number
      }
      create_order: {
        Args: {
          _cart_items: Json
          _coupon_code?: string
          _delivery_address: string
          _delivery_area: string
          _delivery_type: string
          _honeypot?: string
          _idempotency_key?: string
          _order_note?: string
          _payment_method: string
          _scheduled_for?: string
          _sender_phone: string
          _transaction_id: string
          _user_email: string
          _user_name: string
          _user_phone: string
        }
        Returns: Json
      }
      create_order_cart_price: { Args: { _cart: Json }; Returns: Json }
      create_order_coupon_price: {
        Args: { _code: string; _sub: number }
        Returns: Json
      }
      create_order_delivery_price: {
        Args: { _addr: string; _area: string; _sub: number }
        Returns: number
      }
      create_order_dup: { Args: { _k: string }; Returns: Json }
      create_order_guard: {
        Args: { _dtype: string; _phone: string; _sched: string }
        Returns: undefined
      }
      create_order_hash_link: {
        Args: { _hash: string; _key: string; _result: Json }
        Returns: undefined
      }
      create_order_impl_deep_c: {
        Args: {
          _cart_items: Json
          _coupon_code?: string
          _delivery_address: string
          _delivery_area: string
          _delivery_type: string
          _idempotency_key?: string
          _order_note?: string
          _payment_method: string
          _scheduled_for?: string
          _sender_phone: string
          _transaction_id: string
          _user_email: string
          _user_name: string
          _user_phone: string
        }
        Returns: Json
      }
      create_order_payload_hash: {
        Args: {
          _cart_items: Json
          _coupon_code: string
          _delivery_address: string
          _delivery_area: string
          _delivery_type: string
          _order_note: string
          _payment_method: string
          _scheduled_for: string
          _sender_phone: string
          _transaction_id: string
          _user_email: string
          _user_name: string
          _user_phone: string
        }
        Returns: string
      }
      create_order_price: {
        Args: {
          _cart_items: Json
          _coupon_code: string
          _delivery_address: string
          _delivery_area: string
          _delivery_type: string
        }
        Returns: Json
      }
      create_order_txn: { Args: { _m: string; _t: string }; Returns: string }
      create_order_validate: {
        Args: {
          _cart_items: Json
          _delivery_address: string
          _delivery_area: string
          _delivery_type: string
          _idempotency_key: string
          _order_note: string
          _payment_method: string
          _scheduled_for: string
          _sender_phone: string
          _user_email: string
          _user_name: string
          _user_phone: string
        }
        Returns: Json
      }
      get_admin_dashboard_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_public_payment_info: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_restaurant_open: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_restaurant_open_at: { Args: { _at: string }; Returns: boolean }
      normalize_bd_phone: { Args: { _phone: string }; Returns: string }
      parse_time_to_minutes: { Args: { _value: string }; Returns: number }
      rate_check_contact: {
        Args: { _email: string; _msg: string; _name: string; _phone: string }
        Returns: undefined
      }
      rate_check_reservation: {
        Args: {
          _date: string
          _email: string
          _guests: number
          _name: string
          _phone: string
          _special: string
          _time: string
        }
        Returns: undefined
      }
      rate_check_review: {
        Args: {
          _comment: string
          _item: string
          _name: string
          _rating: number
        }
        Returns: undefined
      }
      rename_category: {
        Args: {
          _category_id: string
          _description: string
          _icon_url: string
          _is_visible: boolean
          _new_name: string
          _new_slug: string
        }
        Returns: number
      }
      track_order: {
        Args: { _order_id: string; _phone: string }
        Returns: Json
      }
      track_order_limited: {
        Args: { _oh: string; _ph: string }
        Returns: boolean
      }
      validate_coupon: {
        Args: { _code: string; _subtotal: number }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
