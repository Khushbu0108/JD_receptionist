export type EmailStatus = 'not_ready' | 'pending' | 'sending' | 'sent' | 'failed';

/** Call facts taken from Retell. null means Retell did not provide the value. */
export interface CallData {
  retell_call_id: string;
  retell_agent_id: string | null;
  caller_number: string | null;
  called_number: string | null;
  call_started_at: string | null;
  call_ended_at: string | null;
  duration: number | null;
  call_status: string | null;
  call_summary: string | null;
  call_successful: boolean | null;
  user_sentiment: string | null;
  caller_details: string | null;
  request_type: string | null;
  request_summary: string | null;
  customer_name: string | null;
  property_name: string | null;
  property_address: string | null;
  callback_number: string | null;
  customer_email: string | null;
  issue_description: string | null;
  urgency: string | null;
  full_transcript: string | null;
  recording_url: string | null;
}

/** A row of public.calls. */
export interface CallRow extends CallData {
  id: string;
  email_status: EmailStatus;
  email_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export const CALL_COLUMNS = [
  'id', 'retell_call_id', 'retell_agent_id', 'caller_number', 'called_number', 'call_started_at',
  'call_ended_at', 'duration', 'call_status', 'call_summary', 'call_successful', 'user_sentiment',
  'caller_details', 'request_type', 'request_summary', 'customer_name', 'property_name',
  'property_address', 'callback_number', 'customer_email', 'issue_description', 'urgency',
  'full_transcript', 'recording_url', 'email_status', 'email_sent_at', 'created_at', 'updated_at',
] as const satisfies readonly (keyof CallRow)[];
