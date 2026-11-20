import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * Run on a schedule (e.g. hourly cron):  node ace escrow:process
 * - delivered orders whose feedback window elapsed  -> pay vendor
 * - undelivered orders past the delivery deadline   -> refund buyer
 */
export default class EscrowProcess extends BaseCommand {
  static commandName = 'escrow:process'
  static description = 'Auto-release or refund escrow orders whose deadlines have passed'
  static options: CommandOptions = { startApp: true }

  async run() {
    const { default: EscrowService } = await import('#services/escrow')
    const result = await EscrowService.processExpired()
    this.logger.info(`released=${result.released} refunded=${result.refunded}`)
    result.errors.forEach((e) => this.logger.error(e))
  }
}
