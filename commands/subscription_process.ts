import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * Run on a schedule (e.g. hourly cron):  node ace subscription:process
 * - marks expired subscriptions inactive and archives their active listings
 */
export default class SubscriptionProcess extends BaseCommand {
  static commandName = 'subscription:process'
  static description = 'Archive listings for expired subscriptions'
  static options: CommandOptions = { startApp: true }

  async run() {
    const { default: SubscriptionLifecycleService } = await import(
      '#services/subscription_lifecycle'
    )
    const result = await SubscriptionLifecycleService.processExpiredSubscriptions()
    this.logger.info(
      `expiredUsers=${result.expiredUsers} archivedListings=${result.archivedListings}`
    )
  }
}
