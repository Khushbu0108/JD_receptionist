import { describe, expect, it } from 'vitest';
import { mapCall } from '../../src/integrations/retell/mapCall.js';
import { callEventSchema } from '../../src/integrations/retell/webhook.js';
import { fixture } from '../helpers/fixtures.js';

const map = (payload: unknown) => mapCall(callEventSchema.parse(payload).call);

describe('mapCall', () => {
  it('maps all 13 analysis fields and the call metadata', () => {
    const payload = fixture('call_analyzed');
    expect(map(payload)).toEqual({
      retell_call_id: 'call_sim_7f3b2a9c4d1e',
      retell_agent_id: 'agent_jd_telecom_test',
      caller_number: '+15125550147',
      called_number: '+15125550100',
      call_started_at: new Date(1766005200000).toISOString(),
      call_ended_at: new Date(1766005394000).toISOString(),
      duration: 194,
      call_status: 'ended',
      call_summary: payload.call.call_analysis.call_summary,
      call_successful: true,
      user_sentiment: 'Negative',
      caller_details: 'Maria Lopez, General Manager, Hampton Inn Research Blvd',
      request_type: 'Technical Support',
      request_summary: 'Guest Wi-Fi outage on floors 3 and 4',
      customer_name: 'Maria Lopez',
      property_name: 'Hampton Inn',
      property_address: '9800 Research Boulevard, Austin, TX 78759',
      callback_number: '512-555-0199',
      customer_email: 'maria.lopez@hamptonresearch.example.com',
      issue_description: payload.call.call_analysis.custom_analysis_data.issue_description,
      urgency: 'High',
      full_transcript: payload.call.transcript,
      recording_url: payload.call.recording_url,
    });
  });

  it('returns null for everything missing, from a call with only an ID', () => {
    const { retell_call_id, ...rest } = map({ event: 'call_analyzed', call: { call_id: 'c1' } });
    expect(retell_call_id).toBe('c1');
    expect(Object.values(rest).every((v) => v === null)).toBe(true);
  });

  it('treats AI placeholders as missing but keeps the Unknown sentiment', () => {
    const result = map({
      event: 'call_analyzed',
      call: {
        call_id: 'c1',
        call_analysis: { user_sentiment: 'Unknown', custom_analysis_data: { customer_name: 'N/A', customer_email: ' ', urgency: 'Not provided.' } },
      },
    });
    expect(result).toMatchObject({ customer_name: null, customer_email: null, urgency: null, user_sentiment: 'Unknown' });
  });

  it('ignores case and spacing in field names, and does not read them from the top level', () => {
    const result = map({
      event: 'call_analyzed',
      call: { call_id: 'c1', customer_name: 'Wrong place', call_analysis: { custom_analysis_data: { 'Property Name': 'Inn' } } },
    });
    expect(result).toMatchObject({ property_name: 'Inn', customer_name: null });
  });

  it('keeps a false call_successful and survives unexpected types', () => {
    const result = map({
      event: 'call_analyzed',
      call: { call_id: 'c1', from_number: 42, transcript: {}, start_timestamp: 1e30, call_analysis: { call_successful: false, custom_analysis_data: [] } },
    });
    expect(result).toMatchObject({ call_successful: false, caller_number: null, full_transcript: null, call_started_at: null });
  });
});
