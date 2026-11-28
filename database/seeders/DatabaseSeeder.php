<?php
namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        // Admin (email + password login, password hashed)
        $superAdminExists = DB::table('users')->where('email', 'aravindsiddharthp@gmail.com')->exists();
        if (!$superAdminExists) {
            DB::table('users')->insert([
                'name'       => 'Admin',
                'email'      => 'aravindsiddharthp@gmail.com',
                'password'   => 'siddhu@1310',
                'role'       => 'admin',
                'Status'     => 'active',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        // Approver (email + password login, password non-hashed stored as plain, bcrypt for auth)
        $systemAdminExists = DB::table('users')->where('email', 'systemadmin@premiercrm.com')->exists();
        if (!$systemAdminExists) {
            DB::table('users')->insert([
                'name'       => 'Approver',
                'email'      => 'salmanparis@gmail.com',
                'password'   => 'salman@123',
                'role'       => 'approver',
                'Status'     => 'active',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }
}
