<?php

namespace App\Http\Controllers\Api;

use Illuminate\Support\Facades\DB;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class CustomerController extends Controller
{
    /**
     * GET /api/customers
     *
     * Scoping:
     *   - `customer`  → only their own record (Customers.UserId)
     *   - `maker`  → only customers whose Taluk matches one of the
     *                   maker's own assigned Taluk(s) (Field Officer,
     *                   area-scoped)
     *   - `checker`     → only customers whose District matches one of the
     *                   admin's own assigned District(s)
     *   - `approver` / `admin` → full list, unscoped
     */
    public function index(Request $request)
    {

        // Serve Oracle BUSINESSPARTNER data instead of the local Customers
        // table when explicitly asked for (?source=oracle), without
        // touching the existing local-customer behavior below.

        // if ($request->query('source') === 'oracle') {
        //     $partners = DB::connection('oracle')
        //         ->table('BUSINESSPARTNER')
        //         ->select('NUMBERID', 'SHORTNAME')
        //         ->whereNotNull('SHORTNAME')
        //         ->orderBy('SHORTNAME')
        //         ->get();

        //     return response()->json(
        //         $partners->map(fn($p) => [
        //             'Id' => $p->NUMBERID,
        //             'Name' => $p->SHORTNAME,
        //         ])
        //     );
        // }

        if ($request->query('source') === 'oracle') {
            $caller = $request->user();

            $query = DB::connection('oracle')
                ->table('BUSINESSPARTNER')
                ->select('NUMBERID', 'SHORTNAME', 'TOWN', 'DISTRICT', 'ADDRESSPHONENUMBER', 'EMAILADDRESS', 'TAXREGISTRATIONNUMBER')
                ->whereNotNull('SHORTNAME');

            // Only real customers, never suppliers — ORDERPARTNER links a
            // BUSINESSPARTNER to CUSTOMERSUPPLIERTYPE (1 = customer,
            // 2 = supplier) via ORDERBUSINESSPARTNERNUMBERID. Also require
            // ORDERCATEGORYCODE = 'DOM' (domestic) on that same ORDERPARTNER
            // row — a BUSINESSPARTNER can have several ORDERPARTNER rows
            // (different categories), so both conditions must hold on the
            // SAME row, not just somewhere across the partner's rows —
            // hence one whereExists with both conditions inside it, not two
            // separate ones.
            // Optional filters from Product Selection / Cart Checkout:
            //   ?area=TNA      -> customers whose ORDERPARTNER.AREACODE = TNA
            //   ?numberid=9908 -> one specific customer (used to re-load a customer by id)
            $area = trim((string) $request->query('area', ''));
            if (strtoupper($area) === 'ALL') {
                $area = '';   // "All Areas" on Product Selection = every area code this maker has
            }
            $numberId = trim((string) $request->query('numberid', ''));

            // A customer can only ever load their OWN ERP record.
            if ($caller && $caller->role === 'customer') {
                $numberId = trim((string) Customer::where('UserId', $caller->id)->value('OracleId'));
                $area = '';
                if ($numberId === '') {
                    $query->whereRaw('1 = 0');
                }
            }
            if ($numberId !== '') {
                $query->where('NUMBERID', $numberId);
            }

            // Makers only ever see the area codes assigned to them in Admin Master.
            // $makerCodes: null = ALL codes, [] = nothing assigned yet, else the list.
            $isMaker = $caller && $caller->role === 'maker';
            $makerCodes = $isMaker ? $this->makerAreaCodes($caller) : null;

            $query->whereExists(function ($q) use ($area, $makerCodes) {
                $q->select(DB::raw(1))
                    ->from('ORDERPARTNER as o')
                    ->whereColumn('o.ORDERBUSINESSPARTNERNUMBERID', 'BUSINESSPARTNER.NUMBERID')
                    ->where('o.CUSTOMERSUPPLIERTYPE', '1')
                    ->where('o.ORDERCATEGORYCODE', 'DOM');
                if ($area !== '') {
                    $q->where('o.AREACODE', $area);   // ORDERPARTNER.AREACODE = chosen area code
                }
                if (!empty($makerCodes)) {
                    $q->whereIn(DB::raw('UPPER(o.AREACODE)'), $makerCodes);
                }
            });

            // Fail closed: no codes assigned yet, or a code that is not theirs.
            if (
                $isMaker && $makerCodes !== null
                && (empty($makerCodes) || ($area !== '' && !in_array(strtoupper($area), $makerCodes, true)))
            ) {
                $query->whereRaw('1 = 0');
            }

            // Scope by admin's assigned District
            if ($caller && $caller->role === 'checker') {
                $employee = Employee::where('UserId', $caller->id)->first();
                $rawDistricts = $employee->District ?? $caller->District ?? null;
                $districts = [];
                if (is_array($rawDistricts)) {
                    $districts = array_values(array_filter($rawDistricts));
                } elseif (is_string($rawDistricts) && $rawDistricts !== '') {
                    $decoded = json_decode($rawDistricts, true);
                    $districts = (json_last_error() === JSON_ERROR_NONE && is_array($decoded))
                        ? array_values(array_filter($decoded))
                        : [$rawDistricts];
                }

                if (!empty($districts)) {
                    $query->where(function ($q) use ($districts) {
                        foreach ($districts as $d) {
                            $q->orWhereRaw("UPPER(DISTRICT) LIKE UPPER(?)", ['%' . $d . '%']);
                        }
                    });
                }
            }

            $partners = $query->orderBy('SHORTNAME')->get();

            \App\Services\CustomerCodeResolver::preload($partners->map(
                fn ($r) => array_change_key_case((array) $r, CASE_LOWER)['numberid'] ?? null
            ));

            // Codes that follow the SAME rules as the customer list above:
            // customer row, DOM category, the chosen area (and the maker's own areas).
            $allCodes = $this->allCustomerCodes(
                $partners->map(fn ($r) => array_change_key_case((array) $r, CASE_LOWER)['numberid'] ?? null)->all(),
                $area,
                $makerCodes
            );

            $rows = $partners->map(function ($r) use ($allCodes) {
                $a = (array) $r;
                $nid = trim((string) (array_change_key_case($a, CASE_LOWER)['numberid'] ?? ''));
                $primary = \App\Services\CustomerCodeResolver::forOracleId($nid);
                $a['customerCode'] = $primary;

                $codes = array_map('strval', $allCodes[$nid] ?? []);
                if (empty($codes) && $primary !== null && $primary !== '') {
                    $codes = [(string) $primary];
                } elseif ($primary !== null && in_array((string) $primary, $codes, true)) {
                    $codes = array_merge([(string) $primary], $codes);
                }
                $a['customerCodes'] = array_values(array_unique($codes));
                return $a;
            })->values();

            // Without the flag the list is exactly as before (other pages are unaffected).
            if (!$request->boolean('split_codes')) {
                return response()->json($rows);
            }

            // ?split_codes=1 (Product Selection): ONE row per customer code.
            $split = [];
            foreach ($rows as $a) {
                $codes = $a['customerCodes'] ?? [];
                if (empty($codes)) {
                    $split[] = $a;
                    continue;
                }
                foreach ($codes as $code) {
                    $b = $a;
                    $b['customerCode'] = (string) $code;
                    $b['customerCodes'] = [(string) $code];
                    $split[] = $b;
                }
            }
            return response()->json($split);
        }

        $query = Customer::with('user');
        $caller = $request->user();

        if ($caller && $caller->role === 'customer') {
            $query->where('UserId', $caller->id);
        }

        if ($caller && $caller->role === 'maker') {
            $taluks = $this->callerAreas($caller, 'Taluk');
            $districts = $this->callerAreas($caller, 'District');
            $query->where(function ($q) use ($taluks, $districts) {
                if (!empty($taluks)) {
                    $q->whereIn('Taluk', $taluks);
                }
                if (!empty($districts)) {
                    $q->orWhereIn('District', $districts);
                }
                if (empty($taluks) && empty($districts)) {
                    $q->whereRaw('1 = 0'); // no assigned area yet → see nothing
                }
            });
        }

        if ($search = $request->query('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('Name', 'like', "%{$search}%")
                    ->orWhere('Code', 'like', "%{$search}%")
                    ->orWhere('Phone', 'like', "%{$search}%");
            });
        }

        if ($type = $request->query('type')) {
            $query->where('Type', $type);
        }

        if ($status = $request->query('status')) {
            $query->where('Status', $status);
        }

        $customers = $query->orderByDesc('Id')->get();

        \App\Services\CustomerCodeResolver::preload($customers->pluck('OracleId'));
        $customers->each(fn ($c) => $c->setAttribute('ErpCode', \App\Services\CustomerCodeResolver::forCustomer($c)));

        return response()->json($customers);
    }

        /** NUMBERID => every distinct ORDERPARTNER.CUSTOMERSUPPLIERCODE (a customer can have more than one). */
    /** NUMBERID => the customer's ORDERPARTNER codes that match the customer list rules (DOM + chosen area). */
    private function allCustomerCodes(array $numberIds, string $area = '', ?array $makerCodes = null): array
    {
        $ids = array_values(array_unique(array_filter(
            array_map(fn ($v) => trim((string) $v), $numberIds),
            fn ($v) => $v !== ''
        )));

        $out = [];
        foreach (array_chunk($ids, 900) as $chunk) {
            try {
                $q = DB::connection('oracle')->table('ORDERPARTNER')
                    ->select('ORDERBUSINESSPARTNERNUMBERID', 'CUSTOMERSUPPLIERCODE')
                    ->whereIn('ORDERBUSINESSPARTNERNUMBERID', $chunk)
                    ->where('CUSTOMERSUPPLIERTYPE', '1')
                    ->where('ORDERCATEGORYCODE', 'DOM')
                    ->whereNotNull('CUSTOMERSUPPLIERCODE');
                if ($area !== '') {
                    $q->where('AREACODE', $area);
                }
                if (!empty($makerCodes)) {
                    $q->whereIn(DB::raw('UPPER(AREACODE)'), $makerCodes);
                }
                $rows = $q->get();
            } catch (\Throwable $e) {
                continue;   // Oracle problem: the single main code is still shown
            }
            foreach ($rows as $r) {
                $a = array_change_key_case((array) $r, CASE_UPPER);
                $n = trim((string) ($a['ORDERBUSINESSPARTNERNUMBERID'] ?? ''));
                $c = trim((string) ($a['CUSTOMERSUPPLIERCODE'] ?? ''));
                if ($n !== '' && $c !== '') {
                    $out[$n][$c] = true;
                }
            }
        }
        return array_map(fn ($codes) => array_map('strval', array_keys($codes)), $out);
    }

    /**
     * Normalise a caller's own assigned District/Taluk (from their linked
     * Employee record, falling back to the User row) into a clean array.
     */

    /**
     * GET /api/customer-areas
     * Area codes for the Product Selection dropdown: AREA.CODE (+ LONGDESCRIPTION),
     * only areas that actually have domestic customers in ORDERPARTNER.
     */
    public function areas(Request $request)
    {
        $caller = $request->user();
        abort_unless($caller && in_array($caller->role, ['maker', 'checker', 'approver', 'admin'], true), 403, 'Not permitted.');

        $all = \Illuminate\Support\Facades\Cache::remember('customer_areas', 600, function () {
            $rows = DB::connection('oracle')->table('AREA')
                ->select('CODE', 'LONGDESCRIPTION')
                ->whereExists(function ($q) {
                    $q->select(DB::raw(1))
                        ->from('ORDERPARTNER as o')
                        ->whereColumn('o.AREACODE', 'AREA.CODE')
                        ->where('o.CUSTOMERSUPPLIERTYPE', '1')
                        ->where('o.ORDERCATEGORYCODE', 'DOM');
                })
                ->orderBy('CODE')
                ->get();

            return $rows->map(function ($r) {
                $r = array_change_key_case((array) $r, CASE_UPPER);
                return ['code' => trim((string) ($r['CODE'] ?? '')), 'name' => trim((string) ($r['LONGDESCRIPTION'] ?? ''))];
            })->filter(fn($a) => $a['code'] !== '')->values()->all();
        });

        // A maker only gets the area codes assigned to them (ALL = every code).
        if ($caller->role === 'maker') {
            $mine = $this->makerAreaCodes($caller);
            if ($mine !== null) {
                $all = array_values(array_filter($all, fn($a) => in_array(strtoupper($a['code']), $mine, true)));
            }
        }

        return response()->json($all);
    }

    /**
     * GET /api/customer-search?q=...
     * Search-bar lookup on Product Selection: matches customer code (NUMBERID) or
     * name (SHORTNAME) and returns the area code too, so choosing a result can
     * fill the Area + Customer dropdowns.
     */
    public function search(Request $request)
    {
        $caller = $request->user();
        abort_unless($caller && in_array($caller->role, ['maker', 'checker', 'approver', 'admin'], true), 403, 'Not permitted.');

        $q = trim((string) $request->query('q', ''));
        if ($q === '') {
            return response()->json([]);
        }
        $like = '%' . strtoupper($q) . '%';

        // Makers can only find customers inside their own area codes.
        $makerCodes = $caller->role === 'maker' ? $this->makerAreaCodes($caller) : null;
        if ($caller->role === 'maker' && $makerCodes !== null && empty($makerCodes)) {
            return response()->json([]);
        }

        $rows = DB::connection('oracle')->table('BUSINESSPARTNER as b')
            ->join('ORDERPARTNER as o', 'o.ORDERBUSINESSPARTNERNUMBERID', '=', 'b.NUMBERID')
            ->where('o.CUSTOMERSUPPLIERTYPE', '1')
            ->where('o.ORDERCATEGORYCODE', 'DOM')
            ->whereNotNull('b.SHORTNAME')
            ->whereNotNull('o.AREACODE')
            ->when(!empty($makerCodes), fn($qq) => $qq->whereIn(DB::raw('UPPER(o.AREACODE)'), $makerCodes))
            ->where(function ($w) use ($like) {
                $w->whereRaw('UPPER(b.SHORTNAME) LIKE ?', [$like])
                    ->orWhereRaw('UPPER(o.CUSTOMERSUPPLIERCODE) LIKE ?', [$like])
                    ->orWhereRaw('TO_CHAR(b.NUMBERID) LIKE ?', [$like]);
            })
            ->select('b.NUMBERID', 'b.SHORTNAME', 'b.TOWN', 'b.DISTRICT', 'b.ADDRESSPHONENUMBER', 'b.EMAILADDRESS', 'o.AREACODE', 'o.CUSTOMERSUPPLIERCODE')
            ->distinct()
            ->orderBy('b.SHORTNAME')
            ->limit(30)
            ->get();

        return response()->json($rows->map(function ($r) {
            $r = array_change_key_case((array) $r, CASE_UPPER);
            return [
                'numberid' => trim((string) $r['NUMBERID']),
                'shortname' => trim((string) $r['SHORTNAME']),
                'areacode' => trim((string) $r['AREACODE']),
                'town' => trim((string) ($r['TOWN'] ?? '')),
                'district' => trim((string) ($r['DISTRICT'] ?? '')),
                'phone' => trim((string) ($r['ADDRESSPHONENUMBER'] ?? '')),
                'email' => trim((string) ($r['EMAILADDRESS'] ?? '')),
                'customerCode' => trim((string) ($r['CUSTOMERSUPPLIERCODE'] ?? '')),
            ];
        })->values());
    }

    /** GET /api/my-customer — the logged-in CUSTOMER's own ERP customer (used by their Product Selection). */
    public function mine(Request $request)
    {
        $caller = $request->user();
        abort_unless($caller && $caller->role === 'customer', 403, 'Not permitted.');
        $c = Customer::where('UserId', $caller->id)->first();
        abort_if(!$c || trim((string) $c->OracleId) === '', 404, 'Your account is not linked to an ERP customer yet. Please contact the sales team.');
        return response()->json([
            'numberid' => trim((string) $c->OracleId),
            'customerCode' => \App\Services\CustomerCodeResolver::forOracleId($c->OracleId),
            'name' => $c->Name,
            'status' => $c->Status,
        ]);
    }

    /**
     * Area codes a MAKER may use (Admin Master -> Area Codes, stored comma-separated in
     * users.AreaCodes, or the single word ALL).  null = every code, [] = none assigned.
     */
    private function makerAreaCodes($caller): ?array
    {
        $raw = strtoupper(trim((string) ($caller->AreaCodes ?? '')));
        if ($raw === 'ALL') {
            return null;
        }
        return array_values(array_unique(array_filter(array_map('trim', explode(',', $raw)))));
    }

    private function callerAreas($caller, string $field): array
    {
        $employee = Employee::where('UserId', $caller->id)->first();
        $value = $employee->{$field} ?? $caller->{$field} ?? null;

        if (is_array($value)) {
            return array_values(array_filter($value, fn($v) => $v !== null && $v !== ''));
        }
        if (is_string($value) && $value !== '') {
            $decoded = json_decode($value, true);
            if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                return array_values(array_filter($decoded, fn($v) => $v !== null && $v !== ''));
            }
            return [$value];
        }
        return [];
    }

    /** GET /api/customers/{id} */
    public function show(Request $request, $id)
    {
        $customer = Customer::with('user')->find($id);

        if (!$customer) {
            return response()->json(['message' => 'Customer not found'], 404);
        }

        $caller = $request->user();

        if ($caller && $caller->role === 'customer' && $customer->UserId !== $caller->id) {
            return response()->json(['message' => 'You can only view your own account.'], 403);
        }

        if ($caller && $caller->role === 'maker') {
            $taluks = $this->callerAreas($caller, 'Taluk');
            $districts = $this->callerAreas($caller, 'District');
            $matchTaluk = !empty($taluks) && in_array($customer->Taluk, $taluks, true);
            $matchDist = !empty($districts) && in_array($customer->District, $districts, true);
            if (!$matchTaluk && !$matchDist) {
                return response()->json(['message' => 'This customer is outside your assigned area.'], 403);
            }
        }

        $customer->setAttribute('ErpCode', \App\Services\CustomerCodeResolver::forCustomer($customer));

        return response()->json($customer);
    }

    /**
     * POST /api/customers
     *
     * Creates the Customer record AND a linked `users` row so the
     * customer can log in themselves — matching the admin/maker
     * pattern (username = phone, password = dob), but for customers:
     *   - username = Shop Name (Customers.Name)
     *   - password = Phone number (Customers.Phone)
     * The linked account starts inactive (blocked from login) until
     * Marketing approves the customer via updateStatus().
     */
    public function store(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:191',
            'phone' => 'required|string|max:20',
            'email' => 'nullable|email|max:191',
            'type' => 'required|in:retail,wholesale',
            'district' => 'required|string|max:100',
            'taluk' => 'required|string|max:100',
            'address' => 'nullable|string',
            'creditLimit' => 'nullable|numeric',
            'maxDiscountPct' => 'nullable|numeric|min:0|max:100',
            'notes' => 'nullable|string',

            // ── Mobile "Add Customer" parity fields ──────────────────────
            'businessType' => 'nullable|string|max:30',
            'emails' => 'nullable|array|max:2',
            'emails.*' => 'nullable|email|max:191',
            'phones' => 'nullable|array|max:2',
            'phones.*' => 'nullable|string|max:20',
            'contactPersons' => 'nullable|array|max:2',
            'contactPersons.*.contactName' => 'required_with:contactPersons|string|max:191',
            'contactPersons.*.contactPhone' => 'required_with:contactPersons|string|max:20',
            'contactPersons.*.designation' => 'nullable|string|max:100',
            'contactPersons.*.email' => 'nullable|email|max:191',
            'addresses' => 'nullable|array|max:2',
            'addresses.*.address' => 'required_with:addresses|string|max:255',
            'addresses.*.address2' => 'nullable|string|max:255',
            'addresses.*.city' => 'required_with:addresses|string|max:100',
            'addresses.*.stateName' => 'required_with:addresses|string|max:100',
            'addresses.*.district' => 'nullable|string|max:100',
            'addresses.*.country' => 'required_with:addresses|string|max:100',
            'addresses.*.pincode' => 'required_with:addresses|string|max:10',
            'gstNo' => 'nullable|string|max:15',
            'panNo' => 'nullable|string|max:10',
            'tanNo' => 'nullable|string|max:10',
        ]);

        $caller = $request->user();

        // Same area scoping used for viewing customers (index()/show()),
        // now enforced on creation too:
        //   - Field Officer (maker): can only add a customer inside
        //     their own assigned District AND Taluk — e.g. a maker
        //     assigned to Madurai / Madurai North + Tirumangalam can only
        //     create customers in exactly that district+taluk combination.
        //   - Marketing (admin): can only add a customer inside their own
        //     assigned District(s) — any taluk within that district is
        //     fine (e.g. a Madurai admin can add a customer in any taluk
        //     of Madurai, but not in another district).
        //   - Approver (and Admin): unrestricted — can add a
        //     customer for any district/taluk, regardless of their own
        //     assignment.
        if ($caller && $caller->role === 'maker') {
            $taluks = $this->callerAreas($caller, 'Taluk');
            $districts = $this->callerAreas($caller, 'District');
            $matchTaluk = !empty($taluks) && in_array($validated['taluk'], $taluks, true);
            $matchDist = !empty($districts) && in_array($validated['district'], $districts, true);
            if (!$matchTaluk && !$matchDist) {
                return response()->json([
                    'message' => 'You can only add customers in your own assigned District / Taluk(s).',
                ], 403);
            }
        }


        $emails = array_values(array_filter($validated['emails'] ?? [], fn($e) => !empty($e)));
        $phones = array_values(array_filter($validated['phones'] ?? [], fn($p) => !empty($p)));
        $primaryEmail = $validated['email'] ?? ($emails[0] ?? null);
        $primaryPhone = $validated['phone'] ?? ($phones[0] ?? null);
        $primaryAddress = $validated['addresses'][0]['address'] ?? ($validated['address'] ?? null);

        $user = User::create([
            'name' => $validated['name'],
            'email' => $primaryEmail ?? (Str::slug($validated['name']) . '-' . uniqid() . '@premiercrm.com'),
            'phone' => $validated['phone'],
            'password' => $validated['phone'],
            'role' => 'customer',
            'Status' => 'inactive', // pending approval — login blocked until active
        ]);

        $customer = Customer::create([
            'Code' => $this->generateCustomerCode(),
            'UserId' => $user->id,
            'Name' => $validated['name'],
            'Phone' => $primaryPhone,
            'Email' => $primaryEmail,
            'Type' => $validated['type'],
            'District' => $validated['district'],
            'Taluk' => $validated['taluk'],
            'Address' => $primaryAddress,
            'CreditLimit' => $validated['creditLimit'] ?? null,
            'MaxDiscountPct' => $validated['maxDiscountPct'] ?? null,
            'Outstanding' => 0,
            'Status' => 'pending',
            'Notes' => $validated['notes'] ?? null,
            'CreatedBy' => $request->user()->id,

            'BusinessType' => $validated['businessType'] ?? null,
            'Emails' => !empty($emails) ? $emails : null,
            'Phones' => !empty($phones) ? $phones : null,
            'Addresses' => $validated['addresses'] ?? null,
            'ContactPersons' => $validated['contactPersons'] ?? null,
            'GSTNo' => $validated['gstNo'] ?? null,
            'PANNo' => $validated['panNo'] ?? null,
            'TANNo' => $validated['tanNo'] ?? null,
        ]);

        return response()->json($customer->load('user'), 201);
    }

    /** PUT /api/customers/{id} */
    public function update(Request $request, $id)
    {
        $customer = Customer::find($id);

        if (!$customer) {
            return response()->json(['message' => 'Customer not found'], 404);
        }

        $validated = $request->validate([
            'name' => 'sometimes|required|string|max:191',
            'phone' => 'sometimes|required|string|max:20',
            'email' => 'nullable|email|max:191',
            'type' => 'sometimes|required|in:retail,wholesale',
            'district' => 'sometimes|required|string|max:100',
            'taluk' => 'sometimes|required|string|max:100',
            'address' => 'nullable|string',
            'creditLimit' => 'nullable|numeric',
            'maxDiscountPct' => 'nullable|numeric|min:0|max:100',
            'outstanding' => 'nullable|numeric',
            'status' => 'sometimes|required|in:approved,pending,declined',
            'notes' => 'nullable|string',

            // ── Mobile "Add Customer" parity fields ──────────────────────
            'businessType' => 'nullable|string|max:30',
            'emails' => 'nullable|array|max:2',
            'emails.*' => 'nullable|email|max:191',
            'phones' => 'nullable|array|max:2',
            'phones.*' => 'nullable|string|max:20',
            'contactPersons' => 'nullable|array|max:2',
            'contactPersons.*.contactName' => 'required_with:contactPersons|string|max:191',
            'contactPersons.*.contactPhone' => 'required_with:contactPersons|string|max:20',
            'contactPersons.*.designation' => 'nullable|string|max:100',
            'contactPersons.*.email' => 'nullable|email|max:191',
            'addresses' => 'nullable|array|max:2',
            'addresses.*.address' => 'required_with:addresses|string|max:255',
            'addresses.*.address2' => 'nullable|string|max:255',
            'addresses.*.city' => 'required_with:addresses|string|max:100',
            'addresses.*.stateName' => 'required_with:addresses|string|max:100',
            'addresses.*.district' => 'nullable|string|max:100',
            'addresses.*.country' => 'required_with:addresses|string|max:100',
            'addresses.*.pincode' => 'required_with:addresses|string|max:10',
            'gstNo' => 'nullable|string|max:15',
            'panNo' => 'nullable|string|max:10',
            'tanNo' => 'nullable|string|max:10',
        ]);

        $map = [
            'name' => 'Name',
            'phone' => 'Phone',
            'email' => 'Email',
            'type' => 'Type',
            'district' => 'District',
            'taluk' => 'Taluk',
            'address' => 'Address',
            'creditLimit' => 'CreditLimit',
            'maxDiscountPct' => 'MaxDiscountPct',
            'outstanding' => 'Outstanding',
            'status' => 'Status',
            'notes' => 'Notes',
            'businessType' => 'BusinessType',
            'gstNo' => 'GSTNo',
            'panNo' => 'PANNo',
            'tanNo' => 'TANNo',
        ];

        $update = [];
        foreach ($map as $reqKey => $column) {
            if (array_key_exists($reqKey, $validated)) {
                $update[$column] = $validated[$reqKey];
            }
        }

        if (array_key_exists('emails', $validated)) {
            $emails = array_values(array_filter($validated['emails'], fn($e) => !empty($e)));
            $update['Emails'] = !empty($emails) ? $emails : null;
            if (!empty($emails))
                $update['Email'] = $emails[0];
        }
        if (array_key_exists('phones', $validated)) {
            $phones = array_values(array_filter($validated['phones'], fn($p) => !empty($p)));
            $update['Phones'] = !empty($phones) ? $phones : null;
            if (!empty($phones))
                $update['Phone'] = $phones[0];
        }
        if (array_key_exists('addresses', $validated)) {
            $update['Addresses'] = !empty($validated['addresses']) ? $validated['addresses'] : null;
            if (!empty($validated['addresses']))
                $update['Address'] = $validated['addresses'][0]['address'];
        }
        if (array_key_exists('contactPersons', $validated)) {
            $update['ContactPersons'] = !empty($validated['contactPersons']) ? $validated['contactPersons'] : null;
        }

        if (isset($update['Status']) && $update['Status'] === 'approved') {
            $update['ApprovedBy'] = $request->user()->id;
        }

        $customer->update($update);

        // Keep the linked login account (username = Name, password = Phone)
        // in sync whenever these change here.
        if ($customer->user) {
            $userUpdate = [];
            if (isset($update['Name']))
                $userUpdate['name'] = $update['Name'];
            if (isset($update['Phone'])) {
                $userUpdate['phone'] = $update['Phone'];
                $userUpdate['password'] = $update['Phone'];
            }
            if (isset($update['Status'])) {
                $userUpdate['Status'] = $update['Status'] === 'approved' ? 'active' : 'inactive';
            }
            if (!empty($userUpdate)) {
                $customer->user->update($userUpdate);
            }
        }

        return response()->json($customer->load('user'));
    }

    /** DELETE /api/customers/{id} */
    public function destroy($id)
    {
        $customer = Customer::find($id);

        if (!$customer) {
            return response()->json(['message' => 'Customer not found'], 404);
        }

        // Deleting the Customer should also remove their login — otherwise
        // an orphaned account (belonging to no one) stays able to log in.
        $customer->user?->delete();
        $customer->delete();

        return response()->json(['message' => 'Customer deleted']);
    }

    /** PATCH /api/customers/{id}/status */
    public function updateStatus(Request $request, $id)
    {
        $customer = Customer::find($id);

        if (!$customer) {
            return response()->json(['message' => 'Customer not found'], 404);
        }

        $validated = $request->validate([
            'status' => 'required|in:approved,pending,declined',
        ]);

        $update = ['Status' => $validated['status']];

        if ($validated['status'] === 'approved') {
            $update['ApprovedBy'] = $request->user()->id;
        }

        $customer->update($update);

        // Approving a customer unlocks their login; anything else blocks it.
        if ($customer->user) {
            $customer->user->update([
                'Status' => $validated['status'] === 'approved' ? 'active' : 'inactive',
            ]);
        }

        return response()->json($customer->load('user'));
    }

    private function generateCustomerCode(): string
    {
        $last = Customer::orderByDesc('Id')->first();
        $nextNumber = $last ? ((int) Str::after($last->Code, 'CUST-')) + 1 : 1;

        return 'CUST-' . str_pad($nextNumber, 3, '0', STR_PAD_LEFT);
    }
}