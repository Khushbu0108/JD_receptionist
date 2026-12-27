import { mapCall } from '../integrations/retell/mapCall.js';
import type { CallEvent } from '../integrations/retell/webhook.js';
import type { CallsRepository } from '../integrations/supabase/callsRepository.js';
import type { Logger } from '../utils/logger.js';
import type { EmailService } from './emailService.js';

export class CallService {
  constructor(
    private readonly calls: CallsRepository,
    private readonly emails: EmailService,
    private readonly agentId: string,
    private readonly log: Logger,
  ) {}

  /**
   * Save the event. Resolves once the data is stored; throws if it could not
   * be, so that Retell is told to deliver the event again.
   */
  async handle({ event, call }: CallEvent): Promise<void> {
    const log = this.log.child({ event, callId: call.call_id });

    if (call.agent_id && call.agent_id !== this.agentId) {
      log.warn({ agentId: call.agent_id }, 'ignored: call is from a different agent than RETELL_AGENT_ID');
      return;
    }

    const data = mapCall(call);
    await this.calls.insertIfNew(data);

    if (event === 'call_ended') await this.calls.updateBeforeAnalysis(data);
    if (event === 'call_analyzed') {
      const id = await this.calls.completeAnalysis(data);
      if (!id) {
        log.info('duplicate call_analyzed ignored');
        return;
      }
      this.emails.deliverInBackground(id);
    }
    log.info('call event saved');
  }
}
