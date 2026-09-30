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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      ai_jobs: {
        Row: {
          attempts: number
          conversation_id: string
          created_at: string
          id: string
          last_error: string | null
          locked_until: string | null
          max_attempts: number
          next_run_at: string
          owner_id: string
          provider: string
          status: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          conversation_id: string
          created_at?: string
          id?: string
          last_error?: string | null
          locked_until?: string | null
          max_attempts?: number
          next_run_at?: string
          owner_id: string
          provider: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          conversation_id?: string
          created_at?: string
          id?: string
          last_error?: string | null
          locked_until?: string | null
          max_attempts?: number
          next_run_at?: string
          owner_id?: string
          provider?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_prompts: {
        Row: {
          ab_variant: string | null
          category: string
          created_at: string
          description: string | null
          id: string
          intent_keywords: string[] | null
          is_active: boolean | null
          last_used_at: string | null
          model: string
          name: string
          owner_id: string
          success_count: number
          system_prompt: string
          updated_at: string
          usage_count: number
        }
        Insert: {
          ab_variant?: string | null
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          intent_keywords?: string[] | null
          is_active?: boolean | null
          last_used_at?: string | null
          model?: string
          name: string
          owner_id: string
          success_count?: number
          system_prompt: string
          updated_at?: string
          usage_count?: number
        }
        Update: {
          ab_variant?: string | null
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          intent_keywords?: string[] | null
          is_active?: boolean | null
          last_used_at?: string | null
          model?: string
          name?: string
          owner_id?: string
          success_count?: number
          system_prompt?: string
          updated_at?: string
          usage_count?: number
        }
        Relationships: []
      }
      api_keys: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          last_used_at: string | null
          name: string
          owner_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          last_used_at?: string | null
          name: string
          owner_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          last_used_at?: string | null
          name?: string
          owner_id?: string
        }
        Relationships: []
      }
      appointments: {
        Row: {
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          customer_email: string | null
          customer_name: string | null
          customer_phone: string | null
          duration_minutes: number
          external_event_id: string | null
          external_url: string | null
          followup_sent_at: string | null
          id: string
          metadata: Json
          notes: string | null
          outcome: string | null
          outcome_notes: string | null
          owner_id: string
          reminder_sent_1h_at: string | null
          reminder_sent_24h_at: string | null
          reminder_sent_at_time_at: string | null
          scheduled_at: string | null
          source: string
          status: string
          title: string | null
          updated_at: string
        }
        Insert: {
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          duration_minutes?: number
          external_event_id?: string | null
          external_url?: string | null
          followup_sent_at?: string | null
          id?: string
          metadata?: Json
          notes?: string | null
          outcome?: string | null
          outcome_notes?: string | null
          owner_id: string
          reminder_sent_1h_at?: string | null
          reminder_sent_24h_at?: string | null
          reminder_sent_at_time_at?: string | null
          scheduled_at?: string | null
          source?: string
          status?: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          customer_email?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          duration_minutes?: number
          external_event_id?: string | null
          external_url?: string | null
          followup_sent_at?: string | null
          id?: string
          metadata?: Json
          notes?: string | null
          outcome?: string | null
          outcome_notes?: string | null
          owner_id?: string
          reminder_sent_1h_at?: string | null
          reminder_sent_24h_at?: string | null
          reminder_sent_at_time_at?: string | null
          scheduled_at?: string | null
          source?: string
          status?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      business_profiles: {
        Row: {
          ai_extra_instructions: string | null
          ai_forbidden_topics: string | null
          ai_greeting: string | null
          ai_language: string
          ai_response_style: string
          ai_sales_style: string
          ai_tone: string
          business_name: string | null
          created_at: string
          default_currency: string | null
          default_tax_rate: number | null
          description: string | null
          escalation_webhook_url: string | null
          faqs: string | null
          id: string
          industry: string | null
          notification_prefs: Json
          owner_id: string
          phone: string | null
          pricing: string | null
          services: string | null
          social_links: Json
          support_email: string | null
          tagline: string | null
          timezone: string | null
          updated_at: string
          website: string | null
          working_hours: string | null
        }
        Insert: {
          ai_extra_instructions?: string | null
          ai_forbidden_topics?: string | null
          ai_greeting?: string | null
          ai_language?: string
          ai_response_style?: string
          ai_sales_style?: string
          ai_tone?: string
          business_name?: string | null
          created_at?: string
          default_currency?: string | null
          default_tax_rate?: number | null
          description?: string | null
          escalation_webhook_url?: string | null
          faqs?: string | null
          id?: string
          industry?: string | null
          notification_prefs?: Json
          owner_id: string
          phone?: string | null
          pricing?: string | null
          services?: string | null
          social_links?: Json
          support_email?: string | null
          tagline?: string | null
          timezone?: string | null
          updated_at?: string
          website?: string | null
          working_hours?: string | null
        }
        Update: {
          ai_extra_instructions?: string | null
          ai_forbidden_topics?: string | null
          ai_greeting?: string | null
          ai_language?: string
          ai_response_style?: string
          ai_sales_style?: string
          ai_tone?: string
          business_name?: string | null
          created_at?: string
          default_currency?: string | null
          default_tax_rate?: number | null
          description?: string | null
          escalation_webhook_url?: string | null
          faqs?: string | null
          id?: string
          industry?: string | null
          notification_prefs?: Json
          owner_id?: string
          phone?: string | null
          pricing?: string | null
          services?: string | null
          social_links?: Json
          support_email?: string | null
          tagline?: string | null
          timezone?: string | null
          updated_at?: string
          website?: string | null
          working_hours?: string | null
        }
        Relationships: []
      }
      calendar_settings: {
        Row: {
          ask_for_fields: string
          auto_offer: boolean
          booking_instructions: string | null
          booking_url: string | null
          created_at: string
          id: string
          owner_id: string
          provider: string
          slot_minutes: number
          updated_at: string
        }
        Insert: {
          ask_for_fields?: string
          auto_offer?: boolean
          booking_instructions?: string | null
          booking_url?: string | null
          created_at?: string
          id?: string
          owner_id: string
          provider?: string
          slot_minutes?: number
          updated_at?: string
        }
        Update: {
          ask_for_fields?: string
          auto_offer?: boolean
          booking_instructions?: string | null
          booking_url?: string | null
          created_at?: string
          id?: string
          owner_id?: string
          provider?: string
          slot_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      call_recordings: {
        Row: {
          call_sid: string | null
          contact_id: string | null
          conversation_id: string | null
          created_at: string
          direction: string | null
          duration_sec: number | null
          from_number: string | null
          id: string
          owner_id: string
          recording_url: string | null
          to_number: string | null
          transcript: string | null
        }
        Insert: {
          call_sid?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          direction?: string | null
          duration_sec?: number | null
          from_number?: string | null
          id?: string
          owner_id: string
          recording_url?: string | null
          to_number?: string | null
          transcript?: string | null
        }
        Update: {
          call_sid?: string | null
          contact_id?: string | null
          conversation_id?: string | null
          created_at?: string
          direction?: string | null
          duration_sec?: number | null
          from_number?: string | null
          id?: string
          owner_id?: string
          recording_url?: string | null
          to_number?: string | null
          transcript?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "call_recordings_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "call_recordings_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      client_portal_tokens: {
        Row: {
          contact_id: string
          created_at: string
          expires_at: string | null
          last_viewed_at: string | null
          owner_id: string
          scopes: string[]
          token: string
        }
        Insert: {
          contact_id: string
          created_at?: string
          expires_at?: string | null
          last_viewed_at?: string | null
          owner_id: string
          scopes?: string[]
          token: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          expires_at?: string | null
          last_viewed_at?: string | null
          owner_id?: string
          scopes?: string[]
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_portal_tokens_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          assigned_agent: string | null
          avatar_url: string | null
          campaign_name: string | null
          channel: string | null
          collected_data: Json
          company_name: string | null
          conversation_language: string | null
          conversation_language_confidence: number | null
          conversation_language_script: string | null
          created_at: string
          currency: string | null
          customer_language: string | null
          customer_language_confidence: number | null
          customer_language_detected_at: string | null
          customer_language_source: string | null
          deal_value: number | null
          email: string | null
          external_id: string | null
          followup_stage: string | null
          followups_enabled: boolean
          id: string
          inactive_flagged_at: string | null
          last_contacted_at: string | null
          last_detected_language: string | null
          last_followup_at: string | null
          last_seen_at: string | null
          lead_data: Json
          lead_priority: string
          lead_score: number | null
          lead_source: string | null
          lead_source_at: string | null
          lead_stage: string
          name: string | null
          next_followup_at: string | null
          notes: string | null
          owner_id: string
          phone: string
          preferred_language: string | null
          qualification: string | null
          service_interest: string | null
          tags: string[] | null
          tax_rate: number | null
          updated_at: string
        }
        Insert: {
          assigned_agent?: string | null
          avatar_url?: string | null
          campaign_name?: string | null
          channel?: string | null
          collected_data?: Json
          company_name?: string | null
          conversation_language?: string | null
          conversation_language_confidence?: number | null
          conversation_language_script?: string | null
          created_at?: string
          currency?: string | null
          customer_language?: string | null
          customer_language_confidence?: number | null
          customer_language_detected_at?: string | null
          customer_language_source?: string | null
          deal_value?: number | null
          email?: string | null
          external_id?: string | null
          followup_stage?: string | null
          followups_enabled?: boolean
          id?: string
          inactive_flagged_at?: string | null
          last_contacted_at?: string | null
          last_detected_language?: string | null
          last_followup_at?: string | null
          last_seen_at?: string | null
          lead_data?: Json
          lead_priority?: string
          lead_score?: number | null
          lead_source?: string | null
          lead_source_at?: string | null
          lead_stage?: string
          name?: string | null
          next_followup_at?: string | null
          notes?: string | null
          owner_id: string
          phone: string
          preferred_language?: string | null
          qualification?: string | null
          service_interest?: string | null
          tags?: string[] | null
          tax_rate?: number | null
          updated_at?: string
        }
        Update: {
          assigned_agent?: string | null
          avatar_url?: string | null
          campaign_name?: string | null
          channel?: string | null
          collected_data?: Json
          company_name?: string | null
          conversation_language?: string | null
          conversation_language_confidence?: number | null
          conversation_language_script?: string | null
          created_at?: string
          currency?: string | null
          customer_language?: string | null
          customer_language_confidence?: number | null
          customer_language_detected_at?: string | null
          customer_language_source?: string | null
          deal_value?: number | null
          email?: string | null
          external_id?: string | null
          followup_stage?: string | null
          followups_enabled?: boolean
          id?: string
          inactive_flagged_at?: string | null
          last_contacted_at?: string | null
          last_detected_language?: string | null
          last_followup_at?: string | null
          last_seen_at?: string | null
          lead_data?: Json
          lead_priority?: string
          lead_score?: number | null
          lead_source?: string | null
          lead_source_at?: string | null
          lead_stage?: string
          name?: string | null
          next_followup_at?: string | null
          notes?: string | null
          owner_id?: string
          phone?: string
          preferred_language?: string | null
          qualification?: string | null
          service_interest?: string | null
          tags?: string[] | null
          tax_rate?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      conversations: {
        Row: {
          ai_analyzed_at: string | null
          ai_debounce_until: string | null
          ai_lock_until: string | null
          ai_priority: number | null
          ai_summary: string | null
          buying_intent: string | null
          channel: string
          contact_id: string
          created_at: string
          dialect: string | null
          dialect_confidence: number | null
          dialect_debug: Json | null
          dialect_detected_at: string | null
          dialect_source: string | null
          id: string
          language: string | null
          language_confidence: number | null
          language_script: string | null
          last_ai_processed_at: string | null
          last_message_at: string | null
          last_message_preview: string | null
          mode: string
          owner_id: string
          status: string
          unread_count: number | null
          updated_at: string
          urgency: string | null
        }
        Insert: {
          ai_analyzed_at?: string | null
          ai_debounce_until?: string | null
          ai_lock_until?: string | null
          ai_priority?: number | null
          ai_summary?: string | null
          buying_intent?: string | null
          channel?: string
          contact_id: string
          created_at?: string
          dialect?: string | null
          dialect_confidence?: number | null
          dialect_debug?: Json | null
          dialect_detected_at?: string | null
          dialect_source?: string | null
          id?: string
          language?: string | null
          language_confidence?: number | null
          language_script?: string | null
          last_ai_processed_at?: string | null
          last_message_at?: string | null
          last_message_preview?: string | null
          mode?: string
          owner_id: string
          status?: string
          unread_count?: number | null
          updated_at?: string
          urgency?: string | null
        }
        Update: {
          ai_analyzed_at?: string | null
          ai_debounce_until?: string | null
          ai_lock_until?: string | null
          ai_priority?: number | null
          ai_summary?: string | null
          buying_intent?: string | null
          channel?: string
          contact_id?: string
          created_at?: string
          dialect?: string | null
          dialect_confidence?: number | null
          dialect_debug?: Json | null
          dialect_detected_at?: string | null
          dialect_source?: string | null
          id?: string
          language?: string | null
          language_confidence?: number | null
          language_script?: string | null
          last_ai_processed_at?: string | null
          last_message_at?: string | null
          last_message_preview?: string | null
          mode?: string
          owner_id?: string
          status?: string
          unread_count?: number | null
          updated_at?: string
          urgency?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_logs: {
        Row: {
          attempt: number
          body_preview: string | null
          channel: string
          contact_id: string | null
          created_at: string
          error: string | null
          id: string
          owner_id: string
          provider_message_id: string | null
          status: string
          to_address: string | null
        }
        Insert: {
          attempt?: number
          body_preview?: string | null
          channel: string
          contact_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          owner_id: string
          provider_message_id?: string | null
          status: string
          to_address?: string | null
        }
        Update: {
          attempt?: number
          body_preview?: string | null
          channel?: string
          contact_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          owner_id?: string
          provider_message_id?: string | null
          status?: string
          to_address?: string | null
        }
        Relationships: []
      }
      email_events: {
        Row: {
          contact_id: string | null
          created_at: string
          event: string
          id: string
          message_ref: string | null
          metadata: Json
          owner_id: string
          url: string | null
        }
        Insert: {
          contact_id?: string | null
          created_at?: string
          event: string
          id?: string
          message_ref?: string | null
          metadata?: Json
          owner_id: string
          url?: string | null
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          event?: string
          id?: string
          message_ref?: string | null
          metadata?: Json
          owner_id?: string
          url?: string | null
        }
        Relationships: []
      }
      followup_sequences: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          owner_id: string
          steps: Json
          trigger_stage: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          owner_id: string
          steps?: Json
          trigger_stage?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          owner_id?: string
          steps?: Json
          trigger_stage?: string
          updated_at?: string
        }
        Relationships: []
      }
      google_oauth_states: {
        Row: {
          created_at: string
          owner_id: string
          state: string
        }
        Insert: {
          created_at?: string
          owner_id: string
          state: string
        }
        Update: {
          created_at?: string
          owner_id?: string
          state?: string
        }
        Relationships: []
      }
      google_oauth_tokens: {
        Row: {
          access_token: string
          calendar_id: string | null
          created_at: string
          expires_at: string
          google_email: string | null
          id: string
          owner_id: string
          refresh_token: string
          scope: string | null
          updated_at: string
        }
        Insert: {
          access_token: string
          calendar_id?: string | null
          created_at?: string
          expires_at: string
          google_email?: string | null
          id?: string
          owner_id: string
          refresh_token: string
          scope?: string | null
          updated_at?: string
        }
        Update: {
          access_token?: string
          calendar_id?: string | null
          created_at?: string
          expires_at?: string
          google_email?: string | null
          id?: string
          owner_id?: string
          refresh_token?: string
          scope?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      integration_oauth_states: {
        Row: {
          created_at: string
          owner_id: string
          provider: string
          state: string
        }
        Insert: {
          created_at?: string
          owner_id: string
          provider: string
          state: string
        }
        Update: {
          created_at?: string
          owner_id?: string
          provider?: string
          state?: string
        }
        Relationships: []
      }
      integrations: {
        Row: {
          config: Json
          created_at: string
          id: string
          is_connected: boolean
          last_error: string | null
          last_tested_at: string | null
          owner_id: string
          provider: string
          status: string
          updated_at: string
        }
        Insert: {
          config?: Json
          created_at?: string
          id?: string
          is_connected?: boolean
          last_error?: string | null
          last_tested_at?: string | null
          owner_id: string
          provider: string
          status?: string
          updated_at?: string
        }
        Update: {
          config?: Json
          created_at?: string
          id?: string
          is_connected?: boolean
          last_error?: string | null
          last_tested_at?: string | null
          owner_id?: string
          provider?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount_cents: number
          contact_id: string | null
          created_at: string
          currency: string
          due_at: string | null
          id: string
          line_items: Json
          notes: string | null
          number: string | null
          owner_id: string
          paid_at: string | null
          payment_url: string | null
          sent_at: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_invoice_id: string | null
          stripe_payment_intent_id: string | null
          updated_at: string
        }
        Insert: {
          amount_cents?: number
          contact_id?: string | null
          created_at?: string
          currency?: string
          due_at?: string | null
          id?: string
          line_items?: Json
          notes?: string | null
          number?: string | null
          owner_id: string
          paid_at?: string | null
          payment_url?: string | null
          sent_at?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_invoice_id?: string | null
          stripe_payment_intent_id?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          contact_id?: string | null
          created_at?: string
          currency?: string
          due_at?: string | null
          id?: string
          line_items?: Json
          notes?: string | null
          number?: string | null
          owner_id?: string
          paid_at?: string | null
          payment_url?: string | null
          sent_at?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_invoice_id?: string | null
          stripe_payment_intent_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      job_queue: {
        Row: {
          attempts: number
          contact_id: string | null
          created_at: string
          dedupe_key: string | null
          id: string
          job_type: string
          last_error: string | null
          owner_id: string
          payload: Json
          run_at: string
          status: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          contact_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          job_type: string
          last_error?: string | null
          owner_id: string
          payload?: Json
          run_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          contact_id?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          job_type?: string
          last_error?: string | null
          owner_id?: string
          payload?: Json
          run_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      kb_chunks: {
        Row: {
          chunk_index: number
          content: string
          created_at: string
          document_id: string
          embedding: string | null
          id: string
          owner_id: string
        }
        Insert: {
          chunk_index: number
          content: string
          created_at?: string
          document_id: string
          embedding?: string | null
          id?: string
          owner_id: string
        }
        Update: {
          chunk_index?: number
          content?: string
          created_at?: string
          document_id?: string
          embedding?: string | null
          id?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_chunks_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "kb_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_documents: {
        Row: {
          chunk_count: number
          created_at: string
          error: string | null
          id: string
          mime_type: string | null
          name: string
          owner_id: string
          size_bytes: number | null
          status: string
          storage_path: string | null
          updated_at: string
        }
        Insert: {
          chunk_count?: number
          created_at?: string
          error?: string | null
          id?: string
          mime_type?: string | null
          name: string
          owner_id: string
          size_bytes?: number | null
          status?: string
          storage_path?: string | null
          updated_at?: string
        }
        Update: {
          chunk_count?: number
          created_at?: string
          error?: string | null
          id?: string
          mime_type?: string | null
          name?: string
          owner_id?: string
          size_bytes?: number | null
          status?: string
          storage_path?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      lead_activities: {
        Row: {
          activity_type: string
          contact_id: string
          created_at: string
          description: string | null
          id: string
          metadata: Json | null
          owner_id: string
        }
        Insert: {
          activity_type: string
          contact_id: string
          created_at?: string
          description?: string | null
          id?: string
          metadata?: Json | null
          owner_id: string
        }
        Update: {
          activity_type?: string
          contact_id?: string
          created_at?: string
          description?: string | null
          id?: string
          metadata?: Json | null
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_activities_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_forms: {
        Row: {
          allowed_origins: string[]
          created_at: string
          honeypot_field: string
          id: string
          is_active: boolean
          name: string
          owner_id: string
          redirect_url: string | null
          slug: string
          submission_count: number
          updated_at: string
        }
        Insert: {
          allowed_origins?: string[]
          created_at?: string
          honeypot_field?: string
          id?: string
          is_active?: boolean
          name: string
          owner_id: string
          redirect_url?: string | null
          slug: string
          submission_count?: number
          updated_at?: string
        }
        Update: {
          allowed_origins?: string[]
          created_at?: string
          honeypot_field?: string
          id?: string
          is_active?: boolean
          name?: string
          owner_id?: string
          redirect_url?: string | null
          slug?: string
          submission_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      lead_reminders: {
        Row: {
          assigned_agent: string | null
          completed_at: string | null
          contact_id: string
          conversation_id: string | null
          created_at: string
          due_at: string
          escalated_at: string | null
          id: string
          note: string | null
          owner_id: string
          reminder_type: string | null
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          assigned_agent?: string | null
          completed_at?: string | null
          contact_id: string
          conversation_id?: string | null
          created_at?: string
          due_at: string
          escalated_at?: string | null
          id?: string
          note?: string | null
          owner_id: string
          reminder_type?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assigned_agent?: string | null
          completed_at?: string | null
          contact_id?: string
          conversation_id?: string | null
          created_at?: string
          due_at?: string
          escalated_at?: string | null
          id?: string
          note?: string | null
          owner_id?: string
          reminder_type?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          audio_duration_sec: number | null
          content: string | null
          conversation_id: string
          created_at: string
          delivered_at: string | null
          direction: string
          failed_reason: string | null
          id: string
          media_url: string | null
          metadata: Json | null
          owner_id: string
          provider_message_id: string | null
          sender: string
          status: string | null
          transcription: string | null
          type: string
        }
        Insert: {
          audio_duration_sec?: number | null
          content?: string | null
          conversation_id: string
          created_at?: string
          delivered_at?: string | null
          direction: string
          failed_reason?: string | null
          id?: string
          media_url?: string | null
          metadata?: Json | null
          owner_id: string
          provider_message_id?: string | null
          sender: string
          status?: string | null
          transcription?: string | null
          type?: string
        }
        Update: {
          audio_duration_sec?: number | null
          content?: string | null
          conversation_id?: string
          created_at?: string
          delivered_at?: string | null
          direction?: string
          failed_reason?: string | null
          id?: string
          media_url?: string | null
          metadata?: Json | null
          owner_id?: string
          provider_message_id?: string | null
          sender?: string
          status?: string | null
          transcription?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_messaging_settings: {
        Row: {
          created_at: string
          fb_page_access_token: string | null
          fb_page_id: string | null
          id: string
          ig_business_account_id: string | null
          is_connected: boolean | null
          last_error: string | null
          last_inbound_at: string | null
          owner_id: string
          updated_at: string
          webhook_verify_token: string | null
        }
        Insert: {
          created_at?: string
          fb_page_access_token?: string | null
          fb_page_id?: string | null
          id?: string
          ig_business_account_id?: string | null
          is_connected?: boolean | null
          last_error?: string | null
          last_inbound_at?: string | null
          owner_id: string
          updated_at?: string
          webhook_verify_token?: string | null
        }
        Update: {
          created_at?: string
          fb_page_access_token?: string | null
          fb_page_id?: string | null
          id?: string
          ig_business_account_id?: string | null
          is_connected?: boolean | null
          last_error?: string | null
          last_inbound_at?: string | null
          owner_id?: string
          updated_at?: string
          webhook_verify_token?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          link: string | null
          metadata: Json
          owner_id: string
          read_at: string | null
          title: string
          type: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          metadata?: Json
          owner_id: string
          read_at?: string | null
          title: string
          type: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          metadata?: Json
          owner_id?: string
          read_at?: string | null
          title?: string
          type?: string
        }
        Relationships: []
      }
      payment_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          invoice_id: string | null
          owner_id: string
          payload: Json
          provider: string
        }
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          invoice_id?: string | null
          owner_id: string
          payload?: Json
          provider?: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          invoice_id?: string | null
          owner_id?: string
          payload?: Json
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_events_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_tasks: {
        Row: {
          assignee: string | null
          created_at: string
          due_date: string | null
          id: string
          owner_id: string
          project_id: string
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          assignee?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          owner_id: string
          project_id: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          owner_id?: string
          project_id?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          archived_at: string | null
          assigned_to: string | null
          completed_at: string | null
          completion_workflow_at: string | null
          contact_id: string | null
          created_at: string
          currency: string
          deadline_notified_at: string | null
          description: string | null
          due_date: string | null
          final_approval_at: string | null
          final_approval_by: string | null
          final_approval_status: string
          id: string
          name: string
          overdue_escalated_at: string | null
          overdue_notified_at: string | null
          owner_id: string
          post_completion_followup_at: string | null
          priority: string
          project_value_cents: number
          reopen_count: number
          reopened_at: string | null
          review_followup_at: string | null
          review_requested_at: string | null
          risk_level: string
          risk_score: number
          risk_updated_at: string | null
          satisfaction_collected_at: string | null
          satisfaction_comment: string | null
          satisfaction_rating: number | null
          status: string
          testimonial_collected_at: string | null
          testimonial_requested_at: string | null
          testimonial_text: string | null
          updated_at: string
          warning_1d_at: string | null
          warning_3d_at: string | null
          warning_7d_at: string | null
        }
        Insert: {
          archived_at?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          completion_workflow_at?: string | null
          contact_id?: string | null
          created_at?: string
          currency?: string
          deadline_notified_at?: string | null
          description?: string | null
          due_date?: string | null
          final_approval_at?: string | null
          final_approval_by?: string | null
          final_approval_status?: string
          id?: string
          name: string
          overdue_escalated_at?: string | null
          overdue_notified_at?: string | null
          owner_id: string
          post_completion_followup_at?: string | null
          priority?: string
          project_value_cents?: number
          reopen_count?: number
          reopened_at?: string | null
          review_followup_at?: string | null
          review_requested_at?: string | null
          risk_level?: string
          risk_score?: number
          risk_updated_at?: string | null
          satisfaction_collected_at?: string | null
          satisfaction_comment?: string | null
          satisfaction_rating?: number | null
          status?: string
          testimonial_collected_at?: string | null
          testimonial_requested_at?: string | null
          testimonial_text?: string | null
          updated_at?: string
          warning_1d_at?: string | null
          warning_3d_at?: string | null
          warning_7d_at?: string | null
        }
        Update: {
          archived_at?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          completion_workflow_at?: string | null
          contact_id?: string | null
          created_at?: string
          currency?: string
          deadline_notified_at?: string | null
          description?: string | null
          due_date?: string | null
          final_approval_at?: string | null
          final_approval_by?: string | null
          final_approval_status?: string
          id?: string
          name?: string
          overdue_escalated_at?: string | null
          overdue_notified_at?: string | null
          owner_id?: string
          post_completion_followup_at?: string | null
          priority?: string
          project_value_cents?: number
          reopen_count?: number
          reopened_at?: string | null
          review_followup_at?: string | null
          review_requested_at?: string | null
          risk_level?: string
          risk_score?: number
          risk_updated_at?: string | null
          satisfaction_collected_at?: string | null
          satisfaction_comment?: string | null
          satisfaction_rating?: number | null
          status?: string
          testimonial_collected_at?: string | null
          testimonial_requested_at?: string | null
          testimonial_text?: string | null
          updated_at?: string
          warning_1d_at?: string | null
          warning_3d_at?: string | null
          warning_7d_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      proposals: {
        Row: {
          amount_cents: number | null
          contact_id: string | null
          content_md: string
          created_at: string
          currency: string | null
          id: string
          owner_id: string
          public_token: string
          sent_at: string | null
          signed_at: string | null
          signer_ip: string | null
          signer_name: string | null
          status: string
          title: string
          updated_at: string
          viewed_at: string | null
        }
        Insert: {
          amount_cents?: number | null
          contact_id?: string | null
          content_md?: string
          created_at?: string
          currency?: string | null
          id?: string
          owner_id: string
          public_token: string
          sent_at?: string | null
          signed_at?: string | null
          signer_ip?: string | null
          signer_name?: string | null
          status?: string
          title: string
          updated_at?: string
          viewed_at?: string | null
        }
        Update: {
          amount_cents?: number | null
          contact_id?: string | null
          content_md?: string
          created_at?: string
          currency?: string | null
          id?: string
          owner_id?: string
          public_token?: string
          sent_at?: string | null
          signed_at?: string | null
          signer_ip?: string | null
          signer_name?: string | null
          status?: string
          title?: string
          updated_at?: string
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proposals_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_logs: {
        Row: {
          created_at: string
          id: string
          level: string
          message: string
          metadata: Json | null
          owner_id: string
          source: string
        }
        Insert: {
          created_at?: string
          id?: string
          level?: string
          message: string
          metadata?: Json | null
          owner_id: string
          source: string
        }
        Update: {
          created_at?: string
          id?: string
          level?: string
          message?: string
          metadata?: Json | null
          owner_id?: string
          source?: string
        }
        Relationships: []
      }
      saved_views: {
        Row: {
          created_at: string
          filters: Json
          id: string
          name: string
          owner_id: string
          scope: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          filters?: Json
          id?: string
          name: string
          owner_id: string
          scope: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          filters?: Json
          id?: string
          name?: string
          owner_id?: string
          scope?: string
          updated_at?: string
        }
        Relationships: []
      }
      team_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["app_role"]
          status: string
          token: string
          workspace_owner_id: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          token?: string
          workspace_owner_id: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["app_role"]
          status?: string
          token?: string
          workspace_owner_id?: string
        }
        Relationships: []
      }
      team_members: {
        Row: {
          created_at: string
          id: string
          member_user_id: string
          role: Database["public"]["Enums"]["app_role"]
          workspace_owner_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          member_user_id: string
          role?: Database["public"]["Enums"]["app_role"]
          workspace_owner_id: string
        }
        Update: {
          created_at?: string
          id?: string
          member_user_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          workspace_owner_id?: string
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
      webhook_deliveries: {
        Row: {
          attempts: number
          created_at: string
          endpoint_id: string
          event: string
          id: string
          last_attempt_at: string | null
          owner_id: string
          payload: Json
          response_body: string | null
          response_code: number | null
          status: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          endpoint_id: string
          event: string
          id?: string
          last_attempt_at?: string | null
          owner_id: string
          payload: Json
          response_body?: string | null
          response_code?: number | null
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          endpoint_id?: string
          event?: string
          id?: string
          last_attempt_at?: string | null
          owner_id?: string
          payload?: Json
          response_body?: string | null
          response_code?: number | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "webhook_endpoints"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_endpoints: {
        Row: {
          created_at: string
          events: string[]
          id: string
          is_active: boolean
          owner_id: string
          secret: string
          updated_at: string
          url: string
        }
        Insert: {
          created_at?: string
          events?: string[]
          id?: string
          is_active?: boolean
          owner_id: string
          secret: string
          updated_at?: string
          url: string
        }
        Update: {
          created_at?: string
          events?: string[]
          id?: string
          is_active?: boolean
          owner_id?: string
          secret?: string
          updated_at?: string
          url?: string
        }
        Relationships: []
      }
      whatsapp_settings: {
        Row: {
          ai_api_key: string | null
          ai_last_error: string | null
          ai_last_tested_at: string | null
          ai_model: string
          ai_provider: string
          ai_status: string | null
          ai_voice_replies: boolean | null
          auto_failover: boolean
          channel_priority: string[]
          connector_api_key: string | null
          connector_display_phone_number: string | null
          connector_enabled: boolean
          connector_last_error: string | null
          connector_last_inbound_at: string | null
          connector_last_tested_at: string | null
          connector_phone_number_id: string | null
          connector_status: string | null
          connector_waba_id: string | null
          created_at: string
          email_enabled: boolean
          id: string
          is_connected: boolean | null
          max_retry_attempts: number
          meta_access_token: string | null
          meta_app_id: string | null
          meta_app_secret: string | null
          meta_business_account_id: string | null
          meta_business_name: string | null
          meta_business_portfolio_id: string | null
          meta_code_verification_status: string | null
          meta_config_id: string | null
          meta_connection_type: string | null
          meta_display_phone_number: string | null
          meta_last_error: string | null
          meta_last_inbound_at: string | null
          meta_last_tested_at: string | null
          meta_phone_number_id: string | null
          meta_quality_rating: string | null
          meta_status: string | null
          meta_verified_name: string | null
          meta_wa_enabled: boolean
          meta_waba_subscribed_at: string | null
          meta_webhook_verified_at: string | null
          onboarding_step: number
          owner_id: string
          provider: string
          routing_mode: string
          sms_enabled: boolean
          twilio_account_sid: string | null
          twilio_auth_token: string | null
          twilio_last_error: string | null
          twilio_last_inbound_at: string | null
          twilio_last_tested_at: string | null
          twilio_phone_number: string | null
          twilio_status: string | null
          twilio_wa_account_sid: string | null
          twilio_wa_auth_token: string | null
          twilio_wa_enabled: boolean
          twilio_wa_last_error: string | null
          twilio_wa_last_tested_at: string | null
          twilio_wa_phone_number: string | null
          twilio_wa_status: string | null
          updated_at: string
          webhook_verify_token: string | null
        }
        Insert: {
          ai_api_key?: string | null
          ai_last_error?: string | null
          ai_last_tested_at?: string | null
          ai_model?: string
          ai_provider?: string
          ai_status?: string | null
          ai_voice_replies?: boolean | null
          auto_failover?: boolean
          channel_priority?: string[]
          connector_api_key?: string | null
          connector_display_phone_number?: string | null
          connector_enabled?: boolean
          connector_last_error?: string | null
          connector_last_inbound_at?: string | null
          connector_last_tested_at?: string | null
          connector_phone_number_id?: string | null
          connector_status?: string | null
          connector_waba_id?: string | null
          created_at?: string
          email_enabled?: boolean
          id?: string
          is_connected?: boolean | null
          max_retry_attempts?: number
          meta_access_token?: string | null
          meta_app_id?: string | null
          meta_app_secret?: string | null
          meta_business_account_id?: string | null
          meta_business_name?: string | null
          meta_business_portfolio_id?: string | null
          meta_code_verification_status?: string | null
          meta_config_id?: string | null
          meta_connection_type?: string | null
          meta_display_phone_number?: string | null
          meta_last_error?: string | null
          meta_last_inbound_at?: string | null
          meta_last_tested_at?: string | null
          meta_phone_number_id?: string | null
          meta_quality_rating?: string | null
          meta_status?: string | null
          meta_verified_name?: string | null
          meta_wa_enabled?: boolean
          meta_waba_subscribed_at?: string | null
          meta_webhook_verified_at?: string | null
          onboarding_step?: number
          owner_id: string
          provider?: string
          routing_mode?: string
          sms_enabled?: boolean
          twilio_account_sid?: string | null
          twilio_auth_token?: string | null
          twilio_last_error?: string | null
          twilio_last_inbound_at?: string | null
          twilio_last_tested_at?: string | null
          twilio_phone_number?: string | null
          twilio_status?: string | null
          twilio_wa_account_sid?: string | null
          twilio_wa_auth_token?: string | null
          twilio_wa_enabled?: boolean
          twilio_wa_last_error?: string | null
          twilio_wa_last_tested_at?: string | null
          twilio_wa_phone_number?: string | null
          twilio_wa_status?: string | null
          updated_at?: string
          webhook_verify_token?: string | null
        }
        Update: {
          ai_api_key?: string | null
          ai_last_error?: string | null
          ai_last_tested_at?: string | null
          ai_model?: string
          ai_provider?: string
          ai_status?: string | null
          ai_voice_replies?: boolean | null
          auto_failover?: boolean
          channel_priority?: string[]
          connector_api_key?: string | null
          connector_display_phone_number?: string | null
          connector_enabled?: boolean
          connector_last_error?: string | null
          connector_last_inbound_at?: string | null
          connector_last_tested_at?: string | null
          connector_phone_number_id?: string | null
          connector_status?: string | null
          connector_waba_id?: string | null
          created_at?: string
          email_enabled?: boolean
          id?: string
          is_connected?: boolean | null
          max_retry_attempts?: number
          meta_access_token?: string | null
          meta_app_id?: string | null
          meta_app_secret?: string | null
          meta_business_account_id?: string | null
          meta_business_name?: string | null
          meta_business_portfolio_id?: string | null
          meta_code_verification_status?: string | null
          meta_config_id?: string | null
          meta_connection_type?: string | null
          meta_display_phone_number?: string | null
          meta_last_error?: string | null
          meta_last_inbound_at?: string | null
          meta_last_tested_at?: string | null
          meta_phone_number_id?: string | null
          meta_quality_rating?: string | null
          meta_status?: string | null
          meta_verified_name?: string | null
          meta_wa_enabled?: boolean
          meta_waba_subscribed_at?: string | null
          meta_webhook_verified_at?: string | null
          onboarding_step?: number
          owner_id?: string
          provider?: string
          routing_mode?: string
          sms_enabled?: boolean
          twilio_account_sid?: string | null
          twilio_auth_token?: string | null
          twilio_last_error?: string | null
          twilio_last_inbound_at?: string | null
          twilio_last_tested_at?: string | null
          twilio_phone_number?: string | null
          twilio_status?: string | null
          twilio_wa_account_sid?: string | null
          twilio_wa_auth_token?: string | null
          twilio_wa_enabled?: boolean
          twilio_wa_last_error?: string | null
          twilio_wa_last_tested_at?: string | null
          twilio_wa_phone_number?: string | null
          twilio_wa_status?: string | null
          updated_at?: string
          webhook_verify_token?: string | null
        }
        Relationships: []
      }
      whatsapp_webhook_events: {
        Row: {
          delivery_id: string
          event: string
          id: string
          owner_id: string | null
          payload: Json
          processed_at: string | null
          processing_error: string | null
          received_at: string
        }
        Insert: {
          delivery_id: string
          event: string
          id?: string
          owner_id?: string | null
          payload: Json
          processed_at?: string | null
          processing_error?: string | null
          received_at?: string
        }
        Update: {
          delivery_id?: string
          event?: string
          id?: string
          owner_id?: string | null
          payload?: Json
          processed_at?: string | null
          processing_error?: string | null
          received_at?: string
        }
        Relationships: []
      }
      workflow_actions: {
        Row: {
          action_config: Json
          action_type: string
          created_at: string
          id: string
          order_index: number
          owner_id: string
          workflow_id: string
        }
        Insert: {
          action_config?: Json
          action_type: string
          created_at?: string
          id?: string
          order_index?: number
          owner_id: string
          workflow_id: string
        }
        Update: {
          action_config?: Json
          action_type?: string
          created_at?: string
          id?: string
          order_index?: number
          owner_id?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_actions_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_events: {
        Row: {
          contact_id: string | null
          created_at: string
          event_type: string
          id: string
          owner_id: string
          payload: Json
          processed_at: string | null
        }
        Insert: {
          contact_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          owner_id: string
          payload?: Json
          processed_at?: string | null
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          owner_id?: string
          payload?: Json
          processed_at?: string | null
        }
        Relationships: []
      }
      workflow_runs: {
        Row: {
          actions_run: number
          contact_id: string | null
          error: string | null
          id: string
          owner_id: string
          ran_at: string
          status: string
          workflow_id: string
        }
        Insert: {
          actions_run?: number
          contact_id?: string | null
          error?: string | null
          id?: string
          owner_id: string
          ran_at?: string
          status?: string
          workflow_id: string
        }
        Update: {
          actions_run?: number
          contact_id?: string | null
          error?: string | null
          id?: string
          owner_id?: string
          ran_at?: string
          status?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_runs_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          owner_id: string
          trigger_config: Json
          trigger_type: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          owner_id: string
          trigger_config?: Json
          trigger_type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          owner_id?: string
          trigger_config?: Json
          trigger_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      workspace_voice_settings: {
        Row: {
          auto_play_responses: boolean
          created_at: string
          owner_id: string
          plan_tier: string
          stt_enabled: boolean
          stt_model: string
          tts_enabled: boolean
          tts_model: string
          updated_at: string
          voice_enabled: boolean
          voice_language: string
          voice_name: string
          voice_provider: string
          voice_reply_for_text: boolean
          whatsapp_voice_reply: boolean
        }
        Insert: {
          auto_play_responses?: boolean
          created_at?: string
          owner_id: string
          plan_tier?: string
          stt_enabled?: boolean
          stt_model?: string
          tts_enabled?: boolean
          tts_model?: string
          updated_at?: string
          voice_enabled?: boolean
          voice_language?: string
          voice_name?: string
          voice_provider?: string
          voice_reply_for_text?: boolean
          whatsapp_voice_reply?: boolean
        }
        Update: {
          auto_play_responses?: boolean
          created_at?: string
          owner_id?: string
          plan_tier?: string
          stt_enabled?: boolean
          stt_model?: string
          tts_enabled?: boolean
          tts_model?: string
          updated_at?: string
          voice_enabled?: boolean
          voice_language?: string
          voice_name?: string
          voice_provider?: string
          voice_reply_for_text?: boolean
          whatsapp_voice_reply?: boolean
        }
        Relationships: []
      }
      workspace_webhook_tokens: {
        Row: {
          created_at: string
          id: string
          owner_id: string
          rotated_at: string | null
          token: string
        }
        Insert: {
          created_at?: string
          id?: string
          owner_id: string
          rotated_at?: string | null
          token?: string
        }
        Update: {
          created_at?: string
          id?: string
          owner_id?: string
          rotated_at?: string | null
          token?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      cleanup_expired_oauth_states: { Args: never; Returns: undefined }
      crm_advance_contact_stage: {
        Args: {
          _contact_id: string
          _metadata?: Json
          _new_stage: string
          _owner_id: string
        }
        Returns: boolean
      }
      crm_log_activity: {
        Args: {
          _activity_type: string
          _contact_id: string
          _description: string
          _metadata?: Json
          _owner_id: string
        }
        Returns: undefined
      }
      crm_stage_rank: { Args: { _stage: string }; Returns: number }
      emit_workflow_event: {
        Args: {
          _contact_id: string
          _event_type: string
          _owner_id: string
          _payload?: Json
        }
        Returns: undefined
      }
      enqueue_job: {
        Args: {
          _contact_id: string
          _dedupe_key?: string
          _job_type: string
          _owner_id: string
          _payload: Json
          _run_at: string
        }
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_workspace_member: {
        Args: { _user_id: string; _workspace_owner: string }
        Returns: boolean
      }
      match_kb_chunks: {
        Args: {
          _match_count?: number
          _owner_id: string
          _query_embedding: string
        }
        Returns: {
          content: string
          document_id: string
          id: string
          similarity: number
        }[]
      }
      seed_workspace_defaults: {
        Args: { _owner_id: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "admin"
        | "agent"
        | "member"
        | "manager"
        | "sales_agent"
        | "sales"
        | "support"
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
      app_role: [
        "admin",
        "agent",
        "member",
        "manager",
        "sales_agent",
        "sales",
        "support",
      ],
    },
  },
} as const
