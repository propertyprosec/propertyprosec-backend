import { AcceptedCurrencies, PlanName } from '#interfaces/payment'
import Plan from '#models/plan'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { v5 as uuidv5 } from 'uuid'
import { UUID_NAMESPACES } from '../../app/constants/namespaces.js'

const mockFeatures = {
  FREE: ['5 posts a month.', 'Basic listing visibility.', 'Standard support.'],
  BRONZE: [
    '30 posts a month.',
    'Enhanced listing visibility.',
    'Priority support.',
    'Video upload capability.',
  ],
  SILVER: [
    '70 posts a month.',
    'Premium listing visibility.',
    'Priority support.',
    'Prioritized listing display.',
    'Video upload capability.',
  ],
  GOLD: [
    'Unlimited posts a month.',
    'Front page display.',
    'Maximum listing visibility.',
    'VIP support.',
    'Video upload capability.',
  ],
}
export default class extends BaseSeeder {
  async run() {
    const plans = [
      // FREE Plan - 1 month only
      {
        name: 'FREE',
        features: JSON.stringify(mockFeatures.FREE),
        price: 0,
        currency: 'NGN',
        duration: 1,
        order: 0,
      },

      // BRONZE Plans (₦10k/mo - 30 posts/month)
      {
        name: 'BRONZE',
        features: JSON.stringify(mockFeatures.BRONZE),
        price: 10000,
        currency: 'NGN',
        duration: 1,
        order: 1,
      },
      {
        name: 'BRONZE',
        features: JSON.stringify(mockFeatures.BRONZE),
        price: 28000,
        currency: 'NGN',
        duration: 3,
        order: 1,
      },
      {
        name: 'BRONZE',
        features: JSON.stringify(mockFeatures.BRONZE),
        price: 54000,
        currency: 'NGN',
        duration: 6,
        order: 1,
      },

      // SILVER Plans (₦20k/mo - 70 posts/month)
      {
        name: 'SILVER',
        features: JSON.stringify(mockFeatures.SILVER),
        price: 20000,
        currency: 'NGN',
        duration: 1,
        order: 2,
      },
      {
        name: 'SILVER',
        features: JSON.stringify(mockFeatures.SILVER),
        price: 56000,
        currency: 'NGN',
        duration: 3,
        order: 2,
      },
      {
        name: 'SILVER',
        features: JSON.stringify(mockFeatures.SILVER),
        price: 108000,
        currency: 'NGN',
        duration: 6,
        order: 2,
      },

      // GOLD Plans (₦200k/mo - Unlimited + Front page display)
      {
        name: 'GOLD',
        features: JSON.stringify(mockFeatures.GOLD),
        price: 200000,
        currency: 'NGN',
        duration: 1,
        order: 3,
      },
      {
        name: 'GOLD',
        features: JSON.stringify(mockFeatures.GOLD),
        price: 560000,
        currency: 'NGN',
        duration: 3,
        order: 3,
      },
      {
        name: 'GOLD',
        features: JSON.stringify(mockFeatures.GOLD),
        price: 1080000,
        currency: 'NGN',
        duration: 6,
        order: 3,
      },
    ]

    for (const plan of plans) {
      // Create a consistent seed for UUID generation
      const planSeed = `${plan.name}-${plan.duration}-${plan.price}`
      const upperName = plan.name.toUpperCase()
      const postLimit =
        upperName === 'FREE'
          ? 5
          : upperName === 'BRONZE'
            ? 30
            : upperName === 'SILVER'
              ? 70
              : null
      const rankPriority =
        upperName === 'GOLD' ? 1 : upperName === 'SILVER' ? 2 : upperName === 'BRONZE' ? 3 : 4

      await Plan.updateOrCreate(
        {
          name: plan.name as PlanName,
          duration: plan.duration,
        },
        {
          id: uuidv5(planSeed, UUID_NAMESPACES.PLAN),
          name: plan.name as PlanName,
          price: plan.price,
          features: plan.features,
          currency: plan.currency as AcceptedCurrencies,
          duration: plan.duration,
          order: plan.order,
          postLimit,
          rankPriority,
          frontPageEligible: upperName === 'GOLD',
          allowVideo: upperName !== 'FREE',
          isPopular: upperName === 'SILVER',
          isActive: true,
        }
      )
    }

    // await Plan.updateOrCreateMany(uniqueKey, [])

    // const allPlans = await Plan.query().whereNull('paystackPlanId')

    // for (const plan of plans) {
    // const paystackPlan = await paystack.createPlan({
    //   name: plan.name,
    //   amount: plan.price,
    //   interval:
    //     plan.duration === 1 ? 'monthly' : plan.duration === 3 ? 'quarterly' : 'biannually',
    // })

    // plan.paystackPlanId = paystackPlan?.plan_code
    //   await plan.save()
    // }
  }
}
