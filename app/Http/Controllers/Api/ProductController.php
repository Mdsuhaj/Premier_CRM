<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use App\Services\OracleStock;


class ProductController extends Controller
{
    // Blouse Product Selection (Customer + Maker) is restricted to
    // exactly these Sort Numbers — every other garment type is unaffected.
    private const BLOUSE_SORT_WHITELIST = ['1520', '1978', '1980', '1535'];
    public const ALLOWED_ITEM_TYPES = ['PDF', 'PFF', 'PYD', 'YDF'];
    /** GET /api/products */
    // public function index(Request $request)
    // {
    //     $query = Product::query();

    //     if ($category = $request->query('category')) {
    //         $query->where('Category', $category);
    //     }
    //     if ($subType = $request->query('sub_type')) {
    //         $query->where('SubType', $subType);
    //     }
    //     if ($status = $request->query('status')) {
    //         $query->where('Status', $status);
    //     }
    //     if ($search = $request->query('search')) {
    //         $query->where(function ($q) use ($search) {
    //             $q->where('Name', 'like', "%{$search}%")
    //               ->orWhere('Code', 'like', "%{$search}%");
    //         });
    //     }

    //     return response()->json($query->orderByDesc('Id')->get());
    // }

    /** GET /api/products/{id} */

    /** GET /api/products */
    public function index(Request $request)
    {
        // if ($request->query('source') === 'oracle') {
        //     // FIRSTUSERGRPCODE -> the four garment tabs the app shows.
        //     // BLW=Blouse, DHT=Dhoti, SHT=Uniform Shirting, SUT=Uniform Suiting
        //     // (confirmed against real product descriptions in Oracle).
        //     $typeMap = [
        //         'BLW' => 'Blouse',
        //         'DHT' => 'Dhoti',
        //         'SHT' => 'Uniform Shirting',
        //         'SUT' => 'Uniform Suiting',
        //     ];

        //     $rows = DB::connection('oracle')
        //         ->table('PRODUCT as p')
        //         ->join('FULLITEMKEYDECODER as f', function ($join) {
        //             $join->on('f.ITEMTYPECODE', '=', 'p.ITEMTYPECODE')
        //                  ->on('f.SUBCODE01', '=', 'p.SUBCODE01');
        //         })
        //         ->whereIn('p.FIRSTUSERGRPCODE', array_keys($typeMap))
        //         ->select(
        //             'p.ABSUNIQUEID as id',
        //             'p.FIRSTUSERGRPCODE as type_code',
        //             'f.SUBCODE01 as sort_no',
        //             'f.SUBCODE08 as shade_no',
        //             'f.SHORTDESCRIPTION as name'
        //         )
        //         ->distinct()
        //         ->get();

        //     $products = $rows->map(function ($r) use ($typeMap) {
        //         return [
        //             'Id'      => $r->id,
        //             'SortNo'  => $r->sort_no,
        //             'ShadeNo' => $r->shade_no,
        //             'Name'    => $r->name,
        //             'SubType' => $typeMap[$r->type_code] ?? null,
        //             'Status'  => 'active',
        //         ];
        //     })->filter(fn ($p) => $p['SubType'] !== null)->values();

        //     return response()->json($products);
        // }

        if ($request->query('source') === 'oracle') {
            $typeMap = [
                'BLW' => 'Blouse',
                'DHT' => 'Dhoti',
                'SHT' => 'Uniform Shirting',
                'SUT' => 'Uniform Suiting',
            ];

            $page = max((int) $request->query('page', 1), 1);
            $perPage = min(max((int) $request->query('per_page', 100), 1), 200);
            $type = trim((string) $request->query('type', ''));
            $search = trim((string) $request->query('search', ''));      // product name
            $sortShade = trim((string) $request->query('sort_shade', ''));  // sort no / shade

            $base = DB::connection('oracle')
                ->table('PRODUCT as p')
                ->join('FULLITEMKEYDECODER as f', fn($join) => \App\Support\OracleItemJoin::productToDecoder($join))
                ->whereIn(DB::raw('TRIM(f.ITEMTYPECODE)'), self::ALLOWED_ITEM_TYPES)   // NEW
                ->whereNull('p.FINALDATE');   // hide products whose production has stopped

            // Only load the tab that is actually open.
            if ($type !== '') {
                $code = array_search($type, $typeMap, true);
                if ($code === false) {
                    return response()->json(['data' => [], 'total' => 0, 'page' => 1, 'per_page' => $perPage, 'last_page' => 1]);
                }
                $base->where('p.FIRSTUSERGRPCODE', $code);
                // Blouse is restricted to a fixed set of Sort Numbers on
                // Product Selection (both Customer and Maker) — Dhoti /
                // Uniform Shirting / Uniform Suiting are untouched. TRIM()
                // guards against Oracle CHAR columns coming back
                // space-padded, same issue as ORDERCATEGORYCODE elsewhere.
                if ($code === 'BLW') {
                    $base->whereRaw('TRIM(f.SUBCODE01) IN (?, ?, ?, ?)', self::BLOUSE_SORT_WHITELIST);
                }
            } else {
                $base->where(function ($q) {
                    $q->where('p.FIRSTUSERGRPCODE', '!=', 'BLW')
                        ->orWhereRaw('TRIM(f.SUBCODE01) IN (?, ?, ?, ?)', self::BLOUSE_SORT_WHITELIST);
                });
                $base->whereIn('p.FIRSTUSERGRPCODE', array_keys($typeMap));
            }

            // Every word typed must match (any order, any spacing).
            if ($search !== '') {
                foreach (preg_split('/\s+/', $search, -1, PREG_SPLIT_NO_EMPTY) as $tok) {
                    $base->whereRaw('UPPER(f.SHORTDESCRIPTION) LIKE ?', ['%' . strtoupper($tok) . '%']);
                }
            }
            // Each word must match either Sort No or Shade (e.g. "1155 black").
            if ($sortShade !== '') {
                foreach (preg_split('/\s+/', $sortShade, -1, PREG_SPLIT_NO_EMPTY) as $tok) {
                    $like = '%' . strtoupper($tok) . '%';
                    $base->where(function ($q) use ($like) {
                        $q->whereRaw('UPPER(f.SUBCODE01) LIKE ?', [$like])
                            ->orWhereRaw('UPPER(f.SUBCODE08) LIKE ?', [$like]);
                    });
                }
            }

            // Product Name dropdown ("A|B" = either name; the words of one name may be in any order).
            $nameTerms = trim((string) $request->query('name_terms', ''));
            $nameExclude = (bool) $request->query('name_exclude', 0);
            $this->applyNameTerms($base, $nameTerms, $nameExclude);

            // Light copy used only for counting (no sort-helper regex columns) - same rows, cheaper to count.
            $countBase = clone $base;
            $countBase->select(
                'p.ABSUNIQUEID as id',
                'p.FIRSTUSERGRPCODE as type_code',
                'f.SUBCODE01 as sort_no',
                'f.SUBCODE08 as shade_no',
                'f.SHORTDESCRIPTION as name'
            )->distinct();

            $base->select(
                'p.ABSUNIQUEID as id',
                'p.FIRSTUSERGRPCODE as type_code',
                'f.SUBCODE01 as sort_no',
                'f.SUBCODE08 as shade_no',
                'f.SHORTDESCRIPTION as name',
                'f.ORDERITEMCODE as order_item_code',
                'f.SUBCODE02 as sc02',
                'f.SUBCODE03 as sc03',
                'f.SUBCODE04 as sc04',
                'f.SUBCODE05 as sc05',
                'f.SUBCODE06 as sc06',
                'f.SUBCODE07 as sc07',
                'f.ABSUNIQUEID as decoder_id',
                // Sort helpers: numeric shades (1, 2 ... 650) first, then the other shades.
                DB::raw($this->shadeRankSql('f.SUBCODE08') . ' AS shade_rank'),
                DB::raw($this->shadeNumSql('f.SUBCODE08') . ' AS shade_num')
            )->distinct();

            // Total count, cached 5 min per filter combo so paging clicks stay fast.
            $total = Cache::remember(
                'oracle_products_total_' . md5(json_encode([$type, $search, $sortShade, 'itype4', 'fd1', $nameTerms, $nameExclude])),
                300,
                fn() => DB::connection('oracle')
                    ->table(DB::raw('(' . $countBase->toSql() . ') cnt'))
                    ->mergeBindings($countBase)
                    ->count()
            );

            // The page of rows is cached too (5 min), so reopening a tab / paging back is instant.
            $rows = Cache::remember(
                'oracle_products_rows_' . md5(json_encode([$type, $search, $sortShade, 'itype4v3', 'fd1', $nameTerms, $nameExclude, $page, $perPage])),
                300,
                fn() => (clone $base)
                    ->orderBy('f.SUBCODE01')
                    ->orderByRaw('shade_rank')
                    ->orderByRaw('shade_num')
                    ->orderBy('f.SUBCODE08')
                    ->orderBy('p.ABSUNIQUEID')
                    ->orderBy('f.ABSUNIQUEID')
                    ->offset(($page - 1) * $perPage)
                    ->limit($perPage)
                    ->get()
            );

            // one row per RowKey (same product name can repeat with different sub-codes)
            $products = $rows->unique(fn($r) => md5(implode('|', [$r->id, $r->type_code, $r->sort_no, $r->shade_no, $r->name])))->values()->map(function ($r) use ($typeMap) {
                return [
                    'Id' => $r->id,
                    'RowKey' => md5(implode('|', [$r->id, $r->type_code, $r->sort_no, $r->shade_no, $r->name])),
                    'SortNo' => $r->sort_no,
                    'ShadeNo' => $r->shade_no,
                    'Name' => $r->name,
                    'ItemCode' => $r->order_item_code !== null ? trim((string) $r->order_item_code) : null,
                    'SubCodes' => [
                        'SUBCODE01' => $r->sort_no,
                        'SUBCODE02' => $r->sc02,
                        'SUBCODE03' => $r->sc03,
                        'SUBCODE04' => $r->sc04,
                        'SUBCODE05' => $r->sc05,
                        'SUBCODE06' => $r->sc06,
                        'SUBCODE07' => $r->sc07,
                        'SUBCODE08' => $r->shade_no,
                    ],
                    'SubType' => $typeMap[$r->type_code] ?? null,
                    'Status' => 'active',
                ];
            })->filter(fn($p) => $p['SubType'] !== null)->values();

            return response()->json([
                'data' => $products,
                'total' => (int) $total,
                'page' => $page,
                'per_page' => $perPage,
                'last_page' => max(1, (int) ceil($total / $perPage)),
            ]);
        }

        $query = Product::query();

        if ($category = $request->query('category')) {
            $query->where('Category', $category);
        }
        if ($subType = $request->query('sub_type')) {
            $query->where('SubType', $subType);
        }
        if ($status = $request->query('status')) {
            $query->where('Status', $status);
        }
        if ($search = $request->query('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('Name', 'like', "%{$search}%")
                    ->orWhere('Code', 'like', "%{$search}%");
            });
        }

        return response()->json($query->orderByDesc('Id')->get());
    }

    /** Product Name dropdown filter. "A|B" = either name; the words of one name may be in any order.
     *  $exclude = true → the opposite: keep only products matching NONE of the names ("Regular"). */
    private function applyNameTerms($query, string $nameTerms, bool $exclude = false): void
    {
        $alts = array_values(array_filter(array_map('trim', explode('|', $nameTerms)), fn($a) => $a !== ''));
        if (empty($alts)) {
            return;
        }
        if ($exclude) {
            foreach ($alts as $alt) {
                $toks = preg_split('/\s+/', $alt, -1, PREG_SPLIT_NO_EMPTY);
                $conds = [];
                $binds = [];
                foreach ($toks as $tok) {
                    $conds[] = "UPPER(NVL(f.SHORTDESCRIPTION, ' ')) LIKE ?";
                    $binds[] = '%' . strtoupper($tok) . '%';
                }
                $query->whereRaw('NOT (' . implode(' AND ', $conds) . ')', $binds);
            }
            return;
        }
        $query->where(function ($q) use ($alts) {
            foreach ($alts as $alt) {
                $q->orWhere(function ($qq) use ($alt) {
                    foreach (preg_split('/\s+/', $alt, -1, PREG_SPLIT_NO_EMPTY) as $tok) {
                        $qq->whereRaw('UPPER(f.SHORTDESCRIPTION) LIKE ?', ['%' . strtoupper($tok) . '%']);
                    }
                });
            }
        });
    }

    /** 0 = plain number (1, 2 ... 650 or "SHADE 5"), 1 = starts with a number (01PEBL), 2 = the rest. */
    private function shadeRankSql(string $col): string
    {
        return "CASE WHEN REGEXP_LIKE(TRIM($col), '^(SHADE[ ]*)*[0-9]+\$', 'i') THEN 0 WHEN REGEXP_LIKE(TRIM($col), '^[0-9]') THEN 1 ELSE 2 END";
    }

    private function shadeNumSql(string $col): string
    {
        return "CASE WHEN REGEXP_LIKE(TRIM($col), '^[0-9]') OR REGEXP_LIKE(TRIM($col), '^(SHADE[ ]*)*[0-9]+\$', 'i') THEN TO_NUMBER(SUBSTR(REGEXP_SUBSTR(TRIM($col), '[0-9]+'), 1, 15)) END";
    }

    /** Same order as shadeRankSql/shadeNumSql, for the PHP side. */
    private function shadeSortKey(string $s): array
    {
        $u = strtoupper(trim($s));
        if (preg_match('/^(?:SHADE\s*)*(\d+)$/', $u, $m)) {
            return [0, (int) $m[1], $u];
        }
        if (preg_match('/^(\d+)/', $u, $m)) {
            return [1, (int) $m[1], $u];
        }
        return [2, 0, $u];
    }

    /** GET /api/product-filter-options — Short No + Shade lists for the Product Selection search box. */
    public function filterOptions(Request $request)
    {
        $typeMap = ['BLW' => 'Blouse', 'DHT' => 'Dhoti', 'SHT' => 'Uniform Shirting', 'SUT' => 'Uniform Suiting'];
        $code = array_search(trim((string) $request->query('type', '')), $typeMap, true);
        if ($code === false) {
            return response()->json(['shades' => [], 'sort_nos' => []]);
        }

        $base = DB::connection('oracle')
            ->table('PRODUCT as p')
            ->join('FULLITEMKEYDECODER as f', fn($join) => \App\Support\OracleItemJoin::productToDecoder($join))
            ->whereIn(DB::raw('TRIM(f.ITEMTYPECODE)'), self::ALLOWED_ITEM_TYPES)
            ->whereNull('p.FINALDATE')
            ->where('p.FIRSTUSERGRPCODE', $code);
        if ($code === 'BLW') {
            $base->whereRaw('TRIM(f.SUBCODE01) IN (?, ?, ?, ?)', self::BLOUSE_SORT_WHITELIST);
        }
        $this->applyNameTerms($base, trim((string) $request->query('name_terms', '')), (bool) $request->query('name_exclude', 0));
        foreach (preg_split('/\s+/', trim((string) $request->query('search', '')), -1, PREG_SPLIT_NO_EMPTY) as $tok) {
            $base->whereRaw('UPPER(f.SHORTDESCRIPTION) LIKE ?', ['%' . strtoupper($tok) . '%']);
        }

        $rows = Cache::remember(
            'oracle_filter_opts_' . md5(json_encode([$code, trim((string) $request->query('name_terms', '')), (int) $request->query('name_exclude', 0), trim((string) $request->query('search', '')), 'itype4', 'fd1'])),
            600,
            fn() => $base
                ->select(DB::raw('TRIM(f.SUBCODE01) AS sort_no'), DB::raw('TRIM(f.SUBCODE08) AS shade_no'))
                ->distinct()
                ->get()
        );

        $sortNos = [];
        $shades = [];
        foreach ($rows as $r) {
            $r = array_change_key_case((array) $r, CASE_LOWER);
            $sn = trim((string) ($r['sort_no'] ?? ''));
            $sh = trim((string) ($r['shade_no'] ?? ''));
            if ($sn !== '') {
                $sortNos[$sn] = true;
            }
            if ($sh !== '') {
                $shades[$sh] = true;
            }
        }
        $sortNos = array_map('strval', array_keys($sortNos));
        sort($sortNos, SORT_NATURAL);
        $shades = array_map('strval', array_keys($shades));
        usort($shades, function ($a, $b) {
            [$ra, $na, $ta] = $this->shadeSortKey($a);
            [$rb, $nb, $tb] = $this->shadeSortKey($b);
            $c = [$ra, $na] <=> [$rb, $nb];
            return $c !== 0 ? $c : strcmp($ta, $tb);
        });

        return response()->json(['shades' => $shades, 'sort_nos' => $sortNos]);
    }

    /** GET /api/products/available-stock */
    public function availableStock(Request $request)
    {
        // Keep in sync with the $typeMap used elsewhere (ProductController@index,
        // AllocationController, OrderController).
        $typeMap = [
            'Blouse' => 'BLW',
            'Dhoti' => 'DHT',
            'Uniform Shirting' => 'SHT',
            'Uniform Suiting' => 'SUT',
        ];

        $type = trim((string) $request->query('type', ''));
        if (!array_key_exists($type, $typeMap)) {
            return response()->json([
                'message' => 'type must be one of: ' . implode(', ', array_keys($typeMap)),
            ], 422);
        }
        $code = $typeMap[$type];

        $search = trim((string) $request->query('search', ''));
        $isExport = $request->boolean('export');
        $page = max((int) $request->query('page', 1), 1);
        // Export ignores paging and returns everything for the current
        // type/search in one go, capped well above any realistic catalog
        // size so a stray request can't exhaust memory.
        $perPage = $isExport ? 20000 : min(max((int) $request->query('per_page', 100), 1), 200);
        $tokens = $search !== '' ? preg_split('/\s+/', $search, -1, PREG_SPLIT_NO_EMPTY) : [];
        $sortShade = trim((string) $request->query('sort_shade', ''));

        // Oracle products only — locally added (SQL) products are not listed here.
        $localTotal = 0;

        // ── 2. Oracle catalog for this type (same join as index()'s oracle branch) ──
        $oracleBase = DB::connection('oracle')
            ->table('PRODUCT as p')
            ->join('FULLITEMKEYDECODER as f', fn($join) => \App\Support\OracleItemJoin::productToDecoder($join))
            ->whereIn(DB::raw('TRIM(f.ITEMTYPECODE)'), self::ALLOWED_ITEM_TYPES)   // NEW
            ->whereNull('p.FINALDATE')   // hide products whose production has stopped
            ->where('p.FIRSTUSERGRPCODE', $code);

        // Blouse: only the 4 sorts that are sold (same list as Product Selection).
        if ($code === 'BLW') {
            $oracleBase->whereRaw('TRIM(f.SUBCODE01) IN (?, ?, ?, ?)', self::BLOUSE_SORT_WHITELIST);
        }

        foreach ($tokens as $tok) {
            $oracleBase->whereRaw('UPPER(f.SHORTDESCRIPTION) LIKE ?', ['%' . strtoupper($tok) . '%']);
        }
        // Each word must match either Sort No or Shade (e.g. "1520 black").
        if ($sortShade !== '') {
            foreach (preg_split('/\s+/', $sortShade, -1, PREG_SPLIT_NO_EMPTY) as $tok) {
                $like = '%' . strtoupper($tok) . '%';
                $oracleBase->where(function ($q) use ($like) {
                    $q->whereRaw('UPPER(f.SUBCODE01) LIKE ?', [$like])
                        ->orWhereRaw('UPPER(f.SUBCODE08) LIKE ?', [$like]);
                });
            }
        }
        $oracleBase->select(
            'p.ABSUNIQUEID as id',
            'f.SUBCODE01 as sort_no',
            'f.SUBCODE08 as shade_no',
            'f.SHORTDESCRIPTION as name'
        )->distinct();

        $oracleTotal = Cache::remember(
            'oracle_catalog_total_' . md5(json_encode([$code, $search, $sortShade, 'blw4', 'itype4'])),
            300,
            fn() => DB::connection('oracle')
                ->table(DB::raw('(' . $oracleBase->toSql() . ') cnt'))
                ->mergeBindings($oracleBase)
                ->count()
        );

        $total = $localTotal + $oracleTotal;
        $startIndex = ($page - 1) * $perPage;

        $rows = [];


        // Remaining slots on this page come from Oracle, offset to account
        // for however many local rows were already shown on earlier pages.
        $remaining = $perPage - count($rows);
        if ($remaining > 0) {
            $oracleOffset = max(0, $startIndex - $localTotal);
            $oracleRows = (clone $oracleBase)
                ->orderBy('f.SUBCODE01')->orderBy('f.SUBCODE08')->orderBy('p.ABSUNIQUEID')
                ->offset($oracleOffset)->limit($remaining)->get();

            $sorts = $oracleRows->pluck('sort_no')->unique()->values()->all();
            $stockMap = app(OracleStock::class)->stockMapForSorts($sorts, [$code]);
            $reservedMap = $this->reservedMtrBySortShade($sorts);

            foreach ($oracleRows as $r) {
                $key = strtoupper(trim((string) $r->sort_no)) . '|' . strtoupper(trim((string) $r->shade_no));
                $rows[] = [
                    'sortNo' => $r->sort_no,
                    'shadeNo' => $r->shade_no,
                    'name' => $r->name,
                    'availableQty' => max(0, (int) floor(($stockMap[$key] ?? 0) - ($reservedMap[$key] ?? 0))),
                    'source' => 'oracle',
                ];
            }
        }

        return response()->json([
            'data' => $rows,
            'total' => $total,
            'page' => $page,
            'per_page' => $perPage,
            'last_page' => max(1, (int) ceil($total / $perPage)),
        ]);
    }

    /**
     * Mtr that Checker has allocated (Allocated Cases x Allocated Mtr) on orders
     * that are still open (pending / approved / processing) — the SAME rule the
     * Marketing Review board uses. Oracle's BALANCE is physical stock: it does
     * NOT drop when an order is transferred to ERP, so a transferred line stays
     * reserved until its order is dispatched / delivered / closed.
     */
    private function openAllocatedMtrLines(?array $sorts = null)
    {
        $q = DB::table('sale_order_line as l')
            ->join('Products as p', 'p.Id', '=', 'l.CrmProductId')
            ->join('Orders as o', 'o.Id', '=', 'l.CrmOrderId')
            ->whereIn('o.Status', ['pending', 'approved', 'processing'])
            ->where('l.USERPRIMARYQUANTITY', '>', 0);

        if ($sorts !== null) {
            $sorts = array_values(array_unique(array_map(fn($s) => trim((string) $s), $sorts)));
            if (!$sorts) {
                return collect();
            }
            $q->whereIn(DB::raw('LTRIM(RTRIM(p.SortNo))'), $sorts);
        }

        return $q->get(['p.SortNo', 'p.ShadeNo', 'p.SubType', 'l.USERPRIMARYQUANTITY', 'l.CrmMeters', 'l.CrmTotalMtrQty'])
            ->map(function ($l) {
                $total = (float) $l->CrmTotalMtrQty;
                if ($total <= 0) { // older row without the stored total
                    $m = (float) preg_replace('/[^\d.]/', '', (string) $l->CrmMeters);
                    $total = (float) $l->USERPRIMARYQUANTITY * ($m > 0 ? $m : 0);
                }
                $l->mtr = $total;
                return $l;
            })
            ->filter(fn($l) => $l->mtr > 0)
            ->values();
    }

    /** @return array<string,float> "SORT|SHADE" => reserved Mtr */
    private function reservedMtrBySortShade(array $sorts): array
    {
        $out = [];
        foreach ($this->openAllocatedMtrLines($sorts) as $l) {
            $key = strtoupper(trim((string) $l->SortNo)) . '|' . strtoupper(trim((string) $l->ShadeNo));
            $out[$key] = ($out[$key] ?? 0) + $l->mtr;
        }
        return $out;
    }

    /** @return array<string,float> SubType label => reserved Mtr */
    private function reservedMtrBySubType(): array
    {
        $out = [];
        foreach ($this->openAllocatedMtrLines() as $l) {
            $out[$l->SubType] = ($out[$l->SubType] ?? 0) + $l->mtr;
        }
        return $out;
    }

    public function show($id)
    {
        $product = Product::find($id);
        if (!$product) {
            return response()->json(['message' => 'Product not found'], 404);
        }
        return response()->json($product);
    }

    /** POST /api/products */
    public function store(Request $request)
    {
        $validated = $request->validate([
            'tab' => 'required|in:yarn,cloth',
            'subType' => 'required|string|max:20',
            'name' => 'required|string|max:191',
            // FIX: was 'required' — but ProductList.jsx's bulk Excel
            // import (handleImportRows) never collects/sends a price at
            // all, so every single bulk-imported row was failing this
            // validation (422) and getting silently swallowed by the
            // frontend's catch{failed++}. That's the actual reason
            // uploaded rows never showed up afterwards. Price genuinely
            // isn't known at quick-add/bulk-import time — default it to
            // 0 and let it be filled in later from the product's own
            // Edit screen, same as CreditLimit/MaxDiscountPct already
            // work as "fill in later" fields elsewhere in this app.
            'price' => 'nullable|numeric|min:0',
            'qty' => 'required|integer|min:0',
            'weight' => 'nullable|string|max:500',
            'size' => 'nullable|string|max:500',
            'color' => 'nullable|string|max:10',
            // Accept any casing for quality — normalised to ucfirst below
            'quality' => 'nullable|string|in:Premium,Standard,Economy,premium,standard,economy',
            'description' => 'nullable|string',
            'status' => 'nullable|in:active,inactive',
            // FIX: sortNo/shadeNo were never validated/accepted at all,
            // so even though ProductList.jsx's Excel import already sent
            // them in the POST body, Laravel's validate() dropped them
            // before they ever reached Product::create(). Genuinely new
            // products could never get a real Sort No/Shade No — only
            // the originally-seeded catalog had anything resembling one,
            // and only because the seeder happened to store it in Code.
            'sortNo' => 'nullable|string|max:50',
            'shadeNo' => 'nullable|string|max:50',
        ]);

        $product = Product::create([
            'Code' => $this->generateProductCode($validated['tab']),
            'SortNo' => $validated['sortNo'] ?? null,
            'ShadeNo' => $validated['shadeNo'] ?? null,
            'Name' => $validated['name'],
            'Category' => $validated['tab'],
            'SubType' => Str::lower($validated['subType']),
            'Color' => $validated['color'] ?? '#FFFFFF',
            'Weight' => $validated['weight'] ?? null,
            'Size' => $validated['size'] ?? null,
            'Price' => $validated['price'] ?? 0,
            'Quantity' => $validated['qty'],
            // Store as ucfirst so DB is consistent: Premium / Standard / Economy
            'Quality' => ucfirst(Str::lower($validated['quality'] ?? 'standard')),
            'Description' => $validated['description'] ?? null,
            'Status' => $validated['status'] ?? 'active',
            'CreatedBy' => $request->user()->id,
        ]);

        return response()->json($product, 201);
    }

    /** PUT /api/products/{id} */
    public function update(Request $request, $id)
    {
        $product = Product::find($id);
        if (!$product) {
            return response()->json(['message' => 'Product not found'], 404);
        }

        $validated = $request->validate([
            'tab' => 'sometimes|required|in:yarn,cloth',
            'subType' => 'sometimes|required|string|max:20',
            'name' => 'sometimes|required|string|max:191',
            'price' => 'sometimes|required|numeric|min:0',
            'qty' => 'sometimes|required|integer|min:0',
            'weight' => 'nullable|string|max:500',
            'size' => 'nullable|string|max:500',
            'color' => 'nullable|string|max:10',
            // Accept any casing — normalised to ucfirst below
            'quality' => 'nullable|string|in:Premium,Standard,Economy,premium,standard,economy',
            'description' => 'nullable|string',
            'status' => 'nullable|in:active,inactive',
        ]);

        $map = [
            'tab' => 'Category',
            'subType' => 'SubType',
            'name' => 'Name',
            'price' => 'Price',
            'qty' => 'Quantity',
            'weight' => 'Weight',
            'size' => 'Size',
            'color' => 'Color',
            'quality' => 'Quality',
            'description' => 'Description',
            'status' => 'Status',
        ];

        $update = [];
        foreach ($map as $reqKey => $column) {
            if (array_key_exists($reqKey, $validated)) {
                $value = $validated[$reqKey];
                if ($column === 'SubType') {
                    $value = Str::lower($value);
                }
                if ($column === 'Quality' && $value !== null) {
                    // Always store as ucfirst: Premium / Standard / Economy
                    $value = ucfirst(Str::lower($value));
                }
                $update[$column] = $value;
            }
        }

        $product->update($update);
        return response()->json($product);
    }

    /** DELETE /api/products/{id} */
    public function destroy($id)
    {
        $product = Product::find($id);
        if (!$product) {
            return response()->json(['message' => 'Product not found'], 404);
        }

        if ($product->orders()->exists()) {
            return response()->json([
                'message' => 'This product cannot be deleted because it has existing orders. Mark it as inactive instead.'
            ], 409);
        }

        $product->delete();
        return response()->json(['message' => 'Product deleted']);
    }

    private function generateProductCode(string $category): string
    {
        $prefix = $category === 'yarn' ? 'YRN' : 'CLT';
        $last = Product::where('Code', 'like', "{$prefix}-%")->orderByDesc('Id')->first();
        $nextNumber = $last ? ((int) \Illuminate\Support\Str::after($last->Code, "{$prefix}-")) + 1 : 1;
        return "{$prefix}-" . str_pad($nextNumber, 3, '0', STR_PAD_LEFT);
    }

    /** GET /api/products/available-stock-summary */
    public function availableStockSummary()
    {
        return response()->json(
            // Shortened from 1800s to 60s (matches board()'s Oracle cache
            // window) and now busted immediately by any allocation change
            // (see AllocationController — Cache::forget('available_stock_summary')),
            // so this card reflects Marketing Review approvals in near
            // real time instead of sitting stale for up to 30 minutes.
            Cache::remember('available_stock_summary', 60, function () {
                $oracleStock = app(OracleStock::class);

                // One Oracle round-trip for ALL garment types at once.
                // oracleTotals keys: BLW, DHT, SHT, SUT
                $oracleTotals = $oracleStock->allTypeTotals();

                $typeMap = [
                    'Blouse' => 'BLW',
                    'Dhoti' => 'DHT',
                    'Uniform Shirting' => 'SHT',
                    'Uniform Suiting' => 'SUT',
                ];

                // Stock Marketing Review has already allocated but that
                // Oracle doesn't know about yet — i.e. not yet pushed via
                // "Transfer to ERP". Once a row is erp_so_created, Oracle's
                // own BALANCE already reflects the draw-down, so it's
                // excluded here to avoid subtracting it twice. This is the
                // same reservation math Marketing Review's own board uses
                // per-product (poolAvailable), just aggregated by garment
                // SubType for this top-level card.
                $reservedBySubType = $this->reservedMtrBySubType();

                $out = [];
                foreach ($typeMap as $label => $code) {
                    $local = 0.0; // Oracle products only
                    $raw = ($oracleTotals[$code] ?? 0) + $local;
                    $reserved = (float) ($reservedBySubType[$label] ?? 0);
                    $out[$label] = (int) round(max(0, $raw - $reserved));
                }

                // Blouse: count only the 4 sorts that are sold, not the whole catalog.
                $blouseRaw = array_sum($oracleStock->stockMapForSorts(self::BLOUSE_SORT_WHITELIST, ['BLW']));
                $blouseReserved = (float) ($reservedBySubType['Blouse'] ?? 0);
                $out['Blouse'] = (int) round(max(0, $blouseRaw - $blouseReserved));

                // "Others" has no Oracle equivalent — local products only.
                $othersRaw = (float) Product::where('SubType', 'Others')->where('Status', 'active')->sum('Quantity');
                $othersReserved = (float) ($reservedBySubType['Others'] ?? 0);
                $out['Others'] = (int) round(max(0, $othersRaw - $othersReserved));

                $out['all'] = array_sum($out);

                return $out;
            })
        );
    }

    /**
     * POST /api/packing-meters   Body: { items: [{ rowKey, id, sortNo, shadeNo }] }
     * Metres of ONE 50-pcs case and ONE 100-pcs case per product, from Oracle PACKINGSLIP:
     *   PRODUCTCODE -> NUMBEROFPIECES (50 / 100) -> BASEPRIMARYQUANTITY (= metres).
     * Returns { "<rowKey>": { mtr50, mtr100, code } }  (0 when nothing is found).
     */
    /**
     * POST /api/packing-meters   Body: { items: [{ rowKey, id, sortNo, shadeNo }] }
     * Returns { "<rowKey>": { mtr50, mtr100, avail50, avail100, code } }
     */
    public function packingMeters(\Illuminate\Http\Request $request)
    {
        $role = optional($request->user())->role;
        abort_unless(in_array($role, ['maker', 'checker', 'approver', 'admin', 'customer'], true), 403, 'Not permitted.');

        $v = $request->validate([
            'items' => 'required|array|min:1|max:300',
            'items.*.rowKey' => 'required|string|max:64',
            'items.*.id' => 'required',
            'items.*.sortNo' => 'required',
            'items.*.shadeNo' => 'nullable',
            'items.*.name' => 'nullable|string',
        ]);

        $upper = fn($r) => array_change_key_case((array) $r, CASE_UPPER);
        $out = [];
        $itemsByRowKey = [];
        foreach ($v['items'] as $it) {
            $rk = (string) $it['rowKey'];
            $itemsByRowKey[$rk] = $it;
            $out[$rk] = [
                'mtr50' => 0,
                'mtr100' => 0,
                'avail50' => null,     // null = unknown (shown as "—"), not 0
                'avail100' => null,
                'code' => null,
                'source' => 'none',    // 'packing' = from PACKINGSLIP, 'name' = estimated from the product name
            ];
        }

        try {
            $db = \Illuminate\Support\Facades\DB::connection('oracle');

            $sorts = collect($v['items'])
                ->pluck('sortNo')
                ->map(fn($x) => trim((string) $x))
                ->filter()
                ->unique()
                ->values()
                ->all();

            $decoder = $db->table('FULLITEMKEYDECODER as f')
                ->whereIn(\Illuminate\Support\Facades\DB::raw('TRIM(f.SUBCODE01)'), $sorts)
                ->whereIn(\Illuminate\Support\Facades\DB::raw('TRIM(f.ITEMTYPECODE)'), self::ALLOWED_ITEM_TYPES)
                ->get()
                ->map($upper);

            $decoderBySort = [];
            foreach ($decoder as $d) {
                $s = trim((string) ($d['SUBCODE01'] ?? ''));
                if ($s !== '') {
                    $decoderBySort[$s][] = $d;
                }
            }

            $candidatesByKey = [];
            $allCandidates = [];

            foreach ($v['items'] as $it) {
                $rk = (string) $it['rowKey'];
                $sort = trim((string) $it['sortNo']);
                $shade = trim((string) ($it['shadeNo'] ?? ''));

                $sortDecoders = $decoderBySort[$sort] ?? [];
                $matchingDecoders = [];
                if ($shade !== '') {
                    foreach ($sortDecoders as $d) {
                        if (trim((string) ($d['SUBCODE08'] ?? '')) === $shade) {
                            $matchingDecoders[] = $d;
                        }
                    }
                }
                if (empty($matchingDecoders)) {
                    $matchingDecoders = $sortDecoders;
                }

                $cands = [];
                foreach ($matchingDecoders as $d) {
                    $type = trim((string) ($d['ITEMTYPECODE'] ?? ''));
                    $subs = [];
                    for ($i = 1; $i <= 7; $i++) {
                        $sc = trim((string) ($d[sprintf('SUBCODE%02d', $i)] ?? ''));
                        if ($sc !== '') {
                            $subs[] = $sc;
                        }
                    }
                    if (!empty($subs)) {
                        // Without itemtype prefix (e.g. 2094-100DX75P-136X86-127-PLAIN-POLYESTER)
                        $cands[] = implode('-', array_slice($subs, 0, 6));
                        $cands[] = implode('-', $subs);

                        // With itemtype prefix (e.g. PDF-6675-80PX50D-85X90-127-PLAIN-POLYESTER)
                        if ($type !== '') {
                            $cands[] = implode('-', array_merge([$type], array_slice($subs, 0, 6)));
                            $cands[] = implode('-', array_merge([$type], $subs));
                        }
                    }

                    $oic = trim((string) ($d['ORDERITEMCODE'] ?? ''));
                    if ($oic !== '') {
                        $cands[] = $oic;
                        $cands[] = preg_replace('/\s+/', '', $oic);
                    }
                }

                if (!empty($sort)) {
                    $cands[] = 'PDF-' . $sort;
                    $cands[] = $sort;
                }

                $cands = array_values(array_unique(array_filter($cands)));
                $candidatesByKey[$rk] = $cands;
                foreach ($cands as $c) {
                    $allCandidates[$c] = true;
                }
            }

            $tally = [];
            foreach (array_chunk(array_keys($allCandidates), 300) as $chunk) {
                $rows = $db->table('PACKINGSLIP')
                    ->whereIn(\Illuminate\Support\Facades\DB::raw('TRIM(PRODUCTCODE)'), $chunk)
                    ->whereNull('CANCELLEDDATE')
                    ->select('PRODUCTCODE', 'NUMBEROFPIECES', 'BASEPRIMARYQUANTITY')
                    ->get();
                foreach ($rows as $r) {
                    $r = $upper($r);
                    $code = trim((string) $r['PRODUCTCODE']);
                    $pcs = (int) ($r['NUMBEROFPIECES'] ?? 0);
                    $mtr = (float) ($r['BASEPRIMARYQUANTITY'] ?? 0);
                    if ($pcs <= 0 || $mtr <= 0) {
                        continue;
                    }
                    $k = (string) $mtr;
                    $tally[$code][$pcs][$k] = ($tally[$code][$pcs][$k] ?? 0) + 1;
                }
            }

            // Fallback for sorts not matched in the initial candidate chunk
            $unmatchedSorts = [];
            foreach ($candidatesByKey as $rk => $cands) {
                $matched = false;
                foreach ($cands as $c) {
                    if (isset($tally[$c])) {
                        $matched = true;
                        break;
                    }
                }
                if (!$matched && isset($itemsByRowKey[$rk])) {
                    $unmatchedSorts[] = trim((string) $itemsByRowKey[$rk]['sortNo']);
                }
            }
            $unmatchedSorts = array_values(array_unique(array_filter($unmatchedSorts)));

            if (!empty($unmatchedSorts)) {
                foreach (array_chunk($unmatchedSorts, 50) as $sortChunk) {
                    $q = $db->table('PACKINGSLIP')
                        ->whereNull('CANCELLEDDATE')
                        ->where(function ($sub) use ($sortChunk) {
                            foreach ($sortChunk as $s) {
                                $sub->orWhere(\Illuminate\Support\Facades\DB::raw('TRIM(PRODUCTCODE)'), 'LIKE', 'PDF-' . $s . '-%')
                                    ->orWhere(\Illuminate\Support\Facades\DB::raw('TRIM(PRODUCTCODE)'), 'LIKE', $s . '-%')
                                    ->orWhere(\Illuminate\Support\Facades\DB::raw('TRIM(PRODUCTCODE)'), '=', 'PDF-' . $s)
                                    ->orWhere(\Illuminate\Support\Facades\DB::raw('TRIM(PRODUCTCODE)'), '=', $s);
                            }
                        })
                        ->select('PRODUCTCODE', 'NUMBEROFPIECES', 'BASEPRIMARYQUANTITY')
                        ->get();
                    foreach ($q as $r) {
                        $r = $upper($r);
                        $code = trim((string) $r['PRODUCTCODE']);
                        $pcs = (int) ($r['NUMBEROFPIECES'] ?? 0);
                        $mtr = (float) ($r['BASEPRIMARYQUANTITY'] ?? 0);
                        if ($pcs <= 0 || $mtr <= 0) {
                            continue;
                        }
                        $k = (string) $mtr;
                        $tally[$code][$pcs][$k] = ($tally[$code][$pcs][$k] ?? 0) + 1;

                        foreach ($itemsByRowKey as $rk => $it) {
                            $s = trim((string) $it['sortNo']);
                            if (str_starts_with($code, 'PDF-' . $s . '-') || str_starts_with($code, $s . '-') || $code === 'PDF-' . $s || $code === $s) {
                                $candidatesByKey[$rk][] = $code;
                            }
                        }
                    }
                }
            }

            $pickMtr = function (array $byMtr) {
                arsort($byMtr);
                return (float) array_key_first($byMtr);
            };

            $allMatchedCodes = [];
            $itemMatchedCodes = [];

            foreach ($candidatesByKey as $rk => $cands) {
                $matched = array_values(array_unique(array_filter($cands, fn($c) => isset($tally[$c]))));
                if (empty($matched)) {
                    continue;   // nothing in PACKINGSLIP for this product
                }

                usort($matched, function ($a, $b) use ($tally) {
                    $aHas = isset($tally[$a][50]) || isset($tally[$a][100]);
                    $bHas = isset($tally[$b][50]) || isset($tally[$b][100]);
                    if ($aHas !== $bHas) {
                        return $bHas ? 1 : -1;
                    }
                    $aCnt = array_sum($tally[$a][50] ?? []) + array_sum($tally[$a][100] ?? []);
                    $bCnt = array_sum($tally[$b][50] ?? []) + array_sum($tally[$b][100] ?? []);
                    return $bCnt <=> $aCnt;
                });

                $primaryCode = $matched[0];
                $out[$rk]['code'] = $primaryCode;
                $itemMatchedCodes[$rk] = $matched;
                foreach ($matched as $mc) {
                    $allMatchedCodes[$mc] = true;
                }

                foreach ($matched as $mc) {
                    if (isset($tally[$mc][50])) {
                        $out[$rk]['mtr50'] = $pickMtr($tally[$mc][50]);
                        break;
                    }
                }
                foreach ($matched as $mc) {
                    if (isset($tally[$mc][100])) {
                        $out[$rk]['mtr100'] = $pickMtr($tally[$mc][100]);
                        break;
                    }
                }
                // Only one of 50 / 100 exists in PACKINGSLIP: derive the other (a 100-pcs case = 2 × a 50-pcs case).
                if ($out[$rk]['mtr50'] > 0 && $out[$rk]['mtr100'] == 0) {
                    $out[$rk]['mtr100'] = round($out[$rk]['mtr50'] * 2, 2);
                } elseif ($out[$rk]['mtr100'] > 0 && $out[$rk]['mtr50'] == 0) {
                    $out[$rk]['mtr50'] = round($out[$rk]['mtr100'] / 2, 2);
                }
                // (the old "per piece × 50 / 100" guess from other piece counts is removed — it gave 12,210 / 11,470 Mtr)
                $out[$rk]['source'] = ($out[$rk]['mtr50'] > 0 || $out[$rk]['mtr100'] > 0) ? 'packing' : 'none';
            }

            // Fallback: extract metre per piece from product name if still 0
            foreach ($v['items'] as $it) {
                $rk = (string) $it['rowKey'];
                if ($out[$rk]['mtr50'] == 0 && $out[$rk]['mtr100'] == 0 && !empty($it['name'])) {
                    if (
                        preg_match('/(\d+(?:\.\d+)?)\s*(?:mtrs?|m\b)/i', $it['name'], $m) ||
                        preg_match('/(?:Chaithanya|Rathna|Deluxe|NOR|NORMAL)\s*(\d+\.\d+)/i', $it['name'], $m)
                    ) {
                        $singleMtr = (float) $m[1];
                        if ($singleMtr > 0 && $singleMtr < 50) {
                            $out[$rk]['source'] = 'name';
                            $out[$rk]['mtr50'] = round($singleMtr * 50, 2);
                            $out[$rk]['mtr100'] = round($singleMtr * 100, 2);
                        }
                    }
                }
            }

            // Available cases = Oracle count minus what Checker has already allocated in the CRM
            if (!empty($allMatchedCodes)) {
                $stock = app(\App\Services\PackingStock::class)->caseStock(array_keys($allMatchedCodes));
                foreach ($out as $rk => $o) {
                    $codes = $itemMatchedCodes[$rk] ?? [];
                    if (!empty($codes)) {
                        $sum50 = 0;
                        $sum100 = 0;
                        foreach ($codes as $c) {
                            if (isset($stock[$c])) {
                                $sum50 += $stock[$c]['avail50'] ?? 0;
                                $sum100 += $stock[$c]['avail100'] ?? 0;
                            }
                        }
                        $out[$rk]['avail50'] = $sum50;
                        $out[$rk]['avail100'] = $sum100;
                    }
                }
            }
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning('packingMeters failed', ['error' => $e->getMessage()]);
        }
        // Customers get the metres per case (for the auto calculation) but never the stock figures.
        if ($role === 'customer') {
            foreach ($out as $k => $row) {
                unset($out[$k]['avail50'], $out[$k]['avail100']);
            }
        }
        return response()->json($out);
    }

    /**
     * POST /api/blouse-available   Body: { items: [{ rowKey, sortNo, shadeNo }] }
     * Available metres per Blouse row = Oracle stock - metres already allocated (same rule as Available Stock).
     * Returns { "<rowKey>": <metres> }.
     */
    public function blouseAvailable(\Illuminate\Http\Request $request)
    {
        $role = optional($request->user())->role;
        abort_unless(in_array($role, ['maker', 'checker', 'approver', 'admin'], true), 403, 'Not permitted.');

        $v = $request->validate([
            'items' => 'required|array|min:1|max:300',
            'items.*.rowKey' => 'required|string|max:64',
            'items.*.sortNo' => 'required',
            'items.*.shadeNo' => 'nullable',
        ]);

        $sorts = collect($v['items'])->pluck('sortNo')->map(fn($x) => (string) $x)->unique()->values()->all();
        $stockMap = app(OracleStock::class)->stockMapForSorts($sorts, ['BLW']);
        $reservedMap = $this->reservedMtrBySortShade($sorts);

        $out = [];
        foreach ($v['items'] as $it) {
            $key = strtoupper(trim((string) $it['sortNo'])) . '|' . strtoupper(trim((string) ($it['shadeNo'] ?? '')));
            $out[$it['rowKey']] = max(0, (int) floor(($stockMap[$key] ?? 0) - ($reservedMap[$key] ?? 0)));
        }

        return response()->json($out);
    }
}