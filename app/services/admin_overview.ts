import db from '@adonisjs/lucid/services/db'
import cache from '@adonisjs/cache/services/main'
import { DateTime } from 'luxon'
import AdminAuditLog from '#models/admin_audit_log'
import Transaction from '#models/transaction'

export default class AdminOverviewService {
  static async invalidateCache() {
    try {
      await cache.delete({ key: 'admin:overview' })
    } catch {
      // ignore
    }
  }

  static async getOverview(forceRefresh = false) {
    if (forceRefresh) {
      await this.invalidateCache()
    }

    const compute = async () => {
      const thirtyDaysAgo = DateTime.now().minus({ days: 30 }).toSQL()!
      const sixMonthsAgo = DateTime.now().minus({ months: 5 }).startOf('month').toSQL()!

      const [
        usersByRoleRows,
        activeSubsRow,
        newUsers30dRow,
        pendingBuyersRow,
        propertyStatusRows,
        productStatusRows,
        orderSummaryRows,
        loanSummaryRows,
        inspectionSummaryRow,
        revenueSummaryRow,
        revenue30dRow,
        pendingWithdrawalsRow,
        pendingInvoicesRow,
        coInvestmentSummaryRow,
        monthlyRevenueRows,
        monthlySignupRows,
        recentTransactions,
      ] = await Promise.all([
        db.from('users').select('role').count('* as total').groupBy('role'),
        db.from('users').where('subscription_status', 'active').count('* as total').first(),
        db.from('users').where('created_at', '>=', thirtyDaysAgo).count('* as total').first(),
        db
          .from('users')
          .where('role', 'buyer')
          .where('buyer_approved', false)
          .count('* as total')
          .first(),
        db.from('properties').select('status').count('* as total').groupBy('status'),
        db.from('products').select('status').count('* as total').groupBy('status'),
        db
          .from('orders')
          .select('status')
          .count('* as total')
          .sum('total as gross_amount')
          .select(db.raw('COALESCE(SUM(platform_fee - affiliate_amount), 0) as net_fee'))
          .groupBy('status'),
        db
          .from('loans')
          .select('loan_status')
          .count('* as total')
          .groupBy('loan_status'),
        db
          .from('inspection_details')
          .select(
            db.raw('COUNT(*) as total'),
            db.raw("COUNT(*) FILTER (WHERE approval_status = 'pending' OR approval_status IS NULL) as pending_approval"),
            db.raw("COUNT(*) FILTER (WHERE inspection_status = 'PENDING') as pending_completion")
          )
          .first()
          .catch(() =>
            db
              .from('inspection_details')
              .select(
                db.raw('COUNT(*) as total'),
                db.raw("COUNT(*) FILTER (WHERE inspection_status = 'PENDING') as pending_approval"),
                db.raw("COUNT(*) FILTER (WHERE inspection_status = 'PENDING') as pending_completion")
              )
              .first()
              .catch(() => null)
          ),
        db
          .from('transactions')
          .where('status', 'SUCCESS')
          .select(
            db.raw('COALESCE(SUM(actual_amount), 0) as total_volume'),
            db.raw("COALESCE(SUM(actual_amount) FILTER (WHERE transaction_type = 'SUBSCRIPTION'), 0) as subscription_revenue"),
            db.raw("COALESCE(SUM(actual_amount) FILTER (WHERE transaction_type = 'PROPERTY_INSPECTION'), 0) as inspection_revenue")
          )
          .first(),
        db
          .from('transactions')
          .where('status', 'SUCCESS')
          .where('created_at', '>=', thirtyDaysAgo)
          .select(db.raw('COALESCE(SUM(actual_amount), 0) as volume_30d'))
          .first(),
        db
          .from('transactions')
          .where('reference', 'like', 'WDR-%')
          .where('status', 'PENDING')
          .select(
            db.raw('COUNT(*) as total'),
            db.raw('COALESCE(SUM(amount), 0) as total_amount')
          )
          .first(),
        db
          .from('invoices')
          .where('is_verified', false)
          .select(
            db.raw('COUNT(*) as total'),
            db.raw("COUNT(*) FILTER (WHERE meta LIKE '%proofUrl%') as with_proof")
          )
          .first(),
        db
          .from('co_investment_projects')
          .select('status')
          .count('* as total')
          .sum('amount_raised as raised')
          .groupBy('status')
          .catch(() => []),
        db
          .from('transactions')
          .where('status', 'SUCCESS')
          .where('created_at', '>=', sixMonthsAgo)
          .select(
            db.raw("TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM') as month"),
            db.raw('COALESCE(SUM(actual_amount), 0) as total')
          )
          .groupByRaw("DATE_TRUNC('month', created_at)")
          .orderByRaw("DATE_TRUNC('month', created_at) ASC")
          .catch(() => []),
        db
          .from('users')
          .where('created_at', '>=', sixMonthsAgo)
          .select(
            db.raw("TO_CHAR(DATE_TRUNC('month', created_at), 'YYYY-MM') as month"),
            db.raw('COUNT(*) as total')
          )
          .groupByRaw("DATE_TRUNC('month', created_at)")
          .orderByRaw("DATE_TRUNC('month', created_at) ASC")
          .catch(() => []),
        Transaction.query()
          .preload('user', (u) => u.select('id', 'fullName', 'email', 'role'))
          .orderBy('createdAt', 'desc')
          .limit(8),
      ])

      let recentAuditLogs: any[] = []
      try {
        const logs = await AdminAuditLog.query()
          .preload('admin', (a) => a.select('id', 'fullName', 'email', 'adminRole'))
          .orderBy('createdAt', 'desc')
          .limit(6)
        recentAuditLogs = logs.map((l) => l.toJSON())
      } catch {
        recentAuditLogs = []
      }

      const roleCounts: Record<string, number> = {}
      let totalUsers = 0
      for (const row of usersByRoleRows) {
        const c = Number(row.total || 0)
        roleCounts[row.role] = c
        totalUsers += c
      }

      const propCounts: Record<string, number> = {}
      let totalProperties = 0
      for (const row of propertyStatusRows) {
        const c = Number(row.total || 0)
        propCounts[row.status] = c
        totalProperties += c
      }

      const prodCounts: Record<string, number> = {}
      let totalProducts = 0
      for (const row of productStatusRows) {
        const c = Number(row.total || 0)
        prodCounts[row.status] = c
        totalProducts += c
      }

      let escrowHeldAmount = 0
      let escrowNetPlatformRevenue = 0
      let disputedOrders = 0
      let activeEscrowOrders = 0
      for (const row of orderSummaryRows) {
        const count = Number(row.total || 0)
        const gross = Number(row.gross_amount || 0)
        const net = Number(row.net_fee || 0)
        if (['IN_ESCROW', 'DELIVERED', 'DISPUTED', 'WITHHELD'].includes(row.status)) {
          escrowHeldAmount += gross
          activeEscrowOrders += count
        }
        if (row.status === 'DISPUTED') {
          disputedOrders += count
        }
        if (row.status === 'RELEASED') {
          escrowNetPlatformRevenue += net
        }
      }

      const loanCounts: Record<string, number> = {}
      let totalLoans = 0
      for (const row of loanSummaryRows) {
        const c = Number(row.total || 0)
        loanCounts[row.loan_status] = c
        totalLoans += c
      }

      let openCoInvestments = 0
      let pendingCoInvestments = 0
      let coInvestmentRaised = 0
      for (const row of coInvestmentSummaryRow as any[]) {
        if (row.status === 'OPEN') openCoInvestments += Number(row.total || 0)
        if (row.status === 'PENDING_REVIEW') pendingCoInvestments += Number(row.total || 0)
        coInvestmentRaised += Number(row.raised || 0)
      }

      // Build normalized 6-month trend buckets
      const revenueMap = new Map<string, number>(
        (monthlyRevenueRows as any[]).map((r) => [String(r.month), Number(r.total || 0)])
      )
      const signupMap = new Map<string, number>(
        (monthlySignupRows as any[]).map((r) => [String(r.month), Number(r.total || 0)])
      )
      const monthlyTrends: Array<{ month: string; label: string; revenue: number; signups: number }> = []
      for (let i = 5; i >= 0; i--) {
        const dt = DateTime.now().minus({ months: i })
        const key = dt.toFormat('yyyy-MM')
        monthlyTrends.push({
          month: key,
          label: dt.toFormat('LLL yyyy'),
          revenue: revenueMap.get(key) || 0,
          signups: signupMap.get(key) || 0,
        })
      }

      const pendingProperties = propCounts.pending || 0
      const pendingProducts = prodCounts.pending || 0
      const pendingBuyerApprovals = Number(pendingBuyersRow?.total || 0)
      const pendingLoans = (loanCounts.pending || 0) + (loanCounts.approved || 0)
      const pendingInspections = Number(inspectionSummaryRow?.pending_approval || 0)
      const pendingWithdrawals = Number(pendingWithdrawalsRow?.total || 0)
      const pendingWithdrawalAmount = Number(pendingWithdrawalsRow?.total_amount || 0)
      const pendingInvoices = Number(pendingInvoicesRow?.with_proof || 0)
      const totalUnverifiedInvoices = Number(pendingInvoicesRow?.total || 0)

      return {
        kpis: {
          users: {
            total: totalUsers,
            activeSubscribers: Number(activeSubsRow?.total || 0),
            newLast30Days: Number(newUsers30dRow?.total || 0),
            byRole: roleCounts,
          },
          listings: {
            totalProperties,
            publishedProperties: propCounts.published || 0,
            pendingProperties,
            totalProducts,
            publishedProducts: prodCounts.published || 0,
            pendingProducts,
          },
          financials: {
            totalVerifiedVolume: Number(revenueSummaryRow?.total_volume || 0),
            volumeLast30Days: Number(revenue30dRow?.volume_30d || 0),
            subscriptionRevenue: Number(revenueSummaryRow?.subscription_revenue || 0),
            inspectionRevenue: Number(revenueSummaryRow?.inspection_revenue || 0),
            escrowNetPlatformRevenue,
            escrowHeldAmount,
            activeEscrowOrders,
          },
          loansAndInvestments: {
            totalLoans,
            pendingLoans: loanCounts.pending || 0,
            approvedAwaitingDisbursement: loanCounts.approved || 0,
            activeDisbursedLoans: (loanCounts.disbursed || 0) + (loanCounts.overdue || 0),
            overdueLoans: loanCounts.overdue || 0,
            openCoInvestments,
            pendingCoInvestments,
            coInvestmentRaised,
          },
        },
        needsAttention: {
          pendingProperties,
          pendingProducts,
          pendingBuyerApprovals,
          disputedOrders,
          pendingLoans,
          pendingInspections,
          pendingWithdrawals,
          pendingWithdrawalAmount,
          pendingInvoices,
          totalUnverifiedInvoices,
          pendingCoInvestments,
          totalActionItems:
            pendingProperties +
            pendingProducts +
            pendingBuyerApprovals +
            disputedOrders +
            pendingLoans +
            pendingInspections +
            pendingWithdrawals +
            pendingInvoices +
            pendingCoInvestments,
        },
        monthlyTrends,
        recentTransactions: recentTransactions.map((tx) => tx.toJSON()),
        recentAuditLogs,
        generatedAt: DateTime.now().toISO(),
      }
    }

    try {
      return await cache.getOrSet({
        key: 'admin:overview',
        ttl: '45s',
        factory: compute,
      })
    } catch {
      return await compute()
    }
  }
}
