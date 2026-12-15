import { withTxn } from '../core/txn';
import type { Actor } from '../core/types';
import { ensureBranchCash, ensureChart } from '../modules/accounting/service';
import { createCustomer } from '../modules/customers/service';
import { post, type StockMovement } from '../modules/inventory/service';
import { addPrice, createPriceList } from '../modules/pricing/service';
import { createBrand, createCategory, createProduct } from '../modules/products/service';
import { buildGstin } from '../core/gstin';

interface SeededBranches {
  [code: string]: { id: string; code: string; locations: Record<string, string> };
}

interface Variant {
  sku: string;
  variantName: string;
  attributes?: Record<string, string>;
  mrpPaise: number;
  sellingPricePaise: number;
}

interface CatalogItem {
  name: string;
  category: string;
  hsn: string;
  gst: 0 | 5 | 12 | 18 | 28;
  serial?: boolean;
  sku?: string;
  mrpPaise?: number;
  sellingPricePaise?: number;
  costPaise?: number;
  variants?: Variant[];
}

const ITEMS: CatalogItem[] = [
  { name: 'ESP32 Development Board', category: 'Development Boards', hsn: '85423100', gst: 18, variants: [
    { sku: 'DSM-ESP32-30', variantName: '30-pin', attributes: { pins: '30' }, mrpPaise: 49900, sellingPricePaise: 44900 },
    { sku: 'DSM-ESP32-38', variantName: '38-pin Type-C', attributes: { pins: '38', port: 'Type-C' }, mrpPaise: 59900, sellingPricePaise: 54900 },
  ], costPaise: 28000 },
  { name: '5V Power Adapter', category: 'Power', hsn: '85044090', gst: 18, variants: [
    { sku: 'DSM-ADAPT-1A', variantName: '5V 1A', mrpPaise: 19900, sellingPricePaise: 14900 },
    { sku: 'DSM-ADAPT-2A', variantName: '5V 2A', mrpPaise: 29900, sellingPricePaise: 24900 },
  ], costPaise: 9000 },
  { name: 'Resistor Kit', category: 'Modules', hsn: '85331000', gst: 18, variants: [
    { sku: 'DSM-RES-100', variantName: '100 pcs', mrpPaise: 14900, sellingPricePaise: 9900 },
    { sku: 'DSM-RES-600', variantName: '600 pcs', mrpPaise: 39900, sellingPricePaise: 34900 },
  ], costPaise: 6000 },
  { name: 'Arduino Uno R3', category: 'Development Boards', hsn: '85423100', gst: 18, sku: 'DSM-UNO-001', mrpPaise: 85000, sellingPricePaise: 74900, costPaise: 42000 },
  { name: 'Arduino Nano', category: 'Development Boards', hsn: '85423100', gst: 18, sku: 'DSM-NANO-001', mrpPaise: 45000, sellingPricePaise: 34900, costPaise: 18000 },
  { name: 'Raspberry Pi Pico', category: 'Development Boards', hsn: '85423100', gst: 18, sku: 'DSM-PICO-001', mrpPaise: 49900, sellingPricePaise: 39900, costPaise: 24000 },
  { name: 'ESP8266 NodeMCU', category: 'Development Boards', hsn: '85423100', gst: 18, sku: 'DSM-ESP8266', mrpPaise: 39900, sellingPricePaise: 29900, costPaise: 15000 },
  { name: 'HC-SR04 Ultrasonic Sensor', category: 'Sensors', hsn: '90318000', gst: 18, sku: 'DSM-HCSR04', mrpPaise: 15000, sellingPricePaise: 9900, costPaise: 4500 },
  { name: 'DHT22 Temperature Sensor', category: 'Sensors', hsn: '90251900', gst: 18, sku: 'DSM-DHT22', mrpPaise: 35000, sellingPricePaise: 24900, costPaise: 12000 },
  { name: 'PIR Motion Sensor', category: 'Sensors', hsn: '90318000', gst: 18, sku: 'DSM-PIR', mrpPaise: 12000, sellingPricePaise: 7900, costPaise: 3000 },
  { name: 'DS18B20 Temperature Probe', category: 'Sensors', hsn: '90251900', gst: 18, sku: 'DSM-DS18', mrpPaise: 18000, sellingPricePaise: 12900, costPaise: 5000 },
  { name: 'Soil Moisture Sensor', category: 'Sensors', hsn: '90318000', gst: 18, sku: 'DSM-SOIL', mrpPaise: 9000, sellingPricePaise: 5900, costPaise: 2000 },
  { name: '0.96 inch OLED Display', category: 'Modules', hsn: '85299090', gst: 18, sku: 'DSM-OLED96', mrpPaise: 29900, sellingPricePaise: 19900, costPaise: 9000 },
  { name: '1 Channel Relay Module', category: 'Modules', hsn: '85364100', gst: 18, sku: 'DSM-REL-1', mrpPaise: 9900, sellingPricePaise: 6900, costPaise: 2500 },
  { name: 'SG90 Micro Servo', category: 'Modules', hsn: '85011019', gst: 18, sku: 'DSM-SG90', mrpPaise: 18000, sellingPricePaise: 12900, costPaise: 6000 },
  { name: 'LM2596 Buck Converter', category: 'Power', hsn: '85044090', gst: 18, sku: 'DSM-LM2596', mrpPaise: 12000, sellingPricePaise: 8900, costPaise: 3500 },
  { name: 'Jumper Wire Set 40 pcs', category: 'Cables & Wires', hsn: '85444299', gst: 12, sku: 'DSM-JMP-40', mrpPaise: 12000, sellingPricePaise: 7900, costPaise: 2500 },
  { name: 'USB A to Micro Cable', category: 'Cables & Wires', hsn: '85444299', gst: 5, sku: 'DSM-USB-MICRO', mrpPaise: 9900, sellingPricePaise: 6900, costPaise: 2000 },
  { name: 'Soldering Iron 60W', category: 'Tools', hsn: '85151100', gst: 18, sku: 'DSM-IRON-60', mrpPaise: 65000, sellingPricePaise: 54900, costPaise: 28000 },
  { name: 'Digital Multimeter', category: 'Tools', hsn: '90303100', gst: 18, serial: true, sku: 'DSM-DMM-001', mrpPaise: 129900, sellingPricePaise: 99900, costPaise: 55000 },
  { name: 'DSM Development Kit', category: 'Development Boards', hsn: '85423100', gst: 18, serial: true, sku: 'DSM-KIT-001', mrpPaise: 249900, sellingPricePaise: 199900, costPaise: 110000 },
];

export async function seedCatalog(actor: Actor, branches: SeededBranches): Promise<void> {
  await ensureChart(actor.companyId);
  for (const branch of Object.values(branches)) {
    await ensureBranchCash(actor.companyId, branch.id, branch.code);
  }
  const categoryIds = new Map<string, string>();
  for (const name of ['Development Boards', 'Sensors', 'Modules', 'Cables & Wires', 'Power', 'Tools']) {
    const category = await createCategory(actor, name);
    categoryIds.set(name, category.id);
  }
  const brand = await createBrand(actor, 'DSM');
  const made: Array<{ id: string; selling: number; serial: boolean }> = [];
  for (const item of ITEMS) {
    const product = await createProduct(
      actor,
      {
        name: item.name,
        categoryId: categoryIds.get(item.category),
        brandId: brand.id,
        manufacturer: 'DSM',
        hsn: item.hsn,
        gstRatePercent: item.gst,
        trackingMode: item.serial ? 'serial' : 'none',
        sku: item.sku,
        mrpPaise: item.mrpPaise,
        sellingPricePaise: item.sellingPricePaise,
        costPaise: item.costPaise ?? null,
        variants: item.variants,
        uom: 'pcs',
      },
      { ip: null },
    );
    for (const stock of product.stockItems) {
      made.push({ id: stock.id, selling: stock.sellingPricePaise, serial: Boolean(item.serial) });
    }
  }

  const retail = await createPriceList(actor, { name: 'Retail POS', type: 'channel', targetIds: ['pos'], pricesIncludeTax: true });
  const dealer = await createPriceList(actor, { name: 'Dealer', type: 'customerGroup', targetIds: ['dealer'], pricesIncludeTax: false });
  for (const stock of made) {
    await addPrice(actor, retail.id, { stockItemId: stock.id, minQty: 1, pricePaise: stock.selling });
    await addPrice(actor, dealer.id, { stockItemId: stock.id, minQty: 1, pricePaise: Math.round((stock.selling * 90) / 100) });
  }
  const esp = made.find((row) => row.selling === 44900);
  if (esp) await addPrice(actor, dealer.id, { stockItemId: esp.id, minQty: 10, pricePaise: Math.round((esp.selling * 85) / 100) });

  const openings: StockMovement[] = [];
  for (const branch of Object.values(branches)) {
    const floor = branch.locations.FLOOR;
    const warehouse = branch.locations.WH;
    if (!floor || !warehouse) continue;
    for (const stock of made) {
      if (stock.serial) continue;
      const cost = Math.round((stock.selling * 55) / 100);
      for (const [locationId, qty] of [[floor, 30], [warehouse, 12]] as const) {
        openings.push({
          companyId: actor.companyId,
          stockItemId: stock.id,
          locationId,
          branchId: branch.id,
          qtyChange: qty,
          bucket: 'onHand' as const,
          movementType: 'opening',
          unitCostPaise: cost,
          refType: 'opening',
          refId: branch.id,
          userId: actor.id,
          reason: 'Opening stock',
        });
      }
    }
  }
  await withTxn(async (session) => {
    await post(openings, session);
  });

  await createCustomer(actor, {
    name: 'Pune Systems',
    phone: '9800000001',
    gstin: buildGstin('27', 'AABCU9603R'),
    type: 'business',
  });
}
