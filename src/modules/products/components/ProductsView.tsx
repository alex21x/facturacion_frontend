import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../../shared/api/client';
import { fetchInventoryProducts, fetchInventoryStock, importInventoryProductsBulkWithChunking, type InventoryBulkImportRow } from '../../inventory/api';
import type { InventoryProduct } from '../../inventory/types';
import '../products.css';

type ProductsViewProps = {
  accessToken: string;
  activeVerticalCode?: string | null;
  uiProfile?: 'RETAIL' | 'RESTAURANT_MENU' | 'RESTAURANT_SUPPLIES';
  defaultNatureFilter?: 'ALL' | 'PRODUCT' | 'SUPPLY';
};

type ProductLookup = {
  id: number;
  code?: string;
  name: string;
  sunat_uom_code?: string | null;
  status?: number;
};

type ProductCommercialFeatures = {
  PRODUCT_MULTI_UOM: boolean;
  PRODUCT_UOM_CONVERSIONS: boolean;
  PRODUCT_WHOLESALE_PRICING: boolean;
};

type ProductSaleUnitRow = {
  unit_id: number;
  is_base: boolean;
  status: number;
  code: string;
  name: string;
};

type ProductConversionRow = {
  id?: number;
  from_unit_id: number;
  from_unit_code: string;
  from_unit_name: string;
  to_unit_id: number;
  to_unit_code: string;
  to_unit_name: string;
  conversion_factor: number;
  status: number;
};

type PriceTierOption = {
  id: number;
  code: string;
  name: string;
  min_qty: string;
  max_qty: string | null;
  priority: number;
  status: number;
};

type ProductWholesalePriceRow = {
  id?: number;
  price_tier_id: number;
  tier_code: string;
  tier_name: string;
  min_qty: string;
  max_qty: string | null;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  unit_price: number;
  status: number;
};

type ProductCommercialConfig = {
  product: {
    id: number;
    name: string;
    unit_id: number | null;
    sale_price: number;
  };
  features: ProductCommercialFeatures;
  enabled_units: ProductLookup[];
  product_units: ProductSaleUnitRow[];
  conversions: ProductConversionRow[];
  price_tiers: PriceTierOption[];
  wholesale_prices: ProductWholesalePriceRow[];
};

type ProductMasterEntry = {
  id: number;
  name: string;
  status: number;
};

type MasterKind = 'category' | 'line' | 'brand' | 'location' | 'warranty';

type ProductFormState = {
  sku: string;
  barcode: string;
  name: string;
  unit_id: number | null;
  category_id: number | null;
  line_id: number | null;
  brand_id: number | null;
  location_id: number | null;
  warranty_id: number | null;
  product_nature: 'PRODUCT' | 'SUPPLY';
  sunat_code: string;
  image_url: string;
  seller_commission_percent: number;
  sale_price: number;
  cost_price: number;
  is_stockable: boolean;
  lot_tracking: boolean;
  has_expiration: boolean;
  status: number;
};

type ProductStockTraceabilityState = {
  qty: string;
  cost: string;
  warehouse_code: string;
  note: string;
};

type ProductUiTab = 'catalogo' | 'maestros' | 'comercial';
type ProductFormStep = 1 | 2 | 3;

const PRODUCT_BULK_TEMPLATE_HEADERS = [
  'ID',
  'SKU',
  'CODIGO_BARRAS',
  'NOMBRE',
  'TIPO',
  'PRECIO_VENTA',
  'PRECIO_COSTO',
  'CODIGO_UNIDAD',
  'CODIGO_SUNAT',
  'AFECTO_STOCK',
  'SEGUIMIENTO_LOTE',
  'CON_VENCIMIENTO',
  'ESTADO',
  'STOCK_INICIAL',
  'COSTO_INICIAL',
  'ALMACEN_CODIGO',
];

function normalizeExcelHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeImportRows(rawRows: Array<Record<string, unknown>>): InventoryBulkImportRow[] {
  return rawRows
    .map((raw) => {
      const row = Object.entries(raw).reduce<Record<string, unknown>>((acc, [key, value]) => {
        acc[normalizeExcelHeader(key)] = value;
        return acc;
      }, {});

      const idRaw = String(row.ID ?? '').trim();
      const payload: InventoryBulkImportRow = {
        id: idRaw !== '' && Number.isFinite(Number(idRaw)) ? Number(idRaw) : undefined,
        sku: String(row.SKU ?? '').trim() || undefined,
        barcode: String(row.CODIGO_BARRAS ?? row.BARCODE ?? '').trim() || undefined,
        name: String(row.NOMBRE ?? row.NAME ?? '').trim() || undefined,
        product_nature: String(row.TIPO ?? row.NATURALEZA ?? '').trim() || undefined,
        sale_price: String(row.PRECIO_VENTA ?? row.VENTA ?? '').trim() || undefined,
        cost_price: String(row.PRECIO_COSTO ?? row.COSTO ?? '').trim() || undefined,
        unit_code: String(row.CODIGO_UNIDAD ?? row.UNIDAD ?? '').trim() || 'NIU',
        sunat_code: String(row.CODIGO_SUNAT ?? row.SUNAT_CODE ?? '').trim() || undefined,
        is_stockable: String(row.AFECTO_STOCK ?? row.STOCKABLE ?? '').trim() || undefined,
        lot_tracking: String(row.SEGUIMIENTO_LOTE ?? row.LOT_TRACKING ?? '').trim() || undefined,
        has_expiration: String(row.CON_VENCIMIENTO ?? row.HAS_EXPIRATION ?? '').trim() || undefined,
        status: String(row.ESTADO ?? row.STATUS ?? '').trim() || undefined,
        initial_qty: String(row.STOCK_INICIAL ?? row.INITIAL_QTY ?? '').trim() || undefined,
        initial_cost: String(row.COSTO_INICIAL ?? row.INITIAL_COST ?? '').trim() || undefined,
        warehouse_code: String(row.ALMACEN_CODIGO ?? row.WAREHOUSE_CODE ?? '').trim() || undefined,
      };

      const hasData = Object.values(payload).some((value) => value !== undefined && String(value).trim() !== '');
      return hasData ? payload : null;
    })
    .filter((row): row is InventoryBulkImportRow => row !== null);
}

const EMPTY_FORM: ProductFormState = {
  sku: '',
  barcode: '',
  name: '',
  unit_id: null,
  category_id: null,
  line_id: null,
  brand_id: null,
  location_id: null,
  warranty_id: null,
  product_nature: 'PRODUCT',
  sunat_code: '',
  image_url: '',
  seller_commission_percent: 0,
  sale_price: 0,
  cost_price: 0,
  is_stockable: true,
  lot_tracking: false,
  has_expiration: false,
  status: 1,
};

function authHeaders(accessToken: string): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
  };
}

async function fetchProductLookups(accessToken: string): Promise<{
  units: ProductLookup[];
  categories: ProductLookup[];
  permissions?: {
    can_manage_products?: boolean;
    can_manage_product_masters?: boolean;
  };
}> {
  return apiClient.request('/api/inventory/product-lookups', {
    method: 'GET',
    headers: authHeaders(accessToken),
  });
}

async function fetchProductMasters(accessToken: string): Promise<{
  categories: ProductMasterEntry[];
  lines: ProductMasterEntry[];
  brands: ProductMasterEntry[];
  locations: ProductMasterEntry[];
  warranties: ProductMasterEntry[];
}> {
  return apiClient.request('/api/inventory/product-masters', {
    method: 'GET',
    headers: authHeaders(accessToken),
  });
}

async function createProductMaster(
  accessToken: string,
  kind: MasterKind,
  name: string
): Promise<ProductMasterEntry> {
  return apiClient.request('/api/inventory/product-masters', {
    method: 'POST',
    headers: { ...authHeaders(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, name }),
  });
}

async function updateProductMaster(
  accessToken: string,
  id: number,
  payload: { kind: MasterKind; name?: string; status?: number }
): Promise<ProductMasterEntry> {
  return apiClient.request(`/api/inventory/product-masters/${id}`, {
    method: 'PUT',
    headers: { ...authHeaders(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

async function createProduct(
  accessToken: string,
  payload: ProductFormState & {
    initial_qty?: number;
    initial_cost?: number;
    warehouse_code?: string | null;
    stock_note?: string | null;
  }
) {
  return apiClient.request('/api/inventory/products', {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: JSON.stringify(payload),
  });
}

async function updateProduct(
  accessToken: string,
  id: number,
  payload: Partial<ProductFormState> & {
    stock_adjust_qty?: number;
    stock_adjust_cost?: number;
    warehouse_code?: string | null;
    stock_note?: string | null;
  }
) {
  return apiClient.request(`/api/inventory/products/${id}`, {
    method: 'PUT',
    headers: authHeaders(accessToken),
    body: JSON.stringify(payload),
  });
}

async function fetchProductCommercialConfig(accessToken: string, id: number): Promise<ProductCommercialConfig> {
  return apiClient.request(`/api/inventory/products/${id}/commercial-config`, {
    method: 'GET',
    headers: authHeaders(accessToken),
  });
}

async function updateProductCommercialConfig(
  accessToken: string,
  id: number,
  payload: {
    base_unit_id?: number | null;
    units?: Array<{ unit_id: number; is_base: boolean; status: number }>;
    conversions?: Array<{ from_unit_id: number; to_unit_id: number; conversion_factor: number; status: number }>;
    wholesale_prices?: Array<{ price_tier_id: number; unit_id: number | null; unit_price: number; status: number }>;
  }
): Promise<ProductCommercialConfig> {
  return apiClient.request(`/api/inventory/products/${id}/commercial-config`, {
    method: 'PUT',
    headers: authHeaders(accessToken),
    body: JSON.stringify(payload),
  });
}

export function ProductsView({
  accessToken,
  activeVerticalCode = null,
  uiProfile,
  defaultNatureFilter = 'ALL',
}: ProductsViewProps) {
  const [rows, setRows] = useState<InventoryProduct[]>([]);
  const [stockByProductId, setStockByProductId] = useState<Map<number, number>>(new Map());
  const [units, setUnits] = useState<ProductLookup[]>([]);
  const [categories, setCategories] = useState<ProductMasterEntry[]>([]);
  const [lines, setLines] = useState<ProductMasterEntry[]>([]);
  const [brands, setBrands] = useState<ProductMasterEntry[]>([]);
  const [locations, setLocations] = useState<ProductMasterEntry[]>([]);
  const [warranties, setWarranties] = useState<ProductMasterEntry[]>([]);
  const [newLineName, setNewLineName] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newBrandName, setNewBrandName] = useState('');
  const [newLocationName, setNewLocationName] = useState('');
  const [newWarrantyName, setNewWarrantyName] = useState('');
  const [masterSavingKind, setMasterSavingKind] = useState<null | MasterKind>(null);
  const [editingMaster, setEditingMaster] = useState<{ kind: MasterKind; id: number; name: string; status: number } | null>(null);
  const [editingMasterSaving, setEditingMasterSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [searchSuggestions, setSearchSuggestions] = useState<InventoryProduct[]>([]);
  const [searchSuggestOpen, setSearchSuggestOpen] = useState(false);
  const [searchSearching, setSearchSearching] = useState(false);
  const [searchActiveIndex, setSearchActiveIndex] = useState(-1);
  const [status, setStatus] = useState<'all' | '1' | '0'>('1');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editMode, setEditMode] = useState<'quick' | 'advanced'>('quick');
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [stockTraceability, setStockTraceability] = useState<ProductStockTraceabilityState>({
    qty: '0',
    cost: '0',
    warehouse_code: '',
    note: '',
  });
  const [commercialConfig, setCommercialConfig] = useState<ProductCommercialConfig | null>(null);
  const [commercialLoading, setCommercialLoading] = useState(false);
  const [commercialUnits, setCommercialUnits] = useState<ProductSaleUnitRow[]>([]);
  const [commercialConversions, setCommercialConversions] = useState<ProductConversionRow[]>([]);
  const [commercialWholesale, setCommercialWholesale] = useState<ProductWholesalePriceRow[]>([]);
  const [unitToAdd, setUnitToAdd] = useState<number | null>(null);
  const [conversionDraft, setConversionDraft] = useState({
    from_unit_id: 0,
    to_unit_id: 0,
    conversion_factor: 1,
  });
  const [wholesaleDraft, setWholesaleDraft] = useState({
    price_tier_id: 0,
    unit_id: 0,
    unit_price: 0,
  });
  const [uiTab, setUiTab] = useState<ProductUiTab>('catalogo');
  const [formStep, setFormStep] = useState<ProductFormStep>(1);
  const [showFormModal, setShowFormModal] = useState(false);
  const [canManageProducts, setCanManageProducts] = useState(true);
  const [canManageProductMasters, setCanManageProductMasters] = useState(true);
  const [natureFilter, setNatureFilter] = useState<'ALL' | 'PRODUCT' | 'SUPPLY'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [bulkImporting, setBulkImporting] = useState(false);
  const [productsPage, setProductsPage] = useState(1);
  const productsPerPage = 15;
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const resolvedProfile = uiProfile
    ?? (((activeVerticalCode ?? '').toUpperCase() === 'RESTAURANT') ? 'RESTAURANT_SUPPLIES' : 'RETAIL');

  const isRestaurant = resolvedProfile !== 'RETAIL';

  useEffect(() => {
    if (defaultNatureFilter !== 'ALL') {
      setNatureFilter(defaultNatureFilter);
      return;
    }

    if (isRestaurant) {
      setNatureFilter('SUPPLY');
    } else {
      setNatureFilter('ALL');
    }
  }, [isRestaurant, defaultNatureFilter]);

  const activeCount = useMemo(() => rows.filter((row) => Number(row.status) === 1).length, [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const matchesNature = natureFilter === 'ALL' || row.product_nature === natureFilter;
      const category = row.category_name ?? 'Sin categoría';
      const matchesCategory = categoryFilter === 'ALL' || category === categoryFilter;
      return matchesNature && matchesCategory;
    });
  }, [rows, natureFilter, categoryFilter]);

  const catalogCategories = useMemo(() => {
    const values = new Set(
      rows
        .filter((row) => natureFilter === 'ALL' || row.product_nature === natureFilter)
        .map((row) => row.category_name ?? 'Sin categoría')
    );
    return Array.from(values).sort((a, b) => a.localeCompare(b, 'es'));
  }, [rows, natureFilter]);

  useEffect(() => {
    if (categoryFilter !== 'ALL' && !catalogCategories.includes(categoryFilter)) {
      setCategoryFilter('ALL');
      setProductsPage(1);
    }
  }, [catalogCategories, categoryFilter]);

  const totalProductsPages = useMemo(() => Math.ceil(filteredRows.length / productsPerPage), [filteredRows.length, productsPerPage]);

  const paginatedProducts = useMemo(() => {
    const start = (productsPage - 1) * productsPerPage;
    const end = start + productsPerPage;
    return filteredRows.slice(start, end);
  }, [filteredRows, productsPage, productsPerPage]);

  const visibleRows = useMemo(() => {
    if (natureFilter === 'ALL') {
      return rows;
    }
    return rows.filter((row) => row.product_nature === natureFilter);
  }, [rows, natureFilter]);

  const lineNameById = useMemo(() => new Map(lines.map((row) => [row.id, row.name])), [lines]);
  const brandNameById = useMemo(() => new Map(brands.map((row) => [row.id, row.name])), [brands]);
  const locationNameById = useMemo(() => new Map(locations.map((row) => [row.id, row.name])), [locations]);
  const warrantyNameById = useMemo(() => new Map(warranties.map((row) => [row.id, row.name])), [warranties]);

  const hasInactiveSelectedMaster = useMemo(() => {
    const selectedLineInactive = form.line_id !== null && !lines.some((row) => row.id === form.line_id && row.status === 1);
    const selectedBrandInactive = form.brand_id !== null && !brands.some((row) => row.id === form.brand_id && row.status === 1);
    const selectedLocationInactive = form.location_id !== null && !locations.some((row) => row.id === form.location_id && row.status === 1);
    const selectedWarrantyInactive = form.warranty_id !== null && !warranties.some((row) => row.id === form.warranty_id && row.status === 1);

    return selectedLineInactive || selectedBrandInactive || selectedLocationInactive || selectedWarrantyInactive;
  }, [form.line_id, form.brand_id, form.location_id, form.warranty_id, lines, brands, locations, warranties]);

  async function loadProducts(searchOverride?: string) {
    setLoading(true);
    setMessage('');

    try {
      const searchValue = (searchOverride ?? search).trim();
      const normalizedSearch = searchValue.match(/^\[([^\]]+)\]\s+.+$/)?.[1] ?? searchValue;
      const [data, stockRows, lookups, masters] = await Promise.all([
        fetchInventoryProducts(accessToken, {
          search: normalizedSearch || undefined,
          status: status === 'all' ? null : Number(status),
        }),
        fetchInventoryStock(accessToken),
        fetchProductLookups(accessToken),
        fetchProductMasters(accessToken),
      ]);
      setRows(data);
      setStockByProductId(new Map(stockRows.map((row) => [row.product_id, Number(row.stock ?? 0)])));
      setUnits(lookups.units ?? []);
      setCategories((lookups.categories ?? []).map((row) => ({ ...row, status: Number(row.status ?? 1) })));
      setCanManageProducts(lookups.permissions?.can_manage_products !== false);
      setCanManageProductMasters(lookups.permissions?.can_manage_product_masters !== false);
      setCategories(masters.categories ?? []);
      setLines(masters.lines ?? []);
      setBrands(masters.brands ?? []);
      setLocations(masters.locations ?? []);
      setWarranties(masters.warranties ?? []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo cargar productos');
    } finally {
      setLoading(false);
    }
  }

  async function refreshProductCatalog(searchOverride?: string) {
    try {
      const searchValue = (searchOverride ?? search).trim();
      const normalizedSearch = searchValue.match(/^\[([^\]]+)\]\s+.+$/)?.[1] ?? searchValue;
      const [data, stockRows] = await Promise.all([
        fetchInventoryProducts(accessToken, {
          search: normalizedSearch || undefined,
          status: status === 'all' ? null : Number(status),
          cacheBust: String(Date.now()),
        }),
        fetchInventoryStock(accessToken),
      ]);
      setRows(data);
      setStockByProductId(new Map(stockRows.map((row) => [row.product_id, Number(row.stock ?? 0)])));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo actualizar productos');
    }
  }

  useEffect(() => {
    void loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, status]);

  // Debounced product autocomplete for the catalog search input
  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) {
      setSearchSuggestions([]);
      setSearchActiveIndex(-1);
      return;
    }

    let cancelled = false;
    const timeoutId = window.setTimeout(async () => {
      setSearchSearching(true);
      try {
        const result = await fetchInventoryProducts(accessToken, {
          search: query,
          status: status === 'all' ? null : Number(status),
          limit: 100,
          autocomplete: true,
        });
        if (!cancelled) {
          setSearchSuggestions(result);
          setSearchActiveIndex(result.length > 0 ? 0 : -1);
        }
      } catch {
        if (!cancelled) setSearchSuggestions([]);
      } finally {
        if (!cancelled) setSearchSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, search, status]);

  function resetForm(keepMasters = false) {
    const nextForm = keepMasters
      ? {
          ...EMPTY_FORM,
          line_id: form.line_id,
          brand_id: form.brand_id,
          location_id: form.location_id,
          warranty_id: form.warranty_id,
          product_nature: form.product_nature,
          unit_id: form.unit_id,
          category_id: form.category_id,
        }
      : EMPTY_FORM;

    setEditingId(null);
    setEditMode('quick');
    setForm(nextForm);
    setStockTraceability({
      qty: '0',
      cost: String(nextForm.cost_price ?? 0),
      warehouse_code: '',
      note: '',
    });
    setCommercialConfig(null);
    setCommercialUnits([]);
    setCommercialConversions([]);
    setCommercialWholesale([]);
    setUnitToAdd(null);
    setFormStep(1);
    setShowFormModal(false);
  }

  function startCreateWithNature(nature: 'PRODUCT' | 'SUPPLY') {
    setShowFormModal(true);
    setFormStep(1);
    setEditingId(null);
    setEditMode('quick');
    setForm((prev) => ({ ...EMPTY_FORM, product_nature: nature, unit_id: prev.unit_id, category_id: prev.category_id }));
    setStockTraceability({
      qty: '0',
      cost: '0',
      warehouse_code: '',
      note: '',
    });
  }

  async function loadCommercialConfigForProduct(row: InventoryProduct, openInPanel: boolean) {
    setEditingId(row.id);
    setCommercialLoading(true);
    setMessage('');

    if (openInPanel) {
      setShowFormModal(false);
    }

    try {
      const config = await fetchProductCommercialConfig(accessToken, row.id);
      setCommercialConfig(config);
      setCommercialUnits(config.product_units ?? []);
      setCommercialConversions(
        (config.conversions ?? []).map((item) => ({
          ...item,
          conversion_factor: Number(item.conversion_factor),
          status: Number(item.status ?? 1),
        }))
      );
      setCommercialWholesale(
        (config.wholesale_prices ?? []).map((item) => ({
          ...item,
          unit_price: Number(item.unit_price),
          status: Number(item.status ?? 1),
        }))
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo cargar configuracion comercial');
    } finally {
      setCommercialLoading(false);
    }
  }

  function openNewProductForm() {
    setShowFormModal(true);
    setFormStep(1);
    setEditingId(null);
    setEditMode('quick');
    setForm(EMPTY_FORM);
    setStockTraceability({
      qty: '0',
      cost: '0',
      warehouse_code: '',
      note: '',
    });
  }

  async function startEdit(row: InventoryProduct) {
    setShowFormModal(true);
    setFormStep(1);
    setEditingId(row.id);
    setEditMode('quick');
    setUiTab('catalogo');
    setForm({
      sku: row.sku ?? '',
      barcode: row.barcode ?? '',
      name: row.name,
      unit_id: row.unit_id,
      category_id: row.category_id ?? null,
      line_id: row.line_id ?? null,
      brand_id: row.brand_id ?? null,
      location_id: row.location_id ?? null,
      warranty_id: row.warranty_id ?? null,
      product_nature: row.product_nature ?? 'PRODUCT',
      sunat_code: row.sunat_code ?? '',
      image_url: row.image_url ?? '',
      seller_commission_percent: Number(row.seller_commission_percent ?? 0),
      sale_price: Number(row.sale_price ?? 0),
      cost_price: Number(row.cost_price ?? 0),
      is_stockable: Boolean(row.is_stockable),
      lot_tracking: Boolean(row.lot_tracking),
      has_expiration: Boolean(row.has_expiration),
      status: Number(row.status) === 1 ? 1 : 0,
    });
    setStockTraceability({
      qty: '0',
      cost: String(Number(row.cost_price ?? 0)),
      warehouse_code: '',
      note: '',
    });
    void loadCommercialConfigForProduct(row, false);
  }

  async function openCommercialConfig(row: InventoryProduct) {
    setUiTab('comercial');
    setFormStep(1);
    setShowFormModal(false);
    setForm({
      sku: row.sku ?? '',
      barcode: row.barcode ?? '',
      name: row.name,
      unit_id: row.unit_id,
      category_id: row.category_id ?? null,
      line_id: row.line_id ?? null,
      brand_id: row.brand_id ?? null,
      location_id: row.location_id ?? null,
      warranty_id: row.warranty_id ?? null,
      product_nature: row.product_nature ?? 'PRODUCT',
      sunat_code: row.sunat_code ?? '',
      image_url: row.image_url ?? '',
      seller_commission_percent: Number(row.seller_commission_percent ?? 0),
      sale_price: Number(row.sale_price ?? 0),
      cost_price: Number(row.cost_price ?? 0),
      is_stockable: Boolean(row.is_stockable),
      lot_tracking: Boolean(row.lot_tracking),
      has_expiration: Boolean(row.has_expiration),
      status: Number(row.status) === 1 ? 1 : 0,
    });
    setStockTraceability({
      qty: '0',
      cost: String(Number(row.cost_price ?? 0)),
      warehouse_code: '',
      note: '',
    });
    await loadCommercialConfigForProduct(row, true);
  }

  function addCommercialUnit() {
    if (!unitToAdd || !commercialConfig) {
      return;
    }

    if (commercialUnits.some((row) => row.unit_id === unitToAdd)) {
      return;
    }

    const unit = commercialConfig.enabled_units.find((row) => row.id === unitToAdd);
    if (!unit) {
      return;
    }

    setCommercialUnits((prev) => [
      ...prev,
      {
        unit_id: unit.id,
        is_base: prev.length === 0,
        status: 1,
        code: unit.code ?? '',
        name: unit.name,
      },
    ]);
    setUnitToAdd(null);
  }

  function setBaseUnit(unitId: number) {
    setCommercialUnits((prev) => prev.map((row) => ({ ...row, is_base: row.unit_id === unitId })));
  }

  function removeCommercialUnit(unitId: number) {
    setCommercialUnits((prev) => {
      const next = prev.filter((row) => row.unit_id !== unitId);
      if (next.length > 0 && !next.some((row) => row.is_base)) {
        next[0].is_base = true;
      }
      return [...next];
    });
  }

  function addConversion() {
    if (!conversionDraft.from_unit_id || !conversionDraft.to_unit_id || conversionDraft.conversion_factor <= 0) {
      return;
    }

    const fromUnit = commercialUnits.find((row) => row.unit_id === conversionDraft.from_unit_id);
    const toUnit = commercialUnits.find((row) => row.unit_id === conversionDraft.to_unit_id);

    if (!fromUnit || !toUnit || fromUnit.unit_id === toUnit.unit_id) {
      return;
    }

    setCommercialConversions((prev) => [
      ...prev.filter(
        (row) => !(row.from_unit_id === fromUnit.unit_id && row.to_unit_id === toUnit.unit_id)
      ),
      {
        from_unit_id: fromUnit.unit_id,
        from_unit_code: fromUnit.code,
        from_unit_name: fromUnit.name,
        to_unit_id: toUnit.unit_id,
        to_unit_code: toUnit.code,
        to_unit_name: toUnit.name,
        conversion_factor: Number(conversionDraft.conversion_factor),
        status: 1,
      },
    ]);

    setConversionDraft({ from_unit_id: 0, to_unit_id: 0, conversion_factor: 1 });
  }

  function addWholesalePrice() {
    if (!commercialConfig || !wholesaleDraft.price_tier_id || wholesaleDraft.unit_price < 0) {
      return;
    }

    const tier = commercialConfig.price_tiers.find((row) => row.id === wholesaleDraft.price_tier_id);
    if (!tier) {
      return;
    }

    const unitId = wholesaleDraft.unit_id > 0 ? wholesaleDraft.unit_id : null;
    const unit = unitId ? commercialUnits.find((row) => row.unit_id === unitId) : null;

    setCommercialWholesale((prev) => [
      ...prev.filter((row) => !(row.price_tier_id === tier.id && row.unit_id === unitId)),
      {
        price_tier_id: tier.id,
        tier_code: tier.code,
        tier_name: tier.name,
        min_qty: tier.min_qty,
        max_qty: tier.max_qty,
        unit_id: unitId,
        unit_code: unit ? unit.code : null,
        unit_name: unit ? unit.name : null,
        unit_price: Number(wholesaleDraft.unit_price),
        status: 1,
      },
    ]);

    setWholesaleDraft({ price_tier_id: 0, unit_id: 0, unit_price: 0 });
  }

  async function saveCommercialConfig() {
    if (!editingId || !commercialConfig) {
      return;
    }

    setCommercialLoading(true);
    setMessage('');

    try {
      const baseUnit = commercialUnits.find((row) => row.is_base);

      const payload: {
        base_unit_id?: number | null;
        units?: Array<{ unit_id: number; is_base: boolean; status: number }>;
        conversions?: Array<{ from_unit_id: number; to_unit_id: number; conversion_factor: number; status: number }>;
        wholesale_prices?: Array<{ price_tier_id: number; unit_id: number | null; unit_price: number; status: number }>;
      } = {
        base_unit_id: baseUnit ? baseUnit.unit_id : null,
      };

      if (commercialConfig.features.PRODUCT_MULTI_UOM) {
        payload.units = commercialUnits.map((row) => ({
          unit_id: row.unit_id,
          is_base: row.is_base,
          status: row.status,
        }));
      }

      if (commercialConfig.features.PRODUCT_UOM_CONVERSIONS) {
        payload.conversions = commercialConversions.map((row) => ({
          from_unit_id: row.from_unit_id,
          to_unit_id: row.to_unit_id,
          conversion_factor: Number(row.conversion_factor),
          status: row.status,
        }));
      }

      if (commercialConfig.features.PRODUCT_WHOLESALE_PRICING) {
        payload.wholesale_prices = commercialWholesale.map((row) => ({
          price_tier_id: row.price_tier_id,
          unit_id: row.unit_id,
          unit_price: Number(row.unit_price),
          status: row.status,
        }));
      }

      const response = await updateProductCommercialConfig(accessToken, editingId, payload);
      setCommercialConfig(response);
      setMessage('Configuracion comercial guardada.');
      await loadProducts();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar configuracion comercial');
    } finally {
      setCommercialLoading(false);
    }
  }

  async function quickCreateMaster(
    kind: MasterKind,
    name: string,
    setter: React.Dispatch<React.SetStateAction<ProductMasterEntry[]>>,
    formField: keyof ProductFormState,
    clearName: () => void
  ) {
    if (!canManageProductMasters) {
      setMessage('No tienes permiso para crear maestros de producto.');
      return;
    }

    const trimmed = name.trim();
    if (!trimmed) {
      setMessage('Ingresa un nombre para crear el maestro.');
      return;
    }

    const kindLabels: Record<MasterKind, string> = {
      category: 'Categoría',
      line: 'Línea',
      brand: 'Marca',
      location: 'Ubicación',
      warranty: 'Garantía',
    };

    try {
      setMasterSavingKind(kind);
      setMessage('');
      const entry = await createProductMaster(accessToken, kind, trimmed);
      const entryId = Number(entry.id);
      setter((prev) => {
        const normalized = {
          id: entryId,
          name: String(entry.name ?? trimmed),
          status: Number(entry.status ?? 1),
        };

        const index = prev.findIndex((r) => r.id === normalized.id);
        if (index >= 0) {
          const next = [...prev];
          next[index] = normalized;
          return next.sort((a, b) => a.name.localeCompare(b.name));
        }

        return [...prev, normalized].sort((a, b) => a.name.localeCompare(b.name));
      });
      setForm((prev) => ({ ...prev, [formField]: entryId }));

      // If an existing product is being edited, persist the selected master immediately.
      if (editingId) {
        await updateProduct(accessToken, editingId, { [formField]: entryId });
      }

      const masters = await fetchProductMasters(accessToken);
      setCategories(masters.categories ?? []);
      setLines(masters.lines ?? []);
      setBrands(masters.brands ?? []);
      setLocations(masters.locations ?? []);
      setWarranties(masters.warranties ?? []);

      clearName();
      setMessage(editingId
        ? `${kindLabels[kind]} agregada y asignada al producto.`
        : `${kindLabels[kind]} agregada correctamente.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo crear el maestro');
    } finally {
      setMasterSavingKind(null);
    }
  }

  async function saveEditedMaster() {
    if (!editingMaster) {
      return;
    }

    if (!canManageProductMasters) {
      setMessage('No tienes permiso para editar maestros de producto.');
      return;
    }

    const name = editingMaster.name.trim();
    if (!name) {
      setMessage('El nombre del maestro no puede estar vacío.');
      return;
    }

    try {
      setEditingMasterSaving(true);
      setMessage('');
      await updateProductMaster(accessToken, editingMaster.id, {
        kind: editingMaster.kind,
        name,
        status: Number(editingMaster.status) === 1 ? 1 : 0,
      });

      const masters = await fetchProductMasters(accessToken);
      setCategories(masters.categories ?? []);
      setLines(masters.lines ?? []);
      setBrands(masters.brands ?? []);
      setLocations(masters.locations ?? []);
      setWarranties(masters.warranties ?? []);

      setMessage('Maestro actualizado correctamente.');
      setEditingMaster(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo actualizar el maestro');
    } finally {
      setEditingMasterSaving(false);
    }
  }

  async function saveProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canManageProducts) {
      setMessage('No tienes permiso para guardar productos.');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      const traceQty = Number(stockTraceability.qty || 0);
      const traceCost = Number(stockTraceability.cost || form.cost_price || 0);
      const traceWarehouseCode = stockTraceability.warehouse_code.trim();
      const traceNote = stockTraceability.note.trim();

      if (!Number.isFinite(traceQty)) {
        throw new Error('La cantidad de stock debe ser numérica.');
      }
      if (!Number.isFinite(traceCost) || traceCost < 0) {
        throw new Error('El costo de stock debe ser numérico y mayor o igual a cero.');
      }

      if (editingId) {
        const payload: Parameters<typeof updateProduct>[2] = { ...form };
        if (Math.abs(traceQty) > 0.0000001) {
          payload.stock_adjust_qty = traceQty;
          payload.stock_adjust_cost = traceCost;
          payload.warehouse_code = traceWarehouseCode || null;
          payload.stock_note = traceNote || null;
        }

        await updateProduct(accessToken, editingId, payload);
        setMessage('Producto actualizado correctamente.');
        if (isRestaurant) {
          await refreshProductCatalog();
        } else {
          await loadProducts();
        }
      } else {
        const payload = {
          ...form,
          ...(traceQty > 0.0000001
            ? {
                initial_qty: traceQty,
                initial_cost: traceCost,
                warehouse_code: traceWarehouseCode || null,
                stock_note: traceNote || null,
              }
            : {}),
        };

        const created = await createProduct(accessToken, payload) as { id?: number };
        setMessage('Producto creado correctamente.');
        resetForm(true);
        if (isRestaurant) {
          await refreshProductCatalog();
          const createdId = Number(created.id ?? 0);
          if (createdId > 0) {
            setRows((prev) => prev.some((row) => row.id === createdId)
              ? prev
              : [{
                  ...EMPTY_FORM,
                  id: createdId,
                  unit_id: payload.unit_id,
                  sku: payload.sku || null,
                  barcode: payload.barcode || null,
                  name: payload.name,
                  sale_price: String(payload.sale_price),
                  cost_price: String(payload.cost_price),
                  is_stockable: payload.is_stockable,
                  lot_tracking: payload.lot_tracking,
                  has_expiration: payload.has_expiration,
                  status: payload.status,
                  category_name: null,
                  unit_code: null,
                  unit_name: null,
                  line_id: payload.line_id,
                  brand_id: payload.brand_id,
                  location_id: payload.location_id,
                  warranty_id: payload.warranty_id,
                  product_nature: payload.product_nature,
                  sunat_code: payload.sunat_code || null,
                  image_url: payload.image_url || null,
                  seller_commission_percent: String(payload.seller_commission_percent),
                  line_name: null,
                  brand_name: null,
                  location_name: null,
                  warranty_name: null,
                }, ...prev]);
          }
        } else {
          await loadProducts();
        }
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar producto');
    } finally {
      setLoading(false);
    }
  }

  async function toggleProduct(row: InventoryProduct) {
    if (!canManageProducts) {
      setMessage('No tienes permiso para actualizar productos.');
      return;
    }

    try {
      await updateProduct(accessToken, row.id, { status: Number(row.status) === 1 ? 0 : 1 });
      await loadProducts();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo actualizar estado del producto');
    }
  }

  async function downloadBulkTemplate() {
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.utils.book_new();

      const productsSheet = XLSX.utils.aoa_to_sheet([
        PRODUCT_BULK_TEMPLATE_HEADERS,
        ['', 'SKU-001', '7751234567890', 'Producto ejemplo', 'PRODUCT', '12.50', '8.00', 'NIU', '', 'SI', 'NO', 'NO', '1', '10', '8.00', 'PRINCIPAL'],
      ]);
      productsSheet['!cols'] = [
        { wch: 8 },
        { wch: 18 },
        { wch: 18 },
        { wch: 38 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 16 },
        { wch: 14 },
        { wch: 14 },
        { wch: 18 },
        { wch: 16 },
        { wch: 10 },
        { wch: 14 },
        { wch: 14 },
        { wch: 18 },
      ];

      const instructionsSheet = XLSX.utils.aoa_to_sheet([
        ['CAMPO', 'REGLA'],
        ['NOMBRE', 'Obligatorio.'],
        ['TIPO', 'PRODUCT o SUPPLY. Si va vacío, se usa PRODUCT.'],
        ['CODIGO_UNIDAD', 'Si va vacío, se usa NIU (UNIDAD (BIENES)).'],
        ['ESTADO', '1/SI/TRUE para activo, 0/NO/FALSE para inactivo.'],
        ['ID', 'Opcional: si existe, actualiza ese producto.'],
        ['SKU/CODIGO_BARRAS', 'Si coincide con uno existente, se actualiza.'],
        ['STOCK_INICIAL', 'Opcional. Si es > 0, registra una entrada de Kardex.'],
        ['ALMACEN_CODIGO', 'Opcional. Si va vacio y STOCK_INICIAL > 0, se aplica al almacen principal/preferente.'],
        ['COSTO_INICIAL', 'Opcional. Si va vacio, usa PRECIO_COSTO comercial (con IGV).'],
      ]);
      instructionsSheet['!cols'] = [{ wch: 26 }, { wch: 78 }];

      XLSX.utils.book_append_sheet(workbook, productsSheet, 'PRODUCTOS');
      XLSX.utils.book_append_sheet(workbook, instructionsSheet, 'INSTRUCCIONES');
      XLSX.writeFile(workbook, 'formato_importacion_productos.xlsx');
      setMessage('Formato Excel descargado.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo descargar la plantilla Excel');
    }
  }

  async function handleImportFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) {
      return;
    }

    if (!canManageProducts) {
      setMessage('No tienes permiso para importar productos.');
      return;
    }

    setBulkImporting(true);
    setMessage('');

    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const firstSheet = workbook.Sheets[firstSheetName];

      if (!firstSheet) {
        throw new Error('El archivo no contiene una hoja válida.');
      }

      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      const rows = normalizeImportRows(rawRows);

      if (rows.length === 0) {
        throw new Error('No se encontraron filas válidas para importar.');
      }

      const response = await importInventoryProductsBulkWithChunking(accessToken, rows, file.name);
      const summary = response.summary;
      const firstError = response.errors[0]?.message;
      const batchRef = response.batch_id ? ` (lote #${response.batch_id})` : '';
      const stockSummary =
        typeof summary.stock_applied === 'number'
          ? ` Stock aplicado: ${summary.stock_applied}${typeof summary.stock_skipped === 'number' ? `, stock omitido: ${summary.stock_skipped}` : ''}.`
          : '';
      setMessage(
        `Importación procesada${batchRef}: ${summary.created} creados, ${summary.updated} actualizados, ${summary.skipped} omitidos.${stockSummary}${firstError ? ` Primer error: ${firstError}` : ''}`
      );
      await loadProducts();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo importar el archivo Excel');
    } finally {
      setBulkImporting(false);
    }
  }

  return (
    <section className="module-panel products-module">
      <div className="module-header products-module-header">
        <h3>{isRestaurant ? 'Carta e Insumos' : 'Productos'}</h3>
        <div className="entity-actions">
          <button type="button" onClick={() => void downloadBulkTemplate()} className="products-header-btn">
            <span className="products-header-icon">📥</span>
            Descargar formato Excel
          </button>
          <button
            type="button"
            onClick={() => importFileInputRef.current?.click()}
            disabled={!canManageProducts || bulkImporting}
            className="products-header-btn"
          >
            <span className="products-header-icon">📤</span>
            {bulkImporting ? 'Importando...' : 'Cargar Excel'}
          </button>
          <input
            ref={importFileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(event) => void handleImportFileChange(event)}
            style={{ display: 'none' }}
          />
          <button type="button" onClick={openNewProductForm} className="products-header-btn" title="Abrir formulario para crear nuevo producto">
            <span className="products-header-icon">➕</span>
            Nuevo producto
          </button>
          {isRestaurant && (
            <button type="button" onClick={() => startCreateWithNature('SUPPLY')} disabled={!canManageProducts} className="products-header-btn">
              <span className="products-header-icon">🧂</span>
              Nuevo insumo
            </button>
          )}
          {isRestaurant && (
            <button type="button" onClick={() => startCreateWithNature('PRODUCT')} disabled={!canManageProducts} className="products-header-btn">
              <span className="products-header-icon">🍽️</span>
              Nuevo plato/bebida
            </button>
          )}
          <button type="button" onClick={() => void loadProducts()} disabled={loading} className="products-header-btn">
            <span className="products-header-icon">🔄</span>
            Refrescar
          </button>
        </div>
      </div>

      {message && <p className="notice">{message}</p>}
      {!canManageProducts && (
        <p className="notice">Tu perfil no tiene permiso para guardar productos. Puedes consultar información.</p>
      )}

      <div className="products-summary-strip">
        <article>
          <span>Total</span>
          <strong>{rows.length}</strong>
        </article>
        <article>
          <span>Activos</span>
          <strong>{activeCount}</strong>
        </article>
        <article>
          <span>Inactivos</span>
          <strong>{rows.length - activeCount}</strong>
        </article>
        <article>
          <span>Modo</span>
          <strong>{editingId ? `Editando #${editingId}` : 'Creación'}</strong>
        </article>
      </div>

      <nav className="sub-tabs products-subtabs products-module-subtabs">
        <button type="button" className={uiTab === 'catalogo' ? 'active' : ''} onClick={() => setUiTab('catalogo')}>
          <span className="products-tab-icon">📦</span>
          <span className="products-tab-label">Catálogo</span>
        </button>
        <button type="button" className={uiTab === 'maestros' ? 'active' : ''} onClick={() => setUiTab('maestros')}>
          <span className="products-tab-icon">🏷️</span>
          <span className="products-tab-label">Maestros</span>
        </button>
        <button
          type="button"
          className={uiTab === 'comercial' ? 'active' : ''}
          onClick={() => setUiTab('comercial')}
          title={editingId ? 'Configuración comercial del producto en edición' : 'Selecciona un producto para editar'}
          disabled={!canManageProducts}
        >
          <span className="products-tab-icon">💰</span>
          <span className="products-tab-label">Comercial</span>
        </button>
      </nav>

      {uiTab === 'catalogo' && (
        <>
          <div className="grid-form entity-filters">
            <label>
              Buscar
              <div className="with-suggest">
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSearchSuggestOpen(true);
                  }}
                  onFocus={() => {
                    if (searchSuggestions.length > 0) setSearchSuggestOpen(true);
                  }}
                  onBlur={() => {
                    window.setTimeout(() => setSearchSuggestOpen(false), 120);
                  }}
                  onKeyDown={(event) => {
                    if (searchSuggestOpen && searchSuggestions.length > 0) {
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        setSearchActiveIndex((prev) => Math.min(prev + 1, searchSuggestions.length - 1));
                        return;
                      }
                      if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        setSearchActiveIndex((prev) => Math.max(prev - 1, 0));
                        return;
                      }
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        const selected = searchSuggestions[searchActiveIndex >= 0 ? searchActiveIndex : 0];
                        if (selected) {
                          const selectedSearch = selected.sku ?? selected.name;
                          setSearch(selected.sku ? `[${selected.sku}] ${selected.name}` : selected.name);
                          setSearchSuggestOpen(false);
                          setSearchSuggestions([]);
                          void loadProducts(selectedSearch);
                        }
                        return;
                      }
                      if (event.key === 'Escape') {
                        setSearchSuggestOpen(false);
                        return;
                      }
                    }
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      setSearchSuggestOpen(false);
                      void loadProducts();
                    }
                  }}
                  placeholder="SKU, codigo de barras o nombre"
                  autoComplete="off"
                />
                {searchSearching && (
                  <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: '0.75rem', color: '#7a6f63' }}>
                    ...
                  </span>
                )}
                {searchSuggestOpen && searchSuggestions.length > 0 && (
                  <div className="suggest-box suggest-box--product">
                    {searchSuggestions.map((row, index) => (
                      <button
                        key={row.id}
                        type="button"
                        className={`suggest-item ${index === searchActiveIndex ? 'active' : ''}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          const selectedSearch = row.sku ?? row.name;
                          setSearch(row.sku ? `[${row.sku}] ${row.name}` : row.name);
                          setSearchSuggestOpen(false);
                          setSearchSuggestions([]);
                          void loadProducts(selectedSearch);
                        }}
                      >
                        <strong>{row.name}</strong>
                        <span className="suggest-sku">{row.sku ?? 'SIN-SKU'}</span>
                        {row.category_name && <span className="suggest-unit">{row.category_name}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </label>
            <label>
              Estado
              <select value={status} onChange={(event) => setStatus(event.target.value as 'all' | '1' | '0')}>
                <option value="all">Todos</option>
                <option value="1">Activos</option>
                <option value="0">Inactivos</option>
              </select>
            </label>
            <label>
              Tipo
              <select value={natureFilter} onChange={(event) => setNatureFilter(event.target.value as 'ALL' | 'PRODUCT' | 'SUPPLY')}>
                <option value="ALL">Todos</option>
                <option value="SUPPLY">Insumos</option>
                <option value="PRODUCT">Producto/Carta</option>
              </select>
            </label>
            <div className="entity-filter-action">
              <button type="button" onClick={() => void loadProducts()} disabled={loading}>
                Buscar
              </button>
            </div>
          </div>

          {isRestaurant && catalogCategories.length > 0 && (
            <div className="products-category-filter" aria-label="Filtrar carta por categoría">
              <span className="products-category-filter__label">Categorías</span>
              <div className="products-category-filter__chips">
                <button
                  type="button"
                  className={categoryFilter === 'ALL' ? 'is-active' : ''}
                  onClick={() => {
                    setCategoryFilter('ALL');
                    setProductsPage(1);
                  }}
                >
                  Todas
                </button>
                {catalogCategories.map((category) => (
                  <button
                    type="button"
                    key={category}
                    className={categoryFilter === category ? 'is-active' : ''}
                    onClick={() => {
                      setCategoryFilter(category);
                      setProductsPage(1);
                    }}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="table-wrap products-table-wrap">
            <h4>{isRestaurant ? 'Catalogo de carta e insumos' : 'Catalogo de productos'}</h4>
            <table className="inventory-table products-catalog-table">
              <thead>
                <tr>
                  <th>N°</th>
                  <th>SKU</th>
                  <th>Nombre</th>
                  <th>Tipo</th>
                  <th>Categoría</th>
                  <th>Línea</th>
                  <th>Marca</th>
                  <th>Unidad</th>
                  <th>Stock</th>
                  <th>Precio Venta</th>
                  <th>Costo comercial</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {paginatedProducts.map((row, prodIdx) => (
                  <tr key={row.id}>
                    <td>{(productsPage - 1) * productsPerPage + prodIdx + 1}</td>
                    <td>{row.sku ?? '-'}</td>
                    <td>{row.name}</td>
                    <td>{row.product_nature === 'SUPPLY' ? 'Insumo' : 'Producto'}</td>
                    <td>{row.category_name ?? 'Sin categoría'}</td>
                    <td>{row.line_name ?? '-'}</td>
                    <td>{row.brand_name ?? '-'}</td>
                    <td>{row.unit_code ?? row.unit_name ?? '-'}</td>
                    <td>{(stockByProductId.get(row.id) ?? 0).toFixed(3)}</td>
                    <td>{row.sale_price}</td>
                    <td>{row.cost_price}</td>
                    <td>{Number(row.status) === 1 ? 'ACTIVO' : 'INACTIVO'}</td>
                    <td>
                      <div className="products-catalog-actions">
                        <button type="button" className="products-row-action products-row-action-edit" onClick={() => void startEdit(row)} title="Editar" aria-label="Editar producto">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9"></path>
                            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
                          </svg>
                        </button>
                        <button type="button" className="products-row-action" onClick={() => void openCommercialConfig(row)} title="Conversión y unidades" aria-label="Abrir configuracion comercial">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 12h18"></path>
                            <path d="M12 3l9 9-9 9"></path>
                          </svg>
                        </button>
                        <button type="button" className={Number(row.status) === 1 ? 'products-row-action products-row-action-toggle is-danger' : 'products-row-action products-row-action-toggle is-ok'} onClick={() => void toggleProduct(row)} title={Number(row.status) === 1 ? 'Desactivar' : 'Activar'} aria-label={Number(row.status) === 1 ? 'Desactivar producto' : 'Activar producto'}>
                          {Number(row.status) === 1 ? (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M6 6l12 12"></path>
                              <path d="M18 6L6 18"></path>
                            </svg>
                          ) : (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12"></polyline>
                            </svg>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {paginatedProducts.length === 0 && (
                  <tr>
                    <td colSpan={13}>No hay registros para el filtro actual.</td>
                  </tr>
                )}
              </tbody>
            </table>
            {totalProductsPages > 1 && (
              <div className="inventory-pagination">
                <button
                  type="button"
                  onClick={() => setProductsPage(1)}
                  disabled={productsPage === 1}
                >
                  « Inicio
                </button>
                <button
                  type="button"
                  onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                  disabled={productsPage === 1}
                >
                  ← Anterior
                </button>
                <span className="pagination-info">
                  Página {productsPage} de {totalProductsPages} — {filteredRows.length} registros
                </span>
                <button
                  type="button"
                  onClick={() => setProductsPage((p) => Math.min(totalProductsPages, p + 1))}
                  disabled={productsPage === totalProductsPages}
                >
                  Siguiente →
                </button>
                <button
                  type="button"
                  onClick={() => setProductsPage(totalProductsPages)}
                  disabled={productsPage === totalProductsPages}
                >
                  Última »
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {showFormModal && (
        <div className="products-form-modal-overlay" onClick={() => !loading && resetForm()}>
          <div className="products-form-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="products-form-modal-close" onClick={() => resetForm()}>✕</button>
            <form className="grid-form entity-editor products-editor products-modal-editor" onSubmit={saveProduct}>
              <h4>{editingId ? `Editar producto #${editingId}` : 'Nuevo producto'}</h4>
              {editMode === 'quick' ? (
                <>
                  <p className="products-form-help products-field-span-full">
                    {editingId
                      ? 'Actualiza lo más importante rápidamente. Para modificar todos los datos, abre la edición completa.'
                      : 'Crea el producto en un solo paso. Los datos avanzados son opcionales y puedes completarlos después.'}
                  </p>
                  <div className="products-section-title products-field-span-full">Datos esenciales</div>
                  <label className="products-field-span-full">
                    Nombre del producto
                    <input
                      value={form.name}
                      onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                      placeholder={isRestaurant ? 'Ej. Arroz chaufa' : 'Ej. Producto nuevo'}
                      autoFocus
                      required
                    />
                  </label>
                  <label>
                    Precio de venta
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.sale_price}
                      onChange={(event) => setForm((prev) => ({ ...prev, sale_price: Number(event.target.value) }))}
                      required
                    />
                  </label>
                  <label>
                    Unidad de venta
                    <select
                      value={form.unit_id ?? ''}
                      onChange={(event) => setForm((prev) => ({ ...prev, unit_id: event.target.value ? Number(event.target.value) : null }))}
                      required
                    >
                      <option value="">Seleccionar unidad</option>
                      {units.map((row) => (
                        <option key={row.id} value={row.id}>{(row.code ?? '').trim()} {row.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Categoría
                    <select
                      value={form.category_id ?? ''}
                      onChange={(event) => setForm((prev) => ({ ...prev, category_id: event.target.value ? Number(event.target.value) : null }))}
                    >
                      <option value="">Sin categoría</option>
                      {categories.filter((row) => row.status === 1).map((row) => (
                        <option key={row.id} value={row.id}>{row.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tipo de producto
                    <select
                      value={form.product_nature}
                      onChange={(event) => setForm((prev) => ({ ...prev, product_nature: event.target.value as 'PRODUCT' | 'SUPPLY' }))}
                    >
                      <option value="PRODUCT">{isRestaurant ? 'Plato o bebida' : 'Producto'}</option>
                      <option value="SUPPLY">Insumo</option>
                    </select>
                  </label>
                  {editingId && (
                    <label>
                      Estado
                      <select
                        value={form.status}
                        onChange={(event) => setForm((prev) => ({ ...prev, status: Number(event.target.value) }))}
                      >
                        <option value={1}>Activo</option>
                        <option value={0}>Inactivo</option>
                      </select>
                    </label>
                  )}
                  <label className="products-field-span-full">
                    Imagen (opcional)
                    <input
                      value={form.image_url}
                      maxLength={500}
                      placeholder="Pega una URL de imagen si la tienes"
                      onChange={(event) => setForm((prev) => ({ ...prev, image_url: event.target.value }))}
                    />
                  </label>
                  <div className="products-edit-mode-switch products-field-span-full">
                    <span>
                      {editingId
                        ? '¿Necesitas modificar SKU, stock, trazabilidad u otros datos?'
                        : '¿Necesitas registrar SKU, clasificación, stock o trazabilidad desde ahora?'}
                    </span>
                    <button type="button" onClick={() => { setEditMode('advanced'); setFormStep(1); }}>
                      {editingId ? 'Editar datos completos' : 'Completar datos avanzados'}
                    </button>
                  </div>
                </>
              ) : (
                <>
              <p className="products-form-help products-field-span-full">
                {editingId
                  ? 'Estás en la edición completa. Sigue las etapas solo si necesitas modificar información avanzada.'
                  : 'Estás completando la ficha avanzada. Puedes guardar ahora o regresar a la creación rápida.'}
              </p>
              <div className="products-edit-mode-switch products-field-span-full">
                <span>{editingId ? 'Para cambios habituales puedes volver al modo simple.' : 'Los datos avanzados son opcionales.'}</span>
                <button type="button" onClick={() => setEditMode('quick')}>
                  {editingId ? 'Volver a edición rápida' : 'Volver a creación rápida'}
                </button>
              </div>
              <div className="products-form-stepper products-field-span-full">
                <button type="button" className={formStep === 1 ? 'active' : ''} onClick={() => setFormStep(1)}>
                  <strong>1</strong><span>Identificación</span>
                </button>
                <button type="button" className={formStep === 2 ? 'active' : ''} onClick={() => setFormStep(2)}>
                  <strong>2</strong><span>Clasificación</span>
                </button>
                <button type="button" className={formStep === 3 ? 'active' : ''} onClick={() => setFormStep(3)}>
                  <strong>3</strong><span>Precios y cierre</span>
                </button>
              </div>
              {hasInactiveSelectedMaster && (
                <p className="notice products-field-span-full" style={{ marginTop: '-2px' }}>
                  Este producto tiene un maestro asociado inactivo o no disponible. Se muestra como valor actual para que puedas mantenerlo o cambiarlo.
                </p>
              )}
              {formStep === 1 && (
                <>
              <div className="products-section-title products-field-span-full">Identificación</div>
              <label>
                SKU
                <input value={form.sku} onChange={(event) => setForm((prev) => ({ ...prev, sku: event.target.value }))} />
              </label>
              <label>
                Codigo de barras
                <input value={form.barcode} onChange={(event) => setForm((prev) => ({ ...prev, barcode: event.target.value }))} />
              </label>
              <label>
                Nombre
                <input value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} required />
              </label>
                </>
              )}

              {formStep === 2 && (
                <>
              <div className="products-section-title products-field-span-full">Clasificación</div>
              <label>
                Unidad
                <select
                  value={form.unit_id ?? ''}
                  onChange={(event) => setForm((prev) => ({ ...prev, unit_id: event.target.value ? Number(event.target.value) : null }))}
                >
                  <option value="">Seleccionar</option>
                  {units.map((row) => (
                    <option key={row.id} value={row.id}>{(row.code ?? '').trim()} {row.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Categoria
                <select
                  value={form.category_id ?? ''}
                  onChange={(event) => setForm((prev) => ({ ...prev, category_id: event.target.value ? Number(event.target.value) : null }))}
                >
                  <option value="">Seleccionar</option>
                  {categories.map((row) => (
                    <option key={row.id} value={row.id}>{row.name}</option>
                  ))}
                </select>
              </label>
              <div className="master-quick-add">
                <input
                  placeholder="Nueva categoría..."
                  value={newCategoryName}
                  onChange={(event) => setNewCategoryName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void quickCreateMaster(
                        'category',
                        newCategoryName,
                        setCategories,
                        'category_id',
                        () => setNewCategoryName('')
                      );
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={!canManageProductMasters || masterSavingKind !== null || !newCategoryName.trim()}
                  onClick={() => void quickCreateMaster(
                    'category',
                    newCategoryName,
                    setCategories,
                    'category_id',
                    () => setNewCategoryName('')
                  )}
                >
                  {masterSavingKind === 'category' ? 'Agregando...' : 'Agregar'}
                </button>
              </div>

              <label>
                Tipo
                <select
                  value={form.product_nature}
                  onChange={(event) => setForm((prev) => ({ ...prev, product_nature: event.target.value as 'PRODUCT' | 'SUPPLY' }))}
                >
                  <option value="PRODUCT">{isRestaurant ? 'Producto de carta (plato/bebida)' : 'Producto'}</option>
                  <option value="SUPPLY">Insumo</option>
                </select>
              </label>

              <div className="master-select-row products-master-field">
                <label>
                  Línea
                  <select
                    value={form.line_id ?? ''}
                    onChange={(event) => setForm((prev) => ({ ...prev, line_id: event.target.value ? Number(event.target.value) : null }))}
                  >
                    <option value="">Sin línea</option>
                    {form.line_id !== null && !lines.some((r) => r.id === form.line_id && r.status === 1) && (
                      <option value={form.line_id}>Actual: {lineNameById.get(form.line_id) ?? `ID ${form.line_id}`} (inactiva)</option>
                    )}
                    {lines.filter((r) => r.status === 1).map((row) => (
                      <option key={row.id} value={row.id}>{row.name}</option>
                    ))}
                  </select>
                </label>
                <div className="master-quick-add">
                  <input
                    placeholder="Nueva línea..."
                    value={newLineName}
                    onChange={(e) => setNewLineName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void quickCreateMaster('line', newLineName, setLines, 'line_id', () => setNewLineName('')); } }}
                  />
                  <button
                    type="button"
                    disabled={!canManageProductMasters || masterSavingKind !== null || !newLineName.trim()}
                    onClick={() => void quickCreateMaster('line', newLineName, setLines, 'line_id', () => setNewLineName(''))}
                  >
              {masterSavingKind === 'line' ? 'Agregando...' : 'Agregar'}
            </button>
          </div>
        </div>

        <div className="products-section-title products-field-span-full">Precios y datos adicionales</div>

        <div className="master-select-row products-master-field">
          <label>
            Marca
            <select
              value={form.brand_id ?? ''}
              onChange={(event) => setForm((prev) => ({ ...prev, brand_id: event.target.value ? Number(event.target.value) : null }))}
            >
              <option value="">Sin marca</option>
              {form.brand_id !== null && !brands.some((r) => r.id === form.brand_id && r.status === 1) && (
                <option value={form.brand_id}>Actual: {brandNameById.get(form.brand_id) ?? `ID ${form.brand_id}`} (inactiva)</option>
              )}
              {brands.filter((r) => r.status === 1).map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </label>
          <div className="master-quick-add">
            <input
              placeholder="Nueva marca..."
              value={newBrandName}
              onChange={(e) => setNewBrandName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void quickCreateMaster('brand', newBrandName, setBrands, 'brand_id', () => setNewBrandName('')); } }}
            />
            <button
              type="button"
              disabled={!canManageProductMasters || masterSavingKind !== null || !newBrandName.trim()}
              onClick={() => void quickCreateMaster('brand', newBrandName, setBrands, 'brand_id', () => setNewBrandName(''))}
            >
              {masterSavingKind === 'brand' ? 'Agregando...' : 'Agregar'}
            </button>
          </div>
        </div>

        <div className="master-select-row products-master-field">
          <label>
            Ubicación
            <select
              value={form.location_id ?? ''}
              onChange={(event) => setForm((prev) => ({ ...prev, location_id: event.target.value ? Number(event.target.value) : null }))}
            >
              <option value="">Sin ubicación</option>
              {form.location_id !== null && !locations.some((r) => r.id === form.location_id && r.status === 1) && (
                <option value={form.location_id}>Actual: {locationNameById.get(form.location_id) ?? `ID ${form.location_id}`} (inactiva)</option>
              )}
              {locations.filter((r) => r.status === 1).map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </label>
          <div className="master-quick-add">
            <input
              placeholder="Nueva ubicación..."
              value={newLocationName}
              onChange={(e) => setNewLocationName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void quickCreateMaster('location', newLocationName, setLocations, 'location_id', () => setNewLocationName('')); } }}
            />
            <button
              type="button"
              disabled={!canManageProductMasters || masterSavingKind !== null || !newLocationName.trim()}
              onClick={() => void quickCreateMaster('location', newLocationName, setLocations, 'location_id', () => setNewLocationName(''))}
            >
              {masterSavingKind === 'location' ? 'Agregando...' : 'Agregar'}
            </button>
          </div>
        </div>

        <div className="master-select-row products-master-field">
          <label>
            Garantía
            <select
              value={form.warranty_id ?? ''}
              onChange={(event) => setForm((prev) => ({ ...prev, warranty_id: event.target.value ? Number(event.target.value) : null }))}
            >
              <option value="">Sin garantía</option>
              {form.warranty_id !== null && !warranties.some((r) => r.id === form.warranty_id && r.status === 1) && (
                <option value={form.warranty_id}>Actual: {warrantyNameById.get(form.warranty_id) ?? `ID ${form.warranty_id}`} (inactiva)</option>
              )}
              {warranties.filter((r) => r.status === 1).map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </label>
          <div className="master-quick-add">
            <input
              placeholder="Nueva garantía..."
              value={newWarrantyName}
              onChange={(e) => setNewWarrantyName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void quickCreateMaster('warranty', newWarrantyName, setWarranties, 'warranty_id', () => setNewWarrantyName('')); } }}
            />
            <button
              type="button"
              disabled={!canManageProductMasters || masterSavingKind !== null || !newWarrantyName.trim()}
              onClick={() => void quickCreateMaster('warranty', newWarrantyName, setWarranties, 'warranty_id', () => setNewWarrantyName(''))}
            >
              {masterSavingKind === 'warranty' ? 'Agregando...' : 'Agregar'}
            </button>
          </div>
        </div>
          </>
        )}

        {formStep === 3 && (
          <>
        <div className="products-section-title products-field-span-full">Precios y datos adicionales</div>
        <label>
          Código SUNAT
          <input
            value={form.sunat_code}
            maxLength={40}
            onChange={(event) => setForm((prev) => ({ ...prev, sunat_code: event.target.value }))}
          />
        </label>
        <label>
          Comisión vendedor (%)
          <input
            type="number"
            step="0.01"
            min="0"
            max="100"
            value={form.seller_commission_percent}
            onChange={(event) => setForm((prev) => ({ ...prev, seller_commission_percent: Number(event.target.value) }))}
          />
        </label>
        <label>
          Precio venta
          <input
            type="number"
            step="0.01"
            min="0"
            value={form.sale_price}
            onChange={(event) => setForm((prev) => ({ ...prev, sale_price: Number(event.target.value) }))}
          />
        </label>
        <label>
          Costo comercial (con IGV)
          <input
            type="number"
            step="0.01"
            min="0"
            value={form.cost_price}
            onChange={(event) => setForm((prev) => ({ ...prev, cost_price: Number(event.target.value) }))}
          />
          <small className="products-field-hint">El costo se registra como valor comercial. Internamente se normaliza para margen y stock.</small>
        </label>
        <label>
          URL Imagen
          <input
            value={form.image_url}
            maxLength={500}
            placeholder="https://..."
            onChange={(event) => setForm((prev) => ({ ...prev, image_url: event.target.value }))}
          />
        </label>
        {form.image_url && (
          <div className="product-image-preview products-field-span-full">
            <img src={form.image_url} alt="Vista previa" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
          </div>
        )}
        <label className="products-checkbox-field">
          <input
            type="checkbox"
            checked={form.is_stockable}
            onChange={(event) => setForm((prev) => ({ ...prev, is_stockable: event.target.checked }))}
          />
          Es stockeable
        </label>
        <label className="products-checkbox-field">
          <input
            type="checkbox"
            checked={form.lot_tracking}
            onChange={(event) => setForm((prev) => ({ ...prev, lot_tracking: event.target.checked }))}
          />
          Control por lote
        </label>
        <label className="products-checkbox-field">
          <input
            type="checkbox"
            checked={form.has_expiration}
            onChange={(event) => setForm((prev) => ({ ...prev, has_expiration: event.target.checked }))}
          />
          Control de vencimiento
        </label>
        <label>
          Estado
          <select value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: Number(event.target.value) }))}>
            <option value={1}>ACTIVO</option>
            <option value={0}>INACTIVO</option>
          </select>
        </label>
        <div className="products-section-title products-field-span-full">Trazabilidad de stock</div>
        <label>
          {editingId ? 'Ajuste de stock (+ ingreso / - salida)' : 'Stock inicial'}
          <input
            type="number"
            step="0.001"
            value={stockTraceability.qty}
            onChange={(event) => setStockTraceability((prev) => ({ ...prev, qty: event.target.value }))}
            placeholder={editingId ? 'Ej: 5 o -2' : 'Ej: 10'}
          />
        </label>
        <label>
          Costo para trazabilidad
          <input
            type="number"
            step="0.0001"
            min="0"
            value={stockTraceability.cost}
            onChange={(event) => setStockTraceability((prev) => ({ ...prev, cost: event.target.value }))}
            placeholder="0.00"
          />
        </label>
        <label>
          Almacén código (opcional)
          <input
            maxLength={80}
            value={stockTraceability.warehouse_code}
            onChange={(event) => setStockTraceability((prev) => ({ ...prev, warehouse_code: event.target.value.toUpperCase() }))}
            placeholder="PRINCIPAL"
          />
          <small className="products-field-hint">Si va vacío, se usa almacén principal/preferente.</small>
        </label>
        <label>
          Nota de trazabilidad
          <input
            maxLength={255}
            value={stockTraceability.note}
            onChange={(event) => setStockTraceability((prev) => ({ ...prev, note: event.target.value }))}
            placeholder={editingId ? 'Ajuste por corrección de inventario' : 'Stock inicial desde Nuevo producto'}
          />
        </label>
          </>
        )}
                </>
              )}

        <div className="entity-actions wide products-modal-actions">
          {editingId && editMode === 'advanced' ? (
            <>
              {formStep > 1 && (
                <button type="button" onClick={() => setFormStep((prev) => (Math.max(1, prev - 1) as ProductFormStep))}>
                  Anterior
                </button>
              )}
              {formStep < 3 && (
                <button
                  type="button"
                  onClick={() => setFormStep((prev) => (Math.min(3, prev + 1) as ProductFormStep))}
                  disabled={formStep === 1 && !form.name.trim()}
                >
                  Siguiente
                </button>
              )}
              {formStep === 3 && (
                <button type="submit" disabled={loading || !canManageProducts}>Guardar cambios</button>
              )}
            </>
          ) : (
            <button type="submit" disabled={loading || !canManageProducts || !form.name.trim() || form.unit_id === null}>
              {loading ? (editingId ? 'Guardando...' : 'Creando...') : (editingId ? 'Guardar cambios' : 'Crear producto')}
            </button>
          )}
          <button type="button" onClick={() => resetForm()}>Limpiar</button>
          <button type="button" className="danger" onClick={() => resetForm()}>Cerrar</button>
        </div>
            </form>
          </div>
        </div>
      )}

      {uiTab === 'maestros' && (
      <section className="entity-editor product-masters-admin">
        <div className="masters-admin-heading">
          <div>
            <span className="masters-admin-eyebrow">Catálogo</span>
            <h4>Maestros de producto</h4>
            <p>Desde aquí puedes crear y editar categorías, líneas, marcas y demás datos usados por tus productos.</p>
          </div>
          <span className="masters-admin-guide">Empieza por Categorías</span>
        </div>
        {!canManageProductMasters && (
          <p className="notice">Tu perfil no tiene permiso para editar maestros. Solo puedes consultar.</p>
        )}

        <div className="master-admin-grid">
          <article>
            <div className="master-card-heading">
              <h5>Categorías <small>{categories.length}</small></h5>
              <span className="master-card-description">Agrupa tus platos y productos.</span>
            </div>
            <div className="master-admin-create">
              <input
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                placeholder="Nueva categoría"
                maxLength={120}
                disabled={!canManageProductMasters || masterSavingKind === 'category'}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void quickCreateMaster('category', newCategoryName, setCategories, 'category_id', () => setNewCategoryName(''));
                  }
                }}
              />
              <button
                type="button"
                onClick={() => void quickCreateMaster('category', newCategoryName, setCategories, 'category_id', () => setNewCategoryName(''))}
                disabled={!canManageProductMasters || masterSavingKind === 'category' || !newCategoryName.trim()}
              >
                {masterSavingKind === 'category' ? 'Creando...' : 'Crear'}
              </button>
            </div>
            <ul>
              {categories.map((row) => (
                <li key={`category-${row.id}`}>
                  <div className="master-item-main">
                    <span className="master-item-name">{row.name}</span>
                    <span className="master-item-status">{row.status === 1 ? 'ACTIVO' : 'INACTIVO'}</span>
                  </div>
                  <button type="button" disabled={!canManageProductMasters} onClick={() => setEditingMaster({ kind: 'category', id: row.id, name: row.name, status: row.status ?? 1 })}>Editar</button>
                </li>
              ))}
              {categories.length === 0 && <li className="empty">Sin categorías</li>}
            </ul>
          </article>

          <article>
            <div className="master-card-heading"><h5>Líneas <small>{lines.length}</small></h5><span className="master-card-description">Clasifica familias de productos.</span></div>
            <div className="master-admin-create">
              <input value={newLineName} onChange={(event) => setNewLineName(event.target.value)} placeholder="Nueva línea" maxLength={120} disabled={!canManageProductMasters || masterSavingKind === 'line'} />
              <button type="button" onClick={() => void quickCreateMaster('line', newLineName, setLines, 'line_id', () => setNewLineName(''))} disabled={!canManageProductMasters || masterSavingKind === 'line' || !newLineName.trim()}>{masterSavingKind === 'line' ? 'Creando...' : 'Crear'}</button>
            </div>
            <ul>
              {lines.map((row) => (
                <li key={`line-${row.id}`}>
                  <div className="master-item-main">
                    <span className="master-item-name">{row.name}</span>
                    <span className="master-item-status">{row.status === 1 ? 'ACTIVO' : 'INACTIVO'}</span>
                  </div>
                  <button type="button" disabled={!canManageProductMasters} onClick={() => setEditingMaster({ kind: 'line', id: row.id, name: row.name, status: row.status })}>Editar</button>
                </li>
              ))}
              {lines.length === 0 && <li className="empty">Sin líneas</li>}
            </ul>
          </article>

          <article>
            <div className="master-card-heading"><h5>Marcas <small>{brands.length}</small></h5><span className="master-card-description">Identifica el fabricante o marca.</span></div>
            <div className="master-admin-create">
              <input value={newBrandName} onChange={(event) => setNewBrandName(event.target.value)} placeholder="Nueva marca" maxLength={120} disabled={!canManageProductMasters || masterSavingKind === 'brand'} />
              <button type="button" onClick={() => void quickCreateMaster('brand', newBrandName, setBrands, 'brand_id', () => setNewBrandName(''))} disabled={!canManageProductMasters || masterSavingKind === 'brand' || !newBrandName.trim()}>{masterSavingKind === 'brand' ? 'Creando...' : 'Crear'}</button>
            </div>
            <ul>
              {brands.map((row) => (
                <li key={`brand-${row.id}`}>
                  <div className="master-item-main">
                    <span className="master-item-name">{row.name}</span>
                    <span className="master-item-status">{row.status === 1 ? 'ACTIVO' : 'INACTIVO'}</span>
                  </div>
                  <button type="button" disabled={!canManageProductMasters} onClick={() => setEditingMaster({ kind: 'brand', id: row.id, name: row.name, status: row.status })}>Editar</button>
                </li>
              ))}
              {brands.length === 0 && <li className="empty">Sin marcas</li>}
            </ul>
          </article>

          <article>
            <div className="master-card-heading"><h5>Ubicaciones <small>{locations.length}</small></h5><span className="master-card-description">Define dónde se almacena.</span></div>
            <div className="master-admin-create">
              <input value={newLocationName} onChange={(event) => setNewLocationName(event.target.value)} placeholder="Nueva ubicación" maxLength={120} disabled={!canManageProductMasters || masterSavingKind === 'location'} />
              <button type="button" onClick={() => void quickCreateMaster('location', newLocationName, setLocations, 'location_id', () => setNewLocationName(''))} disabled={!canManageProductMasters || masterSavingKind === 'location' || !newLocationName.trim()}>{masterSavingKind === 'location' ? 'Creando...' : 'Crear'}</button>
            </div>
            <ul>
              {locations.map((row) => (
                <li key={`location-${row.id}`}>
                  <div className="master-item-main">
                    <span className="master-item-name">{row.name}</span>
                    <span className="master-item-status">{row.status === 1 ? 'ACTIVO' : 'INACTIVO'}</span>
                  </div>
                  <button type="button" disabled={!canManageProductMasters} onClick={() => setEditingMaster({ kind: 'location', id: row.id, name: row.name, status: row.status })}>Editar</button>
                </li>
              ))}
              {locations.length === 0 && <li className="empty">Sin ubicaciones</li>}
            </ul>
          </article>

          <article>
            <div className="master-card-heading"><h5>Garantías <small>{warranties.length}</small></h5><span className="master-card-description">Configura la cobertura del producto.</span></div>
            <div className="master-admin-create">
              <input value={newWarrantyName} onChange={(event) => setNewWarrantyName(event.target.value)} placeholder="Nueva garantía" maxLength={120} disabled={!canManageProductMasters || masterSavingKind === 'warranty'} />
              <button type="button" onClick={() => void quickCreateMaster('warranty', newWarrantyName, setWarranties, 'warranty_id', () => setNewWarrantyName(''))} disabled={!canManageProductMasters || masterSavingKind === 'warranty' || !newWarrantyName.trim()}>{masterSavingKind === 'warranty' ? 'Creando...' : 'Crear'}</button>
            </div>
            <ul>
              {warranties.map((row) => (
                <li key={`warranty-${row.id}`}>
                  <div className="master-item-main">
                    <span className="master-item-name">{row.name}</span>
                    <span className="master-item-status">{row.status === 1 ? 'ACTIVO' : 'INACTIVO'}</span>
                  </div>
                  <button type="button" disabled={!canManageProductMasters} onClick={() => setEditingMaster({ kind: 'warranty', id: row.id, name: row.name, status: row.status })}>Editar</button>
                </li>
              ))}
              {warranties.length === 0 && <li className="empty">Sin garantías</li>}
            </ul>
          </article>
        </div>

        {editingMaster && canManageProductMasters && (
          <div className="master-editor-inline">
            <strong>Editar {editingMaster.kind === 'category' ? 'Categoría' : editingMaster.kind === 'line' ? 'Línea' : editingMaster.kind === 'brand' ? 'Marca' : editingMaster.kind === 'location' ? 'Ubicación' : 'Garantía'}</strong>
            <div className="master-editor-fields">
              <input
                value={editingMaster.name}
                onChange={(event) => setEditingMaster((prev) => (prev ? { ...prev, name: event.target.value } : prev))}
                maxLength={120}
              />
              <select
                value={editingMaster.status}
                onChange={(event) => setEditingMaster((prev) => (prev ? { ...prev, status: Number(event.target.value) } : prev))}
              >
                <option value={1}>ACTIVO</option>
                <option value={0}>INACTIVO</option>
              </select>
              <button type="button" onClick={() => void saveEditedMaster()} disabled={editingMasterSaving}>
                {editingMasterSaving ? 'Guardando...' : 'Guardar'}
              </button>
              <button type="button" className="danger" onClick={() => setEditingMaster(null)} disabled={editingMasterSaving}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>
      )}

      {uiTab === 'comercial' && editingId && commercialConfig && (
        <section className="entity-editor product-commerce-panel">
          <h4>Configuracion comercial avanzada</h4>
          <p className="commerce-hint">
            Define unidades de venta, conversiones y precios mayoristas para este producto.
          </p>
          <p className="commerce-hint">
            Producto seleccionado: <strong>{form.name || `Producto #${editingId}`}</strong>
            {form.sku ? ` · SKU ${form.sku}` : ''}
          </p>

          <div className="commerce-flags">
            <span className={commercialConfig.features.PRODUCT_MULTI_UOM ? 'flag-on' : 'flag-off'}>
              Multiples unidades: {commercialConfig.features.PRODUCT_MULTI_UOM ? 'ACTIVO' : 'INACTIVO'}
            </span>
            <span className={commercialConfig.features.PRODUCT_UOM_CONVERSIONS ? 'flag-on' : 'flag-off'}>
              Conversiones: {commercialConfig.features.PRODUCT_UOM_CONVERSIONS ? 'ACTIVO' : 'INACTIVO'}
            </span>
            <span className={commercialConfig.features.PRODUCT_WHOLESALE_PRICING ? 'flag-on' : 'flag-off'}>
              Precio mayorista: {commercialConfig.features.PRODUCT_WHOLESALE_PRICING ? 'ACTIVO' : 'INACTIVO'}
            </span>
          </div>

          {commercialConfig.features.PRODUCT_MULTI_UOM && (
            <div className="commerce-block">
              <h5>Unidades de venta del producto</h5>
              <div className="grid-form">
                <label>
                  Agregar unidad
                  <select
                    value={unitToAdd ?? ''}
                    onChange={(event) => setUnitToAdd(event.target.value ? Number(event.target.value) : null)}
                  >
                    <option value="">Seleccionar</option>
                    {commercialConfig.enabled_units.map((row) => (
                      <option key={row.id} value={row.id}>
                        {(row.code ?? '').trim()} {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="entity-actions">
                  <button type="button" onClick={addCommercialUnit}>Agregar unidad</button>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Unidad</th>
                      <th>Base</th>
                      <th>Estado</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {commercialUnits.map((row) => (
                      <tr key={row.unit_id}>
                        <td>{row.code} - {row.name}</td>
                        <td>
                          <input
                            type="radio"
                            name="base_unit"
                            checked={row.is_base}
                            onChange={() => setBaseUnit(row.unit_id)}
                          />
                        </td>
                        <td>
                          <select
                            value={row.status}
                            onChange={(event) =>
                              setCommercialUnits((prev) =>
                                prev.map((item) =>
                                  item.unit_id === row.unit_id ? { ...item, status: Number(event.target.value) } : item
                                )
                              )
                            }
                          >
                            <option value={1}>ACTIVO</option>
                            <option value={0}>INACTIVO</option>
                          </select>
                        </td>
                        <td>
                          <button type="button" className="danger" onClick={() => removeCommercialUnit(row.unit_id)}>
                            Quitar
                          </button>
                        </td>
                      </tr>
                    ))}
                    {commercialUnits.length === 0 && (
                      <tr>
                        <td colSpan={4}>No hay unidades de venta configuradas.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {commercialConfig.features.PRODUCT_UOM_CONVERSIONS && (
            <div className="commerce-block">
              <h5>Conversiones por producto</h5>
              <div className="grid-form">
                <label>
                  Desde unidad
                  <select
                    value={conversionDraft.from_unit_id || ''}
                    onChange={(event) =>
                      setConversionDraft((prev) => ({ ...prev, from_unit_id: Number(event.target.value) || 0 }))
                    }
                  >
                    <option value="">Seleccionar</option>
                    {commercialUnits.map((row) => (
                      <option key={row.unit_id} value={row.unit_id}>{row.code} - {row.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Hacia unidad
                  <select
                    value={conversionDraft.to_unit_id || ''}
                    onChange={(event) =>
                      setConversionDraft((prev) => ({ ...prev, to_unit_id: Number(event.target.value) || 0 }))
                    }
                  >
                    <option value="">Seleccionar</option>
                    {commercialUnits.map((row) => (
                      <option key={row.unit_id} value={row.unit_id}>{row.code} - {row.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Factor
                  <input
                    type="number"
                    step="0.000001"
                    min="0.000001"
                    value={conversionDraft.conversion_factor}
                    onChange={(event) =>
                      setConversionDraft((prev) => ({ ...prev, conversion_factor: Number(event.target.value) || 0 }))
                    }
                  />
                </label>
                <div className="entity-actions">
                  <button type="button" onClick={addConversion}>Agregar conversion</button>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Desde</th>
                      <th>Hacia</th>
                      <th>Factor</th>
                      <th>Estado</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {commercialConversions.map((row, index) => (
                      <tr key={`${row.from_unit_id}-${row.to_unit_id}-${index}`}>
                        <td>{row.from_unit_code} - {row.from_unit_name}</td>
                        <td>{row.to_unit_code} - {row.to_unit_name}</td>
                        <td>{Number(row.conversion_factor).toFixed(6)}</td>
                        <td>
                          <select
                            value={row.status}
                            onChange={(event) =>
                              setCommercialConversions((prev) =>
                                prev.map((item, idx) =>
                                  idx === index ? { ...item, status: Number(event.target.value) } : item
                                )
                              )
                            }
                          >
                            <option value={1}>ACTIVO</option>
                            <option value={0}>INACTIVO</option>
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => setCommercialConversions((prev) => prev.filter((_, idx) => idx !== index))}
                          >
                            Quitar
                          </button>
                        </td>
                      </tr>
                    ))}
                    {commercialConversions.length === 0 && (
                      <tr>
                        <td colSpan={5}>No hay conversiones configuradas.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {commercialConfig.features.PRODUCT_WHOLESALE_PRICING && (
            <div className="commerce-block">
              <h5>Precios por mayor</h5>
              <div className="grid-form">
                <label>
                  Escala
                  <select
                    value={wholesaleDraft.price_tier_id || ''}
                    onChange={(event) =>
                      setWholesaleDraft((prev) => ({ ...prev, price_tier_id: Number(event.target.value) || 0 }))
                    }
                  >
                    <option value="">Seleccionar</option>
                    {(commercialConfig.price_tiers ?? []).map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name} ({row.min_qty} - {row.max_qty ?? '...'} )
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Unidad (opcional)
                  <select
                    value={wholesaleDraft.unit_id || ''}
                    onChange={(event) =>
                      setWholesaleDraft((prev) => ({ ...prev, unit_id: Number(event.target.value) || 0 }))
                    }
                  >
                    <option value="">Todas</option>
                    {commercialUnits.map((row) => (
                      <option key={row.unit_id} value={row.unit_id}>{row.code} - {row.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Precio unitario
                  <input
                    type="number"
                    step="0.0001"
                    min="0"
                    value={wholesaleDraft.unit_price}
                    onChange={(event) =>
                      setWholesaleDraft((prev) => ({ ...prev, unit_price: Number(event.target.value) || 0 }))
                    }
                  />
                </label>
                <div className="entity-actions">
                  <button type="button" onClick={addWholesalePrice}>Agregar precio</button>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Escala</th>
                      <th>Unidad</th>
                      <th>Precio</th>
                      <th>Estado</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {commercialWholesale.map((row, index) => (
                      <tr key={`${row.price_tier_id}-${row.unit_id ?? 'all'}-${index}`}>
                        <td>{row.tier_name} ({row.min_qty} - {row.max_qty ?? '...'})</td>
                        <td>{row.unit_code ? `${row.unit_code} - ${row.unit_name}` : 'Todas'}</td>
                        <td>{Number(row.unit_price).toFixed(4)}</td>
                        <td>
                          <select
                            value={row.status}
                            onChange={(event) =>
                              setCommercialWholesale((prev) =>
                                prev.map((item, idx) =>
                                  idx === index ? { ...item, status: Number(event.target.value) } : item
                                )
                              )
                            }
                          >
                            <option value={1}>ACTIVO</option>
                            <option value={0}>INACTIVO</option>
                          </select>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => setCommercialWholesale((prev) => prev.filter((_, idx) => idx !== index))}
                          >
                            Quitar
                          </button>
                        </td>
                      </tr>
                    ))}
                    {commercialWholesale.length === 0 && (
                      <tr>
                        <td colSpan={5}>No hay precios por mayor configurados.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="entity-actions wide">
            <button type="button" onClick={() => void saveCommercialConfig()} disabled={commercialLoading}>
              {commercialLoading ? 'Guardando...' : 'Guardar configuracion comercial'}
            </button>
          </div>
        </section>
      )}

      {uiTab === 'comercial' && commercialLoading && editingId && (
        <section className="entity-editor product-commerce-panel">
          <h4>Cargando configuracion comercial...</h4>
          <p className="commerce-hint">Estamos trayendo las unidades y conversiones del producto seleccionado.</p>
          <p className="commerce-hint">
            Producto seleccionado: <strong>{form.name || `Producto #${editingId}`}</strong>
            {form.sku ? ` · SKU ${form.sku}` : ''}
          </p>
        </section>
      )}

      {uiTab === 'comercial' && (!editingId || !commercialConfig) && (
        <section className="entity-editor product-commerce-panel">
          <h4>Configuración comercial avanzada</h4>
          <p className="commerce-hint">Selecciona un producto desde Catálogo y pulsa Conversión para abrir esta sección sin pasar por el popup de edición.</p>
          {editingId && (
            <p className="commerce-hint">
              Producto seleccionado: <strong>{form.name || `Producto #${editingId}`}</strong>
              {form.sku ? ` · SKU ${form.sku}` : ''}
            </p>
          )}
          <div className="entity-actions">
            <button type="button" onClick={() => setUiTab('catalogo')}>Ir al catálogo</button>
          </div>
        </section>
      )}
    </section>
  );
}
