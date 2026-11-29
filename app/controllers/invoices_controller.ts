import type { HttpContext } from '@adonisjs/core/http'
import Invoice from '#models/invoice'
import { getErrorObject } from '#helpers/error'
import pdf from '#services/pdf'
import User from '#models/user'

export default class InvoicesController {
  async getInvoice({ auth, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user! as User
      const { invoiceId } = request.params()

      if (!invoiceId) {
        return response.badRequest({
          success: false,
          message: 'Invoice ID is required',
        })
      }

      const invoice = await Invoice.query()
        .where('id', invoiceId)
        .where('user_id', user.id)
        .first()

      if (!invoice) {
        return response.notFound({
          success: false,
          message: 'Invoice not found or access denied',
        })
      }

      const pdfBuffer = await pdf.generatePDF({
        type: 'transfer-invoice',
        data: {
          invoice: invoice,
        },
        user,
      })

      const responseData = {
        ...invoice.serialize(),
        pdfUrl: `data:application/pdf;base64,${Buffer.from(pdfBuffer).toString('base64')}`,
      }

      return response.ok({
        success: true,
        message: 'Invoice retrieved successfully',
        data: responseData,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async uploadProof({ auth, params, request, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      const { invoiceId } = params

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        String(invoiceId || '')
      )
      if (!isUuid) {
        return response.badRequest({
          success: false,
          message: 'Invalid invoice ID',
        })
      }

      const invoice = await Invoice.query().where('id', invoiceId).where('userId', user.id).first()
      if (!invoice) {
        return response.badRequest({
          success: false,
          message: 'Invoice not found',
        })
      }

      const proofUrl = request.input('proofUrl') || 'uploaded-proof'
      const currentMeta = invoice.meta ? JSON.parse(invoice.meta) : {}
      invoice.meta = JSON.stringify({ ...currentMeta, proofUrl, proofSubmittedAt: new Date().toISOString() })
      await invoice.save()

      return response.ok({
        success: true,
        message: 'Proof of payment uploaded successfully',
        data: invoice,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }

  async approveInvoice({ auth, params, response }: HttpContext) {
    try {
      await auth.authenticate()
      const user = auth.user!
      if (user.role !== 'admin') {
        return response.forbidden({
          success: false,
          message: 'Only administrators can approve invoices',
        })
      }

      const { invoiceId } = params
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        String(invoiceId || '')
      )
      if (!isUuid) {
        return response.badRequest({
          success: false,
          message: 'Invalid invoice ID',
        })
      }

      const invoice = await Invoice.find(invoiceId)
      if (!invoice) {
        return response.badRequest({
          success: false,
          message: 'Invoice not found',
        })
      }

      invoice.isVerified = true
      invoice.verifiedBy = user.id
      invoice.verifiedAt = new Date().toISOString()
      await invoice.save()

      return response.ok({
        success: true,
        message: 'Invoice approved successfully',
        data: invoice,
      })
    } catch (error) {
      return response.badRequest(getErrorObject(error))
    }
  }
}
