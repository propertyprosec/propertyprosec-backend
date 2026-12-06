import { DateTime } from 'luxon'

export interface ILoanCalculation {
  loanAmount: number
  interestRate: number
  durationInMonths: number
  totalAmount: number
  monthlyPayment: number
  totalInterest: number
}

export interface ILoanRepaymentSchedule {
  month: number
  paymentAmount: number
  principalAmount: number
  interestAmount: number
  remainingBalance: number
  dueDate: DateTime
}

export function calculateLoanDetails(
  loanAmount: number,
  interestRate: number,
  durationInMonths: number
): ILoanCalculation {
  const safeDuration = Math.max(1, durationInMonths)
  const totalInterest = loanAmount * (interestRate / 100)
  const totalAmount = loanAmount + totalInterest
  const monthlyPayment = totalAmount / safeDuration

  return {
    loanAmount,
    interestRate,
    durationInMonths: safeDuration,
    totalAmount: Math.round(totalAmount * 100) / 100,
    monthlyPayment: Math.round(monthlyPayment * 100) / 100,
    totalInterest: Math.round(totalInterest * 100) / 100,
  }
}

export function generateRepaymentSchedule(
  loanAmount: number,
  interestRate: number,
  durationInMonths: number,
  startDate: DateTime = DateTime.now()
): ILoanRepaymentSchedule[] {
  const safeDuration = Math.max(1, durationInMonths)
  const loanDetails = calculateLoanDetails(loanAmount, interestRate, safeDuration)
  const monthlyPrincipal = loanAmount / safeDuration
  const monthlyInterest = loanDetails.totalInterest / safeDuration

  let remainingBalance = loanDetails.totalAmount
  const schedule: ILoanRepaymentSchedule[] = []

  for (let month = 1; month <= safeDuration; month++) {
    remainingBalance = Math.max(0, remainingBalance - loanDetails.monthlyPayment)

    schedule.push({
      month,
      paymentAmount: Math.round(loanDetails.monthlyPayment * 100) / 100,
      principalAmount: Math.round(monthlyPrincipal * 100) / 100,
      interestAmount: Math.round(monthlyInterest * 100) / 100,
      remainingBalance: Math.round(remainingBalance * 100) / 100,
      dueDate: startDate.plus({ months: month }),
    })
  }

  return schedule
}

/**
 * Calculate outstanding balance including penalties for overdue loans
 */
export function calculateOutstandingBalance(
  originalAmount: number,
  paidAmount: number,
  interestRate: number,
  durationInMonths: number,
  startDate: DateTime,
  penaltyRate: number = 2 // 2% per month penalty
): {
  outstandingPrincipal: number
  outstandingInterest: number
  penaltyAmount: number
  totalOutstanding: number
} {
  const loanDetails = calculateLoanDetails(originalAmount, interestRate, durationInMonths)
  const totalAmountDue = loanDetails.totalAmount
  const baseOutstanding = Math.max(0, totalAmountDue - paidAmount)

  // Calculate penalty for overdue payments based on original principal when loan is past due
  const currentDate = DateTime.now()
  const loanEndDate = startDate.plus({ months: durationInMonths })
  const overdueDays = Math.max(0, currentDate.diff(loanEndDate, 'days').days)
  const overdueMonths = Math.floor(overdueDays / 30)

  const accruedPenalty =
    overdueMonths > 0
      ? ((originalAmount * penaltyRate) / 100) * overdueMonths
      : 0

  const totalDueWithPenalty = totalAmountDue + accruedPenalty
  const totalOutstanding = Math.max(0, totalDueWithPenalty - paidAmount)
  const remainingPenalty = Math.max(0, totalOutstanding - baseOutstanding)

  // Estimate principal vs interest breakdown on the base outstanding amount
  const principalPortion = totalAmountDue > 0 ? originalAmount / totalAmountDue : 0
  const outstandingPrincipal = baseOutstanding * principalPortion
  const outstandingInterest = baseOutstanding * (1 - principalPortion)

  return {
    outstandingPrincipal: Math.round(outstandingPrincipal * 100) / 100,
    outstandingInterest: Math.round(outstandingInterest * 100) / 100,
    penaltyAmount: Math.round(remainingPenalty * 100) / 100,
    totalOutstanding: Math.round(totalOutstanding * 100) / 100,
  }
}

export function parseLoanDuration(duration: string): number {
  if (!duration) return 1
  const durationMap: Record<string, number> = {
    '1 month': 1,
    '3 months': 3,
    '6 months': 6,
    '12 months': 12,
  }
  if (durationMap[duration]) return durationMap[duration]
  const match = String(duration).match(/(\d+)/)
  if (match) {
    const parsed = Number(match[1])
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return 1
}
