<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('sale_order_line', function (Blueprint $t) {
            $t->integer('CrmAlloc50')->nullable();       // allocated 50-pcs cases
            $t->integer('CrmAlloc100')->nullable();      // allocated 100-pcs cases
            $t->string('CrmPackingCode', 200)->nullable(); // PACKINGSLIP.PRODUCTCODE, to count available cases
        });
    }

    public function down(): void
    {
        Schema::table('sale_order_line', function (Blueprint $t) {
            $t->dropColumn(['CrmAlloc50', 'CrmAlloc100', 'CrmPackingCode']);
        });
    }
};