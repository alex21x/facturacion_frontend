import { useEffect, useMemo, useState } from 'react';
import { ProductsView } from './ProductsView';
import { fetchInventoryProducts } from '../../inventory/api';
import { assignRestaurantProductKitchen, createRestaurantKitchenPrinter, fetchRestaurantKitchenPrinters } from '../../restaurant/api';
import type { RestaurantKitchenPrinter, RestaurantProductKitchenAssignment } from '../../restaurant/types';
import type { InventoryProduct } from '../../inventory/types';

type RestaurantMenuProductsViewProps = {
  accessToken: string;
  activeVerticalCode?: string | null;
  branchId?: number | null;
};

export function RestaurantMenuProductsView({ accessToken, activeVerticalCode = null, branchId = null }: RestaurantMenuProductsViewProps) {
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [printers, setPrinters] = useState<RestaurantKitchenPrinter[]>([]);
  const [assignments, setAssignments] = useState<RestaurantProductKitchenAssignment[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<number | ''>('');
  const [selectedPrinterId, setSelectedPrinterId] = useState<number | ''>('');
  const [kitchenCode, setKitchenCode] = useState('SOLIDOS');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [printerName, setPrinterName] = useState('');
  const [printerKitchenCode, setPrinterKitchenCode] = useState('SOLIDOS');
  const [printerConnectionType, setPrinterConnectionType] = useState<'NETWORK' | 'LOCAL_AGENT'>('LOCAL_AGENT');
  const [printerHost, setPrinterHost] = useState('');
  const [printerPort, setPrinterPort] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage('');
    void Promise.all([
      fetchInventoryProducts(accessToken, { status: 1 }),
      fetchRestaurantKitchenPrinters(accessToken, branchId),
    ]).then(([productRows, kitchenData]) => {
      if (cancelled) return;
      setProducts(productRows.filter((product) => product.product_nature === 'PRODUCT'));
      setPrinters(kitchenData.data);
      setAssignments(kitchenData.assignments);
    }).catch((error: unknown) => {
      if (!cancelled) setMessage(error instanceof Error ? error.message : 'No se pudo cargar la configuración de cocina');
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [accessToken, branchId]);

  const selectedProduct = useMemo(
    () => products.find((product) => product.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  async function savePrinter(): Promise<void> {
    if (!branchId) {
      setMessage('Selecciona una sucursal antes de registrar una impresora.');
      return;
    }
    if (!printerName.trim()) {
      setMessage('Ingresa el nombre de la impresora.');
      return;
    }

    setSaving(true);
    setMessage('');
    try {
      await createRestaurantKitchenPrinter(accessToken, {
        branch_id: branchId,
        name: printerName.trim(),
        kitchen_code: printerKitchenCode,
        connection_type: printerConnectionType,
        host: printerHost.trim() || null,
        port: printerPort.trim() ? Number(printerPort) : null,
        is_enabled: true,
      });
      const kitchenData = await fetchRestaurantKitchenPrinters(accessToken, branchId);
      setPrinters(kitchenData.data);
      setAssignments(kitchenData.assignments);
      setPrinterName('');
      setPrinterHost('');
      setPrinterPort('');
      setMessage('Impresora registrada.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo registrar la impresora');
    } finally {
      setSaving(false);
    }
  }

  async function saveAssignment(): Promise<void> {
    if (!selectedProductId || !selectedPrinterId) {
      setMessage('Selecciona un plato y una impresora.');
      return;
    }

    setSaving(true);
    setMessage('');
    try {
      await assignRestaurantProductKitchen(accessToken, {
        product_id: selectedProductId,
        printer_id: selectedPrinterId,
        kitchen_code: kitchenCode,
      });
      const kitchenData = await fetchRestaurantKitchenPrinters(accessToken, branchId);
      setAssignments(kitchenData.assignments);
      setMessage('Asignación de cocina guardada.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la asignación');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <ProductsView
        accessToken={accessToken}
        activeVerticalCode={activeVerticalCode}
        uiProfile="RESTAURANT_MENU"
        defaultNatureFilter="PRODUCT"
      />
      <section className="product-commerce-panel restaurant-kitchen-panel" aria-label="Configuración de cocina">
        <div className="products-section-title">
          <div>
            <span className="products-section-kicker">RESTAURANT POS</span>
            <h2>Asignación de cocina e impresión</h2>
          </div>
          <span className="products-section-hint">Asigna cada plato a caldos o sólidos.</span>
        </div>
        {loading ? <p>Cargando configuración de cocina...</p> : (
          <div className="product-form-grid restaurant-kitchen-form">
            <label>
              Plato
              <select value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value ? Number(event.target.value) : '')}>
                <option value="">Seleccionar plato</option>
                {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
              </select>
            </label>
            <label>
              Cocina
              <select value={kitchenCode} onChange={(event) => setKitchenCode(event.target.value)}>
                <option value="CALDOS">Caldos</option>
                <option value="SOLIDOS">Sólidos</option>
              </select>
            </label>
            <label>
              Impresora
              <select value={selectedPrinterId} onChange={(event) => setSelectedPrinterId(event.target.value ? Number(event.target.value) : '')}>
                <option value="">Seleccionar impresora</option>
                {printers.filter((printer) => printer.is_enabled).map((printer) => (
                  <option key={printer.id} value={printer.id}>{printer.name} ({printer.kitchen_code})</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-primary" disabled={saving || !selectedProduct} onClick={() => void saveAssignment()}>
              {saving ? 'Guardando...' : 'Asignar plato'}
            </button>
          </div>
        )}
        {message && <p className="restaurant-kitchen-message" role="status">{message}</p>}
        {assignments.length > 0 && (
          <div className="products-table-wrap">
            <table className="products-table">
              <thead><tr><th>Plato</th><th>Cocina</th><th>Impresora</th></tr></thead>
              <tbody>
                {assignments.map((assignment) => (
                  <tr key={`${assignment.product_id}-${assignment.printer_id}`}>
                    <td>{assignment.product_name}</td>
                    <td>{assignment.kitchen_code}</td>
                    <td>{assignment.printer_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="products-section-title printer-config-title">
          <span className="products-section-kicker">IMPRESORAS</span>
          <span className="products-section-hint">Registra las impresoras disponibles en la sucursal activa.</span>
        </div>
        <div className="product-form-grid printer-form-grid restaurant-kitchen-form">
          <label>
            Nombre
            <input value={printerName} onChange={(event) => setPrinterName(event.target.value)} placeholder="Cocina sólidos" />
          </label>
          <label>
            Cocina
            <select value={printerKitchenCode} onChange={(event) => setPrinterKitchenCode(event.target.value)}>
              <option value="CALDOS">Caldos</option>
              <option value="SOLIDOS">Sólidos</option>
            </select>
          </label>
          <label>
            Conexión
            <select value={printerConnectionType} onChange={(event) => setPrinterConnectionType(event.target.value as 'NETWORK' | 'LOCAL_AGENT')}>
              <option value="LOCAL_AGENT">Agente local</option>
              <option value="NETWORK">Red</option>
            </select>
          </label>
          <label>
            Host/IP
            <input value={printerHost} onChange={(event) => setPrinterHost(event.target.value)} placeholder="192.168.1.50" />
          </label>
          <label>
            Puerto
            <input type="number" min="1" max="65535" value={printerPort} onChange={(event) => setPrinterPort(event.target.value)} placeholder="9100" />
          </label>
          <button type="button" className="btn-primary" disabled={saving || !branchId} onClick={() => void savePrinter()}>
            {saving ? 'Guardando...' : 'Registrar impresora'}
          </button>
        </div>
        {printers.length > 0 && (
          <div className="products-table-wrap">
            <table className="products-table">
              <thead><tr><th>Nombre</th><th>Cocina</th><th>Conexión</th><th>Estado</th></tr></thead>
              <tbody>
                {printers.map((printer) => (
                  <tr key={printer.id}>
                    <td>{printer.name}</td>
                    <td>{printer.kitchen_code}</td>
                    <td>{printer.connection_type === 'LOCAL_AGENT' ? 'Agente local' : `${printer.host ?? 'Red'}${printer.port ? `:${printer.port}` : ''}`}</td>
                    <td>{printer.is_enabled ? 'Activa' : 'Inactiva'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
