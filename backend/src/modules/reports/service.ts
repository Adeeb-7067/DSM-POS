import type { Actor } from '../../core/types';
import { IST_TIMEZONE, istDayStart } from '../../core/time';
import { recentMovements } from '../inventory/service';
import { InventoryBalance, ItemCost } from '../inventory/model';
import { CreditNote } from '../operations/model';
import { Branch } from '../organization/model';
import { Product, StockItem } from '../products/model';
import { invoicesBetween } from '../sales/service';
import type { InvoiceDoc, InvoiceLine } from '../sales/model';

function inrChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function sumSales(rows: InvoiceDoc[]): number {
  return rows.reduce((sum, row) => sum + row.totalPaise, 0);
}

function marginPercent(rows: InvoiceDoc[]): number | null {
  let revenue = 0;
  let cost = 0;
  for (const row of rows) {
    for (const line of row.lines as InvoiceLine[]) {
      revenue += line.lineTotalPaise;
      cost += line.unitCostPaise * line.qty;
    }
  }
  if (revenue === 0) return null;
  return Math.round(((revenue - cost) / revenue) * 1000) / 10;
}

export async function overview(actor: Actor) {
  const todayStart = istDayStart(0);
  const yesterdayStart = istDayStart(-1);
  const chartStart = istDayStart(-13);
  const tomorrow = new Date(todayStart.getTime() + 86_400_000);
  const invoices = await invoicesBetween(actor, chartStart, tomorrow);
  const noteFilter: Record<string, unknown> = { companyId: actor.companyId, createdAt: { $gte: chartStart, $lt: tomorrow } };
  if (actor.branchIds !== 'all') noteFilter.branchId = { $in: actor.branchIds };
  const notes = (await CreditNote.find(noteFilter).select('branchId totalPaise refundMethod refundCashPaise createdAt').lean()) as unknown as Array<{
    branchId: unknown;
    totalPaise: number;
    refundMethod?: string;
    refundCashPaise?: number;
    createdAt?: Date;
  }>;
  const returnsBetween = (from: number, to: number, branchId?: string) =>
    notes
      .filter((note) => {
        const at = note.createdAt?.getTime() ?? 0;
        return at >= from && at < to && (!branchId || String(note.branchId) === branchId);
      })
      .reduce((sum, note) => sum + note.totalPaise, 0);
  const today = invoices.filter((row) => (row.createdAt?.getTime() ?? 0) >= todayStart.getTime());
  const yesterday = invoices.filter((row) => {
    const at = row.createdAt?.getTime() ?? 0;
    return at >= yesterdayStart.getTime() && at < todayStart.getTime();
  });

  const branchFilter = actor.branchIds === 'all' ? { companyId: actor.companyId } : { companyId: actor.companyId, _id: { $in: actor.branchIds } };
  const branches = await Branch.find(branchFilter);
  const branchName = new Map(branches.map((branch) => [String(branch._id), { code: branch.code, name: branch.name }]));

  const salesByBranch = branches.map((branch) => {
    const rows = today.filter((invoice) => String(invoice.branchId) === String(branch._id));
    return { code: branch.code, name: branch.name, totalPaise: sumSales(rows) - returnsBetween(todayStart.getTime(), tomorrow.getTime(), String(branch._id)), invoices: rows.length };
  });
  const branchTotal = salesByBranch.reduce((sum, row) => sum + row.totalPaise, 0);

  const series = Array.from({ length: 14 }, (_, index) => {
    const start = istDayStart(index - 13);
    const end = start.getTime() + 86_400_000;
    const totalPaise = invoices
      .filter((row) => {
        const at = row.createdAt?.getTime() ?? 0;
        return at >= start.getTime() && at < end;
      })
      .reduce((sum, row) => sum + row.totalPaise, 0) - returnsBetween(start.getTime(), end);
    const label = new Intl.DateTimeFormat('en-IN', { timeZone: IST_TIMEZONE, day: 'numeric', month: 'short' }).format(start);
    return { label, totalPaise };
  });

  const scopeFilter: Record<string, unknown> = { companyId: actor.companyId };
  if (actor.branchIds !== 'all') scopeFilter.branchId = { $in: actor.branchIds };
  const balances = await InventoryBalance.find(scopeFilter).select('stockItemId branchId onHand available').lean();
  const costs = await ItemCost.find(scopeFilter).select('stockItemId branchId wacPaise').lean();
  const costKey = new Map(costs.map((row) => [`${String(row.stockItemId)}:${String(row.branchId)}`, row.wacPaise]));
  let stockValuePaise = 0;
  const balancesByItem = new Map<string, typeof balances>();
  for (const balance of balances) {
    const wac = costKey.get(`${String(balance.stockItemId)}:${String(balance.branchId)}`) ?? 0;
    stockValuePaise += balance.onHand * wac;
    const key = String(balance.stockItemId);
    balancesByItem.set(key, [...(balancesByItem.get(key) ?? []), balance]);
  }

  const items = await StockItem.find({ companyId: actor.companyId, status: 'active' }).select('productId sku variantName minStock').lean();
  const products = await Product.find({ companyId: actor.companyId }).select('name').lean();
  const productName = new Map(products.map((product) => [String(product._id), product.name]));
  const lowStock = [];
  for (const item of items) {
    for (const row of balancesByItem.get(String(item._id)) ?? []) {
      if (row.available <= item.minStock) {
        const branch = branchName.get(String(row.branchId));
        lowStock.push({
          stockItemId: String(item._id),
          name: productName.get(String(item.productId)) ?? item.sku,
          sku: item.sku,
          variantName: item.variantName,
          branchCode: branch?.code ?? '',
          available: row.available,
          minStock: item.minStock,
        });
      }
    }
  }
  lowStock.sort((a, b) => a.available - b.available);

  const cashPaise = today.reduce((sum, invoice) => {
    const payments = invoice.payments ?? [];
    return sum + payments.filter((payment) => payment.method === 'cash').reduce((inner, payment) => inner + payment.amountPaise, 0);
  }, 0) - notes
    .filter((note) => (note.createdAt?.getTime() ?? 0) >= todayStart.getTime() && note.refundMethod === 'cash')
    .reduce((sum, note) => sum + (note.refundCashPaise ?? 0), 0);
  const todayReturns = returnsBetween(todayStart.getTime(), tomorrow.getTime());
  const todaySales = sumSales(today) - todayReturns;
  const yesterdaySales = sumSales(yesterday) - returnsBetween(yesterdayStart.getTime(), todayStart.getTime());
  const invoiceCount = today.length;
  const averagePaise = invoiceCount === 0 ? 0 : Math.round(todaySales / invoiceCount);

  return {
    todaySalesPaise: todaySales,
    todayReturnsPaise: todayReturns,
    salesChangePercent: inrChange(todaySales, yesterdaySales),
    invoiceCount,
    invoiceChangePercent: inrChange(invoiceCount, yesterday.length),
    averagePaise,
    marginPercent: marginPercent(today),
    cashPaise,
    stockValuePaise,
    lowStockCount: lowStock.length,
    lowStock: lowStock.slice(0, 6),
    salesByBranch: salesByBranch.map((row) => ({
      ...row,
      sharePercent: branchTotal === 0 ? 0 : Math.round((row.totalPaise / branchTotal) * 1000) / 10,
    })),
    series,
    recent: today.slice(0, 6).map((invoice) => ({
      id: String(invoice._id),
      number: invoice.number,
      customerName: invoice.customerName,
      totalPaise: invoice.totalPaise,
      createdAt: invoice.createdAt,
      branchCode: branchName.get(String(invoice.branchId))?.code ?? '',
    })),
    movements: await recentMovements(actor, 6),
    productCount: products.length,
    skuCount: items.length,
  };
}
