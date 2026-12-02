<?php

namespace App\Http\Middleware;

use App\Support\UserAccessMatrix;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequireFeatureAccess
{
    public function handle(Request $request, Closure $next, string $feature): Response
    {
        abort_unless(
            UserAccessMatrix::can($request->user(), $feature),
            403,
            'Access to this feature has been disabled for your account.'
        );

        return $next($request);
    }
}
