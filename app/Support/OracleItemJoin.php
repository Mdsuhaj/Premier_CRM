<?php

namespace App\Support;

use Illuminate\Database\Query\JoinClause;

/**
 * Single definition of "which FULLITEMKEYDECODER rows belong to which PRODUCT row".
 *
 * Oracle's PRODUCT table is keyed by ITEMTYPECODE + SUBCODE01..SUBCODE08, where a
 * blank SUBCODEnn on PRODUCT means "any value". One sort number can therefore have
 * several PRODUCT rows that differ only in SUBCODE02..07 (e.g. 1520 = 70X72/107
 * stopped, and 84X72/90 active).
 *
 * ITEMTYPECODE and SUBCODE01 (sort no) are ALWAYS joined with plain equality, exactly
 * like the original join. That keeps Oracle on a fast equi-join (index / hash join).
 * SUBCODE02..08 are then checked as a cheap filter on the few rows left per sort.
 *
 *   ->join('FULLITEMKEYDECODER as f', fn ($j) => OracleItemJoin::productToDecoder($j))
 *
 * Expects the PRODUCT table to be aliased "p" and the decoder "f".
 */
class OracleItemJoin
{
    public static function productToDecoder(JoinClause $join): void
    {
        $join->on('f.ITEMTYPECODE', '=', 'p.ITEMTYPECODE')
            ->on('f.SUBCODE01', '=', 'p.SUBCODE01');

        for ($i = 2; $i <= 8; $i++) {
            $n = str_pad((string) $i, 2, '0', STR_PAD_LEFT);
            // A blank PRODUCT subcode is the wildcard (TRIM of blanks is NULL in Oracle).
            $join->whereRaw("(TRIM(p.SUBCODE{$n}) IS NULL OR TRIM(p.SUBCODE{$n}) = TRIM(f.SUBCODE{$n}))");
        }
    }
}