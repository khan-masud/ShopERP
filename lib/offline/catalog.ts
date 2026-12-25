import { callApi, ConnectionError } from "@/lib/api";
import { readRecord, saveRecord } from "@/lib/offline/database";
import { roundQuantity } from "@/lib/quantity";

export type PosProduct = {
  id: string;
  name: string;
  category: string;
  sku: string;
  unit: string;
  allow_fraction: number;
  sell_price: string;
  stock: number;
  min_stock: number;
};

type Catalog = { id: string; saved_at: string; products: PosProduct[] };
type CatalogAnswer = { products: PosProduct[]; user_id: string; branch_id: string };

export type ProductSearch = {
  text?: string;
  category?: string;
  ids?: string[];
  inStockOnly?: boolean;
  page: number;
  pageSize: number;
};

export type ProductPage = {
  products: PosProduct[];
  categories: string[];
  pagination: { page: number; page_size: number; total_count: number; total_pages: number };
  /** Set when the products come from this device and not from the server. */
  saved_at?: string;
};

/** Every branch has its own stock, so it also has its own list. */
export async function saveCatalog() {
  const { products, branch_id: branchId } = await callApi<CatalogAnswer>("/api/pos/catalog", {
    timeoutMs: 60_000,
  });
  const savedAt = new Date().toISOString();
  await saveRecord("catalog", { id: branchId, saved_at: savedAt, products } satisfies Catalog);
  return savedAt;
}

/** Keeps the numbers right while the server cannot be asked. */
export async function takeFromCatalog(branchId: string, sold: Map<string, number>) {
  const catalog = await readRecord<Catalog>("catalog", branchId);
  if (!catalog) return;

  await saveRecord("catalog", {
    ...catalog,
    products: catalog.products.map((product) => ({
      ...product,
      stock: roundQuantity(product.stock - (sold.get(product.id) ?? 0)),
    })),
  });
}

export function searchCatalog(products: PosProduct[], search: ProductSearch) {
  const text = search.text?.trim().toLowerCase() ?? "";
  const ids = search.ids ? new Set(search.ids) : null;
  const matches = products.filter(
    (product) =>
      (!ids || ids.has(product.id)) &&
      (!search.category || product.category === search.category) &&
      (!search.inStockOnly || product.stock > 0) &&
      (!text ||
        product.name.toLowerCase().includes(text) ||
        product.sku.toLowerCase().includes(text)),
  );
  const start = (search.page - 1) * search.pageSize;

  return {
    products: matches.slice(start, start + search.pageSize),
    categories: [...new Set(products.map((product) => product.category))].sort(),
    pagination: {
      page: search.page,
      page_size: search.pageSize,
      total_count: matches.length,
      total_pages: Math.max(1, Math.ceil(matches.length / search.pageSize)),
    },
  };
}

/** After no answer the till does not wait for the server again on every key. */
const PAUSE_MS = 15_000;
let lastFailure = 0;

const readCatalog = (branchId: string) =>
  readRecord<Catalog>("catalog", branchId).catch(() => undefined);

/** Asks the server, and looks in the list on this device when there is no connection. */
export async function findProducts(branchId: string, search: ProductSearch): Promise<ProductPage> {
  if (Date.now() - lastFailure < PAUSE_MS) {
    const catalog = await readCatalog(branchId);
    if (catalog) return { ...searchCatalog(catalog.products, search), saved_at: catalog.saved_at };
  }

  const params = new URLSearchParams({
    sort: "top_selling",
    page: String(search.page),
    pageSize: String(search.pageSize),
  });
  if (search.text?.trim()) params.set("q", search.text.trim());
  if (search.category) params.set("category", search.category);
  if (search.ids) params.set("ids", search.ids.join(","));
  if (search.inStockOnly) params.set("inStockOnly", "1");

  try {
    const page = await callApi<ProductPage>(`/api/products?${params}`, { timeoutMs: 8_000 });
    lastFailure = 0;
    return page;
  } catch (error) {
    if (!(error instanceof ConnectionError)) throw error;

    lastFailure = Date.now();
    const catalog = await readCatalog(branchId);
    if (!catalog) throw error;
    return { ...searchCatalog(catalog.products, search), saved_at: catalog.saved_at };
  }
}
