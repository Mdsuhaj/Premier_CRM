<?php

use Illuminate\Support\Facades\DB;
use App\Models\Order;

$rows = DB::table('sale_order_line as l')
    ->join('sale_order_header as h', 'h.RELATEDDEPENDENTID', '=', 'l.FATHERID')
    ->whereNotNull('l.CrmOrderId')
    ->select('l.CrmOrderId', 'h.CrmGroupRef', 'h.CrmPriceListCode')
    ->get();

$updated = 0;
$skipped = 0;

foreach ($rows as $r) {
    $o = Order::find($r->CrmOrderId);
    if (!$o) { $skipped++; continue; }

    $d = $o->OrderDetails ?? [];
    if (!empty($d['GroupRef'])) { $skipped++; continue; }

    $ref = $r->CrmGroupRef;
    if ($r->CrmPriceListCode && str_ends_with($ref, '-' . $r->CrmPriceListCode)) {
        $ref = substr($ref, 0, -strlen('-' . $r->CrmPriceListCode));
    }

    $d['GroupRef'] = $ref;
    $o->OrderDetails = $d;
    $o->saveQuietly();
    $updated++;
}

echo "Updated: {$updated}, Skipped: {$skipped}\n";