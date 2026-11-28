<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('Orders', 'AreaCode')) {
            Schema::table('Orders', function (Blueprint $table) {
                $table->string('AreaCode', 20)->nullable();
            });
        }

        // Add 'maker_review' to the existing CK_Orders_Status check constraint (keeps every status it allows).
        DB::statement("
            DECLARE @definition NVARCHAR(MAX);
            SELECT @definition = definition FROM sys.check_constraints WHERE name = 'CK_Orders_Status';
            IF @definition IS NOT NULL AND CHARINDEX('maker_review', @definition) = 0
            BEGIN
                ALTER TABLE dbo.Orders DROP CONSTRAINT CK_Orders_Status;
                DECLARE @sql NVARCHAR(MAX) = N'ALTER TABLE dbo.Orders ADD CONSTRAINT CK_Orders_Status CHECK (' + @definition + N' OR ([Status]=''maker_review''))';
                EXEC sp_executesql @sql;
            END
        ");
    }

    public function down(): void
    {
        if (Schema::hasColumn('Orders', 'AreaCode')) {
            Schema::table('Orders', function (Blueprint $table) {
                $table->dropColumn('AreaCode');
            });
        }
    }
};