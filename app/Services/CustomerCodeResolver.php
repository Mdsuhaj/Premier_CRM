<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class CustomerCodeResolver
{
    /** @var array<string,?string> NUMBERID => CUSTOMERSUPPLIERCODE (null = none found) */
    private static array $cache = [];

    private static bool $oracleDown = false;

    /** Strict: ORDERPARTNER.CUSTOMERSUPPLIERCODE for a NUMBERID, or null. */
    public static function forOracleId($numberId): ?string
    {
        $n = trim((string) $numberId);
        if ($n === '') {
            return null;
        }
        if (!array_key_exists($n, self::$cache)) {
            self::preload([$n]);
        }

        return self::$cache[$n] ?? null;
    }

    /** Display value for a local Customers row: ERP code, else the local CUST-xxx code. */
    public static function forCustomer($customer): ?string
    {
        if (!$customer) {
            return null;
        }

        return self::forOracleId($customer->OracleId ?? null) ?? ($customer->Code ?? null);
    }

    /** Load many NUMBERIDs at once (call before looping over a list). */
    public static function preload(iterable $numberIds): void
    {
        $need = [];
        foreach ($numberIds as $id) {
            $n = trim((string) $id);
            if ($n !== '' && !array_key_exists($n, self::$cache)) {
                $need[$n] = $n;
            }
        }
        if (!$need) {
            return;
        }
        $need = array_map('strval', array_values($need));

        if (self::$oracleDown) {
            foreach ($need as $n) {
                self::$cache[$n] = null;
            }

            return;
        }

        foreach (array_chunk($need, 900) as $chunk) {
            try {
                $rows = DB::connection('oracle')->table('ORDERPARTNER')
                    ->select('ORDERBUSINESSPARTNERNUMBERID', 'CUSTOMERSUPPLIERCODE', 'ORDERCATEGORYCODE')
                    ->whereIn('ORDERBUSINESSPARTNERNUMBERID', $chunk)
                    ->where('CUSTOMERSUPPLIERTYPE', '1')
                    ->whereNotNull('CUSTOMERSUPPLIERCODE')
                    ->get();
            } catch (Throwable $e) {
                self::$oracleDown = true;
                Log::warning('CustomerCodeResolver: ORDERPARTNER lookup failed', ['error' => $e->getMessage()]);
                foreach ($chunk as $n) {
                    self::$cache[$n] = null;
                }
                continue;
            }

            $found = [];
            $isDomFor = [];
            foreach ($rows as $r) {
                $a = array_change_key_case((array) $r, CASE_UPPER);
                $n = trim((string) ($a['ORDERBUSINESSPARTNERNUMBERID'] ?? ''));
                $code = trim((string) ($a['CUSTOMERSUPPLIERCODE'] ?? ''));
                if ($n === '' || $code === '') {
                    continue;
                }
                $isDom = strtoupper(trim((string) ($a['ORDERCATEGORYCODE'] ?? ''))) === 'DOM';
                if (!isset($found[$n]) || ($isDom && empty($isDomFor[$n]))) {
                    $found[$n] = $code;
                    $isDomFor[$n] = $isDom;
                }
            }

            foreach ($chunk as $n) {
                self::$cache[$n] = $found[$n] ?? null;
            }
        }
    }
}
