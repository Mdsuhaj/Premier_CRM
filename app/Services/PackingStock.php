<?php

namespace App\Services;

use App\Models\SaleOrderLine;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Available cases (50-pcs / 100-pcs) per Oracle PACKINGSLIP product code:
 *   available = PACKINGSLIP rows (not cancelled) with NUMBEROFPIECES 50 / 100
 *             - cases Checker has already allocated in the CRM on lines not yet transferred to ERP
 * Allocating reduces it; lowering / removing an allocation gives it back. The CRM never writes to Oracle.
 */
class PackingStock
{
    /** @return array<string, array{avail50:int, avail100:int, known:bool}> */
    public function caseStock(array $codes, array $excludeLineIds = []): array
    {
        $codes = array_values(array_unique(array_filter(array_map(fn($c) => trim((string) $c), $codes))));
        if (empty($codes)) {
            return [];
        }
        sort($codes);

        // Oracle counts are cached PER CODE (2 minutes), so the board, the
        // Product Selection page and Approval all share the same cache entries
        // and only codes not seen recently hit the slow PACKINGSLIP scan.
        $oracle = [];
        $missing = [];
        foreach ($codes as $c) {
            $hit = Cache::get('packing_case:' . md5($c));
            if ($hit === null) {
                $missing[] = $c;
                continue;
            }
            if (!empty($hit)) {
                $oracle[$c] = $hit;
            }
        }

        if (!empty($missing)) {
            try {
                $fresh = [];
                foreach (array_chunk($missing, 400) as $chunk) {
                    // $rows = DB::connection('oracle')->table('PACKINGSLIP')
                    //     ->whereIn(DB::raw('TRIM(PRODUCTCODE)'), $chunk)
                    //     ->whereNull('CANCELLEDDATE')
                    //     ->whereIn('NUMBEROFPIECES', [50, 100])
                    $rows = DB::connection('oracle')->table('PACKINGSLIP')
                        ->whereIn(DB::raw('TRIM(PRODUCTCODE)'), $chunk)
                        ->whereNull('CANCELLEDDATE')
                        ->whereNull('SALESORDERCODE')      // not yet tied to an ERP sales order
                        ->whereNull('PLANTINVOICECODE')    // not yet invoiced
                        ->whereIn('NUMBEROFPIECES', [50, 100])
                        ->select(DB::raw('TRIM(PRODUCTCODE) as PCODE'), 'NUMBEROFPIECES', DB::raw('COUNT(*) as CNT'))
                        ->groupBy(DB::raw('TRIM(PRODUCTCODE)'), 'NUMBEROFPIECES')
                        ->get();
                    foreach ($rows as $r) {
                        $r = array_change_key_case((array) $r, CASE_UPPER);
                        $fresh[trim((string) $r['PCODE'])][(int) $r['NUMBEROFPIECES']] = (int) $r['CNT'];
                    }
                }
                foreach ($missing as $c) {
                    Cache::put('packing_case:' . md5($c), $fresh[$c] ?? [], 120);
                    if (!empty($fresh[$c])) {
                        $oracle[$c] = $fresh[$c];
                    }
                }
            } catch (\Throwable $e) {
                Log::warning('PackingStock: Oracle count failed', ['error' => $e->getMessage()]);
            }
        }

        // Lines already sent to ERP STAY counted. Oracle's PACKINGSLIP count does not
        // drop when the sales order is created, so skipping them made Available Qty
        // jump back up after "Transfer to ERP".
        $q = SaleOrderLine::whereIn('CrmPackingCode', $codes);
        if (!empty($excludeLineIds)) {
            $q->whereNotIn('Id', $excludeLineIds);
        }
        $used = [];
        foreach ($q->get(['CrmPackingCode', 'CrmAlloc50', 'CrmAlloc100']) as $l) {
            $k = trim((string) $l->CrmPackingCode);
            $used[$k][50] = ($used[$k][50] ?? 0) + (int) $l->CrmAlloc50;
            $used[$k][100] = ($used[$k][100] ?? 0) + (int) $l->CrmAlloc100;
        }

        $out = [];
        foreach ($codes as $c) {
            $out[$c] = [
                'avail50' => max(0, ($oracle[$c][50] ?? 0) - ($used[$c][50] ?? 0)),
                'avail100' => max(0, ($oracle[$c][100] ?? 0) - ($used[$c][100] ?? 0)),
                'known' => isset($oracle[$c]),
            ];
        }
        return $out;
    }
}