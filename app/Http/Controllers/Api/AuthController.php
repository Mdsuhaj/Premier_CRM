<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;

class AuthController extends Controller
{
    public function login(Request $request)
    {
        $request->validate([
            'identifier' => 'required|string',
            'password' => 'required|string',
        ]);

        $identifier = trim((string) $request->identifier);
        $password = $request->password;

        // The database compares text case-INsensitively, so a lookup can return
        // "MeenaM" for "meenam". Keep only a user whose value matches EXACTLY.
        $exact = function ($users, string $column) use ($identifier) {
            return $users->first(
                fn($u) => trim((string) $u->getAttribute($column)) === $identifier
            );
        };

        // Try email first
        $user = $exact(User::where('email', $identifier)->get(), 'email');

        // If not found by email, try phone (admin / maker / approver login)
        if (!$user && Schema::hasColumn('users', 'phone')) {
            $user = $exact(User::where('phone', $identifier)->get(), 'phone');
        }

        // Customer self-service login: username = Shop Name. Scoped strictly
        // to role='customer' so it can never collide with a staff account.
        if (!$user) {
            $user = $exact(User::where('role', 'customer')->where('name', $identifier)->get(), 'name');
        }

        if (!$user) {
            return response()->json(['message' => 'Invalid credentials'], 401);
        }

        // Password check — supports bcrypt (super/sys admin) and plain text (admin/maker)
        $dbPassword = $user->getAttributes()['password'];
        $isMatch = strlen($dbPassword) === 60 && str_starts_with($dbPassword, '$2')
            ? \Illuminate\Support\Facades\Hash::check($password, $dbPassword)
            : $password === $dbPassword;

        if (!$isMatch) {
            return response()->json(['message' => 'Invalid credentials'], 401);
        }

        // Block inactive / pending users
        if (Schema::hasColumn('users', 'Status')) {
            if ($user->Status && $user->Status !== 'active') {
                $msg = ($user->Status === 'inactive')
                    ? 'Your account is pending approval. Please contact your administrator.'
                    : 'Account is inactive. Contact your administrator.';
                return response()->json(['message' => $msg], 403);
            }
        }

        $token = $user->createToken('auth_token')->plainTextToken;

        return response()->json([
            'token' => $token,
            'role' => $user->role,
            'designation' => $user->Designation ?? null,
            'assignedArea' => $user->AssignedArea ?? null,
            'user' => $user,
        ]);
    }

    public function logout(Request $request)
    {
        $request->user()->currentAccessToken()->delete();
        return response()->json(['message' => 'Logged out']);
    }

    public function me(Request $request)
    {
        return response()->json($request->user());
    }
}
