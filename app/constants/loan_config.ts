/**
 * Central reversible configuration for the loan application flow.
 *
 * To revert to the original 6-step landlord-disbursement flow:
 * 1. Set `simplifiedMode` to `false`
 * 2. Set `disbursementTarget` to `'landlord'`
 * 3. Restore commented legacy rules marked with `// [REVERT_LEGACY_LOAN_FIELD]` in `app/validators/loan.ts`
 */
export const LOAN_FLOW_CONFIG = {
  /** When true, only Step 1 (Loan & Reason), Step 2 (Bank, Income & ID), and Step 6 (Guarantor & Finalize) are required. */
  simplifiedMode: true,

  /** Controls whether approved loans are intended for the applicant's bank account or the landlord's account. */
  disbursementTarget: 'applicant' as 'applicant' | 'landlord',

  /** Active loan amount tiers (₦10,000 – ₦200,000). */
  allowedAmounts: [
    // [REVERT_LEGACY_LOAN_FIELD] Legacy micro-tiers kept commented for easy revert:
    // '1000',
    // '5000',
    '10000',
    '20000',
    '30000',
    '40000',
    '50000',
    '75000',
    '100000',
    '150000',
    '200000',
  ] as const,

  interestRatePercent: 10,
} as const
