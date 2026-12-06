import { ACCEPTED_IMAGE_TYPES } from '#constants/general'
import { LOAN_FLOW_CONFIG } from '#constants/loan_config'
import vine from '@vinejs/vine'

// Common validation rules
const phoneNumberRule = vine.string().mobile()
const emailRule = vine.string().email()
const addressRule = vine.string().minLength(5)
const nameRule = vine.string().minLength(2)

// Step 1: Personal & Loan Information Validator
export const personalInfoValidator = vine.compile(
  vine.object({
    fullName: nameRule.nullable().optional(),
    email: emailRule.nullable().optional(),
    phoneNumber: phoneNumberRule.nullable().optional(),
    homeAddress: addressRule.nullable().optional(),
    reasonForLoanRequest: vine.string().trim().minLength(10).maxLength(255).nullable().optional(),

    // [REVERT_LEGACY_LOAN_FIELD] Unrecommended personal fields relaxed to optional:
    // stateOfOrigin: nameRule,
    // nationality: nameRule,
    // religion: vine.enum(['Christian', 'Muslim', 'Traditional', 'Other']),
    // nextOfKinName: nameRule,
    stateOfOrigin: nameRule.nullable().optional(),
    nationality: vine.string().trim().minLength(1).nullable().optional(),
    religion: vine.enum(['Christian', 'Muslim', 'Traditional', 'Other']).nullable().optional(),
    nextOfKinName: nameRule.nullable().optional(),

    // [REVERT_LEGACY_LOAN_FIELD] Legacy amount enum:
    // amount: vine.enum(['1000', '5000', '10000', '20000', '30000', '40000', '50000', '100000']),
    amount: vine.enum([...LOAN_FLOW_CONFIG.allowedAmounts]),
    duration: vine.enum(['1 month', '3 months', '6 months', '12 months']),

    // [REVERT_LEGACY_LOAN_FIELD] Legacy required personalImages:
    // personalImages: vine.array(
    //   vine.file({
    //     size: '5mb',
    //     extnames: [...ACCEPTED_IMAGE_TYPES],
    //   })
    // ),
    personalImages: vine
      .array(
        vine.file({
          size: '5mb',
          extnames: [...ACCEPTED_IMAGE_TYPES],
        })
      )
      .optional(),
  })
)

// Step 2: Bank, Income & Identity Information Validator
export const bankInfoValidator = vine.compile(
  vine.object({
    averageSalary: vine.string().minLength(1),
    bankName: nameRule,
    salaryAccountNumber: vine.string().trim().minLength(10).maxLength(10),
    bvn: vine.string().trim().minLength(11).maxLength(11),

    // [REVERT_LEGACY_LOAN_FIELD] NIN relaxed to optional (BVN alone suffices in simplified flow):
    // nin: vine.string().minLength(11),
    nin: vine.string().trim().minLength(11).maxLength(11).nullable().optional(),

    // Embedded employment fields captured on Step 2 when simplifiedMode is enabled
    employerName: nameRule.nullable().optional(),
    positionInOffice: nameRule.nullable().optional(),
    officeName: nameRule.nullable().optional(),
    officeContact: phoneNumberRule.nullable().optional(),
    officeAddress: addressRule.nullable().optional(),

    // Optional when updating draft that already has a saved bank_statement file
    bankStatement: vine
      .array(
        vine.file({
          size: '5mb',
          extnames: [...ACCEPTED_IMAGE_TYPES, 'pdf'],
        })
      )
      .optional(),
  })
)

// Step 3: Office Information Validator (preserved for legacy revertability)
export const officeInfoValidator = vine.compile(
  vine.object({
    officeName: nameRule,
    employerName: nameRule,
    positionInOffice: nameRule,
    officeContact: phoneNumberRule,
    officeAddress: addressRule,
  })
)

// Step 4: Loan Details Validator (preserved for legacy revertability)
export const loanDetailsValidator = vine.compile(
  vine.object({
    noOfRooms: vine.number().min(1),
    noOfYears: vine.number().min(0),
    reasonForLoanRequest: vine.string().minLength(10).maxLength(255),
    files: vine.array(
      vine.file({
        size: '5mb',
        extnames: [...ACCEPTED_IMAGE_TYPES],
      })
    ),
  })
)

// Step 5: Landlord Information Validator (preserved for landlord disbursement revertability)
export const landlordInfoValidator = vine.compile(
  vine.object({
    landlordName: nameRule,
    landlordBankName: nameRule,
    landlordAccountNumber: vine.string().minLength(10),
    landlordAddress: addressRule,
    landlordPhoneNumber: phoneNumberRule,
  })
)

// Step 6: Guarantor Information Validator
export const guarantorInfoValidator = vine.compile(
  vine.object({
    guarantorName: nameRule,
    guarantorPhoneNumber: phoneNumberRule,

    // [REVERT_LEGACY_LOAN_FIELD] Unrecommended guarantor fields relaxed to optional:
    // guarantorEmail: emailRule,
    // guarantorHomeAddress: addressRule,
    // guarantorOfficeAddress: addressRule,
    guarantorEmail: emailRule.nullable().optional(),
    guarantorHomeAddress: addressRule.nullable().optional(),
    guarantorOfficeAddress: addressRule.nullable().optional(),
  })
)
