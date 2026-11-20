import SubCategory from '#models/subcategory'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { v5 as uuidv5 } from 'uuid'
import CategorySeeder, { CATEGORY_IDS } from './Acategory_seeder.js'
import { UUID_NAMESPACES } from '../../app/constants/namespaces.js'

export default class extends BaseSeeder {
  async run() {
    // Ensure categories exist before seeding subcategories
    await new CategorySeeder(this.client).run()

    const subcategories = [
      // Rent subcategories
      {
        name: 'Apartments',
        categoryId: CATEGORY_IDS.RENT,
      },
      {
        name: 'Houses',
        categoryId: CATEGORY_IDS.RENT,
      },
      {
        name: 'Commercial Spaces',
        categoryId: CATEGORY_IDS.RENT,
      },

      // Sale subcategories
      {
        name: 'Apartments',
        categoryId: CATEGORY_IDS.SALE,
      },
      {
        name: 'Houses',
        categoryId: CATEGORY_IDS.SALE,
      },
      {
        name: 'Land',
        categoryId: CATEGORY_IDS.SALE,
      },

      // Shortlet subcategories
      {
        name: 'Vacation Homes',
        categoryId: CATEGORY_IDS.SHORTLET,
      },
      {
        name: 'Service Apartments',
        categoryId: CATEGORY_IDS.SHORTLET,
      },

      // Fashion subcategories
      {
        name: "Men's Clothing",
        categoryId: CATEGORY_IDS.FASHION,
      },
      {
        name: "Women's Clothing",
        categoryId: CATEGORY_IDS.FASHION,
      },
      {
        name: 'Shoes',
        categoryId: CATEGORY_IDS.FASHION,
      },

      // Home/Office subcategories
      {
        name: 'Kitchen Appliances',
        categoryId: CATEGORY_IDS.HOME_OFFICE,
      },
      {
        name: 'Office Equipment',
        categoryId: CATEGORY_IDS.HOME_OFFICE,
      },

      // Furniture subcategories
      {
        name: 'Living Room',
        categoryId: CATEGORY_IDS.FURNITURE,
      },
      {
        name: 'Bedroom',
        categoryId: CATEGORY_IDS.FURNITURE,
      },
      {
        name: 'Office Furniture',
        categoryId: CATEGORY_IDS.FURNITURE,
      },

      // Vehicles subcategories
      {
        name: 'Cars',
        categoryId: CATEGORY_IDS.VEHICLES,
      },
      {
        name: 'Motorcycles',
        categoryId: CATEGORY_IDS.VEHICLES,
      },
      {
        name: 'Auto Parts',
        categoryId: CATEGORY_IDS.VEHICLES,
      },

      // Electronics subcategories
      {
        name: 'TVs',
        categoryId: CATEGORY_IDS.ELECTRONICS,
      },
      {
        name: 'Audio Systems',
        categoryId: CATEGORY_IDS.ELECTRONICS,
      },

      // Construction subcategories
      {
        name: 'Building Materials',
        categoryId: CATEGORY_IDS.CONSTRUCTION,
      },
      {
        name: 'Tools',
        categoryId: CATEGORY_IDS.CONSTRUCTION,
      },

      // Machinery subcategories
      {
        name: 'Industrial',
        categoryId: CATEGORY_IDS.MACHINERY,
      },
      {
        name: 'Agricultural',
        categoryId: CATEGORY_IDS.MACHINERY,
      },

      // Health & Beauty subcategories
      {
        name: 'Skincare',
        categoryId: CATEGORY_IDS.HEALTH_BEAUTY,
      },
      {
        name: 'Makeup',
        categoryId: CATEGORY_IDS.HEALTH_BEAUTY,
      },

      // Services subcategories
      {
        name: 'Cleaning',
        categoryId: CATEGORY_IDS.SERVICES,
      },
      {
        name: 'Repairs',
        categoryId: CATEGORY_IDS.SERVICES,
      },

      // Agriculture/Food subcategories
      {
        name: 'Fresh Produce',
        categoryId: CATEGORY_IDS.AGRICULTURE,
      },
      {
        name: 'Livestock',
        categoryId: CATEGORY_IDS.AGRICULTURE,
      },

      // Medical Equipment subcategories
      {
        name: 'Diagnostic Equipment',
        categoryId: CATEGORY_IDS.MEDICAL,
      },
      {
        name: 'Patient Care',
        categoryId: CATEGORY_IDS.MEDICAL,
      },

      // Phones & Computers subcategories
      {
        name: 'Smartphones',
        categoryId: CATEGORY_IDS.PHONES_COMPUTERS,
      },
      {
        name: 'Laptops',
        categoryId: CATEGORY_IDS.PHONES_COMPUTERS,
      },

      // Books subcategories
      {
        name: 'Academic',
        categoryId: CATEGORY_IDS.BOOKS,
      },
      {
        name: 'Fiction',
        categoryId: CATEGORY_IDS.BOOKS,
      },

      // Children Items subcategories
      {
        name: 'Toys',
        categoryId: CATEGORY_IDS.CHILDREN,
      },
      {
        name: 'Clothing',
        categoryId: CATEGORY_IDS.CHILDREN,
      },

      // Sports & Art subcategories
      {
        name: 'Sports Equipment',
        categoryId: CATEGORY_IDS.SPORTS_ART,
      },
      {
        name: 'Art Supplies',
        categoryId: CATEGORY_IDS.SPORTS_ART,
      },

      // Other Products subcategories
      {
        name: 'Miscellaneous',
        categoryId: CATEGORY_IDS.OTHER,
      },
      {
        name: 'Other Items',
        categoryId: CATEGORY_IDS.OTHER,
      },
    ]

    for (const subcategory of subcategories) {
      const subcategorySeed = `${subcategory.name}-${subcategory.categoryId}`
      const subcategoryId = uuidv5(subcategorySeed, UUID_NAMESPACES.SUBCATEGORY)

      await SubCategory.updateOrCreate(
        { name: subcategory.name, categoryId: subcategory.categoryId },
        {
          id: subcategoryId,
          name: subcategory.name,
          status: 'active',
          categoryId: subcategory.categoryId,
        }
      )
    }
  }
}
