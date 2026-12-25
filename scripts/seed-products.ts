import type { RowDataPacket } from "mysql2/promise";
import { connect } from "./db-connection";
import { randomUUID } from "crypto";

type Category = "Food" | "Beverages" | "Cleaning" | "Personal Care" | "Snacks" | "Household" | "Other";

interface DemoProduct {
  name: string;
  category: Category;
  sku: string;
  unit: string;
  /** Sold by weight or volume. */
  allow_fraction?: boolean;
  buy_price: number;
  sell_price: number;
  stock: number;
  min_stock: number;
  supplier: string;
  expiry_date: string;
}

const DEMO_PRODUCTS: DemoProduct[] = [
  // Food & Grains (8 items)
  {
    name: "Loose Miniket Rice",
    category: "Food",
    sku: "PRD-FD-190",
    unit: "kg",
    allow_fraction: true,
    buy_price: 68.0,
    sell_price: 76.0,
    stock: 120.5,
    min_stock: 25,
    supplier: "Karwan Bazar Rice Store",
    expiry_date: "2027-10-31",
  },
  {
    name: "Loose Soybean Oil",
    category: "Food",
    sku: "PRD-FD-191",
    unit: "liter",
    allow_fraction: true,
    buy_price: 158.0,
    sell_price: 172.0,
    stock: 48.75,
    min_stock: 10,
    supplier: "Karwan Bazar Rice Store",
    expiry_date: "2027-08-31",
  },
  {
    name: "Aarong Premium Miniket Rice (5kg)",
    category: "Food",
    sku: "PRD-FOOD-101",
    unit: "bag",
    buy_price: 360.0,
    sell_price: 410.0,
    stock: 45,
    min_stock: 10,
    supplier: "BRAC Aarong Agro",
    expiry_date: "2027-06-30",
  },
  {
    name: "Teer Fortified Soyabean Oil (5L)",
    category: "Food",
    sku: "PRD-FOOD-102",
    unit: "bottle",
    buy_price: 780.0,
    sell_price: 840.0,
    stock: 30,
    min_stock: 8,
    supplier: "City Group",
    expiry_date: "2027-08-15",
  },
  {
    name: "Radhuni Turmeric Powder (200g)",
    category: "Food",
    sku: "PRD-FOOD-103",
    unit: "pcs",
    buy_price: 65.0,
    sell_price: 80.0,
    stock: 60,
    min_stock: 15,
    supplier: "Square Consumer Products",
    expiry_date: "2027-12-01",
  },
  {
    name: "Fresh Refined Sugar (1kg)",
    category: "Food",
    sku: "PRD-FOOD-104",
    unit: "packet",
    buy_price: 125.0,
    sell_price: 140.0,
    stock: 50,
    min_stock: 12,
    supplier: "Meghna Group of Industries",
    expiry_date: "2028-01-01",
  },
  {
    name: "Pran Pure Mustard Oil (500ml)",
    category: "Food",
    sku: "PRD-FOOD-105",
    unit: "bottle",
    buy_price: 145.0,
    sell_price: 170.0,
    stock: 25,
    min_stock: 6,
    supplier: "PRAN Foods Ltd",
    expiry_date: "2027-09-20",
  },
  {
    name: "ACI Pure Iodized Salt (1kg)",
    category: "Food",
    sku: "PRD-FOOD-106",
    unit: "packet",
    buy_price: 35.0,
    sell_price: 42.0,
    stock: 80,
    min_stock: 20,
    supplier: "ACI Foods Ltd",
    expiry_date: "2028-06-30",
  },

  // Beverages & Dairy (6 items)
  {
    name: "Coca-Cola Original (1.25L)",
    category: "Beverages",
    sku: "PRD-BEV-201",
    unit: "bottle",
    buy_price: 75.0,
    sell_price: 90.0,
    stock: 40,
    min_stock: 10,
    supplier: "Abdul Monem Beverages",
    expiry_date: "2027-04-15",
  },
  {
    name: "Nescafe Classic Instant Coffee (100g Jar)",
    category: "Beverages",
    sku: "PRD-BEV-202",
    unit: "jar",
    buy_price: 360.0,
    sell_price: 420.0,
    stock: 18,
    min_stock: 5,
    supplier: "Nestle Bangladesh",
    expiry_date: "2027-11-30",
  },
  {
    name: "Taaza Black Tea (400g)",
    category: "Beverages",
    sku: "PRD-BEV-203",
    unit: "box",
    buy_price: 190.0,
    sell_price: 230.0,
    stock: 35,
    min_stock: 8,
    supplier: "Unilever Bangladesh",
    expiry_date: "2028-02-28",
  },
  {
    name: "Dano Daily Pushti Milk Powder (500g)",
    category: "Beverages",
    sku: "PRD-BEV-204",
    unit: "pack",
    buy_price: 380.0,
    sell_price: 430.0,
    stock: 22,
    min_stock: 6,
    supplier: "Arla Foods Bangladesh",
    expiry_date: "2027-10-10",
  },
  {
    name: "Mojo Carbonated Soft Drink (500ml)",
    category: "Beverages",
    sku: "PRD-BEV-205",
    unit: "bottle",
    buy_price: 28.0,
    sell_price: 35.0,
    stock: 60,
    min_stock: 15,
    supplier: "Akij Food & Beverage Ltd",
    expiry_date: "2027-05-30",
  },
  {
    name: "Sprite Lemon-Lime Drink (1L)",
    category: "Beverages",
    sku: "PRD-BEV-206",
    unit: "bottle",
    buy_price: 65.0,
    sell_price: 80.0,
    stock: 30,
    min_stock: 8,
    supplier: "Abdul Monem Beverages",
    expiry_date: "2027-06-15",
  },

  // Snacks & Confectionery (6 items)
  {
    name: "Bombay Sweets Potato Crackers (25g)",
    category: "Snacks",
    sku: "PRD-SNK-301",
    unit: "pcs",
    buy_price: 16.0,
    sell_price: 20.0,
    stock: 90,
    min_stock: 20,
    supplier: "Bombay Sweets & Co",
    expiry_date: "2027-03-31",
  },
  {
    name: "Ruchi Hot Chanachur (350g)",
    category: "Snacks",
    sku: "PRD-SNK-302",
    unit: "packet",
    buy_price: 75.0,
    sell_price: 90.0,
    stock: 45,
    min_stock: 10,
    supplier: "Square Consumer Products",
    expiry_date: "2027-07-20",
  },
  {
    name: "Oreo Original Sandwich Cookies (120g)",
    category: "Snacks",
    sku: "PRD-SNK-303",
    unit: "pack",
    buy_price: 45.0,
    sell_price: 60.0,
    stock: 55,
    min_stock: 15,
    supplier: "Mondelez International",
    expiry_date: "2027-09-15",
  },
  {
    name: "Lexus Vegetable Crackers (250g)",
    category: "Snacks",
    sku: "PRD-SNK-304",
    unit: "packet",
    buy_price: 95.0,
    sell_price: 120.0,
    stock: 32,
    min_stock: 8,
    supplier: "Olympic Industries",
    expiry_date: "2027-08-31",
  },
  {
    name: "Sun Chips Sour Cream & Onion (40g)",
    category: "Snacks",
    sku: "PRD-SNK-305",
    unit: "pcs",
    buy_price: 28.0,
    sell_price: 35.0,
    stock: 40,
    min_stock: 10,
    supplier: "PRAN Foods Ltd",
    expiry_date: "2027-04-30",
  },
  {
    name: "Maggi 2-Minute Masala Noodles (8 Pack)",
    category: "Snacks",
    sku: "PRD-SNK-306",
    unit: "family-pack",
    buy_price: 160.0,
    sell_price: 190.0,
    stock: 28,
    min_stock: 6,
    supplier: "Nestle Bangladesh",
    expiry_date: "2027-11-15",
  },

  // Personal Care (4 items)
  {
    name: "Dettol Original Germ Protection Soap (75g)",
    category: "Personal Care",
    sku: "PRD-PC-401",
    unit: "bar",
    buy_price: 52.0,
    sell_price: 65.0,
    stock: 75,
    min_stock: 15,
    supplier: "Reckitt Benckiser",
    expiry_date: "2028-05-30",
  },
  {
    name: "Head & Shoulders Anti-Dandruff Shampoo (180ml)",
    category: "Personal Care",
    sku: "PRD-PC-402",
    unit: "bottle",
    buy_price: 240.0,
    sell_price: 285.0,
    stock: 20,
    min_stock: 5,
    supplier: "Procter & Gamble",
    expiry_date: "2028-03-31",
  },
  {
    name: "CloseUp Deep Action Red Hot Toothpaste (140g)",
    category: "Personal Care",
    sku: "PRD-PC-403",
    unit: "tube",
    buy_price: 110.0,
    sell_price: 135.0,
    stock: 40,
    min_stock: 10,
    supplier: "Unilever Bangladesh",
    expiry_date: "2028-07-31",
  },
  {
    name: "Nivea Men Cool Kick Deodorant Spray (150ml)",
    category: "Personal Care",
    sku: "PRD-PC-404",
    unit: "can",
    buy_price: 320.0,
    sell_price: 380.0,
    stock: 15,
    min_stock: 4,
    supplier: "Beiersdorf",
    expiry_date: "2028-09-30",
  },

  // Cleaning & Household (4 items)
  {
    name: "Vim Dishwash Liquid (500ml Bottle)",
    category: "Cleaning",
    sku: "PRD-CLN-501",
    unit: "bottle",
    buy_price: 115.0,
    sell_price: 140.0,
    stock: 35,
    min_stock: 8,
    supplier: "Unilever Bangladesh",
    expiry_date: "2028-06-30",
  },
  {
    name: "Harpic Power Plus Toilet Cleaner (750ml)",
    category: "Cleaning",
    sku: "PRD-CLN-502",
    unit: "bottle",
    buy_price: 155.0,
    sell_price: 185.0,
    stock: 28,
    min_stock: 6,
    supplier: "Reckitt Benckiser",
    expiry_date: "2028-04-30",
  },
  {
    name: "Wheel 2-in-1 Washing Powder (1kg)",
    category: "Cleaning",
    sku: "PRD-CLN-503",
    unit: "packet",
    buy_price: 130.0,
    sell_price: 150.0,
    stock: 45,
    min_stock: 10,
    supplier: "Unilever Bangladesh",
    expiry_date: "2028-10-31",
  },
  {
    name: "Parachute 100% Pure Coconut Hair Oil (200ml)",
    category: "Household",
    sku: "PRD-HH-601",
    unit: "bottle",
    buy_price: 155.0,
    sell_price: 180.0,
    stock: 38,
    min_stock: 8,
    supplier: "Marico Bangladesh",
    expiry_date: "2028-08-31",
  },

  // Other Retail Essentials (4 items)
  {
    name: "Bashundhara Facial Tissue Box (150x2 Ply)",
    category: "Household",
    sku: "PRD-HH-602",
    unit: "box",
    buy_price: 65.0,
    sell_price: 80.0,
    stock: 50,
    min_stock: 12,
    supplier: "Bashundhara Paper Mills",
    expiry_date: "2029-01-01",
  },
  {
    name: "Mortein Fast Knockdown Mosquito Spray (400ml)",
    category: "Household",
    sku: "PRD-HH-603",
    unit: "can",
    buy_price: 310.0,
    sell_price: 360.0,
    stock: 16,
    min_stock: 4,
    supplier: "Reckitt Benckiser",
    expiry_date: "2028-02-28",
  },
  {
    name: "Duracell AA Alkaline Batteries (4-Pack)",
    category: "Other",
    sku: "PRD-OTH-701",
    unit: "pack",
    buy_price: 240.0,
    sell_price: 290.0,
    stock: 25,
    min_stock: 5,
    supplier: "Berkshire Distribution",
    expiry_date: "2031-12-31",
  },
  {
    name: "Bic Classic Lighter (Single Pcs)",
    category: "Other",
    sku: "PRD-OTH-702",
    unit: "pcs",
    buy_price: 45.0,
    sell_price: 60.0,
    stock: 60,
    min_stock: 15,
    supplier: "Societe BIC",
    expiry_date: "2030-01-01",
  },
];

async function run() {
  console.log(`\n📦 Starting seed for ${DEMO_PRODUCTS.length} demo products in ShopERP...`);
  const connection = await connect();

  try {
    let insertedCount = 0;
    let updatedCount = 0;

    const [branches] = await connection.query<RowDataPacket[]>(
      "SELECT id FROM branches WHERE is_default = 1 LIMIT 1",
    );
    if (!branches[0]) throw new Error("Run npm run db:apply first");
    const branchId = branches[0].id as string;

    for (const p of DEMO_PRODUCTS) {
      const [existing] = await connection.query<RowDataPacket[]>(
        "SELECT id FROM products WHERE sku = ? LIMIT 1",
        [p.sku],
      );

      let productId: string = randomUUID();

      if (existing && existing.length > 0) {
        productId = existing[0].id;
        await connection.execute(
          `UPDATE products 
           SET name = ?, category = ?, unit = ?, allow_fraction = ?, buy_price = ?, sell_price = ?, min_stock = ?, supplier = ?, expiry_date = ?, is_active = 1, updated_at = NOW()
           WHERE id = ?`,
          [
            p.name,
            p.category,
            p.unit,
            p.allow_fraction ? 1 : 0,
            p.buy_price,
            p.sell_price,
            p.min_stock,
            p.supplier,
            p.expiry_date,
            productId,
          ],
        );
        updatedCount += 1;
      } else {
        await connection.execute(
          `INSERT INTO products (
            id, name, category, sku, unit, allow_fraction, buy_price, sell_price, stock, min_stock, supplier, expiry_date, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())`,
          [
            productId,
            p.name,
            p.category,
            p.sku,
            p.unit,
            p.allow_fraction ? 1 : 0,
            p.buy_price,
            p.sell_price,
            p.stock,
            p.min_stock,
            p.supplier,
            p.expiry_date,
          ],
        );

        // Record Initial Stock Movement
        await connection.execute(
          `INSERT INTO stock_history (
            id, branch_id, product_id, product_name, change_type, quantity_change, quantity_before, quantity_after, note, created_at
          ) VALUES (?, ?, ?, ?, 'restock', ?, 0, ?, 'Initial demo inventory load', NOW())`,
          [randomUUID(), branchId, productId, p.name, p.stock, p.stock],
        );

        insertedCount += 1;
      }

      // The stock is what the branches have together.
      await connection.execute(
        `INSERT INTO branch_stock (branch_id, product_id, stock) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE stock = VALUES(stock)`,
        [branchId, productId, p.stock],
      );
      await connection.execute(
        `UPDATE products SET stock = (SELECT SUM(stock) FROM branch_stock WHERE product_id = ?) WHERE id = ?`,
        [productId, productId],
      );
    }

    console.log(`\n✅ Product Seeding Completed Successfully!`);
    console.log(`   - Total Products: ${DEMO_PRODUCTS.length}`);
    console.log(`   - Newly Inserted: ${insertedCount}`);
    console.log(`   - Updated Existing: ${updatedCount}`);
    console.log(`   - Categories Covered: Food, Beverages, Snacks, Personal Care, Cleaning, Household, Other\n`);
  } finally {
    await connection.end();
  }
}

run().catch((error) => {
  console.error("❌ Failed to seed demo products:", error);
  process.exit(1);
});
