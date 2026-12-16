export type StaffRole = "super_admin" | "admin" | "cr" | "gr" | "scanner";
export type ProgramType = "bscs" | "bsai" | "bsse" | "bscys";
export type RegStatus = "pending" | "approved" | "rejected" | "resubmit";
export type PayMethod = "easypaisa" | "jazzcash" | "bank" | "cash";
export type CrOnboardingStatus =
  | "pending_approval"
  | "fee_required"
  | "fee_submitted"
  | "active"
  | "rejected";
export type ExpenseCategory =
  | "hall_booking"
  | "hall_extra_charges"
  | "band_music"
  | "singer_artist"
  | "hosting_anchor"
  | "food_catering"
  | "decor_stage"
  | "sound_lighting"
  | "printing_passes"
  | "photography_media"
  | "transport_logistics"
  | "custom";
export type ExpensePaySource = "cash" | "online";
export type ExpenseStatus = "planned" | "paid" | "reimbursed";

export interface Database {
  public: {
    Tables: {
      staff_allowlist: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          role: "cr" | "gr";
          assigned_program: ProgramType;
          assigned_semester: number;
          assigned_section: "A" | "B" | "C";
          active: boolean;
          added_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          email: string;
          full_name: string;
          role: "cr" | "gr";
          assigned_program: ProgramType;
          assigned_semester: number;
          assigned_section: "A" | "B" | "C";
          active?: boolean;
          added_by?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["staff_allowlist"]["Insert"]>;
        Relationships: [];
      };
      staff_profiles: {
        Row: {
          user_id: string;
          email: string;
          full_name: string;
          role: StaffRole;
          assigned_program: ProgramType | null;
          assigned_semester: number | null;
          assigned_section: "A" | "B" | "C" | null;
          phone: string | null;
          photo_path: string | null;
          onboarding_status: CrOnboardingStatus;
          own_registration_id: string | null;
          reject_reason: string | null;
          own_fee_remind_until: number | null;
          active: boolean;
          created_at: string;
        };
        Insert: {
          user_id: string;
          email: string;
          full_name: string;
          role: StaffRole;
          assigned_program?: ProgramType | null;
          assigned_semester?: number | null;
          assigned_section?: "A" | "B" | "C" | null;
          phone?: string | null;
          photo_path?: string | null;
          onboarding_status?: CrOnboardingStatus;
          own_registration_id?: string | null;
          reject_reason?: string | null;
          own_fee_remind_until?: number | null;
          active?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["staff_profiles"]["Insert"]>;
        Relationships: [];
      };
      payment_accounts: {
        Row: {
          id: string;
          method: "easypaisa" | "jazzcash" | "bank";
          label: string;
          account_title: string;
          account_number: string;
          bank_name: string | null;
          iban: string | null;
          instructions: string | null;
          active: boolean;
          sort_order: number;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          method: "easypaisa" | "jazzcash" | "bank";
          label: string;
          account_title: string;
          account_number: string;
          bank_name?: string | null;
          iban?: string | null;
          instructions?: string | null;
          active?: boolean;
          sort_order?: number;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["payment_accounts"]["Insert"]>;
        Relationships: [];
      };
      event_settings: {
        Row: {
          id: number;
          event_title: string;
          department_name: string;
          event_date: string | null;
          venue: string | null;
          doors_open_time: string | null;
          fee_amount: number;
          card_version: number;
          registration_open: boolean;
          cash_submissions_open: boolean;
          cr_passes_enabled: boolean;
          registration_deadline: string | null;
          max_seats: number | null;
          scanner_enabled: boolean;
          strict_qr_only: boolean;
          id_prefix: string;
          admin_contact_phone: string;
          cr_applications_open?: boolean;
        };
        Insert: Partial<Database["public"]["Tables"]["event_settings"]["Row"]>;
        Update: Partial<Database["public"]["Tables"]["event_settings"]["Row"]>;
        Relationships: [];
      };
      registrations: {
        Row: {
          id: string;
          serial_no: number;
          reg_id: string;
          full_name: string;
          normalized_name: string;
          phone: string;
          cnic: string | null;
          program: ProgramType;
          semester: number;
          section: "A" | "B" | "C";
          email: string | null;
          photo_path: string | null;
          pay_method: PayMethod;
          paid_to_account_id: string | null;
          collected_by_staff_id: string | null;
          trx_id: string | null;
          amount: number;
          payer_name: string | null;
          payer_ref: string | null;
          paid_at: string;
          receipt_path: string | null;
          agreed_terms: boolean;
          duplicate_warning: boolean;
          ip_hash: string | null;
          status: RegStatus;
          reject_reason: string | null;
          verified_by: string | null;
          verified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["registrations"]["Row"]> & {
          reg_id: string;
          full_name: string;
          normalized_name: string;
          phone: string;
          program: ProgramType;
          semester: number;
          section: "A" | "B" | "C";
          pay_method: PayMethod;
          amount: number;
        };
        Update: Partial<Database["public"]["Tables"]["registrations"]["Row"]>;
        Relationships: [];
      };
      cash_handovers: {
        Row: {
          id: string;
          cr_gr_staff_id: string;
          amount: number;
          received_by: string;
          notes: string | null;
          handed_over_at: string;
        };
        Insert: {
          id?: string;
          cr_gr_staff_id: string;
          amount: number;
          received_by: string;
          notes?: string | null;
          handed_over_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cash_handovers"]["Insert"]>;
        Relationships: [];
      };
      cr_transfers: {
        Row: {
          id: string;
          cr_staff_id: string;
          amount: number;
          transfer_method: PayMethod;
          trx_id: string | null;
          receipt_path: string | null;
          notes: string | null;
          status: "pending" | "approved" | "rejected";
          admin_receipt_path: string | null;
          admin_notes: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          is_own_fee: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          cr_staff_id: string;
          amount: number;
          transfer_method: PayMethod;
          trx_id?: string | null;
          receipt_path?: string | null;
          notes?: string | null;
          status?: "pending" | "approved" | "rejected";
          admin_receipt_path?: string | null;
          admin_notes?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          is_own_fee?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cr_transfers"]["Insert"]>;
        Relationships: [];
      };
      passes: {
        Row: {
          registration_id: string;
          pass_hash: string;
          card_path: string | null;
          card_version: number;
          checked_in: boolean;
          checked_in_at: string | null;
          scanned_by: string | null;
          issued_at: string;
          revoked: boolean;
        };
        Insert: {
          registration_id: string;
          pass_hash: string;
          card_path?: string | null;
          card_version?: number;
          checked_in?: boolean;
          checked_in_at?: string | null;
          scanned_by?: string | null;
          issued_at?: string;
          revoked?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["passes"]["Insert"]>;
        Relationships: [];
      };
      scan_logs: {
        Row: {
          id: number;
          scanned_at: string;
          synced_at: string;
          client_scan_id: string | null;
          identifier: string;
          scan_mode: string;
          status: string;
          registration_id: string | null;
          staff_id: string | null;
          details: string | null;
        };
        Insert: {
          scanned_at?: string;
          synced_at?: string;
          client_scan_id?: string | null;
          identifier: string;
          scan_mode: string;
          status: string;
          registration_id?: string | null;
          staff_id?: string | null;
          details?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["scan_logs"]["Insert"]>;
        Relationships: [];
      };
      audit_log: {
        Row: {
          id: number;
          at: string;
          staff_id: string | null;
          action: string;
          target_id: string | null;
          meta: Record<string, unknown> | null;
        };
        Insert: {
          at?: string;
          staff_id?: string | null;
          action: string;
          target_id?: string | null;
          meta?: Record<string, unknown> | null;
        };
        Update: Partial<Database["public"]["Tables"]["audit_log"]["Insert"]>;
        Relationships: [];
      };
      announcements: {
        Row: {
          id: string;
          title: string;
          message: string;
          priority: "normal" | "urgent";
          created_by: string | null;
          active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          message: string;
          priority?: "normal" | "urgent";
          created_by?: string | null;
          active?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["announcements"]["Insert"]>;
        Relationships: [];
      };
      announcement_acks: {
        Row: {
          announcement_id: string;
          staff_id: string;
          acknowledged_at: string;
        };
        Insert: {
          announcement_id: string;
          staff_id: string;
          acknowledged_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["announcement_acks"]["Insert"]>;
        Relationships: [];
      };
      party_expenses: {
        Row: {
          id: string;
          title: string;
          category: ExpenseCategory;
          custom_category_label: string | null;
          vendor_name: string | null;
          amount: number;
          pay_source: ExpensePaySource;
          payment_account_id: string | null;
          receipt_path: string | null;
          status: ExpenseStatus;
          notes: string | null;
          incurred_at: string;
          recorded_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          category: ExpenseCategory;
          custom_category_label?: string | null;
          vendor_name?: string | null;
          amount: number;
          pay_source: ExpensePaySource;
          payment_account_id?: string | null;
          receipt_path?: string | null;
          status?: ExpenseStatus;
          notes?: string | null;
          incurred_at?: string;
          recorded_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["party_expenses"]["Insert"]>;
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          scope: "student" | "staff";
          registration_id: string | null;
          staff_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          scope: "student" | "staff";
          registration_id?: string | null;
          staff_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["push_subscriptions"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      verify_pass: {
        Args: {
          p_hash: string;
          p_mode: string;
          p_staff: string;
          p_client_scan_id?: string | null;
          p_scanned_at?: string | null;
        };
        Returns: Record<string, unknown>;
      };
    };
    Enums: {
      staff_role: StaffRole;
      program_type: ProgramType;
      reg_status: RegStatus;
      pay_method: PayMethod;
      cr_onboarding_status: CrOnboardingStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
