import { writeAudit } from '../core/audit';
import { AuditLog } from '../core/audit';
import { logger } from '../core/logger';
import { istDayStart } from '../core/time';
import { IST_TIMEZONE } from '../core/time';
import { reconcile, type StockMismatch } from '../modules/inventory/service';
import { Company } from '../modules/organization/model';

function istHour(now = new Date()): number {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return Number(hour);
}

export async function runNightlyStockCheck(options?: {
  force?: boolean;
  check?: (companyId: string) => Promise<StockMismatch[]>;
}): Promise<void> {
  const check = options?.check ?? reconcile;
  const companies = await Company.find().select('_id');
  for (const company of companies) {
    const companyId = String(company._id);
    try {
      if (!options?.force) {
        const already = await AuditLog.findOne({
          companyId,
          action: 'stock_check',
          createdAt: { $gte: istDayStart() },
        });
        if (already) continue;
      }
      const mismatches = await check(companyId);
      await writeAudit({
        companyId,
        action: 'stock_check',
        entity: 'inventory',
        after: { mismatches: mismatches.length, rows: mismatches.slice(0, 20) },
      });
      if (mismatches.length > 0) {
        logger.warn({ companyId, mismatches: mismatches.length }, 'stock check found mismatches');
      }
    } catch (err) {
      logger.error({ err, companyId }, 'stock check failed');
    }
  }
}

/** Once a day, after 23:00 India time. A failed run is logged and does not stop the API. */
export function startStockCheck(): () => void {
  const timer = setInterval(() => {
    if (istHour() < 23) return;
    runNightlyStockCheck().catch((err: unknown) => {
      logger.error({ err }, 'stock check failed');
    });
  }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
