/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from './kernel.js'

const AuthController = () => import('#controllers/auth')
const UsersController = () => import('#controllers/users_controller')
const SocialAuthController = () => import('#controllers/social_auths_controller')
const CountriesController = () => import('#controllers/countries_controller')
const PropertiesController = () => import('#controllers/properties_controller')
const CategoriesController = () => import('#controllers/categories_controller')
const PaymentsController = () => import('#controllers/payments_controller')
const PlansContoller = () => import('#controllers/plans_controller')
const TransactionsController = () => import('#controllers/transactions_controller')
const StatesController = () => import('#controllers/states_controller')
const LoansController = () => import('#controllers/loan_controller')
const ProductsController = () => import('#controllers/products_controller')
const AffiliatesController = () => import('#controllers/affiliates_controller')
const CitiesController = () => import('#controllers/cities_controller')
const SubscriptionsController = () => import('#controllers/subscriptions_controller')
const AdminController = () => import('#controllers/admin_controller')
const AdminOperationsController = () => import('#controllers/admin_operations_controller')
const AdminLocationsController = () => import('#controllers/admin_locations_controller')
const PlatformSettingsController = () => import('#controllers/platform_settings_controller')
const InvoicesController = () => import('#controllers/invoices_controller')
const SettingsController = () => import('#controllers/settings_controller')
const InspectionDetailsController = () => import('#controllers/inspection_details_controller')
const ContactController = () => import('#controllers/contact_controller')
const NewsletterController = () => import('#controllers/newsletter_controller')
const OrdersController = () => import('#controllers/orders_controller')
const CoInvestmentsController = () => import('#controllers/co_investments_controller')

router.get('/', async () => {
  return {
    hello: 'world',
  }
})

router
  .group(() => {
    router
      .group(() => {
        router.post('/login', [AuthController, 'login'])
        router.post('/register', [AuthController, 'register'])
        router.post('/verify-otp', [AuthController, 'verifyOtp'])
        router.post('/resend-otp', [AuthController, 'resendOtp'])
        router.post('/forgot-password', [AuthController, 'forgotPassword'])
        router.post('/reset-password', [AuthController, 'resetPassword'])
        router.get('/google/callback', [SocialAuthController, 'googleCallback'])
        router.post('/complete-registration', [AuthController, 'completeRegistration'])
        router.get('/logout', [AuthController, 'logout'])
      })
      .prefix('auth')

    router.get('/config/public', [PlatformSettingsController, 'publicConfig'])

    router
      .group(() => {
        router.get('/overview', [AdminOperationsController, 'overview'])
        router.get('/audit-logs', [AdminOperationsController, 'auditLogs'])

        // Platform Settings
        router.get('/platform-settings', [PlatformSettingsController, 'adminShow'])
        router.patch('/platform-settings/:section', [PlatformSettingsController, 'adminUpdate'])

        // Custom States & Cities
        router.get('/locations', [AdminLocationsController, 'index'])
        router.post('/states', [AdminLocationsController, 'storeState'])
        router.patch('/states/:id', [AdminLocationsController, 'updateState'])
        router.delete('/states/:id', [AdminLocationsController, 'destroyState'])
        router.post('/cities', [AdminLocationsController, 'storeCity'])
        router.patch('/cities/:id', [AdminLocationsController, 'updateCity'])
        router.delete('/cities/:id', [AdminLocationsController, 'destroyCity'])

        // Subscription Plans & Manual Grants
        router.get('/plans', [PlansContoller, 'adminIndex'])
        router.post('/plans', [PlansContoller, 'store'])
        router.patch('/plans/:id', [PlansContoller, 'update'])
        router.delete('/plans/:id', [PlansContoller, 'destroy'])
        router.post('/users/:userId/subscription', [PlansContoller, 'grantUserSubscription'])

        // Categories & Subcategories
        router.get('/categories', [CategoriesController, 'adminIndex'])
        router.post('/categories', [CategoriesController, 'store'])
        router.patch('/categories/:id', [CategoriesController, 'update'])
        router.delete('/categories/:id', [CategoriesController, 'destroy'])
        router.post('/categories/:categoryId/subcategories', [
          CategoriesController,
          'storeSubcategory',
        ])
        router.post('/subcategories', [CategoriesController, 'storeSubcategory'])
        router.patch('/subcategories/:id', [CategoriesController, 'updateSubcategory'])
        router.delete('/subcategories/:id', [CategoriesController, 'destroySubcategory'])

        // Merchandising & Pricing Overrides
        router.patch('/properties/:id/merchandising', [
          AdminOperationsController,
          'updatePropertyMerchandising',
        ])
        router.patch('/products/:id/merchandising', [
          AdminOperationsController,
          'updateProductMerchandising',
        ])

        // Operational Queues: Withdrawals, Invoices, Co-Investments, Admin Roles
        router.get('/withdrawals', [AdminOperationsController, 'listWithdrawals'])
        router.patch('/withdrawals/:id/approve', [AdminOperationsController, 'approveWithdrawal'])
        router.patch('/withdrawals/:id/reject', [AdminOperationsController, 'rejectWithdrawal'])
        router.get('/invoices', [AdminOperationsController, 'listInvoices'])
        router.get('/co-investments', [AdminOperationsController, 'listCoInvestments'])
        router.patch('/co-investments/:id/status', [
          AdminOperationsController,
          'updateCoInvestmentStatus',
        ])
        router.patch('/users/:userId/role', [AdminOperationsController, 'updateAdminRole'])

        router.get('/users', [AdminController, 'fetchAllUsers'])
        router.get('/properties', [AdminController, 'fetchProperties'])
        router.get('/products', [AdminController, 'fetchProducts'])
        router.get('/property-purchases', [AdminController, 'fetchPropertyPurchases'])
        router.get('/properties/:propertyId/purchases', [AdminController, 'fetchPropertyPurchases'])
        router.patch('/property-purchases/:purchaseId/status', [
          AdminController,
          'updatePropertyPurchaseStatus',
        ])
        router.get('/users/:userId/properties', [AdminController, 'fetchUserProperties'])
        router.patch('/users/:userId/properties/:propertyId', [
          AdminController,
          'updateUserProperty',
        ])
        router.get('/affiliates/:affiliateId/properties', [
          AdminController,
          'fetchAffiliateProperties',
        ])
        router.get('/buyers/:buyerId/inspected-properties', [
          AdminController,
          'fetchBuyerInspectedProperties',
        ])
        router.get('/buyers/:buyerId/purchased-properties', [
          AdminController,
          'fetchBuyerPurchasedProperties',
        ])
        router.post('/properties', [PropertiesController, 'store'])
        router.post('/impersonate/:userId', [AdminController, 'impersonateUser'])
      })
      .prefix('admin')

    router
      .group(() => {
        router.get('/me', [UsersController, 'me'])
        router.get('/me/wallet', [AffiliatesController, 'getMyWallet'])
        router.patch('/update-profile', [UsersController, 'updateProfile'])
        router.patch('/admin/:userId', [UsersController, 'adminUpdateUser'])
        router.delete('/delete-file/:id', [UsersController, 'deleteFile'])
        router.post('/request-change-otp', [UsersController, 'requestChangeOtp'])
        router.get('/:id', [UsersController, 'showAUser'])
        router.post('/buyer/approve/:userId', [AdminController, 'approveBuyerUser'])
        router.post('/buyer/reject/:userId', [AdminController, 'rejectBuyerUser'])
        router.delete('/:userId', [AdminController, 'deleteUser'])
        router.get('/me/purchased-properties', [UsersController, 'getMyPurchasedProperties'])
        router.get('/me/inspected-properties', [UsersController, 'getMyInspectedProperties'])
      })
      .prefix('users')

    router
      .group(() => {
        router.get('/:id/states', [CountriesController, 'states'])
        router.get('/:id', [CountriesController, 'show'])
        router.get('/', [CountriesController, 'index'])
      })
      .prefix('countries')

    router
      .group(() => {
        // router.get('/:id', [StatesController, 'show'])
        router.get('/', [StatesController, 'index'])
        router.get('/cities/:id', [CitiesController, 'getCitiesByCountry'])
      })
      .prefix('states')

    router
      .group(() => {
        router.get('/me', [PropertiesController, 'myProperties'])
        router.get('/:id', [PropertiesController, 'show'])
        router.get('/', [PropertiesController, 'index'])
        router.delete('/:id', [PropertiesController, 'destroy'])
        router.post('/', [PropertiesController, 'store'])
        router.patch('/status/admin/:id', [PropertiesController, 'updatePropertyStatus'])
        router.patch('/:id', [PropertiesController, 'update'])
      })
      .prefix('properties')

    router
      .group(() => {
        router.get('/me', [ProductsController, 'myProducts'])
        router.get('/:id', [ProductsController, 'show'])
        router.get('/', [ProductsController, 'index'])
        router.post('/', [ProductsController, 'store'])
        router.patch('/status/admin/:id', [ProductsController, 'updateProductStatus'])
        router.patch('/:id', [ProductsController, 'update'])
        router.delete('/:id', [ProductsController, 'destroy'])
      })
      .prefix('products')

    router
      .group(() => {
        router.get('/myshop', [AffiliatesController, 'myShop'])
        router.get('/property/:propertyId', [AffiliatesController, 'isPropertyInShop'])
        router.get('/product/:productId', [AffiliatesController, 'isProductInShop'])
        router.get('/stats', [AffiliatesController, 'commisionSummary'])
        router.get('/sales', [AffiliatesController, 'mySales'])
        router.post('/add-to-shop', [AffiliatesController, 'saveToShop'])
        router.post('/remove-from-shop', [AffiliatesController, 'removeFromShop'])
        router.delete('/remove-from-shop', [AffiliatesController, 'removeFromShop'])
        router.post('/withdraw', [AffiliatesController, 'requestWithdrawal'])
      })
      .prefix('affiliates')

    router
      .group(() => {
        router.get('/', [CategoriesController, 'index'])
      })
      .prefix('categories')

    router
      .group(() => {
        router.post('/init', [PaymentsController, 'initializeSubscriptionPayment'])
        router.post('/authorization-url', [PaymentsController, 'getAuthorizationUrl'])
        router.post('/verify-transaction', [TransactionsController, 'verifyTransaction'])
      })
      .use(middleware.auth())
      .prefix('payment')

    router
      .group(() => {
        router.get('/:invoiceId', [InvoicesController, 'getInvoice'])
        router.post('/:invoiceId/proof', [InvoicesController, 'uploadProof'])
        router.patch('/:invoiceId/approve', [InvoicesController, 'approveInvoice'])
      })
      .use(middleware.auth())
      .prefix('invoices')

    router.get('/subscribed-users', [SubscriptionsController, 'fetchSubscribedUsers']).use(middleware.auth())
    router.get('/wallets', [AffiliatesController, 'getMyWallet']).use(middleware.auth())
    router.get('/wallets/me', [AffiliatesController, 'getMyWallet']).use(middleware.auth())
    router.post('/payment/webhook', [TransactionsController, 'webhook'])
    router.post('/payments/webhook', [TransactionsController, 'webhook'])
    router.post('/transactions/webhook', [TransactionsController, 'webhook'])
    router.post('/webhooks/paystack', [TransactionsController, 'webhook'])

    router
      .group(() => {
        router.get('/subscribed-users', [SubscriptionsController, 'fetchSubscribedUsers'])
        router.get('/:id', [SubscriptionsController, 'getSubscriptionDetails'])
        router.get('/', [SubscriptionsController, 'index'])
      })
      .use(middleware.auth())
      .prefix('subscriptions')

    router
      .group(() => {
        router.get('/', [PlansContoller, 'index'])
        router.get('/:id', [PlansContoller, 'show'])
        router.patch('/:id', [PlansContoller, 'update'])
      })
      .use(middleware.auth())
      .prefix('plans')

    router
      .group(() => {
        router.get('/', [TransactionsController, 'index'])
        router.post('/', [TransactionsController, 'verifyTransaction'])
        router.get('/:reference', [TransactionsController, 'show'])
        router.post('/initialize', [TransactionsController, 'initializeTransaction'])
        router.post('/verify', [TransactionsController, 'verifyTransaction'])
      })

      .use(middleware.auth())
      .prefix('transactions')

    router
      .group(() => {
        router.get('/request/ongoing', [LoansController, 'getOngoingLoanRequest'])
        router.delete('/request/ongoing', [LoansController, 'discardOngoingLoanRequest'])
        router.post('/request', [LoansController, 'processLoanStep'])
        router.get('/me', [LoansController, 'getUserLoans'])
        router.get('/loan-requests', [LoansController, 'fetchedLoanRequests'])
        router.get('/loan-stats', [LoansController, 'loanStats'])
        router.get('/:id', [LoansController, 'getLoanById'])
        router.patch('/:id/approve', [LoansController, 'approveLoan'])
        router.patch('/:id/reject', [LoansController, 'rejectLoan'])
        router.patch('/:id/disburse', [LoansController, 'disburseLoan'])

        // Loan repayment routes
        router.get('/:id/repayment-details', [LoansController, 'getLoanRepaymentDetails'])
        router.get('/repayments/me', [LoansController, 'getUserLoanRepayments'])
      })
      .use(middleware.auth())
      .prefix('loans')

    router
      .group(() => {
        router.get('/', [SettingsController, 'show'])
        router.patch('/', [SettingsController, 'update'])
      })
      .prefix('settings')

    router.post('/contact', [ContactController, 'send'])
  router.post('/newsletter/subscribe', [NewsletterController, 'subscribe'])

    router
      .group(() => {
        router.get('/', [OrdersController, 'index'])
        router.get('/:id', [OrdersController, 'show'])
        router.patch('/:id/delivered', [OrdersController, 'markDelivered'])
        router.patch('/:id/feedback', [OrdersController, 'feedback'])
        router.patch('/:id/admin/pay', [OrdersController, 'adminPay'])
        router.patch('/:id/admin/withhold', [OrdersController, 'adminWithhold'])
        router.patch('/:id/admin/refund', [OrdersController, 'adminRefund'])
      })
      .use(middleware.auth())
      .prefix('orders')

    router
      .group(() => {
        router.get('/', [CoInvestmentsController, 'index'])
        router.get('/me', [CoInvestmentsController, 'myInvestments']).use(middleware.auth())
        router.get('/:id', [CoInvestmentsController, 'show'])
        router.post('/', [CoInvestmentsController, 'store']).use(middleware.auth())
        router.post('/:id/invest', [CoInvestmentsController, 'invest']).use(middleware.auth())
      })
      .prefix('co-investments')

    router
      .group(() => {
        router.get('/', [InspectionDetailsController, 'index'])
        router.get('/:id', [InspectionDetailsController, 'show'])
        router.post('/', [InspectionDetailsController, 'store'])
        router.patch('/:id/approval', [InspectionDetailsController, 'updateApprovalStatus'])
        router.patch('/:id/status', [InspectionDetailsController, 'updateInspectionStatus'])
      })
      .use(middleware.auth())
      .prefix('inspections')
  })
  .prefix('api/v1')
// .use(middleware.rateLimit(['100', '900']))
