<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const CODES = [
        'end_user'     => 'maker',
        'admin'        => 'checker',
        'system_admin' => 'approver',
        'super_admin'  => 'admin',
    ];

    // Designation text is also swapped when it is exactly one of the old role names.
    private const LABELS = [
        'End User'     => 'Maker',
        'Admin'        => 'Checker',
        'System Admin' => 'Approver',
        'Super Admin'  => 'Admin',
        'end_user'     => 'maker',
        'admin'        => 'checker',
        'system_admin' => 'approver',
        'super_admin'  => 'admin',
    ];

    private function targets(bool $reverse): array
    {
        $codes  = $reverse ? array_flip(self::CODES) : self::CODES;
        $labels = $reverse
            ? ['Maker' => 'End User', 'Checker' => 'Admin', 'Approver' => 'System Admin', 'Admin' => 'Super Admin']
            : self::LABELS;

        return [
            'users'        => ['role' => $codes, 'Designation' => $labels],
            'employee_mst' => ['Role' => $codes, 'Designation' => $labels],
        ];
    }

    private function run(bool $reverse): void
    {
        $grammar = DB::connection()->getQueryGrammar();

        foreach ($this->targets($reverse) as $table => $columns) {
            if (!Schema::hasTable($table)) continue;
            foreach ($columns as $column => $map) {
                if (!Schema::hasColumn($table, $column)) continue;
                $col  = $grammar->wrap($column);
                $case = "CASE {$col}";
                foreach ($map as $from => $to) {
                    $case .= " WHEN '" . str_replace("'", "''", $from) . "' THEN '" . str_replace("'", "''", $to) . "'";
                }
                $case .= " ELSE {$col} END";

                DB::table($table)->whereIn($column, array_keys($map))
                    ->update([$column => DB::raw($case)]);
            }
        }
    }

    public function up(): void   { $this->run(false); }
    public function down(): void { $this->run(true); }
};